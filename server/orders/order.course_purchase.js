import mongoose from 'mongoose';
import Order from './order.model.js';
import Course from '../courses/course.model.js';
// The organization's courses (what My Courses and "organization-course/list" read).
import OrganizationCourse from '../organization_course/organization_course.model.js';
import Organization from '../organizations/organization.model.js';
import Invoice from '../invoices/invoice.model.js';
import { saveInvoice } from '../invoices/invoice.service.js';
import { ensureSeatRecord, addPurchasedSeats } from '../course_seats/course_seat.service.js';
import { gstOnTopFields } from '../settings/setting.service.js';
import { gstRatesForOrg, gstRatesForState } from '../settings/gst_place.js';
import { parseBilling, parseDiscount, billingFromOrg, parseBenefitsNote } from './order.billing.js';
import { notifyOrderPaid } from '../notifications/order_notifications.js';
import { findPaymentMethodBySlug } from '../payment_methods/payment_method.service.js';
import { modeForMethod } from '../payment_methods/payment_mode.js';

// Store owner cart checkout: courses × number of learners. Prices always come from the
// course (course_price = Price Per Learner), never from the request. Payment is skipped
// for now, so the order is recorded as successful straight away.
//
// The order keeps each course's title and price as they were at checkout (items[]), so a
// later change to the course's price never changes what the organization paid. Every
// purchase also adds learner seats (course_seats) and gets a paid invoice.

export const MAX_CART_ITEMS = 50;
export const MAX_LEARNERS_PER_ITEM = 10000;
const PAYMENT_GATEWAY = 'none'; // no payment step yet

const { ObjectId } = mongoose.Types;

function badRequest(message) {
    const err = new Error(message);
    err.statusCode = 400;
    return err;
}

const toRupees = (decimal) => {
    const n = Number(decimal?.toString?.() ?? decimal ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
};
const round2 = (n) => Math.round(n * 100) / 100;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When learners bought at `purchasedAt` expire: exactly `days` days later, to the second
 * (bought 8 Dec 10:15:30 with 60 days → usable until 6 Feb 10:15:30). Null = never.
 */
export function seatExpiry(purchasedAt, days) {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1) return null;
    return new Date(new Date(purchasedAt).getTime() + n * DAY_MS);
}

/** [{ courseId, learners }] → validated, one entry per course (repeats are added up). */
export function parseCartItems(rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) throw badRequest('Please select at least one course.');
    if (rawItems.length > MAX_CART_ITEMS) throw badRequest(`A single order can have at most ${MAX_CART_ITEMS} courses.`);

    const learnersByCourse = new Map();
    for (const item of rawItems) {
        const courseId = String(item?.courseId ?? '');
        const learners = Number(item?.learners);
        if (!ObjectId.isValid(courseId)) throw badRequest('One of the selected courses is not valid.');
        if (!Number.isInteger(learners) || learners < 1 || learners > MAX_LEARNERS_PER_ITEM) {
            throw badRequest(`Number of learners must be a whole number from 1 to ${MAX_LEARNERS_PER_ITEM}.`);
        }
        learnersByCourse.set(courseId, (learnersByCourse.get(courseId) || 0) + learners);
    }
    for (const learners of learnersByCourse.values()) {
        if (learners > MAX_LEARNERS_PER_ITEM) {
            throw badRequest(`Number of learners must be a whole number from 1 to ${MAX_LEARNERS_PER_ITEM}.`);
        }
    }
    return [...learnersByCourse].map(([courseId, learners]) => ({ courseId, learners }));
}

