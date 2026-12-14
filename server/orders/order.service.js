import mongoose from 'mongoose';
import Order from './order.model.js';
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
/**
 * Adds invoice_generated to each order: true when a live (not deleted) invoice exists for it.
 * Looked up from the invoices themselves, since an order's invoice_id stays set after its
 * invoice is deleted (and invoice_no is reserved before any invoice exists).
 */
const markInvoiced = async (orders) => {
    if (!orders.length) return orders;
    const ids = orders.map(o => o._id);
    const invoiced = await mongoose.connection.db.collection('invoices')
        .distinct('order_id', { order_id: { $in: ids }, deletedAt: null });
    const has = new Set(invoiced.map(String));
    return orders.map(o => ({ ...o, invoice_generated: has.has(String(o._id)) }));
};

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

export const deleteOrder = async (id) => {
    try {
        return await Order.findOneAndUpdate(
            { _id: id, deletedAt: null },
            { $set: { deletedAt: new Date(), status: 'inactive' } },
            { returnDocument: 'before' }
        ).lean();
    } catch (error) {
        throw error;
    }
};
