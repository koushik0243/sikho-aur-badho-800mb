// Read-only data check (QA A1, C9): reports orders, invoices and learner seats that don't
// agree, and the totals the Dashboard / Orders and Invoices pages show. Changes nothing.
//
//   node scripts/check-order-data.mjs
//
// Exits with code 1 when a problem is found (so it can run in CI or before a release).
// Most invoice / order problems are fixed by scripts/fix-invoice-numbering.mjs --apply.
//
// Orders ↔ invoices
//   - every live invoice belongs to a live order;
//   - an order's invoice number is a live issued invoice of that order;
//   - every paid (success) order has an issued invoice, for the same amount;
//   - pending: unpaid invoices and pending orders match one to one.
// Learner seats (per organization + course)
//   - purchased = Σ bought − Σ taken back (credit notes);
//   - used      = Σ assigned (bought − not yet assigned − taken back);
//   - each purchase: 0 ≤ not yet assigned ≤ bought − taken back, and a purchase tied to an
//     order bought as many learners as that order's line for the course.
import 'dotenv/config';
import mongoose from 'mongoose';
import { ISSUED_PAYMENT_STATUSES } from '../invoices/invoice_number.js';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const id = (x) => String(x ?? '');
const money = (n) => `Rs. ${round2(n).toFixed(2)}`;
const isIssued = (inv) => Boolean(inv.invoice_no) || ISSUED_PAYMENT_STATUSES.includes(inv.payment_status);
const label = (o) => o?.order_no || id(o?._id).slice(-8).toUpperCase();

const problems = [];
const problem = (area, text) => problems.push(`[${area}] ${text}`);

function checkInvoices(orders, invoices) {
  const orderById = new Map(orders.map(o => [id(o._id), o]));
  const liveOrders = orders.filter(o => !o.deletedAt);
  const liveInvoices = invoices.filter(i => !i.deletedAt);
  const issuedByOrder = new Map();
  for (const inv of liveInvoices.filter(isIssued)) issuedByOrder.set(id(inv.order_id), inv);

  for (const inv of liveInvoices) {
    const order = orderById.get(id(inv.order_id));
    if (!order) problem('A1', `invoice ${inv.invoice_no || id(inv._id)} (${money(inv.total_amount)}, ${inv.payment_status}) has no order`);
    else if (order.deletedAt) problem('A1', `invoice ${inv.invoice_no || id(inv._id)} (${money(inv.total_amount)}, ${inv.payment_status}) belongs to deleted order ${label(order)}`);
  }
  for (const o of liveOrders) {
    const issued = issuedByOrder.get(id(o._id));
    if (o.invoice_no && issued?.invoice_no !== o.invoice_no) problem('A1', `order ${label(o)} (${o.status}) shows invoice ${o.invoice_no}, which is not its issued invoice`);
    if (o.status === 'success' && o.order_type === 'course' && !issued) problem('A1', `paid order ${label(o)} (${money(o.credit_amount)}) has no issued invoice`);
    if (o.status === 'success' && issued && Math.abs(round2(issued.total_amount) - round2(o.credit_amount)) > 0.01) {
      problem('A1', `order ${label(o)} total ${money(o.credit_amount)} ≠ invoice ${issued.invoice_no} total ${money(issued.total_amount)}`);
    }
  }
  const pendingOrders = liveOrders.filter(o => o.status === 'pending');
  const pendingOrderIds = new Set(pendingOrders.map(o => id(o._id)));
  for (const inv of liveInvoices.filter(i => !isIssued(i) && i.payment_status === 'pending')) {
    if (!pendingOrderIds.has(id(inv.order_id))) {
      problem('A1', `pending invoice ${id(inv._id)} (${money(inv.total_amount)}) is for order ${label(orderById.get(id(inv.order_id))) || id(inv.order_id)}, which is not pending`);
    }
  }

  // The totals each page shows.
  const sum = (list, field) => round2(list.reduce((n, x) => n + (Number(x[field]) || 0), 0));
  const paidOrders = liveOrders.filter(o => o.status === 'success');
  const soldInvoices = liveInvoices.filter(i => isIssued(i) && !i.credit_note_no && i.payment_status === 'paid');
  const pendingInvoices = liveInvoices.filter(i => !isIssued(i) && i.payment_status === 'pending');
  console.log('Totals');
  console.log(`  Dashboard / Orders  paid:    ${paidOrders.length} order(s), ${money(sum(paidOrders, 'credit_amount'))}`);
  console.log(`  Invoices            issued:  ${soldInvoices.length} invoice(s), ${money(sum(soldInvoices, 'total_amount'))} (not cancelled by a credit note)`);
  console.log(`  Dashboard / Orders  pending: ${pendingOrders.length} order(s), ${money(sum(pendingOrders, 'credit_amount'))}`);
  console.log(`  Invoices            pending: ${pendingInvoices.length} invoice(s), ${money(sum(pendingInvoices, 'total_amount'))}`);
  if (paidOrders.length !== soldInvoices.length || Math.abs(sum(paidOrders, 'credit_amount') - sum(soldInvoices, 'total_amount')) > 0.01) {
    problem('A1', 'paid orders and issued invoices do not add up to the same totals (see above)');
  }
}