/** Priced order lines for published, non-deleted courses; throws if any course isn't available. */
async function priceItems(items) {
    const courses = await Course.find({
        _id: { $in: items.map(i => new ObjectId(i.courseId)) },
        status: 'published',
        deletedAt: null,
    }).select('_id title course_price expiration_days').lean();
    const byId = new Map(courses.map(c => [String(c._id), c]));

    const missing = items.filter(i => !byId.has(i.courseId));
    if (missing.length) {
        throw badRequest(`${missing.length} of the selected courses ${missing.length !== 1 ? 'are' : 'is'} no longer available. Please remove ${missing.length !== 1 ? 'them' : 'it'} and try again.`);
    }

    // No course is free: one without a price above 0 can't be bought until a super admin
    // sets its Price Per Learner in the course builder.
    const unpriced = items.map(i => byId.get(i.courseId)).filter(c => !(toRupees(c.course_price) > 0));
    if (unpriced.length) {
        const titles = unpriced.map(c => `"${c.title}"`).join(', ');
        throw badRequest(`${titles} ${unpriced.length !== 1 ? 'have' : 'has'} no price yet. Set the Price Per Learner in the course builder before selling ${unpriced.length !== 1 ? 'them' : 'it'}.`);
    }

    return items.map(({ courseId, learners }) => {
        const course = byId.get(courseId);
        const unitPrice = toRupees(course.course_price);
        return {
            courseId: course._id,
            title: course.title,
            unit_price: unitPrice,
            learners,
            line_total: round2(unitPrice * learners),
            // Snapshot: a later change to the course's expiration days never changes this order.
            expiration_days: Number.isInteger(course.expiration_days) && course.expiration_days > 0 ? course.expiration_days : null,
        };
    });
}

/** Adds the purchased courses to the organization's courses (and re-activates inactive ones). */
async function addCoursesToOrg({ orgId, courseIds }) {
    const orgOid = new ObjectId(orgId);
    const existing = await OrganizationCourse.find({ orgId: orgOid, courseId: { $in: courseIds }, deletedAt: null })
        .select('courseId status').lean();
    const have = new Set(existing.map(a => String(a.courseId)));
    const inactive = existing.filter(a => a.status !== 'active').map(a => a._id);
    if (inactive.length) {
        await OrganizationCourse.updateMany({ _id: { $in: inactive } }, { $set: { status: 'active', updatedAt: new Date() } });
    }
    const toAdd = courseIds.filter(id => !have.has(String(id)));
    if (toAdd.length) {
        await OrganizationCourse.insertMany(toAdd.map(courseId => ({ orgId: orgOid, courseId, status: 'active' })));
    }
}

export const PAYMENT_MODES = ['online', 'offline'];
const MAX_PAYMENT_DETAILS = 2000;

/**
 * The payment entered by the super admin: a payment method from the master list (Payments →
 * Manage Payment Method; it decides online / offline) and the details — both required.
 * Older callers may still send only paymentMode ('online' / 'offline'); then no method is kept.
 * @returns {Promise<{ method: string|null, mode: 'online'|'offline', details: string }>}
 */
export async function parsePayment({ paymentMethod, paymentMode, paymentDetails } = {}) {
    let method = null;
    let mode;
    const slug = String(paymentMethod ?? '').trim().toLowerCase();
    if (slug) {
        const found = await findPaymentMethodBySlug(slug);
        if (!found || found.status !== 'active') throw badRequest('Please choose a payment method from the list.');
        method = found.slug;
        mode = modeForMethod(method);
    } else {
        mode = String(paymentMode ?? '').trim().toLowerCase();
        if (!PAYMENT_MODES.includes(mode)) throw badRequest('Please choose a payment method.');
    }
    const details = String(paymentDetails ?? '').trim();
    if (!details) throw badRequest('Please enter the payment details.');
    if (details.length > MAX_PAYMENT_DETAILS) throw badRequest(`Payment details can be at most ${MAX_PAYMENT_DETAILS} characters.`);
    return { method, mode, details };
}

/** What a course order's invoice records as its payment method (a master-list slug when known). */
export function invoicePaymentMethod(order) {
    if (order?.payment_method) return order.payment_method;
    if (order?.razorpay_payment_id) return 'razorpay';
    return order?.payment_mode || PAYMENT_GATEWAY;
}

