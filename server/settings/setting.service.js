import Setting from './setting.model.js';

// GST charged on top of the course amount (store owner cart, super admin purchases, credit
// packages), set by the super admin on the Setting page:
//   • same state as the company (intra-state): CGST + SGST
//   • another state (inter-state):             IGST, instead of CGST + SGST
// Which one an organization pays: settings/gst_place.js. Before CGST/SGST were split there
// was one GST % (gst_percent): until CGST/SGST are saved it is shared half and half
// (18% → 9% + 9%); never set at all: 9% + 9%. IGST never saved: CGST + SGST together.
const GST_KEY = 'gst_percent';     // the older single rate, read only as the fallback
const CGST_KEY = 'cgst_percent';
const SGST_KEY = 'sgst_percent';
const IGST_KEY = 'igst_percent';
export const DEFAULT_GST_PERCENT = 18;
export const MAX_GST_PERCENT = 100; // CGST + SGST together, and IGST
export const GST_INTRA = 'intra';   // CGST + SGST
export const GST_INTER = 'inter';   // IGST

const round2 = (n) => Math.round(n * 100) / 100;

/** A valid GST percent (0–100, at most 2 decimals), or null. Plain numbers only (not "1e1", true, …). */
export function parseGstPercent(raw) {
    if (typeof raw !== 'number' && typeof raw !== 'string') return null;
    const text = String(raw).trim();
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
    const n = Number(text);
    if (!Number.isFinite(n) || n < 0 || n > MAX_GST_PERCENT) return null;
    return round2(n);
}

/** The current percents, e.g. { cgst: 9, sgst: 9, igst: 18 }. */
export async function getGstRates() {
    const docs = await Setting.find({ key: { $in: [GST_KEY, CGST_KEY, SGST_KEY, IGST_KEY] } }).select('key value').lean();
    const byKey = new Map(docs.map(d => [d.key, parseGstPercent(d.value)]));
    let cgst = byKey.get(CGST_KEY);
    let sgst = byKey.get(SGST_KEY);
    if (cgst == null || sgst == null) {
        const total = byKey.get(GST_KEY) ?? DEFAULT_GST_PERCENT;
        cgst = round2(total / 2);
        sgst = round2(total - cgst);
    }
    const igst = byKey.get(IGST_KEY) ?? round2(cgst + sgst);
    return { cgst, sgst, igst };
}

/** The total intra-state GST percent (CGST + SGST), e.g. 18. */
export async function getGstPercent() {
    const { cgst, sgst } = await getGstRates();
    return round2(cgst + sgst);
}

/**
 * Saves the CGST, SGST and IGST percents. The caller validates them with parseGstPercent
 * first (and that CGST + SGST is at most MAX_GST_PERCENT).
 * @param {{ cgst: number, sgst: number, igst: number }} rates
 * @param {string|null} userId the super admin who changed them
 * @returns {Promise<{ cgst: number, sgst: number, igst: number }>} the saved rates
 */
export async function setGstRates({ cgst, sgst, igst }, userId = null) {
    const save = (key, value) => Setting.findOneAndUpdate(
        { key },
        { $set: { value, updatedBy: userId } },
        { upsert: true, runValidators: true },
    );
    await Promise.all([save(CGST_KEY, cgst), save(SGST_KEY, sgst), save(IGST_KEY, igst)]);
    return { cgst, sgst, igst };
}

/**
 * GST on `amount` (Rs.), each part rounded to paise — the cart and payment pages show the
 * same sums (client lib/gstLines.js gstSplitOn). rates.type 'inter' charges IGST; anything
 * else CGST + SGST.
 * @param {number} amount
 * @param {{ type?: 'intra'|'inter', cgst: number, sgst: number, igst?: number }} rates percents
 */
export function gstOnAmount(amount, rates) {
    if (rates?.type === GST_INTER) {
        const igstAmount = round2(amount * ((Number(rates.igst) || 0) / 100));
        return { cgstAmount: 0, sgstAmount: 0, igstAmount, gstAmount: igstAmount };
    }
    const cgstAmount = round2(amount * ((Number(rates?.cgst) || 0) / 100));
    const sgstAmount = round2(amount * ((Number(rates?.sgst) || 0) / 100));
    return { cgstAmount, sgstAmount, igstAmount: 0, gstAmount: round2(cgstAmount + sgstAmount) };
}

/**
 * GST added on top of a taxable amount (Rs.), as the fields an order and its invoice keep:
 * CGST + SGST, or IGST for an inter-state organization (rates.type 'inter'). Order rates
 * are fractions (0.09), invoice rates are percents (9).
 * @param {number} taxable amount after any discount
 * @param {{ type?: 'intra'|'inter', cgst: number, sgst: number, igst?: number }} rates percents
 * @returns {{ gstAmount: number, total: number, order: object, invoice: object }}
 */
export function gstOnTopFields(taxable, rates) {
    const base = round2(Number(taxable) || 0);
    const { cgstAmount, sgstAmount, igstAmount, gstAmount } = gstOnAmount(base, rates);
    const charged = gstAmount > 0;
    const inter = rates?.type === GST_INTER;
    const totalPercent = inter ? Number(rates.igst) || 0 : (Number(rates?.cgst) || 0) + (Number(rates?.sgst) || 0);
    let orderSplit = {};
    let invoiceSplit = {};
    if (charged && inter) {
        orderSplit = { igst_rate: rates.igst / 100, igst_amount: igstAmount };
        invoiceSplit = { igst_percent: rates.igst, igst_amount: igstAmount };
    } else if (charged) {
        orderSplit = { cgst_rate: rates.cgst / 100, cgst_amount: cgstAmount, sgst_rate: rates.sgst / 100, sgst_amount: sgstAmount };
        invoiceSplit = { cgst_percent: rates.cgst, cgst_amount: cgstAmount, sgst_percent: rates.sgst, sgst_amount: sgstAmount };
    }
    return {
        gstAmount,
        total: round2(base + gstAmount),
        order: { gst_rate: charged ? Math.round(totalPercent * 100) / 10000 : 0, gst_amount: gstAmount, ...orderSplit },
        invoice: { tax: gstAmount, ...invoiceSplit },
    };
}
