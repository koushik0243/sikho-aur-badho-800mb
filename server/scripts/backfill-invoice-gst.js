// One-off (QA A4): adds GST (the current Setting rates) ON TOP of older sales that were
// recorded without any GST, so their totals include the tax:
//   1. invoices without tax, and their orders;
//   2. paid orders (course or credit) without GST that have no invoice of their own.
// The place of supply decides the split, as for a new order: CGST + SGST when the billing
// state (else the organization's state) is the company's state or isn't recorded, IGST when
// it is another state.
//
//   node scripts/backfill-invoice-gst.js            dry run: lists what would change
//   node scripts/backfill-invoice-gst.js --apply    makes the changes
//   node scripts/backfill-invoice-gst.js --revert   puts back the values saved by --apply
//
// Each changed invoice / order keeps its previous values in `gst_backfill.previous`, so
// --revert can restore them exactly. Records that already have GST are never touched.
import 'dotenv/config';
import mongoose from 'mongoose';
import { gstOnTopFields } from '../settings/setting.service.js';
import { gstRatesForState } from '../settings/gst_place.js';

const APPLY = process.argv.includes('--apply');
const REVERT = process.argv.includes('--revert');
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const INVOICE_KEYS = ['tax', 'total_amount', 'cgst_percent', 'cgst_amount', 'sgst_percent', 'sgst_amount', 'igst_percent', 'igst_amount'];
const ORDER_KEYS = ['credit_amount', 'gst_rate', 'gst_amount', 'cgst_rate', 'cgst_amount', 'sgst_rate', 'sgst_amount', 'igst_rate', 'igst_amount'];
const pick = (doc, keys) => Object.fromEntries(keys.map(k => [k, doc[k] ?? null]));
const noAmount = (field) => ({ $or: [{ [field]: 0 }, { [field]: null }, { [field]: { $exists: false } }] });
const orderHasGst = (order) => Number(order.gst_amount) > 0 || order.cgst_amount != null || Number(order.igst_amount) > 0;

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

/** GST rates for a sale: by its billing state, else its organization's state (cached). */
function placeOfSupply(db) {
    const orgStates = new Map();
    const ratesByState = new Map();
    return async function ratesFor(billingState, orgId) {
        let state = String(billingState || '').trim();
        if (!state && orgId) {
            const key = String(orgId);
            if (!orgStates.has(key)) {
                const org = await db.collection('organizations').findOne({ _id: orgId }, { projection: { org_state: 1 } });
                orgStates.set(key, String(org?.org_state || '').trim());
            }
            state = orgStates.get(key);
        }
        if (!ratesByState.has(state)) ratesByState.set(state, await gstRatesForState(state));
        return ratesByState.get(state);
    };
}

const splitText = (fields) => (fields.igst_amount != null
    ? `IGST ${fields.igst_amount}`
    : `CGST ${fields.cgst_amount} + SGST ${fields.sgst_amount}`);

/** Adds GST on top of an order's charged amount (which had none, so it is the taxable amount). */
async function backfillOrder(db, order, rates, now) {
    if (!order || orderHasGst(order) || order.gst_backfill) return false;
    const orderGst = gstOnTopFields(Number(order.credit_amount) || 0, rates);
    if (!(orderGst.gstAmount > 0)) return false;
    const label = order.order_no || String(order._id).slice(-8).toUpperCase();
    console.log(`  Order ${label}: ${round2(order.credit_amount).toFixed(2)} -> ${orderGst.total.toFixed(2)}  (${splitText(orderGst.order)})`);
    if (APPLY) {
        await db.collection('orders').updateOne({ _id: order._id }, {
            $set: { ...orderGst.order, credit_amount: orderGst.total, updatedAt: now, gst_backfill: { at: now, rates, previous: pick(order, ORDER_KEYS) } },
        });
    }
    return true;
}

async function backfill(db) {
    const ratesFor = placeOfSupply(db);
    const sample = await ratesFor('', null);
    console.log(`Rates: CGST ${sample.cgst}% + SGST ${sample.sgst}%, IGST ${sample.igst}% for another state  (${APPLY ? 'APPLYING' : 'dry run — add --apply to save'})`);
    const now = new Date();
    const doneOrders = new Set();
    let changedInvoices = 0;
    let changedOrders = 0;

    // 1. Invoices without any GST, and their orders.
    const invoices = await db.collection('invoices').find({
        deletedAt: null,
        $and: [{ $or: [{ tax: 0 }, { tax: null }, { tax: { $exists: false } }] }, noAmount('cgst_amount'), noAmount('igst_amount')],
    }).toArray();
    for (const inv of invoices) {
        const taxable = round2((Number(inv.sub_total) || 0) - (Number(inv.discount) || 0));
        if (taxable <= 0) continue;
        const rates = await ratesFor(inv.bill_state, inv.org_id);
        const gst = gstOnTopFields(taxable, rates);
        if (!(gst.gstAmount > 0)) continue;
        // Anything already on the invoice besides sub total − discount (rare) is kept.
        const newTotal = round2((Number(inv.total_amount) || taxable) + gst.gstAmount);
        console.log(`Invoice ${inv.invoice_no || inv._id}: ${round2(inv.total_amount).toFixed(2)} -> ${newTotal.toFixed(2)}  (${splitText(gst.invoice)})`);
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
        if (await backfillOrder(db, order, rates, now)) changedOrders += 1;
    }

    // 2. Paid orders (course or credit) without GST that have no invoice of their own.
    const orders = await db.collection('orders').find({
        status: 'success', deletedAt: null, credit_amount: { $gt: 0 },
        gst_backfill: { $exists: false },
        $and: [noAmount('gst_amount'), { $or: [{ cgst_amount: null }, { cgst_amount: { $exists: false } }] }, noAmount('igst_amount')],
    }).toArray();
    for (const order of orders) {
        if (doneOrders.has(String(order._id))) continue;
        const invoice = await db.collection('invoices').findOne({ order_id: order._id, deletedAt: null }, { projection: { _id: 1 } });
        if (invoice) continue; // its invoice already has GST: left for a person to check
        const rates = await ratesFor(order.billing?.state, order.organizer_id);
        if (await backfillOrder(db, order, rates, now)) changedOrders += 1;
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