/**
 * Saves a course order for a cart, priced from the courses (not yet carried out — see
 * fulfilCourseOrder). `status` is 'pending' while it waits for an online payment.
 * With `gst` (gst_place.js gstRatesForOrg: CGST + SGST, or IGST for another state), the tax
 * is charged on the course amount and added to the order total (credit_amount).
 * With `discount` (super admin orders: order.billing.js parseDiscount input) the discount comes
 * off the course amount first and GST is charged on the rest; `billing` and `shipping` (parsed
 * details) are kept on the order for its invoice.
 * @param {{ orgId: string, items: Array<{ courseId: string, learners: number }>, gateway: string,
 *           payment?: { mode: string, details: string } | null, gst?: { type?: 'intra'|'inter', cgst: number, sgst: number, igst?: number } | null,
 *           discount?: { type?: string, value?: number, promoCode?: string } | null, billing?: object | null, shipping?: object | null }} input
 */
export async function createCourseOrder({ orgId, items: rawItems, gateway, payment = null, gst = null, discount = null, billing = null, shipping = null, createdBy = null, benefitsNote = null }) {
    if (!orgId || !ObjectId.isValid(orgId)) throw badRequest('Your account is not linked to an organization.');
    const items = await priceItems(parseCartItems(rawItems));
    const subTotal = round2(items.reduce((sum, i) => sum + i.line_total, 0));
    const off = parseDiscount(discount || {}, subTotal);
    // CGST + SGST, or IGST for a buyer in another state (gst.type — gst_place.js), on the
    // course amount after any discount.
    const tax = gstOnTopFields(round2(subTotal - off.amount), gst || { cgst: 0, sgst: 0 });
    const total = tax.total;

    // Seat records first: one created later would count this order's learners from the
    // order AND from fulfilCourseOrder's increment.
    await Promise.all(items.map(i => ensureSeatRecord(orgId, i.courseId)));

    return (await new Order({
        organizer_id: orgId,
        order_type: 'course',
        items,
        credit_amount: total,
        ...tax.order,
        purchase_date: new Date(),
        payment_gateway: gateway,
        payment_mode: payment?.mode || null,
        payment_method: payment?.method || null,
        payment_details: payment?.details || null,
        discount_amount: off.amount,
        discount_type: off.type,
        discount_value: off.value,
        promo_code: off.promo_code,
        billing: billing || null,
        shipping: shipping || null,
        created_by: createdBy || null,
        benefits_note: benefitsNote || null,
        status: 'pending',
    }).save()).toObject();
}

/**
 * Carries out a paid course order: marks it successful, adds the learners and courses to the
 * organization, and creates the paid invoice. Each course's learners expire (if the course
 * has expiration days) counted from this moment — the time the purchase went through. Runs at most once per order (fulfilled_at), so a
 * payment confirmed by both the browser and the webhook is never added twice.
 * @param {string} orderId
 * @param {object} [set] extra order fields to save (e.g. the Razorpay payment id)
 * @returns {Promise<object|null>} the order, or null if it doesn't exist
 */
export async function fulfilCourseOrder(orderId, set = {}) {
    const now = new Date();
    const order = await Order.findOneAndUpdate(
        { _id: orderId, order_type: 'course', deletedAt: null, fulfilled_at: null },
        { $set: { ...set, status: 'success', fulfilled_at: now, purchase_date: now, updatedAt: now } },
        { returnDocument: 'after' },
    ).lean();
    if (!order) return Order.findById(orderId).lean(); // already carried out (or not found)

    const orgId = String(order.organizer_id);
    const items = order.items.map(i => ({ ...i, expires_at: seatExpiry(now, i.expiration_days) }));
    if (items.some(i => i.expires_at)) await Order.updateOne({ _id: order._id }, { $set: { items } });
    const fulfilled = { ...order, items };
    await Promise.all(items.map(i => addPurchasedSeats(orgId, i.courseId, i.learners, {
        orderId: order._id, purchasedAt: now, expiresAt: i.expires_at,
    })));
    await addCoursesToOrg({ orgId, courseIds: items.map(i => i.courseId) });
    // Paid now, so this is when the invoice is issued and takes the next invoice number.
    // Only the call that set fulfilled_at above gets here, so the order gets one number even
    // when the browser and the Razorpay webhook confirm the same payment at once.
    const invoice = await createPaidInvoice(fulfilled);
    const done = invoice?.invoice_no
        ? { ...fulfilled, invoice_id: invoice._id, invoice_no: invoice.invoice_no, invoice_date: invoice.issued_at }
        : fulfilled;
    // Bell + email to super admins and the store owner; never delays or fails the payment.
    void notifyOrderPaid(done);
    return done;
}

