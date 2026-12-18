import mongoose from 'mongoose';
import Invoice from './invoice.model.js';
import Order from '../orders/order.model.js';
import {
    ISSUED_PAYMENT_STATUSES, NOT_ISSUED_FILTER, isInvoiceIssued, issueCreditNote, issueInvoiceNumber, issuedInvoiceDeleteError, orderInvoiceBlocker,
} from './invoice_number.js';
import { revokeOrderSeats } from '../course_seats/course_seat.service.js';
import {
    dateOrEpoch, lowerOrEmpty, numberOrZero, orderItemLabelStages, orgNameSort, sortedPageStages,
} from '../orders/order.list_sort.js';

const { ObjectId } = mongoose.Types;
const SERIES_NO_RE = /^INV-\d{4}-\d{5}$/;   // invoice_number.js formatInvoiceNo


const buildQuery = (filters = {}) => {
    const query = { deletedAt: null };
    if (filters.status)       query.status     = filters.status;
    if (filters.payment_status) query.payment_status = filters.payment_status;
    if (filters.org_id && ObjectId.isValid(filters.org_id))
        query.org_id   = new ObjectId(filters.org_id);
    if (filters.order_id && ObjectId.isValid(filters.order_id))
        query.order_id = new ObjectId(filters.order_id);
    // Series (QA A2): 'current' = numbered INV-<FY>-NNNNN, 'legacy' = kept with an older number.
    if (filters.series === 'current') query.invoice_no = { $regex: SERIES_NO_RE };
    else if (filters.series === 'legacy') query.invoice_no = { $type: 'string', $not: SERIES_NO_RE };
    // Payment date range (ISO timestamps; either end optional, both inclusive).
    const from = filters.date_from ? new Date(filters.date_from) : null;
    const to   = filters.date_to ? new Date(filters.date_to) : null;
    if ((from && !isNaN(from)) || (to && !isNaN(to))) {
        query.payment_date = {};
        if (from && !isNaN(from)) query.payment_date.$gte = from;
        if (to && !isNaN(to)) query.payment_date.$lte = to;
    }
    return query;
};

// Same refs for a query (.populate) and for aggregated rows (Invoice.populate).
const POPULATE_REFS = [
    { path: 'org_id', select: '_id org_name org_email org_phone' },
    { path: 'order_id', populate: { path: 'credit_id', select: '_id title price' } },
];

const populateRefs = (q) => q.populate(POPULATE_REFS);

// "Purchased Item" of an invoice: its order's item label (see orderItemLabelStages), or '—'
// when the invoice has no order — like the list's purchasedLabel().
const purchasedItemSort = {
    stages: [
        {
            $lookup: {
                from: Order.collection.name,
                localField: 'order_id',
                foreignField: '_id',
                pipeline: [...orderItemLabelStages(), { $project: { _id: 0, label: '$_sort_item' } }],
                as: '_sort_item',
            },
        },
        { $set: { _sort_item: { $ifNull: [{ $first: '$_sort_item.label' }, '—'] } } },
    ],
    key: { $toLower: '$_sort_item' },
};

// Sortable columns of the super admin Invoices list (sort=<key>, keys match the client's
// columns); anything else falls back to the default order.
const INVOICE_SORTS = {
    invoice_no:     { key: lowerOrEmpty('$invoice_no') },
    org_name:       orgNameSort('org_id'),
    credit_title:   purchasedItemSort,
    total_amount:   { key: numberOrZero('$total_amount') },
    payment_status: { key: lowerOrEmpty('$payment_status') },
    payment_method: { key: lowerOrEmpty('$payment_method') },
    payment_date:   { key: dateOrEpoch('$payment_date') },
    status:         { key: lowerOrEmpty('$status') },
};
// Default: most recent payment first; an unpaid invoice counts from when it was created.
const INVOICE_DEFAULT_SORT = { key: dateOrEpoch({ $ifNull: ['$payment_date', '$createdAt'] }), dir: 'desc' };

