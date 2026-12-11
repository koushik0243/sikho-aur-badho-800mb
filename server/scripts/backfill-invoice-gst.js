// One-off: adds CGST and SGST (the current Setting rates) ON TOP of invoices that were
// created without any GST, and of their orders, so their totals include the tax.
//
//   node scripts/backfill-invoice-gst.js            dry run: lists what would change
//   node scripts/backfill-invoice-gst.js --apply    makes the changes
//   node scripts/backfill-invoice-gst.js --revert   puts back the values saved by --apply
//
// Each changed invoice / order keeps its previous values in `gst_backfill.previous`, so
// --revert can restore them exactly. Invoices that already have tax are never touched.
import 'dotenv/config';
import mongoose from 'mongoose';
import { getGstRates, gstOnTopFields } from '../settings/setting.service.js';

const APPLY = process.argv.includes('--apply');
const REVERT = process.argv.includes('--revert');
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const INVOICE_KEYS = ['tax', 'total_amount', 'cgst_percent', 'cgst_amount', 'sgst_percent', 'sgst_amount'];
const ORDER_KEYS = ['credit_amount', 'gst_rate', 'gst_amount', 'cgst_rate', 'cgst_amount', 'sgst_rate', 'sgst_amount'];
const pick = (doc, keys) => Object.fromEntries(keys.map(k => [k, doc[k] ?? null]));

async function revert(db) {
    let count = 0;
    for (const name of ['invoices', 'orders']) {
        const docs = await db.collection(name).find({ 'gst_backfill.previous': { $exists: true } }).toArray();
        for (const doc of docs) {
            const prev = doc.gst_backfill.previous;
            const unset = Object.fromEntries(Object.keys(prev).filter(k => prev[k] === null).map(k => [k, '']));
            const set = Object.fromEntries(Object.entries(prev).filter(([, v]) => v !== null));
            await db.collection(name).updateOne({ _id: doc._id }, {
                $set: set,
                $unset: { ...unset, gst_backfill: '' },
            });
            count += 1;
        }
    }
    console.log(`Reverted ${count} document(s).`);
}

async function backfill(db) {
    const rates = await getGstRates();
    console.log(`Rates: CGST ${rates.cgst}% + SGST ${rates.sgst}%  (${APPLY ? 'APPLYING' : 'dry run — add --apply to save'})`);
    const invoices = await db.collection('invoices').find({
        deletedAt: null,
        $and: [
            { $or: [{ tax: 0 }, { tax: null }, { tax: { $exists: false } }] },
            { $or: [{ cgst_amount: null }, { cgst_amount: { $exists: false } }] },
        ],
    }).toArray();

    const now = new Date();
    const doneOrders = new Set();
    let changedInvoices = 0;
    let changedOrders = 0;
    for (const inv of invoices) {
        const taxable = round2((Number(inv.sub_total) || 0) - (Number(inv.discount) || 0));
        if (taxable <= 0) continue;
        const gst = gstOnTopFields(taxable, rates);
        if (!(gst.gstAmount > 0)) continue;
        // Anything already on the invoice besides sub total − discount (rare) is kept.
        const newTotal = round2((Number(inv.total_amount) || taxable) + gst.gstAmount);
        console.log(`Invoice ${inv.invoice_no}: ${round2(inv.total_amount).toFixed(2)} -> ${newTotal.toFixed(2)}  (CGST ${gst.invoice.cgst_amount} + SGST ${gst.invoice.sgst_amount})`);
        if (APPLY) {
            await db.collection('invoices').updateOne({ _id: inv._id }, {
                $set: { ...gst.invoice, total_amount: newTotal, updatedAt: now, gst_backfill: { at: now, rates, previous: pick(inv, INVOICE_KEYS) } },
            });
        }
        changedInvoices += 1;

        const orderId = inv.order_id ? String(inv.order_id) : null;
        if (!orderId || doneOrders.has(orderId)) continue;
        doneOrders.add(orderId);
        const order = await db.collection('orders').findOne({ _id: inv.order_id });
        if (!order || Number(order.gst_amount) > 0 || order.cgst_amount != null) continue;
        // The order's charged amount had no GST, so it is the taxable amount.
        const orderGst = gstOnTopFields(Number(order.credit_amount) || 0, rates);
        if (!(orderGst.gstAmount > 0)) continue;
        console.log(`  Order ${String(order._id).slice(-8).toUpperCase()}: ${round2(order.credit_amount).toFixed(2)} -> ${orderGst.total.toFixed(2)}`);
        if (APPLY) {
            await db.collection('orders').updateOne({ _id: order._id }, {
                $set: { ...orderGst.order, credit_amount: orderGst.total, updatedAt: now, gst_backfill: { at: now, rates, previous: pick(order, ORDER_KEYS) } },
            });
        }
        changedOrders += 1;
    }
    console.log(`${APPLY ? 'Updated' : 'Would update'} ${changedInvoices} invoice(s) and ${changedOrders} order(s).`);
}

const uri = process.env.MONGO_DB_URI;
if (!uri) {
    console.error('MONGO_DB_URI is not set.');
    process.exit(1);
}
await mongoose.connect(uri);
try {
    if (REVERT) await revert(mongoose.connection.db);
    else await backfill(mongoose.connection.db);
} finally {
    await mongoose.disconnect();
}
