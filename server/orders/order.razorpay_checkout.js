import mongoose from 'mongoose';
import Order from './order.model.js';
import { createCourseOrder, fulfilCourseOrder } from './order.course_purchase.js';
import { gstRatesForState } from '../settings/gst_place.js';
import { parseBilling, parseShipping } from './order.billing.js';
import { createRazorpayOrder, fetchRazorpayOrderPayments, isValidPaymentSignature, razorpayPublicConfig } from './razorpay.js';
import { checkoutOutcome, methodSlugForRazorpay, paymentErrorFrom, reportedFailure } from './checkout_outcome.js';
import { notifyOrderPlaced, notifyOrderFailed, notifyOrderCanceled } from '../notifications/order_notifications.js';

// Store owner cart → Razorpay Checkout.
//  1. start:   the cart is priced here and saved as a 'pending' order; a Razorpay order is
//              created for exactly that amount. Nothing is added to the organization yet.
//  2. confirm: after Checkout, the payment signature is verified, then the order is carried
//              out (learners, courses, invoice). The webhook (handleRazorpayWebhook) does the
//              same if the browser never comes back — whichever arrives first wins, once.
//  3. close:   Checkout closed without a success → Razorpay is asked what happened: a failed
//              attempt makes the order 'failed' (with Razorpay's error code), no attempt
//              makes it 'canceled' (settleCheckout).

const { ObjectId } = mongoose.Types;
const GATEWAY = 'razorpay';