// CGST / SGST (or IGST) on a manual invoice (super admin → Add Invoice): percents 0–100 and
// amounts ≥ 0, or nothing. Anything else is refused rather than saved.
const GST_SPLIT_FIELDS = ['cgst_percent', 'cgst_amount', 'sgst_percent', 'sgst_amount', 'igst_percent', 'igst_amount'];
function gstSplitFields(data) {
    const out = {};
    for (const key of GST_SPLIT_FIELDS) {
        const raw = data?.[key];
        if (raw === undefined) continue;
        if (raw === null || String(raw).trim() === '') { out[key] = null; continue; }
        const n = Number(raw);
        const max = key.endsWith('_percent') ? 100 : Number.MAX_SAFE_INTEGER;
        if (!Number.isFinite(n) || n < 0 || n > max) {
            const err = new Error(`${key.slice(0, 4).toUpperCase()} ${key.endsWith('_percent') ? 'rate must be from 0 to 100' : 'amount must be 0 or more'}.`);
            err.statusCode = 400;
            throw err;
        }
        out[key] = Math.round(n * 100) / 100;
    }
    return out;
}

const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });

/**
 * Saves a new invoice, and if it is paid gives it the next invoice number (issueInvoiceNumber).
 * Every place that creates an invoice goes through here, so numbers are only ever given to
 * paid invoices, one at a time.
 * @param {object} fields the invoice's fields (never invoice_no)
 * @returns {Promise<object>} the invoice (lean), numbered when paid
 */
export async function saveInvoice(fields) {
    const doc = await new Invoice(fields).save();
    if (doc.payment_status !== 'paid') return doc.toObject();
    return issueInvoiceNumber(doc._id);
}

export const createInvoice = async (data) => {
    try {
        // Only a successful (paid) order gets an invoice: a pending, failed, canceled or refunded
        // order never does, so no invoice number is spent on a sale that did not happen.
        const order = mongoose.isValidObjectId(data.order_id)
            ? await Order.findById(data.order_id).select('order_no status deletedAt').lean()
            : null;
        if (!order || order.deletedAt) throw Object.assign(new Error('Choose a valid order for this invoice.'), { statusCode: 400 });
        if (order.status !== 'success') {
            throw conflict(`${order.order_no || 'This order'} is ${order.status || 'not successful'}: only orders with status Success can have an invoice.`);
        }
        return await saveInvoice({
            org_id:         data.org_id,
            order_id:       data.order_id,
            // invoice_no: given only once the invoice is paid (invoice_number.js), never from the request.
            currency:       data.currency       || 'INR',
            sub_total:      Number(data.sub_total   ?? 0),
            discount:       Number(data.discount     ?? 0),
            tax:            Number(data.tax           ?? 0),
            ...gstSplitFields(data),
            total_amount:   Number(data.total_amount ?? 0),
            payment_status: data.payment_status  || 'pending',
            payment_method: data.payment_method  || null,
            transaction_id: data.transaction_id  || null,
            payment_details: data.payment_details ? String(data.payment_details).trim().slice(0, 2000) : null,
            payment_date:   data.payment_date    || null,
            bill_name:      data.bill_name    || null,
            bill_email:     data.bill_email   || null,
            bill_phone:     data.bill_phone   || null,
            bill_addr:      data.bill_addr    || null,
            bill_city:      data.bill_city    || null,
            bill_state:     data.bill_state   || null,
            bill_country:   data.bill_country || null,
            bill_pincode:   data.bill_pincode || null,
            bill_gst_no:    data.bill_gst_no  || null,
            promo_code:     data.promo_code ? String(data.promo_code).trim().toUpperCase().slice(0, 30) : null,
            po_number:      data.po_number  ? String(data.po_number).trim().slice(0, 50) : null,
            ship_name:      data.ship_name    || null,
            ship_email:     data.ship_email   || null,
            ship_phone:     data.ship_phone   || null,
            ship_addr:      data.ship_addr    || null,
            ship_city:      data.ship_city    || null,
            ship_state:     data.ship_state   || null,
            ship_country:   data.ship_country || null,
            ship_pincode:   data.ship_pincode || null,
            ship_gst_no:    data.ship_gst_no  || null,
            status:         data.status || 'active',
        });
    } catch (error) {
        throw error;
    }
};

