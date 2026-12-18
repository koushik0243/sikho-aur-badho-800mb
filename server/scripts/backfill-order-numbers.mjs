// Gives order numbers to orders placed before numbering existed, and cross-references each
// with its invoice (orders/order_number.js, invoice.model.js).
//
//   node scripts/backfill-order-numbers.mjs            dry run: shows what would change
//   node scripts/backfill-order-numbers.mjs --apply    writes the changes
//
// Orders are numbered in the order they were placed, by the day they were placed
// (ORD-20260412-0001, …), continuing each day's counter. Invoice numbers are a separate series
// given only to issued (paid) invoices (invoices/invoice_number.js), so nothing is reserved
// here: an order that already has an issued invoice records that invoice and its number; any
// other order gets no invoice number. To fix invoice numbering itself (numbers on unpaid
// orders, older numbers outside the series) use scripts/fix-invoice-numbering.mjs.
import 'dotenv/config';
import mongoose from 'mongoose';
import { financialYear, istDay, formatNumbers, nextOrderNumbers } from '../orders/order_number.js';
import { isInvoiceIssued } from '../invoices/invoice_number.js';

const APPLY = process.argv.includes('--apply');

async function main() {
  await mongoose.connect(process.env.MONGO_DB_URI);
  const db = mongoose.connection.db;
  const orders = db.collection('orders');
  const invoices = db.collection('invoices');
  const counters = db.collection('counters');

  const todo = await orders.find({ $or: [{ order_no: null }, { order_no: { $exists: false } }] })
    .sort({ purchase_date: 1, createdAt: 1, _id: 1 }).toArray();
  // Dry run: number from the counters as they stand, without taking numbers.
  const simulated = new Map();
  const preview = async (date) => {
    const fy = financialYear(date);
    const day = istDay(date);
    if (!simulated.has(day)) simulated.set(day, (await counters.findOne({ _id: `order-day:${day}` }))?.seq || 0);
    const seq = simulated.get(day) + 1;
    simulated.set(day, seq);
    return { ...formatNumbers(day, seq), order_seq: seq, financial_year: fy.label };
  };

  let linked = 0;
  for (const order of todo) {
    const when = order.purchase_date || order.createdAt || order._id.getTimestamp();
    const n = APPLY ? await nextOrderNumbers(when) : await preview(when);
    const invoice = await invoices.find({ order_id: order._id, deletedAt: null }).sort({ createdAt: -1 }).limit(1).next();
    const set = { order_no: n.order_no, order_seq: n.order_seq, financial_year: n.financial_year };
    if (invoice) {
      set.invoice_id = invoice._id;
      if (isInvoiceIssued(invoice) && invoice.invoice_no) Object.assign(set, { invoice_no: invoice.invoice_no, invoice_date: invoice.issued_at || invoice.createdAt || null });
      linked += 1;
    }
    console.log(`${String(order._id)}  ${when.toISOString().slice(0, 10)}  → ${n.order_no}  invoice ${set.invoice_no || (invoice ? '(not issued)' : '—')}`);
    if (APPLY) {
      await orders.updateOne({ _id: order._id }, { $set: set });
      if (invoice) await invoices.updateMany({ order_id: order._id }, { $set: { order_no: n.order_no } });
    }
  }
  console.log(`\n${todo.length} order(s) to number, ${linked} linked to an existing invoice. ${APPLY ? 'Applied.' : 'Dry run — nothing written. Run with --apply to write.'}`);
  await mongoose.disconnect();
}

main().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exit(1); });
