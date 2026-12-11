// Gives order numbers to orders placed before numbering existed, and cross-references each
// with its invoice (orders/order_number.js, invoice.model.js).
//
//   node scripts/backfill-order-numbers.mjs            dry run: shows what would change
//   node scripts/backfill-order-numbers.mjs --apply    writes the changes
//   … --renumber-invoices   also gives an order's existing invoice the matching number (INV-…),
//                           keeping its old number in previous_invoice_no
//
// Orders are numbered in the order they were placed, in their own financial year
// (ORD-2526-00001, …), continuing each year's counter. An order that already has an invoice
// keeps that invoice's number (an issued invoice is not renumbered unless --renumber-invoices): the order records it
// as its invoice_no, and the invoice records the order number. Orders without an invoice
// reserve the matching INV- number for when one is made.
import 'dotenv/config';
import mongoose from 'mongoose';
import { financialYear, formatNumbers, nextOrderNumbers } from '../orders/order_number.js';

const APPLY = process.argv.includes('--apply');
const RENUMBER = process.argv.includes('--renumber-invoices');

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
    if (!simulated.has(fy.label)) simulated.set(fy.label, (await counters.findOne({ _id: `order:${fy.label}` }))?.seq || 0);
    const seq = simulated.get(fy.label) + 1;
    simulated.set(fy.label, seq);
    return { ...formatNumbers(fy.code, seq), order_seq: seq, financial_year: fy.label };
  };

  let linked = 0;
  for (const order of todo) {
    const when = order.purchase_date || order.createdAt || order._id.getTimestamp();
    const n = APPLY ? await nextOrderNumbers(when) : await preview(when);
    const invoice = await invoices.find({ order_id: order._id }).sort({ deletedAt: 1, createdAt: -1 }).limit(1).next();
    const set = { order_no: n.order_no, order_seq: n.order_seq, financial_year: n.financial_year, invoice_no: n.invoice_no };
    const renumber = invoice && RENUMBER && invoice.invoice_no !== n.invoice_no;
    if (invoice) {
      Object.assign(set, { invoice_id: invoice._id, invoice_no: renumber ? n.invoice_no : invoice.invoice_no, invoice_date: invoice.createdAt || null });
      linked += 1;
    }
    console.log(`${String(order._id)}  ${when.toISOString().slice(0, 10)}  → ${n.order_no}  invoice ${set.invoice_no}${renumber ? ` (was ${invoice.invoice_no})` : invoice ? ' (existing)' : ' (reserved)'}`);
    if (APPLY) {
      await orders.updateOne({ _id: order._id }, { $set: set });
      if (invoice) await invoices.updateMany({ order_id: order._id }, { $set: { order_no: n.order_no } });
      if (renumber) await invoices.updateOne({ _id: invoice._id }, { $set: { invoice_no: n.invoice_no, previous_invoice_no: invoice.invoice_no } });
    }
  }
  console.log(`\n${todo.length} order(s) to number, ${linked} linked to an existing invoice. ${APPLY ? 'Applied.' : 'Dry run — nothing written. Run with --apply to write.'}`);
  await mongoose.disconnect();
}

main().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exit(1); });