export const editInvoice = async (id) => {
    try {
        return await populateRefs(Invoice.findOne({ _id: id, deletedAt: null })).lean();
    } catch (error) {
        throw error;
    }
};

export const updateInvoice = async (id, data) => {
    try {
        const FIELDS = [
            // org_id / order_id are fixed: the invoice number belongs to its order.
            'currency', 'sub_total', 'discount', 'tax',
            'total_amount', 'payment_status', 'payment_method', 'transaction_id', 'payment_details',
            'payment_date', 'bill_name', 'bill_email', 'bill_phone', 'bill_addr',
            'bill_city', 'bill_state', 'bill_country', 'bill_pincode', 'bill_gst_no', 'promo_code', 'po_number',
            'ship_name', 'ship_email', 'ship_phone', 'ship_addr', 'ship_city',
            'ship_state', 'ship_country', 'ship_pincode', 'ship_gst_no', 'status',
        ];
        const updateFields = { ...gstSplitFields(data) };
        for (const f of FIELDS) {
            if (data[f] !== undefined) updateFields[f] = data[f];
        }
        if (!Object.keys(updateFields).length)
            return await populateRefs(Invoice.findOne({ _id: id, deletedAt: null })).lean();

        const current = await Invoice.findOne({ _id: id, deletedAt: null }).select('invoice_no payment_status order_id credit_note_no').lean();
        if (!current) return null;
        if (current.credit_note_no) {
            throw conflict(`Invoice ${current.invoice_no || ''} was canceled with credit note ${current.credit_note_no}, so it can't be changed.`.replace(/\s+/g, ' '));
        }
        await checkPaymentStatusChange(current, updateFields.payment_status);

        updateFields.updatedAt = new Date();
        const updated = await Invoice.findOneAndUpdate(
            { _id: id, deletedAt: null },
            { $set: updateFields },
            { returnDocument: 'after', runValidators: true }
        ).lean();
        // Marked paid just now: this is when the invoice is issued, so it gets its number.
        if (updated?.payment_status === 'paid' && !updated.invoice_no) return await issueInvoiceNumber(updated._id);
        return updated;
    } catch (error) {
        throw error;
    }
};

/**
 * An issued invoice stays issued: its payment status can't go back to pending or failed
 * (that would leave a hole in the number series). Marking an unissued invoice paid is only
 * allowed when its order was not deleted, failed, canceled or refunded.
 */
async function checkPaymentStatusChange(current, nextStatus) {
    if (nextStatus === undefined || nextStatus === current.payment_status) return;
    if (isInvoiceIssued(current) && !ISSUED_PAYMENT_STATUSES.includes(nextStatus)) {
        throw conflict(`Invoice ${current.invoice_no || ''} has been issued, so it can't be set back to ${nextStatus}.`.replace(/\s+/g, ' '));
    }
    if (nextStatus === 'paid' && !current.invoice_no) {
        const order = await Order.findById(current.order_id).select('order_no status deletedAt').lean();
        const blocker = orderInvoiceBlocker(order);
        if (blocker) throw conflict(blocker);
    }
}

export const listInvoice = async (filters = {}) => {
    try {
        return await populateRefs(Invoice.find(buildQuery(filters)).sort({ createdAt: -1 })).lean();
    } catch (error) {
        throw error;
    }
};

/**
 * One page of invoices, sorted on the server by a whitelisted column (INVOICE_SORTS,
 * ascending unless dir is 'desc'); rows come back populated like listInvoice's.
 */
