// GST (super admin → Setting) is charged either as CGST + SGST (organization in the
// company's state) or as IGST (another state — server/settings/gst_place.js). Shared by the
// store owner cart, the payment page, the order / invoice pages (super admin and store
// owner) and the invoice PDF, so every screen shows the same lines:
//   CGST (9%)  Rs. 90.00        or     IGST (18%)  Rs. 180.00
//   SGST (9%)  Rs. 90.00
// Orders and invoices from before the split only have one GST amount: it is shown as
// half CGST, half SGST.

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * CGST and SGST in rupees on `amount` at the two percents, each rounded to paise — the same
 * sums the server charges (server/settings/setting.service.js gstOnAmount).
 * @returns {{ cgstAmount: number, sgstAmount: number, gstAmount: number }}
 */
export function gstSplitOn(amount, cgstPercent, sgstPercent) {
  const cgstAmount = round2(num(amount) * (num(cgstPercent) / 100));
  const sgstAmount = round2(num(amount) * (num(sgstPercent) / 100));
  return { cgstAmount, sgstAmount, gstAmount: round2(cgstAmount + sgstAmount) };
}

/**
 * GST on `amount` at the rates that apply: IGST when type is 'inter', else CGST + SGST.
 * Same sums as the server (setting.service.js gstOnAmount).
 * @param {number} amount
 * @param {{ cgst: number, sgst: number, igst?: number } | null} rates percents
 * @param {'intra' | 'inter'} [type]
 * @returns {{ gstAmount: number, lines: GstLine[] }}
 */
export function gstFor(amount, rates, type = 'intra') {
  if (type === 'inter') {
    const igstAmount = round2(num(amount) * (num(rates?.igst) / 100));
    return { gstAmount: igstAmount, lines: [{ key: 'igst', label: 'IGST', percent: num(rates?.igst), amount: igstAmount }] };
  }
  const { cgstAmount, sgstAmount, gstAmount } = gstSplitOn(amount, rates?.cgst, rates?.sgst);
  return {
    gstAmount,
    lines: [
      { key: 'cgst', label: 'CGST', percent: num(rates?.cgst), amount: cgstAmount },
      { key: 'sgst', label: 'SGST', percent: num(rates?.sgst), amount: sgstAmount },
    ],
  };
}

/** @typedef {{ key: 'cgst' | 'sgst' | 'igst', label: 'CGST' | 'SGST' | 'IGST', percent: number | null, amount: number }} GstLine */

// One older GST amount as two equal lines (the odd paisa goes to SGST).
function halves(total, totalPercent) {
  const cgst = round2(total / 2);
  const percent = totalPercent == null ? null : round2(totalPercent / 2);
  return [
    { key: 'cgst', label: 'CGST', percent, amount: cgst },
    { key: 'sgst', label: 'SGST', percent, amount: round2(total - cgst) },
  ];
}

const hasSplit = (rec) => rec?.cgst_amount != null && rec?.sgst_amount != null;

/**
 * The GST lines of an order — CGST + SGST, or one IGST line — or [] when it has no GST.
 * Order rates are fractions (cgst_rate 0.09 = 9%).
 * @returns {GstLine[]}
 */
export function orderGstLines(order) {
  const total = num(order?.gst_amount);
  if (!(total > 0)) return [];
  if (order?.igst_amount != null) {
    return [{ key: 'igst', label: 'IGST', percent: round2(num(order.igst_rate) * 100), amount: num(order.igst_amount) }];
  }
  if (hasSplit(order)) {
    return [
      { key: 'cgst', label: 'CGST', percent: round2(num(order.cgst_rate) * 100), amount: num(order.cgst_amount) },
      { key: 'sgst', label: 'SGST', percent: round2(num(order.sgst_rate) * 100), amount: num(order.sgst_amount) },
    ];
  }
  return halves(total, num(order?.gst_rate) > 0 ? num(order.gst_rate) * 100 : null);
}

/**
 * The GST lines of an invoice: one IGST line, or CGST + SGST (always two; 0.00 when it has
 * no tax). Invoice rates are percents (cgst_percent 9). An older invoice's percent is worked out from its taxable
 * amount (sub total − discount) when it can be.
 * @returns {GstLine[]}
 */
export function invoiceGstLines(invoice) {
  if (invoice?.igst_amount != null && num(invoice.igst_amount) > 0) {
    return [{ key: 'igst', label: 'IGST', percent: invoice.igst_percent == null ? null : num(invoice.igst_percent), amount: num(invoice.igst_amount) }];
  }
  if (hasSplit(invoice)) {
    return [
      { key: 'cgst', label: 'CGST', percent: invoice.cgst_percent == null ? null : num(invoice.cgst_percent), amount: num(invoice.cgst_amount) },
      { key: 'sgst', label: 'SGST', percent: invoice.sgst_percent == null ? null : num(invoice.sgst_percent), amount: num(invoice.sgst_amount) },
    ];
  }
  const tax = num(invoice?.tax);
  if (!(tax > 0)) return halves(0, 0);
  const base = num(invoice?.sub_total) - num(invoice?.discount);
  return halves(tax, base > 0 ? (tax / base) * 100 : null);
}

/** "18" / "12.5" — a percent without trailing zeros. */
export const formatGstPercent = (percent) => String(round2(num(percent)));

/** "CGST (9%)", or "CGST" when the percent isn't known. */
export const gstLineLabel = (line) => (line.percent == null ? line.label : `${line.label} (${formatGstPercent(line.percent)}%)`);
