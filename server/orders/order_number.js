import mongoose from 'mongoose';

// Order and invoice numbers. Each order takes the next number of the Indian financial year
// (1 April – 31 March, by the date in India) and its invoice gets the SAME number:
//   order   ORD-2627-00042
//   invoice INV-2627-00042   (2627 = financial year 2026-27)
// so the two always match and point at each other. Invoice numbers stay sequential, unique
// and at most 16 characters, as GST invoices require. The running number is kept in the
// `counters` collection, one counter per financial year, and taken atomically.

const CounterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
const Counter = mongoose.models.Counter || mongoose.model('Counter', CounterSchema, 'counters');

const PAD = 5;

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

/** The numbers for running number `seq` of financial year `code`. */
export function formatNumbers(code, seq) {
  const n = String(seq).padStart(PAD, '0');
  return { order_no: `ORD-${code}-${n}`, invoice_no: `INV-${code}-${n}` };
}

/** The invoice number that matches an order number (ORD-2627-00042 → INV-2627-00042). */
export const invoiceNoForOrder = (orderNo) => (orderNo ? String(orderNo).replace(/^ORD-/, 'INV-') : null);

/**
 * Takes the next number for a new order.
 * @param {Date} [date] when the order is placed (decides the financial year)
 * @returns {Promise<{ order_no: string, invoice_no: string, order_seq: number, financial_year: string }>}
 */
export async function nextOrderNumbers(date = new Date()) {
  const fy = financialYear(date);
  const counter = await Counter.findOneAndUpdate(
    { _id: `order:${fy.label}` },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  return { ...formatNumbers(fy.code, counter.seq), order_seq: counter.seq, financial_year: fy.label };
}