export const listInvoicePagination = async (page, limit, filters = {}, { sort, dir } = {}) => {
    try {
        const spec = Object.hasOwn(INVOICE_SORTS, sort) ? INVOICE_SORTS[sort] : INVOICE_DEFAULT_SORT;
        const rows = await Invoice.aggregate([
            { $match: buildQuery(filters) },
            ...sortedPageStages(spec, dir, page, limit),
        ]);
        return await Invoice.populate(rows, POPULATE_REFS.map(ref => ({ ...ref, options: { lean: true } })));
    } catch (error) {
        throw error;
    }
};

export const getInvoiceCount = async (filters = {}) => {
    try {
        return await Invoice.countDocuments(buildQuery(filters));
    } catch (error) {
        throw error;
    }
};

const REASON_MIN = 3;
const REASON_MAX = 500;

/**
 * Cancels an issued invoice with a credit note (an issued invoice is never deleted):
 *  - the invoice gets the next credit note number (CN-2627-00001…) and stays on record as
 *    'cancelled' (payment status 'refunded' when the money was given back);
 *  - its order becomes 'canceled' (or 'refunded');
 *  - for a course order, its learners that were never assigned are taken back — learners
 *    already assigned keep their courses.
 * @param {string} id the invoice
 * @param {{ reason: string, refunded?: boolean }} input
 * @returns {Promise<{ invoice: object, revokedLearners: number }|null>} null when there is no such invoice
 */
export async function cancelInvoiceWithCreditNote(id, { reason, refunded = false } = {}) {
    const why = String(reason ?? '').replace(/\s+/g, ' ').trim();
    if (why.length < REASON_MIN || why.length > REASON_MAX) {
        throw Object.assign(new Error(`Please give the reason for the credit note (${REASON_MIN}–${REASON_MAX} characters).`), { statusCode: 400 });
    }
    const current = await Invoice.findOne({ _id: id, deletedAt: null }).select('invoice_no payment_status order_id credit_note_no').lean();
    if (!current) return null;
    if (current.credit_note_no) throw conflict(`This invoice was already canceled with credit note ${current.credit_note_no}.`);
    if (!isInvoiceIssued(current)) throw conflict("This invoice hasn't been issued (it isn't paid), so it doesn't need a credit note. Delete it instead.");

    const invoice = await issueCreditNote(current._id, { reason: why, refunded: refunded === true });
    if (!invoice) throw conflict('This invoice changed a moment ago. Please reload it and try again.');

    let revokedLearners = 0;
    const order = await Order.findOne({ _id: invoice.order_id, deletedAt: null }).lean();
    if (order) {
        await Order.updateOne({ _id: order._id }, { $set: { status: refunded === true ? 'refunded' : 'canceled', updatedAt: new Date() } });
        if (order.order_type === 'course') {
            for (const item of order.items || []) {
                revokedLearners += await revokeOrderSeats(order.organizer_id, item.courseId, order._id);
            }
        }
    }
    return { invoice, revokedLearners };
}

/**
 * Deletes an invoice that was never issued (not paid, no number). An issued invoice is refused
 * with a 409: GST requires it to stay on record. Returns null when there is no such invoice.
 */
export const deleteInvoice = async (id) => {
    try {
        const current = await Invoice.findOne({ _id: id, deletedAt: null }).select('invoice_no payment_status').lean();
        if (!current) return null;
        if (isInvoiceIssued(current)) throw issuedInvoiceDeleteError(current);
        // Only while still unissued, so an invoice paid a moment ago is never deleted.
        const deleted = await Invoice.findOneAndUpdate(
            { _id: id, deletedAt: null, ...NOT_ISSUED_FILTER },
            { $set: { deletedAt: new Date(), status: 'inactive' } },
            { returnDocument: 'before' }
        ).lean();
        if (!deleted) {
            const latest = await Invoice.findById(id).select('invoice_no deletedAt').lean();
            if (!latest || latest.deletedAt) return null;   // deleted by someone else meanwhile
            throw issuedInvoiceDeleteError(latest);
        }
        // The order no longer has an invoice, so a new one can be made for it.
        await Order.updateOne({ _id: deleted.order_id, invoice_id: deleted._id }, { $set: { invoice_id: null } });
        return deleted;
    } catch (error) {
        throw error;
    }
};
