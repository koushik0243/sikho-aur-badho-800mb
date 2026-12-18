// Brings existing data in line with GST invoice numbering (invoices/invoice_number.js): only
// issued (paid) invoices have a number, and the numbers of each financial year form one
// unbroken series INV-2627-00001, INV-2627-00002, …
//
//   node scripts/fix-invoice-numbering.mjs                    dry run: shows what would change
//   node scripts/fix-invoice-numbering.mjs --apply            writes the changes
//   node scripts/fix-invoice-numbering.mjs --renumber [--apply]
//        also rebuilds each year's series: every live issued invoice gets INV-<year>-00001, …
//        in the order it was issued, and keeps its old number in previous_invoice_no.
//        Renumbering issued invoices is a business decision (copies may already be with the
//        buyer) — fine for test data, think twice on real data.
//   node scripts/fix-invoice-numbering.mjs --create-missing-invoices [--apply]
//        also creates an issued invoice for each paid order that has none (step 7).
//
// What it fixes:
//   1. Orders that carry an invoice number without an issued invoice (older code reserved one
//      for every order, paid or not): the number is removed from the order.
//   2. Invoices that are not paid but carry a number: the number is removed (kept in
//      previous_invoice_no).
//   3. Paid invoices without a number: they get the next number of their year (without
//      --renumber; with it they are part of the rebuilt series).
//   4. Orders whose invoice link / number / date doesn't match their issued invoice: re-linked.
//   5. Unpaid invoices whose order was deleted or is missing: removed (soft-deleted).
//   6. Orders deleted (before deleting was blocked) although their invoice was issued: the
//      sale is on record, so the order is restored — Dashboard, Orders and Invoices then count
//      the same sales. Its status follows the invoice (success, refunded, or canceled with a
//      credit note); what it was before is kept in `restored`.
//   7. Paid orders with no invoice at all (older code didn't always make one): listed; with
//      --create-missing-invoices (and --apply) each gets an invoice, issued now with the next
//      number, for the order's amount and GST. Run scripts/backfill-invoice-gst.js first so an
//      older order already carries its GST.
// It also reports gaps in each year's series.
// Safe to run again: a second run finds nothing to change. Run it while nobody is paying
// (numbers are briefly removed while a series is rebuilt).
import 'dotenv/config';
import mongoose from 'mongoose';
import { financialYear } from '../orders/order_number.js';
import { ISSUED_PAYMENT_STATUSES, formatInvoiceNo, invoiceSeq } from '../invoices/invoice_number.js';
import { saveInvoice } from '../invoices/invoice.service.js';

const APPLY = process.argv.includes('--apply');
const RENUMBER = process.argv.includes('--renumber');
const CREATE_MISSING = process.argv.includes('--create-missing-invoices');
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const isPaid = (inv) => ISSUED_PAYMENT_STATUSES.includes(inv.payment_status);
const issueDate = (inv) => inv.issued_at || inv.createdAt || inv._id.getTimestamp();
const byIssueDate = (a, b) => (issueDate(a) - issueDate(b)) || String(a._id).localeCompare(String(b._id));
const fyOf = (inv) => financialYear(issueDate(inv));
const id = (x) => String(x ?? '');
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '—');

