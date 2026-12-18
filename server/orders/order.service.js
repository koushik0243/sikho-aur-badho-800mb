import mongoose from 'mongoose';
import Order from './order.model.js';
import { ISSUED_PAYMENT_STATUSES, NOT_ISSUED_FILTER } from '../invoices/invoice_number.js';
import {
    dateOrEpoch, lowerOrEmpty, numberOrZero, orderItemLabelStages, orgNameSort, sortedPageStages,
} from './order.list_sort.js';

const { ObjectId } = mongoose.Types;

const buildQuery = (filters = {}) => {
    const query = { deletedAt: null };
    if (filters.status) query.status = filters.status;
    if (filters.organizer_id && ObjectId.isValid(filters.organizer_id))
        query.organizer_id = new ObjectId(filters.organizer_id);
    if (filters.credit_id && ObjectId.isValid(filters.credit_id))
        query.credit_id = new ObjectId(filters.credit_id);
    // Purchase date range (ISO timestamps; either end optional, both inclusive).
    const from = filters.date_from ? new Date(filters.date_from) : null;
    const to   = filters.date_to ? new Date(filters.date_to) : null;
    if ((from && !isNaN(from)) || (to && !isNaN(to))) {
        query.purchase_date = {};
        if (from && !isNaN(from)) query.purchase_date.$gte = from;
        if (to && !isNaN(to)) query.purchase_date.$lte = to;
    }
    return query;
};

// Same refs for a query (.populate) and for aggregated rows (Order.populate).
const POPULATE_REFS = [
    { path: 'organizer_id', select: '_id org_name org_email' },
    { path: 'credit_id', select: '_id title price limit_from limit_to' },
];

const populateRefs = (q) => q.populate(POPULATE_REFS);

// Sortable columns of the super admin Orders list (sort=<key>, keys match the client's
// columns); anything else falls back to the default order.
const ORDER_SORTS = {
    org_name:        orgNameSort('organizer_id'),
    credit_title:    { stages: orderItemLabelStages(), key: { $toLower: '$_sort_item' } },
    credit_amount:   { key: numberOrZero('$credit_amount') },
    purchase_date:   { key: dateOrEpoch('$purchase_date') },
    payment_gateway: { key: lowerOrEmpty('$payment_gateway') },
};
// Default: most recent purchase first.
const ORDER_DEFAULT_SORT = { sort: { purchase_date: -1 } };

export const createOrder = async (data, createdBy = null) => {
    try {
        return await new Order({
            organizer_id:    data.organizer_id,
            credit_id:       data.credit_id,
            credit_amount:   Number(data.credit_amount ?? 0),
            purchase_date:   data.purchase_date || new Date(),
            payment_gateway: data.payment_gateway || 'manual',
            status:          data.status || 'active',
            created_by:      createdBy,
        }).save();
    } catch (error) {
        throw error;
    }
};

export const editOrder = async (id) => {
    try {
        return await populateRefs(Order.findOne({ _id: id, deletedAt: null })).lean();
    } catch (error) {
        throw error;
    }
};