function httpError(statusCode, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

/** The organization's pending/finished course order paid through Razorpay. */
async function findOwnOrder(orgId, orderId) {
    if (!orderId || !ObjectId.isValid(orderId)) throw httpError(400, 'A valid order is required.');
    const order = await Order.findOne({ _id: orderId, organizer_id: orgId, order_type: 'course', payment_gateway: GATEWAY, deletedAt: null }).lean();
    if (!order) throw httpError(404, 'Order not found.');
    return order;
}

// A Razorpay checkout left unfinished (tab closed, browser crashed) never tells the server,
// so its order would stay "Pending" for good. After this long it is settled the same way as a
// closed checkout (settleCheckout): failed if a payment attempt failed, otherwise canceled.
// That is safe: if Razorpay later reports a payment for it, it is still completed
// (fulfilCourseOrder ignores the status; the webhook and the browser's confirm both use it).
const STALE_CHECKOUT_MS = 30 * 60 * 1000;

/** Razorpay's payment attempts for the order; [] when it never reached Razorpay, null when Razorpay can't be asked. */
async function paymentAttempts(order) {
    if (!order.razorpay_order_id) return [];
    try {
        return await fetchRazorpayOrderPayments(order.razorpay_order_id);
    } catch {
        return null;
    }
}

/** The order's payment Razorpay captured for exactly the order's amount, if any. */
const capturedPayment = (payments, order) => (payments || []).find(p =>
    String(p?.status) === 'captured' && Number(p.amount) === Math.round(order.credit_amount * 100));

/**
 * Settles a pending checkout that the browser did not confirm, from Razorpay's own record:
 *  - a payment captured for the order's amount → the order is carried out ('paid')
 *  - a payment authorized but not yet captured → left pending for the webhook ('paid')
 *  - an attempt that failed → 'failed', keeping Razorpay's error, and the store owner is told
 *  - no attempt → 'canceled'
 * `reported` (checkout_outcome.js reportedFailure) is the browser's report of a failure, used
 * only when Razorpay can't be asked.
 * @returns {Promise<'paid'|'failed'|'canceled'|'unchanged'>}
 */
async function settleCheckout(order, reported = null) {
    const payments = await paymentAttempts(order);
    const { outcome, error } = checkoutOutcome(payments, reported);
    if (outcome === 'paid') {
        const captured = capturedPayment(payments, order);
        if (captured) {
            await fulfilCourseOrder(order._id, {
                razorpay_payment_id: captured.id,
                payment_method: methodSlugForRazorpay(captured.method),
                payment_mode: 'online',
                payment_details: `Razorpay payment ${captured.id}`,
            });
        }
        return 'paid';
    }
    const now = new Date();
    const set = outcome === 'failed'
        ? { status: 'failed', payment_error: { ...error, at: now }, updatedAt: now }
        : { status: 'canceled', updatedAt: now };
    // Only while still pending: whatever confirmed or settled it a moment ago wins.
    const res = await Order.updateOne({ _id: order._id, status: 'pending', fulfilled_at: null }, { $set: set });
    if (!res.modifiedCount) return 'unchanged';
    if (outcome === 'failed') void notifyOrderFailed({ ...order, ...set }, { email: true });
    else void notifyOrderCanceled(order);
    return outcome;
}

/** Settles unfinished Razorpay checkouts older than 30 minutes (one org, or all). */
export async function expireStaleCheckouts(orgId = null) {
    const filter = {
        payment_gateway: GATEWAY, order_type: 'course', status: 'pending', fulfilled_at: null,
        createdAt: { $lt: new Date(Date.now() - STALE_CHECKOUT_MS) },
    };
    if (orgId) {
        if (!ObjectId.isValid(String(orgId))) return;
        filter.organizer_id = new ObjectId(String(orgId));
    }
    const stale = await Order.find(filter).lean();
    // At the same time, so a slow gateway delays a page by one lookup at most.
    await Promise.all(stale.map(order => settleCheckout(order).catch(err => {
        console.error(`[razorpay] could not settle stale checkout ${order._id}:`, err.message);
    })));
}

/**
 * Name, email and mobile shown pre-filled in Razorpay Checkout (so the payer doesn't have to
 * type them): the billing details entered at the cart.
 */
const checkoutPrefill = (billing) => ({ name: billing.name, email: billing.email, contact: billing.phone });

/**
 * Starts the payment for the store owner's cart. `billing` (order.billing.js) is required;
 * `shipping` too, except that without it the order ships to the billing address.
 * @returns {Promise<{ paid: true, order: object } | { paid: false, orderId: string, razorpayOrderId: string,
 *   amount: number, currency: string, keyId: string, mode: string, prefill: object }>}
 */
export async function startRazorpayCheckout({ orgId, items, billing: rawBilling, shipping: rawShipping = null, createdBy = null }) {
    const billing = parseBilling(rawBilling);
    const shipping = rawShipping ? parseShipping(rawShipping) : parseShipping(billing);
    const config = razorpayPublicConfig();
    await expireStaleCheckouts(orgId);
    // The amount charged is the course amount plus GST: CGST + SGST, or IGST when the billing
    // state (place of supply) is another state than the company's (the Setting rates).
    const gst = await gstRatesForState(billing.state);
    const order = await createCourseOrder({ orgId, items, gateway: GATEWAY, gst, billing, shipping, createdBy });

    // Nothing to charge (every course free): Razorpay can't take Rs. 0 — complete it now.
    const amountPaise = Math.round(order.credit_amount * 100);
    if (amountPaise <= 0) {
        const done = await fulfilCourseOrder(order._id, { payment_gateway: 'none' });
        return { paid: true, order: done };
    }
    if (!config.configured) {
        await Order.updateOne({ _id: order._id }, { $set: { status: 'failed', updatedAt: new Date() } });
        void notifyOrderFailed(order, { email: false }); // the store owner already sees the error
        throw httpError(503, 'Online payment is not set up yet. Please contact support.');
    }

    let rzpOrder;
    try {
        rzpOrder = await createRazorpayOrder({
            amountPaise,
            receipt: String(order._id),
            notes: { order_id: String(order._id), org_id: String(orgId) },
        });
    } catch (err) {
        await Order.updateOne({ _id: order._id }, { $set: { status: 'failed', updatedAt: new Date() } });
        void notifyOrderFailed(order, { email: false });
        throw err;
    }
    await Order.updateOne({ _id: order._id }, { $set: { razorpay_order_id: rzpOrder.id, updatedAt: new Date() } });
    void notifyOrderPlaced(order); // super admins: new order waiting for payment

    const prefill = checkoutPrefill(billing);
    return {
        paid: false,
        orderId: String(order._id),
        razorpayOrderId: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency,
        keyId: config.keyId,
        mode: config.mode,
        prefill,
    };
}

/** After Checkout reports success: verify the signature, then carry out the order. */
export async function confirmRazorpayPayment({ orgId, orderId, razorpayOrderId, razorpayPaymentId, signature }) {
    const order = await findOwnOrder(orgId, orderId);
    if (!razorpayOrderId || !razorpayPaymentId || !signature || order.razorpay_order_id !== razorpayOrderId) {
        throw httpError(400, 'The payment details do not match this order.');
    }
    if (!isValidPaymentSignature({ razorpayOrderId, razorpayPaymentId, signature })) {
        throw httpError(400, 'The payment could not be verified. If money was deducted, please contact support with your order number.');
    }
    // Which method it was paid with (card, UPI, …) — for the invoice; Razorpay is asked, and
    // when it can't be, the invoice just says Razorpay.
    const attempt = (await paymentAttempts(order))?.find(p => p?.id === razorpayPaymentId);
    return fulfilCourseOrder(order._id, {
        razorpay_payment_id: razorpayPaymentId,
        payment_method: methodSlugForRazorpay(attempt?.method),
        payment_mode: 'online',
        payment_details: `Razorpay payment ${razorpayPaymentId}`,
    });
}

/**
 * Checkout closed without the browser seeing a successful payment. Razorpay's record decides
 * (settleCheckout): failed (a payment attempt failed), canceled (none was made) — or paid,
 * when the payment went through after all. `failure` is what Checkout told the browser about
 * a failed attempt, used only if Razorpay can't be asked.
 * @returns {Promise<{ status: string }>} the order's status afterwards
 */
export async function cancelRazorpayCheckout({ orgId, orderId, failure = null }) {
    const order = await findOwnOrder(orgId, orderId);
    if (order.status === 'pending' && !order.fulfilled_at) await settleCheckout(order, reportedFailure(failure));
    const now = await Order.findById(order._id).select('status').lean();
    return { status: now?.status || order.status };
}

/**
 * Razorpay webhook event (signature already verified). payment.captured / order.paid carry
 * out the matching order if the browser didn't; payment.failed marks a pending order failed.
 */
export async function handleRazorpayWebhook(event) {
    const payment = event?.payload?.payment?.entity;
    const rzpOrderId = payment?.order_id || event?.payload?.order?.entity?.id;
    if (!rzpOrderId) return { ignored: true };
    const order = await Order.findOne({ razorpay_order_id: rzpOrderId, order_type: 'course' }).lean();
    if (!order) return { ignored: true };

    if (event.event === 'payment.captured' || event.event === 'order.paid') {
        if (payment?.amount != null && payment.amount !== Math.round(order.credit_amount * 100)) {
            console.error(`[razorpay] webhook amount mismatch for order ${order._id}: paid ${payment.amount}`);
            return { ignored: true };
        }
        await fulfilCourseOrder(order._id, {
            razorpay_payment_id: payment?.id || order.razorpay_payment_id,
            ...(payment?.method ? { payment_method: methodSlugForRazorpay(payment.method) } : {}),
            payment_mode: 'online',
            payment_details: payment?.id ? `Razorpay payment ${payment.id}` : order.payment_details,
        });
        return { fulfilled: true };
    }
    // A failed attempt makes the order 'failed' — also when the payer closed Checkout first and
    // the order was already marked canceled: it was a gateway failure, not an abandoned cart.
    if (event.event === 'payment.failed' && ['pending', 'canceled'].includes(order.status) && !order.fulfilled_at) {
        const now = new Date();
        const set = { status: 'failed', payment_error: { ...paymentErrorFrom(payment), at: now }, updatedAt: now };
        const res = await Order.updateOne(
            { _id: order._id, status: { $in: ['pending', 'canceled'] }, fulfilled_at: null },
            { $set: set },
        );
        if (res.modifiedCount) void notifyOrderFailed({ ...order, ...set }, { email: true });
    }
    return { handled: true };
}
