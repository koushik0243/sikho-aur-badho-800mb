import mongoose from 'mongoose';
import { financialYear } from '../orders/order_number.js';

// Invoice numbers (GST). An invoice number is given only when the invoice is really issued —
// when it is paid — and the numbers form one unbroken series per Indian financial year:
//   INV-2627-00001, INV-2627-00002, …   (2627 = financial year 2026-27)
// Nothing is reserved ahead, so a pending, failed, abandoned or canceled order never uses up a
// number, and there are no gaps.
//
// How a number is taken (no transactions needed): the next number is the highest number of the
// year already given + 1, and it is written onto the invoice in one conditional update that
// only matches while the invoice still has no number. The unique index on invoice_no means two
// invoices issued at the same moment can't both get it: the second gets a duplicate-key error
// and simply tries the next number. A number exists only once an invoice holds it, and issued
// invoices can't be deleted, so the series never has a hole.
//
// Order numbers (orders/order_number.js) are separate: every order gets one when it is placed,
// paid or not, so the two numbers no longer match.

const PAD = 5;                    // INV-2627-00042: 14 characters, within GST's limit of 16
const MAX_TRIES = 25;             // collisions only happen when invoices are issued at the same instant

/** Payment statuses that mean the invoice has been issued (money was received). */
export const ISSUED_PAYMENT_STATUSES = ['paid', 'refunded'];

/** The invoice number for running number `seq` of financial year `code` ('2627'). */
export const formatInvoiceNo = (code, seq) => `INV-${code}-${String(seq).padStart(PAD, '0')}`;

/** The running number of a series invoice number (INV-2627-00042 → 42), or null for anything else. */
export function invoiceSeq(invoiceNo, code) {
  const m = /^INV-(\d{4})-(\d{5})$/.exec(String(invoiceNo ?? ''));
  if (!m || (code && m[1] !== code)) return null;
  return Number(m[2]);
}

/** True once an invoice has been issued: it has a number, or it was paid (or later refunded). */
export const isInvoiceIssued = (invoice) =>
  Boolean(invoice?.invoice_no) || ISSUED_PAYMENT_STATUSES.includes(invoice?.payment_status);

/** Mongo filter for invoices that have NOT been issued (the only ones that may be deleted). */
export const NOT_ISSUED_FILTER = { invoice_no: null, payment_status: { $nin: ISSUED_PAYMENT_STATUSES } };

const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });

/** Why an issued invoice can't be deleted, in plain words. */
export const issuedInvoiceDeleteError = (invoice) => conflict(
  `Invoice ${invoice?.invoice_no || ''} has been issued, so it can't be deleted. GST rules require every issued invoice to stay on record — cancel it with a credit note instead.`
    .replace(/\s+/g, ' '),
);

const BLOCKING_ORDER_STATUSES = ['failed', 'canceled', 'refunded'];

/**
 * Why an order can't have a paid (numbered) invoice, or null when it can: a deleted, failed,
 * canceled or refunded order was never paid for, so it must not use up an invoice number.
 */
export function orderInvoiceBlocker(order) {
  if (!order) return 'The order for this invoice was not found.';
  const label = order.order_no || 'This order';
  if (order.deletedAt) return `${label} has been deleted, so it can't have a paid invoice.`;
  if (BLOCKING_ORDER_STATUSES.includes(order.status)) return `${label} is ${order.status}, so it can't have a paid invoice.`;
  return null;
}

/** True when a database error is the unique invoice_no index refusing a number already taken. */
export function isDuplicateInvoiceNo(err) {
  if (err?.code !== 11000) return false;
  const keys = Object.keys(err.keyPattern || err.keyValue || {});
  return keys.length === 0 ? /invoice_no/.test(String(err.message)) : keys.includes('invoice_no');
}

// ── Credit notes ───────────────────────────────────────────────────────────────────────
// An issued invoice is never deleted. To cancel the sale it records, the invoice is canceled
// with a credit note: its own unbroken series per financial year, CN-2627-00001, …, taken the
// same way as invoice numbers (highest + 1, written only while the invoice has none; the
// unique index on credit_note_no settles two at the same instant).

/** The credit note number for running number `seq` of financial year `code`. */
export const formatCreditNoteNo = (code, seq) => `CN-${code}-${String(seq).padStart(PAD, '0')}`;

/** The running number of a credit note number (CN-2627-00003 → 3), or null. */
export function creditNoteSeq(creditNoteNo, code) {
  const m = /^CN-(\d{4})-(\d{5})$/.exec(String(creditNoteNo ?? ''));
  if (!m || (code && m[1] !== code)) return null;
  return Number(m[2]);
}

