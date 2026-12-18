import mongoose from 'mongoose';
import { REPORT_TIMEZONE, dayKey } from './report.service.js';
import { dateRange, inRange } from './report_stats.js';

const { ObjectId } = mongoose.Types;
const oid = (v) => String(v || '');
const num = (v) => Number(v?.toString?.() ?? v) || 0; // Decimal128-safe
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** What an order bought, as one line: the course, "N courses", or (older orders) the credit package. */
function itemOf(order, packTitle) {
  if (order.order_type !== 'course') return { item: packTitle(order) || 'Deleted package', detail: '', learners: 0 };
  const items = Array.isArray(order.items) ? order.items : [];
  const learners = items.reduce((n, i) => n + (Number(i.learners) || 0), 0);
  const item = items.length === 1 ? (items[0].title || '1 course') : `${items.length} courses`;
  return { item, detail: `${items.length} course${items.length === 1 ? '' : 's'} · ${learners} learner${learners === 1 ? '' : 's'}`, learners };
}

/**
 * My organization's orders and invoices: what was bought and the price of each order.
 * @param {{ orgId: string, from?: string, to?: string }} filters the period applies to the lists
 */
export async function getOrgPurchasesReport({ orgId, from, to }) {
  const db = mongoose.connection.db;
  const org = new ObjectId(orgId);
  const range = dateRange(from, to);

  const [orgDoc, orders, invoices, credits] = await Promise.all([
    db.collection('organizations').findOne({ _id: org }, { projection: { org_name: 1 } }),
    db.collection('orders').find({ organizer_id: org, deletedAt: null }).sort({ purchase_date: -1 }).toArray(),
    db.collection('invoices').find({ org_id: org, deletedAt: null }).sort({ createdAt: -1 }).toArray(),
    db.collection('credits').find({}).project({ title: 1 }).toArray(), // names of older credit-package orders
  ]);
  const pack = new Map(credits.map(c => [oid(c._id), c]));
  const packTitle = (o) => pack.get(oid(o.credit_id))?.title;
  const when = (d) => inRange(new Date(d), range);

  const invoiceOfOrder = new Map(invoices.map(i => [oid(i.order_id), i]));
  const orderById = new Map(orders.map(o => [oid(o._id), o]));

  const invoiceRows = invoices.filter(i => when(i.payment_date || i.createdAt)).map(i => {
    const o = orderById.get(oid(i.order_id));
    return {
      id: oid(i._id), invoiceNo: i.invoice_no || '—', date: i.payment_date || i.createdAt,
      item: o ? itemOf(o, packTitle).item : '—',
      subTotal: round2(i.sub_total), discount: round2(i.discount), tax: round2(i.tax), total: round2(i.total_amount),
      currency: i.currency || 'INR', paymentStatus: i.payment_status || 'pending', paymentMethod: i.payment_method || null,
      transactionId: i.transaction_id || null,
    };
  });

  const orderRows = orders.filter(o => when(o.purchase_date || o.createdAt)).map(o => ({
    id: oid(o._id), orderNo: o.order_no || null, date: o.purchase_date || o.createdAt,
    ...itemOf(o, packTitle),
    amount: round2(o.credit_amount), // the order's total price (course lines − discount + GST)
    status: o.status || 'pending', gateway: o.payment_gateway || null,
    invoiceNo: invoiceOfOrder.get(oid(o._id))?.invoice_no || null,
  }));
  const paid = orderRows.filter(o => o.status === 'success');

  const months = new Map();
  orderRows.forEach(o => {
    const k = dayKey(new Date(o.date)).slice(0, 7);
    const m = months.get(k) || { month: k, orders: 0, spent: 0 };
    m.orders += 1;
    if (o.status === 'success') m.spent += o.amount;
    months.set(k, m);
  });

  return {
    period: { from: from || null, to: to || null, timezone: REPORT_TIMEZONE },
    organization: orgDoc?.org_name || 'My organization',
    totals: {
      amountPaid: round2(paid.reduce((s, o) => s + o.amount, 0)),
      orders: orderRows.length,
      paidOrders: paid.length,
      invoices: invoiceRows.length,
      invoiced: round2(invoiceRows.reduce((s, i) => s + i.total, 0)),
      ordersWithoutInvoice: paid.filter(o => !o.invoiceNo).length,
    },
    monthly: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)).map(m => ({ ...m, spent: round2(m.spent) })),
    orders: orderRows,
    invoices: invoiceRows,
    generatedAt: new Date(),
  };
}