function checkSeats(seats, orders) {
  const orderById = new Map(orders.map(o => [id(o._id), o]));
  for (const seat of seats) {
    const batches = seat.batches || [];
    if (!batches.length) continue; // older record, not split into purchases yet
    const where = `org ${id(seat.orgId)} course ${id(seat.courseId)}`;
    const bought = batches.reduce((n, b) => n + (b.learners || 0), 0);
    const revoked = batches.reduce((n, b) => n + (b.revoked || 0), 0);
    const assigned = batches.reduce((n, b) => n + ((b.learners || 0) - (b.remaining || 0) - (b.revoked || 0)), 0);
    if ((seat.purchased || 0) !== bought - revoked) problem('C9', `${where}: purchased ${seat.purchased} ≠ bought ${bought} − taken back ${revoked}`);
    if ((seat.used || 0) !== assigned) {
      const older = batches.every(b => !b.orderId) && (seat.used || 0) > bought
        ? ` — more learners were given the course than were bought, before purchases were tracked: buy ${seat.used - bought} more or remove a learner`
        : '';
      problem('C9', `${where}: used ${seat.used} ≠ assigned ${assigned}${older}`);
    }
    for (const b of batches) {
      const from = b.orderId ? `order ${label(orderById.get(id(b.orderId))) || id(b.orderId)}` : 'older purchases';
      if (b.remaining < 0 || b.remaining > (b.learners || 0) - (b.revoked || 0)) {
        problem('C9', `${where}, ${from}: not yet assigned ${b.remaining} is outside 0…${(b.learners || 0) - (b.revoked || 0)}`);
      }
      if (!b.orderId) continue;
      const order = orderById.get(id(b.orderId));
      if (!order) { problem('C9', `${where}: purchase for missing order ${id(b.orderId)}`); continue; }
      const line = (order.items || []).filter(it => id(it.courseId) === id(seat.courseId)).reduce((n, it) => n + (Number(it.learners) || 0), 0);
      if (line !== (b.learners || 0)) problem('C9', `${where}, ${from}: purchase has ${b.learners} learner(s), the order line has ${line}`);
    }
  }
}

async function main() {
  await mongoose.connect(process.env.MONGO_DB_URI);
  const db = mongoose.connection.db;
  const [orders, invoices, seats] = await Promise.all([
    db.collection('orders').find({}).toArray(),
    db.collection('invoices').find({}).toArray(),
    db.collection('course_seats').find({}).toArray(),
  ]);
  checkInvoices(orders, invoices);
  checkSeats(seats, orders);
  console.log(problems.length ? `\n${problems.length} problem(s):` : '\nNo problems found.');
  for (const p of problems) console.log(`  ${p}`);
  await mongoose.disconnect();
  process.exitCode = problems.length ? 1 : 0;
}

main().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exit(2); });