/**
 * Checks out a cart of courses for an organization straight away (no online payment):
 * the super admin's purchase with the payment it recorded. CGST and SGST (the Setting
 * rates) are added on top, the same as at the store owner's cart.
 * With `billing`, GST follows the billing state (place of supply) instead of the organization's.
 * @param {{ orgId: string, items: Array<{ courseId: string, learners: number }>, payment?: { mode: string, details: string },
 *           discount?: object | null, billing?: object | null }} input
 */
export async function purchaseCourses({ orgId, items, payment = null, discount = null, billing = null, createdBy = null, benefitsNote = null }) {
    const gst = billing?.state ? await gstRatesForState(billing.state) : await gstRatesForOrg(orgId);
    const order = await createCourseOrder({
        orgId, items, gateway: payment ? payment.mode : PAYMENT_GATEWAY, payment, gst, discount, billing, createdBy, benefitsNote,
    });
    return fulfilCourseOrder(order._id);
}

/** The CGST / SGST (or IGST) lines an invoice keeps for a course order (none without GST). */
function gstSplitForInvoice(order) {
    if (!(order.gst_amount > 0)) return {};
    if (order.igst_amount != null) {
        return { igst_percent: round2((order.igst_rate || 0) * 100), igst_amount: order.igst_amount };
    }
    if (order.cgst_amount == null || order.sgst_amount == null) return {};
    return {
        cgst_percent: round2((order.cgst_rate || 0) * 100), cgst_amount: order.cgst_amount,
        sgst_percent: round2((order.sgst_rate || 0) * 100), sgst_amount: order.sgst_amount,
    };
}

/** The invoice's ship_* fields from the order's shipping address (none when it has none). */
function shippingForInvoice(ship) {
    if (!ship) return {};
    return {
        ship_name:    ship.name || null,
        ship_email:   ship.email || null,
        ship_phone:   ship.phone || null,
        ship_addr:    [ship.address1, ship.address2].filter(Boolean).join(', ') || null,
        ship_city:    ship.city || null,
        ship_state:   ship.state || null,
        ship_country: ship.country || null,
        ship_pincode: ship.pincode || null,
        ship_gst_no:  ship.gst_no || null,
    };
}

/**
 * A paid invoice for a course order: billed (and shipped) to the details entered with the
 * order (super admin orders, store owner cart), otherwise to the organization's saved details.
 * @returns {Promise<object>} the invoice, with its new invoice number
 */
async function createPaidInvoice(order) {
    const org = await Organization.findById(order.organizer_id).lean();
    const bill = order.billing || billingFromOrg(org || {});
    const gstAmount = order.gst_amount || 0;
    // A super admin's discount, or (older orders) a coupon's.
    const discount = order.discount_amount || 0;
    return saveInvoice({
        org_id:         order.organizer_id,
        order_id:       order._id,
        // invoice_no: the next number of the invoice series, given as it is saved paid (invoice_number.js).
        currency:       'INR',
        sub_total:      round2(order.credit_amount - gstAmount + discount), // before any discount
        discount,
        tax:            gstAmount,
        ...gstSplitForInvoice(order),
        total_amount:   order.credit_amount,
        payment_status: 'paid',
        payment_method: invoicePaymentMethod(order),
        payment_details: order.payment_details || null,
        transaction_id: order.razorpay_payment_id || null,
        payment_date:   order.purchase_date,
        bill_name:      bill.name || null,
        bill_email:     bill.email || null,
        bill_phone:     bill.phone || null,
        bill_addr:      [bill.address1, bill.address2].filter(Boolean).join(', ') || null,
        bill_city:      bill.city || null,
        bill_state:     bill.state || null,
        bill_country:   bill.country || null,
        bill_pincode:   bill.pincode || null,
        bill_gst_no:    bill.gst_no || null,
        ...shippingForInvoice(order.shipping),
        promo_code:     order.promo_code || null,
        po_number:      bill.po_number || null,
        status:         'active',
    });
}