export const updateOrder = async (id, data) => {
    try {
        const fields = ['organizer_id', 'credit_id', 'credit_amount', 'purchase_date', 'payment_gateway', 'status'];
        const updateFields = {};
        for (const f of fields) {
            if (data[f] !== undefined) updateFields[f] = data[f];
        }
        if (!Object.keys(updateFields).length)
            return await populateRefs(Order.findOne({ _id: id, deletedAt: null })).lean();

        const blocker = await statusChangeBlocker(id, updateFields.status);
        if (blocker) throw Object.assign(new Error(blocker), { statusCode: 409 });

        updateFields.updatedAt = new Date();
        return await Order.findOneAndUpdate(
            { _id: id, deletedAt: null },
            { $set: updateFields },
            { returnDocument: 'after', runValidators: true }
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const listOrder = async (filters = {}) => {
    try {
        return await populateRefs(Order.find(buildQuery(filters)).sort({ createdAt: -1 })).lean();
    } catch (error) {
        throw error;
    }
};

/**
 * One page of orders, sorted on the server by a whitelisted column (ORDER_SORTS, ascending
 * unless dir is 'desc'); rows come back populated like listOrder's.
 */
/** Mongo filter for live invoices that have been issued (numbered or paid). */
const issuedInvoiceFilter = (orderFilter) => ({
    ...orderFilter,
    deletedAt: null,
    $or: [{ invoice_no: { $type: 'string' } }, { payment_status: { $in: ISSUED_PAYMENT_STATUSES } }],
});

/**
 * Adds invoice_generated to each order: true when a live invoice for it has been issued (paid,
 * numbered). An unpaid draft invoice doesn't count. Such an order can't be deleted.
 * Also invoice_credit_note: the credit note number when that invoice was canceled by one.
 * Looked up from the invoices themselves, since older orders don't record their invoice.
 */
const markInvoiced = async (orders) => {
    if (!orders.length) return orders;
    const ids = orders.map(o => o._id);
    const issued = await mongoose.connection.db.collection('invoices')
        .find(issuedInvoiceFilter({ order_id: { $in: ids } }), { projection: { order_id: 1, credit_note_no: 1 } })
        .toArray();
    const byOrder = new Map(issued.map(inv => [String(inv.order_id), inv]));
    return orders.map(o => {
        const inv = byOrder.get(String(o._id));
        return { ...o, invoice_generated: Boolean(inv), invoice_credit_note: inv?.credit_note_no || null };
    });
};

/**
 * Why an order's status can't be changed here, or null: an order whose invoice has been issued
 * keeps its status — a paid sale is reversed only by canceling its invoice with a credit note
 * (invoice.service.js cancelInvoiceWithCreditNote), which also cancels the order.
 */
async function statusChangeBlocker(id, nextStatus) {
    if (nextStatus === undefined) return null;
    const order = await Order.findOne({ _id: id, deletedAt: null }).select('order_no status invoice_no').lean();
    if (!order || order.status === nextStatus) return null;
    const issued = await mongoose.connection.db.collection('invoices')
        .findOne(issuedInvoiceFilter({ order_id: order._id }), { projection: { invoice_no: 1 } });
    if (!issued && !order.invoice_no) return null;
    const invoiceNo = issued?.invoice_no || order.invoice_no;
    return `Order ${order.order_no || ''} has an issued invoice${invoiceNo ? ` (${invoiceNo})` : ''}, so its status can't be changed here. To cancel it, cancel the invoice with a credit note (Payments → Invoices → View).`
        .replace(/\s+/g, ' ');
}

export const listOrderPagination = async (page, limit, filters = {}, { sort, dir } = {}) => {
    try {
        const spec = Object.hasOwn(ORDER_SORTS, sort) ? ORDER_SORTS[sort] : ORDER_DEFAULT_SORT;
        const rows = await Order.aggregate([
            { $match: buildQuery(filters) },
            ...sortedPageStages(spec, dir, page, limit),
        ]);
        const populated = await Order.populate(rows, POPULATE_REFS.map(ref => ({ ...ref, options: { lean: true } })));
        return await markInvoiced(populated);
    } catch (error) {
        throw error;
    }
};

export const getOrderCount = async (filters = {}) => {
    try {
        return await Order.countDocuments(buildQuery(filters));
    } catch (error) {
        throw error;
    }
};

// Statuses the Orders list summary counts one by one (anything else only adds to the total).
export const SUMMARY_STATUSES = ['success', 'pending', 'failed', 'canceled', 'refunded'];

/**
 * Order count and amount (sum of credit_amount) per status for the list's filters, ignoring
 * the status filter: { total: { count, amount }, success: {…}, pending: {…}, … }.
 */
export const getOrderStatusSummary = async (filters = {}) => {
    const groups = await Order.aggregate([
        { $match: buildQuery({ ...filters, status: undefined }) },
        { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: { $ifNull: ['$credit_amount', 0] } } } },
    ]);
    const round2 = (n) => Math.round(n * 100) / 100;   // sums of rupee floats drift
    const byStatus = Object.fromEntries(groups.map(g => [g._id, g]));
    const summary = {
        total: {
            count: groups.reduce((n, g) => n + g.count, 0),
            amount: round2(groups.reduce((n, g) => n + g.amount, 0)),
        },
    };
    for (const st of SUMMARY_STATUSES) {
        summary[st] = { count: byStatus[st]?.count ?? 0, amount: round2(byStatus[st]?.amount ?? 0) };
    }
    return summary;
};

/**
 * Deletes an order — unless it has an issued invoice: GST requires an issued invoice (and so
 * its order) to stay on record, so that is refused with a 409. Returns null when there is no
 * such order.
 */
export const deleteOrder = async (id) => {
    try {
        const order = await Order.findOne({ _id: id, deletedAt: null }).select('order_no invoice_no').lean();
        if (!order) return null;
        const issued = await mongoose.connection.db.collection('invoices')
            .findOne(issuedInvoiceFilter({ order_id: order._id }), { projection: { invoice_no: 1 } });
        const invoiceNo = order.invoice_no || issued?.invoice_no;
        if (issued || invoiceNo) throw orderHasIssuedInvoice(order, invoiceNo);
        // Only while it still has no invoice number, so an order paid a moment ago is never deleted.
        const deleted = await Order.findOneAndUpdate(
            { _id: id, deletedAt: null, invoice_no: null },
            { $set: { deletedAt: new Date(), status: 'inactive' } },
            { returnDocument: 'before' }
        ).lean();
        if (!deleted) {
            const latest = await Order.findById(id).select('order_no invoice_no deletedAt').lean();
            if (!latest || latest.deletedAt) return null;
            throw orderHasIssuedInvoice(latest, latest.invoice_no);
        }
        // Its unpaid (never issued) invoices go with it, so no invoice is left without an order.
        await mongoose.connection.db.collection('invoices').updateMany(
            { order_id: deleted._id, deletedAt: null, ...NOT_ISSUED_FILTER },
            { $set: { deletedAt: new Date(), status: 'inactive', updatedAt: new Date() } },
        );
        return deleted;
    } catch (error) {
        throw error;
    }
};

const orderHasIssuedInvoice = (order, invoiceNo) => Object.assign(new Error(
    `Order ${order.order_no || ''} has an issued invoice${invoiceNo ? ` (${invoiceNo})` : ''}, so it can't be deleted. GST rules require every issued invoice to stay on record.`
        .replace(/\s+/g, ' '),
), { statusCode: 409 });