/** True when a database error is the unique credit_note_no index refusing a number already taken. */
function isDuplicateCreditNoteNo(err) {
  if (err?.code !== 11000) return false;
  const keys = Object.keys(err.keyPattern || err.keyValue || {});
  return keys.length === 0 ? /credit_note_no/.test(String(err.message)) : keys.includes('credit_note_no');
}

async function lastCreditNoteSeq(Invoice, code) {
  const last = await Invoice.findOne({ credit_note_no: { $regex: `^CN-${code}-\\d{${PAD}}$` } })
    .sort({ credit_note_no: -1 }).select('credit_note_no').lean();
  return creditNoteSeq(last?.credit_note_no, code) || 0;
}

/**
 * Cancels an issued invoice with the next credit note number — exactly once. Returns the
 * invoice (lean) with its credit note, or null when it doesn't exist / isn't issued / already
 * has a credit note (callers check those first and explain).
 * @param {{ reason: string, refunded?: boolean, now?: Date, models?: { Invoice: any } }} input
 */
export async function issueCreditNote(invoiceId, { reason, refunded = false, now = new Date(), models = defaultModels() }) {
  const { Invoice } = models;
  const fy = financialYear(now);
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    const creditNoteNo = formatCreditNoteNo(fy.code, (await lastCreditNoteSeq(Invoice, fy.code)) + 1);
    const set = {
      credit_note_no: creditNoteNo, credit_note_date: now, credit_note_reason: reason,
      status: 'cancelled', updatedAt: now,
      ...(refunded ? { payment_status: 'refunded' } : {}),
    };
    try {
      return await Invoice.findOneAndUpdate(
        {
          _id: invoiceId, deletedAt: null, credit_note_no: { $exists: false },
          $or: [{ invoice_no: { $type: 'string' } }, { payment_status: { $in: ISSUED_PAYMENT_STATUSES } }],
        },
        { $set: set },
        { returnDocument: 'after' },
      ).lean();
    } catch (err) {
      if (isDuplicateCreditNoteNo(err)) continue;   // another credit note took this number a moment ago
      throw err;
    }
  }
  throw Object.assign(new Error('The credit note could not be given a number right now. Please try again in a moment.'), { statusCode: 503 });
}

/** The highest running number given so far in financial year `code` (0 when none). */
async function lastSeq(Invoice, code) {
  // Zero-padded, so the highest number sorts last (up to 99,999 invoices a year). Deleted
  // invoices count too: a number once given is never given again.
  const last = await Invoice.findOne({ invoice_no: { $regex: `^INV-${code}-\\d{${PAD}}$` } })
    .sort({ invoice_no: -1 }).select('invoice_no').lean();
  return invoiceSeq(last?.invoice_no, code) || 0;
}

const defaultModels = () => ({ Invoice: mongoose.model('Invoice'), Order: mongoose.model('Order') });

/**
 * Gives a paid invoice its number — exactly once. An invoice that already has a number keeps
 * it, and one that isn't paid gets none. Safe to call twice at the same time for the same
 * invoice (only one update can match "no number yet"), and for different invoices (the unique
 * index makes the later one take the next number). Also records the number on the order.
 * @param {string|import('mongoose').Types.ObjectId} invoiceId
 * @param {{ now?: Date, models?: { Invoice: any, Order: any } }} [options]
 * @returns {Promise<object|null>} the invoice (lean), or null if it doesn't exist
 */
export async function issueInvoiceNumber(invoiceId, { now = new Date(), models = defaultModels() } = {}) {
  const { Invoice, Order } = models;
  const fy = financialYear(now);
  for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
    const current = await Invoice.findOne({ _id: invoiceId }).lean();
    if (!current || current.invoice_no || current.payment_status !== 'paid' || current.deletedAt) return current || null;

    const invoiceNo = formatInvoiceNo(fy.code, (await lastSeq(Invoice, fy.code)) + 1);
    let issued;
    try {
      issued = await Invoice.findOneAndUpdate(
        { _id: invoiceId, invoice_no: null, payment_status: 'paid', deletedAt: null },
        { $set: { invoice_no: invoiceNo, issued_at: now, updatedAt: now } },
        { returnDocument: 'after' },
      ).lean();
    } catch (err) {
      if (isDuplicateInvoiceNo(err)) continue;   // another invoice took this number a moment ago
      throw err;
    }
    if (!issued) continue;                       // changed meanwhile (e.g. numbered by another call): look again
    if (issued.order_id) {
      await Order.updateOne(
        { _id: issued.order_id },
        { $set: { invoice_id: issued._id, invoice_no: issued.invoice_no, invoice_date: now } },
      );
    }
    return issued;
  }
  throw Object.assign(new Error('The invoice could not be given a number right now. Please try again in a moment.'), { statusCode: 503 });
}