/**
 * Super admin "Edit Organization Course": changes how a course order was paid. Only the
 * payment mode and details change — never the courses, learners or amounts. The order's
 * invoice is updated to match.
 * @param {{ orderId: string, paymentMethod?: string, paymentMode?: string, paymentDetails: string }} input
 */
export async function updateCourseOrderPayment({ orderId, paymentMethod, paymentMode, paymentDetails }) {
    if (!orderId || !ObjectId.isValid(orderId)) throw badRequest('A valid order is required.');
    const payment = await parsePayment({ paymentMethod, paymentMode, paymentDetails });
    const order = await Order.findOneAndUpdate(
        { _id: orderId, order_type: 'course', deletedAt: null },
        { $set: {
            payment_mode: payment.mode, payment_method: payment.method, payment_details: payment.details,
            payment_gateway: payment.mode, updatedAt: new Date(),
        } },
        { returnDocument: 'after', runValidators: true },
    ).lean();
    if (!order) {
        const err = new Error('Course order not found.');
        err.statusCode = 404;
        throw err;
    }
    await Invoice.updateMany(
        { order_id: order._id, deletedAt: null },
        { $set: { payment_method: invoicePaymentMethod(order), payment_details: payment.details, updatedAt: new Date() } },
    );
    return order;
}

/**
 * Super admin "Add / Edit Organization Course" → Payment page: buys the courses for `orgId`
 * exactly as if the organization had checked out its own cart — same order, seats and
 * invoice; nothing on them records the super admin. The payment mode and details and the
 * billing details (order.billing.js) are required; a discount / promo code is optional.
 * With saveToOrganization the billing contact, address and GSTIN are also saved on the
 * organization (its name is left as it is), so its next orders start from them.
 * @param {{ orgId: string, items: Array<{ courseId: string, learners: number }>, paymentMode: string, paymentDetails: string,
 *           billing: object, discount?: { type?: string, value?: number, promoCode?: string }, saveToOrganization?: boolean }} input
 */
export async function purchaseCoursesForOrganization({ orgId, items, paymentMethod, paymentMode, paymentDetails, billing, discount = null, saveToOrganization = false, createdBy = null, benefitsNote = null }) {
    if (!orgId || !ObjectId.isValid(orgId)) throw badRequest('Please select an organization.');
    const payment = await parsePayment({ paymentMethod, paymentMode, paymentDetails });
    const bill = parseBilling(billing);
    const benefits = parseBenefitsNote(benefitsNote);
    const org = await Organization.findOne({ _id: orgId, deletedAt: null, status: { $ne: 'deleted' } })
        .select('_id').lean();
    if (!org) throw badRequest('This organization was not found. Please select another one.');
    const order = await purchaseCourses({ orgId: String(org._id), items, payment, discount, billing: bill, createdBy, benefitsNote: benefits });
    if (saveToOrganization === true) {
        await Organization.updateOne({ _id: org._id }, {
            $set: {
                org_email: bill.email, org_phone: bill.phone,
                org_address1: bill.address1, org_address2: bill.address2 || null,
                org_city: bill.city, org_state: bill.state, org_country: bill.country, org_zipcode: bill.pincode,
                org_gst_no: bill.gst_no || null, updatedAt: new Date(),
            },
        });
    }
    return order;
}