/** Groups items into a Map by key(item). */
function groupBy(items, key) {
  const map = new Map();
  for (const item of items) {
    const k = key(item);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

/** Running numbers missing from 1..highest in a list of running numbers. */
function gapsIn(seqs) {
  const have = new Set(seqs);
  const max = Math.max(0, ...seqs);
  const missing = [];
  for (let n = 1; n <= max; n += 1) if (!have.has(n)) missing.push(n);
  return missing;
}

/** Series gaps per financial year, counting every invoice that holds a series number. */
function seriesGaps(invoices) {
  const byYear = groupBy(invoices.filter(i => invoiceSeq(i.invoice_no)), i => i.invoice_no.slice(4, 8));
  return [...byYear].map(([code, list]) => ({ code, count: list.length, missing: gapsIn(list.map(i => invoiceSeq(i.invoice_no))) }));
}

/**
 * The new number of each invoice that should change: { invoice, from, to } (to = null removes
 * the number). `invoices` is every invoice, deleted ones included.
 */
function planNumbers(invoices) {
  const changes = [];
  // 2. Not paid but numbered: the number goes.
  for (const inv of invoices) {
    if (inv.invoice_no && !isPaid(inv)) changes.push({ invoice: inv, from: inv.invoice_no, to: null, why: 'not paid' });
  }
  const liveIssued = invoices.filter(i => !i.deletedAt && isPaid(i)).sort(byIssueDate);

  if (RENUMBER) {
    // Rebuild each year's series from the live issued invoices, in the order they were issued.
    for (const [code, list] of groupBy(liveIssued, i => fyOf(i).code)) {
      const targets = list.map((inv, k) => ({ invoice: inv, from: inv.invoice_no || null, to: formatInvoiceNo(code, k + 1) }));
      const moves = targets.filter(t => t.from !== t.to);
      if (!moves.length) continue;
      changes.push(...moves.map(t => ({ ...t, why: t.from ? 'renumbered' : 'paid, had no number' })));
      // Deleted invoices still holding a number of this series give it up (they would clash).
      for (const inv of invoices) {
        const planned = changes.some(c => c.invoice === inv);
        if (!planned && inv.deletedAt && invoiceSeq(inv.invoice_no, code)) changes.push({ invoice: inv, from: inv.invoice_no, to: null, why: 'deleted, frees its number' });
      }
    }
    return changes;
  }

  // 3. Paid without a number: the next number of its year, in the order they were issued
  // (after the highest number still held once the removals above are done).
  const removed = new Set(changes.map(c => c.invoice));
  const next = new Map();
  const highest = (code) => {
    if (!next.has(code)) next.set(code, Math.max(0, ...invoices.filter(i => !removed.has(i)).map(i => invoiceSeq(i.invoice_no, code) || 0)));
    return next.get(code);
  };
  for (const inv of liveIssued.filter(i => !i.invoice_no)) {
    const { code } = fyOf(inv);
    const seq = highest(code) + 1;
    next.set(code, seq);
    changes.push({ invoice: inv, from: null, to: formatInvoiceNo(code, seq), why: 'paid, had no number' });
  }
  return changes;
}

/** Order fields that should change so each order matches its issued invoice (or has none). */
function planOrders(orders, invoices, numberOf) {
  const live = invoices.filter(i => !i.deletedAt);
  const issuedByOrder = new Map();
  const anyByOrder = new Map();
  for (const inv of live.sort(byIssueDate)) {
    if (isPaid(inv) && numberOf(inv)) issuedByOrder.set(id(inv.order_id), inv);
    anyByOrder.set(id(inv.order_id), anyByOrder.get(id(inv.order_id)) || inv);
  }
  const changes = [];
  for (const order of orders) {
    const issued = issuedByOrder.get(id(order._id));
    const want = issued
      ? { invoice_id: issued._id, invoice_no: numberOf(issued), invoice_date: order.invoice_date || issued.issued_at || issued.createdAt || null }
      : { invoice_id: anyByOrder.get(id(order._id))?._id ?? null, invoice_no: null, invoice_date: null };
    const set = {};
    if (id(order.invoice_id) !== id(want.invoice_id)) set.invoice_id = want.invoice_id;
    if ((order.invoice_no || null) !== want.invoice_no) set.invoice_no = want.invoice_no;
    if (!issued && order.invoice_date) set.invoice_date = null;
    if (issued && !order.invoice_date && want.invoice_date) set.invoice_date = want.invoice_date;
    if (Object.keys(set).length) changes.push({ order, set, issued });
  }
  return changes;
}

async function applyNumbers(invoices, changes) {
  // Remove first, then give: a number moving from one invoice to another never clashes.
  for (const c of changes.filter(ch => ch.from)) {
    const set = { updatedAt: new Date() };
    if (!c.invoice.previous_invoice_no) set.previous_invoice_no = c.from;
    await invoices.updateOne({ _id: c.invoice._id, invoice_no: c.from }, { $unset: { invoice_no: '' }, $set: set });
  }
  for (const c of changes.filter(ch => ch.to)) {
    const set = { invoice_no: c.to, updatedAt: new Date() };
    if (!c.invoice.issued_at) set.issued_at = issueDate(c.invoice);
    await invoices.updateOne({ _id: c.invoice._id, invoice_no: null }, { $set: set });
  }
}

function report(numberChanges, orderChanges, invoices, orders) {
  console.log(`\nInvoice numbers${RENUMBER ? ' (rebuilding each year\'s series)' : ''}:`);
  for (const c of numberChanges) {
    console.log(`  invoice ${id(c.invoice._id)}  ${day(issueDate(c.invoice))}  ${c.from || '(none)'} → ${c.to || '(none)'}   [${c.why}]`);
  }
  if (!numberChanges.length) console.log('  nothing to change');

  console.log('\nOrders:');
  for (const c of orderChanges) {
    const what = Object.entries(c.set).map(([k, v]) => `${k}: ${c.order[k] ? (k === 'invoice_date' ? day(c.order[k]) : c.order[k]) : '(none)'} → ${v ? (k === 'invoice_date' ? day(v) : v) : '(none)'}`).join(', ');
    console.log(`  order ${id(c.order._id)} ${c.order.order_no || ''} [${c.order.status}${c.order.deletedAt ? ', deleted' : ''}]  ${what}`);
  }
  if (!orderChanges.length) console.log('  nothing to change');
}

/** The status a restored order gets from its issued invoice. */
function statusFromInvoice(inv) {
  if (inv.payment_status === 'refunded') return 'refunded';
  return inv.credit_note_no ? 'canceled' : 'success';
}

/** 6. Deleted orders whose invoice was issued: [{ order, invoice, status }]. */
function planRestores(orders, invoices) {
  const issuedByOrder = new Map();
  for (const inv of invoices.filter(i => !i.deletedAt && isPaid(i)).sort(byIssueDate)) {
    if (!issuedByOrder.has(id(inv.order_id))) issuedByOrder.set(id(inv.order_id), inv);
  }
  return orders
    .filter(o => o.deletedAt && issuedByOrder.has(id(o._id)))
    .map(o => ({ order: o, invoice: issuedByOrder.get(id(o._id)), status: statusFromInvoice(issuedByOrder.get(id(o._id))) }));
}

/** 7. Live paid orders that have no live invoice at all. */
function planMissingInvoices(orders, invoices) {
  const withInvoice = new Set(invoices.filter(i => !i.deletedAt).map(i => id(i.order_id)));
  return orders.filter(o => !o.deletedAt && o.status === 'success' && Number(o.credit_amount) > 0 && !withInvoice.has(id(o._id)));
}

/** An issued invoice for a paid order, from the order's amounts and billing (else its organization's details). */
async function createInvoiceFor(db, order) {
  const org = order.organizer_id ? await db.collection('organizations').findOne({ _id: order.organizer_id }) : null;
  const bill = order.billing || {};
  const total = round2(order.credit_amount);
  const tax = round2(order.gst_amount);
  const discount = round2(order.discount_amount);
  const percent = (rate) => (rate == null ? null : Math.round(rate * 10000) / 100);
  return saveInvoice({
    org_id: order.organizer_id, order_id: order._id, currency: 'INR',
    sub_total: round2(total - tax + discount), discount, tax,
    cgst_percent: percent(order.cgst_rate), cgst_amount: order.cgst_amount ?? null,
    sgst_percent: percent(order.sgst_rate), sgst_amount: order.sgst_amount ?? null,
    igst_percent: percent(order.igst_rate), igst_amount: order.igst_amount ?? null,
    total_amount: total, payment_status: 'paid',
    payment_method: order.payment_method || order.payment_mode || order.payment_gateway || 'manual',
    payment_date: order.purchase_date || order.createdAt || null,
    bill_name: bill.name || org?.org_name || null,
    bill_email: bill.email || org?.org_email || null,
    bill_phone: bill.phone || org?.org_phone || null,
    bill_addr: bill.address1 || org?.org_address1 || org?.org_address2 || null,
    bill_city: bill.city || org?.org_city || null,
    bill_state: bill.state || org?.org_state || null,
    bill_country: bill.country || org?.org_country || null,
    bill_pincode: bill.pincode || org?.org_zipcode || null,
    bill_gst_no: bill.gst_no || null,
    status: 'active',
  });
}

async function main() {
  await mongoose.connect(process.env.MONGO_DB_URI);
  const db = mongoose.connection.db;
  const invoicesCol = db.collection('invoices');
  const ordersCol = db.collection('orders');
  const invoices = await invoicesCol.find({}).toArray();
  const orders = await ordersCol.find({}).toArray();

  const before = seriesGaps(invoices);
  const numberChanges = planNumbers(invoices);
  const newNumber = new Map(numberChanges.map(c => [id(c.invoice._id), c.to]));
  const numberOf = (inv) => (newNumber.has(id(inv._id)) ? newNumber.get(id(inv._id)) : inv.invoice_no || null);
  const orderChanges = planOrders(orders, invoices, numberOf);
  const after = seriesGaps(invoices.map(i => ({ ...i, invoice_no: numberOf(i) })));

  report(numberChanges, orderChanges, invoices, orders);
  console.log('\nSeries gaps per financial year:');
  for (const { code, count, missing } of after) {
    const was = before.find(b => b.code === code);
    console.log(`  INV-${code}: ${count} numbered, ${missing.length ? `missing ${missing.map(n => formatInvoiceNo(code, n)).join(', ')}` : 'no gaps'}${was && was.missing.length ? ` (before: ${was.missing.length} missing)` : ''}`);
  }
  if (!after.length) console.log('  no series numbers yet');
  const legacy = invoices.filter(i => !i.deletedAt && i.invoice_no && !invoiceSeq(numberOf(i)));
  if (legacy.length) console.log(`\n${legacy.length} live invoice(s) keep an older number outside the series (e.g. ${legacy[0].invoice_no}). Run with --renumber to give them series numbers.`);

  // 5. Unpaid invoices whose order was deleted (or is missing): no order to pay, so they go too
  // (deleting an order now takes its unpaid invoices with it).
  const orderById = new Map(orders.map(o => [id(o._id), o]));
  const strays = invoices.filter(i => !i.deletedAt && !isPaid(i) && !numberOf(i)
    && (!orderById.has(id(i.order_id)) || orderById.get(id(i.order_id)).deletedAt));
  if (strays.length) {
    console.log(`\nUnpaid invoices without a live order (removed):`);
    for (const i of strays) console.log(`  invoice ${id(i._id)}  ${i.bill_name || ''}  ${i.total_amount ?? ''}  → order ${id(i.order_id)} ${orderById.has(id(i.order_id)) ? '(deleted)' : '(missing)'}`);
  }

  const restores = planRestores(orders, invoices);
  if (restores.length) {
    console.log(`\nDeleted orders whose invoice was issued (restored):`);
    for (const r of restores) console.log(`  order ${id(r.order._id)} ${r.order.order_no || ''}  ${r.order.credit_amount ?? ''}  [${r.order.status}, deleted ${day(r.order.deletedAt)}] → ${r.status}   invoice ${numberOf(r.invoice) || id(r.invoice._id)}`);
  }

  const missing = planMissingInvoices(orders, invoices);
  if (missing.length) {
    console.log(`\nPaid orders without an invoice${CREATE_MISSING ? ' (an invoice is created and issued)' : ' (add --create-missing-invoices to create them)'}:`);
    for (const o of missing) console.log(`  order ${id(o._id)} ${o.order_no || ''}  ${o.order_type || 'credit'}  ${o.credit_amount}  GST ${o.gst_amount ?? 0}  placed ${day(o.purchase_date || o.createdAt)}`);
  }

  if (APPLY) {
    await applyNumbers(invoicesCol, numberChanges);
    for (const c of orderChanges) await ordersCol.updateOne({ _id: c.order._id }, { $set: { ...c.set, updatedAt: new Date() } });
    if (strays.length) {
      await invoicesCol.updateMany(
        { _id: { $in: strays.map(i => i._id) }, deletedAt: null, invoice_no: null },
        { $set: { deletedAt: new Date(), status: 'inactive', updatedAt: new Date() } },
      );
    }
    for (const r of restores) {
      const now = new Date();
      await ordersCol.updateOne({ _id: r.order._id, deletedAt: { $ne: null } }, {
        $set: { deletedAt: null, status: r.status, updatedAt: now, restored: { at: now, deletedAt: r.order.deletedAt, status: r.order.status } },
      });
    }
    if (CREATE_MISSING) {
      for (const o of missing) {
        const inv = await createInvoiceFor(db, o);
        console.log(`  created ${inv?.invoice_no || id(inv?._id)} for order ${o.order_no || id(o._id)}`);
      }
    }
  }
  const created = APPLY && CREATE_MISSING ? missing.length : 0;
  console.log(`\n${numberChanges.length} invoice number change(s), ${orderChanges.length} order change(s), ${strays.length} unpaid invoice(s) without an order, ${restores.length} deleted order(s) with an issued invoice restored, ${missing.length} paid order(s) without an invoice${CREATE_MISSING ? ` (${created} created)` : ''}. ${APPLY ? 'Applied.' : 'Dry run — nothing written. Run with --apply to write.'}`);
  await mongoose.disconnect();
}

main().catch(async (err) => { console.error(err); await mongoose.disconnect(); process.exit(1); });
