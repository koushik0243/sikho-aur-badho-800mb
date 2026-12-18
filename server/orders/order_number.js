import mongoose from 'mongoose';

// Order numbers. Each order takes the next number of the day it is placed (by the date in
// India) when it is saved:
//   order   ORD-20261218-0007   (20261218 = 18 Dec 2026, 0007 = the 7th order of that day)
// The running number is kept in the `counters` collection, one counter per day, and taken
// atomically. Every order gets one, paid or not, so the order series can skip (abandoned or
// canceled checkouts) — that is fine for orders. Orders from before this format keep their
// old number (ORD-2627-00042).
//
// Invoice numbers are NOT taken from here: they are their own gap-free series per financial
// year (INV-2627-00022), given only when an invoice is issued (paid) — see
// invoices/invoice_number.js. The order and its invoice are tied together by the common
// reference (REF-…, orders/order_reference.js), not by a shared number.

const CounterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
const Counter = mongoose.models.Counter || mongoose.model('Counter', CounterSchema, 'counters');

const PAD = 4;

/** The financial year of a date in India: { label: '2026-27', code: '2627' }. */
export function financialYear(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: 'numeric' })
    .formatToParts(new Date(date));
  const year = Number(parts.find(p => p.type === 'year').value);
  const month = Number(parts.find(p => p.type === 'month').value);
  const start = month >= 4 ? year : year - 1;
  const yy = (n) => String(n % 100).padStart(2, '0');
  return { label: `${start}-${yy(start + 1)}`, code: `${yy(start)}${yy(start + 1)}` };
}

/** The day of a date in India as YYYYMMDD ('20261218'). */
export function istDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(date)).replace(/-/g, '');
}

/** The order number for running number `seq` of day `day` ('20261218'). */
export function formatNumbers(day, seq) {
  return { order_no: `ORD-${day}-${String(seq).padStart(PAD, '0')}` };
}

/**
 * Takes the next number for a new order.
 * @param {Date} [date] when the order is placed (decides the financial year)
 * @returns {Promise<{ order_no: string, order_seq: number, financial_year: string }>}
 */
export async function nextOrderNumbers(date = new Date()) {
  const fy = financialYear(date);
  const day = istDay(date);
  const counter = await Counter.findOneAndUpdate(
    { _id: `order-day:${day}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  return { ...formatNumbers(day, counter.seq), order_seq: counter.seq, financial_year: fy.label };
}
