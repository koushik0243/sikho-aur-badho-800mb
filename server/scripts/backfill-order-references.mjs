// Gives every order that has no common reference one (orders/order_reference.js), and copies
// it onto the order's invoices, so an order and its invoice — which have different numbers —
// are tied together by one REF- code. Order and invoice NUMBERS are never changed.
//
//   node scripts/backfill-order-references.mjs            dry run: shows what would change
//   node scripts/backfill-order-references.mjs --apply    writes the changes
import 'dotenv/config';
import mongoose from 'mongoose';
import { newReferenceNo } from '../orders/order_reference.js';

const APPLY = process.argv.includes('--apply');

async function main() {
  await mongoose.connect(process.env.MONGO_DB_URI);
  const db = mongoose.connection.db;
  const orders = db.collection('orders');
  const invoices = db.collection('invoices');
  const todo = await orders.find({ $or: [{ reference_no: null }, { reference_no: { $exists: false } }] })
    .project({ order_no: 1 }).toArray();
  let linked = 0;
  for (const order of todo) {
    const reference_no = newReferenceNo();
    const count = await invoices.countDocuments({ order_id: order._id });
    linked += count;
    console.log(`${String(order._id)}  ${order.order_no || '(no order number)'}  → ${reference_no}  (${count} invoice(s))`);
    if (APPLY) {
      await orders.updateOne({ _id: order._id }, { $set: { reference_no } });
      if (count) await invoices.updateMany({ order_id: order._id }, { $set: { reference_no } });
    }
  }
  console.log(`\n${todo.length} order(s) given a reference, ${linked} invoice(s) updated. ${APPLY ? 'Applied.' : 'Dry run — nothing written. Run with --apply to write.'}`);
  await mongoose.disconnect();
}

main().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exit(1); });
