import apiServiceHandler from '../service/apiService';
import { invoiceGstLines, formatGstPercent } from './gstLines';
import { orderCourseItems } from './orderDisplay';
import { amountInWords, gstStateCode, pdfSafe } from './invoiceWords';
import { formatDate } from './dateFormat';

// The tax invoice PDF, downloaded from the invoice page by the super admin and by store
// owners (same layout for both). The seller's details (GSTIN, PAN, bank, SAC, …) come from
// super admin → Setting → Invoice Details (GET setting/invoice-company).
//
// Layout (A4, mm): company + TAX INVOICE details · buyer + program details · services table
// with totals · amount in words · HSN/SAC tax summary · declaration, terms and bank details.

const PW = 210;
const PH = 297;
const X0 = 8;                 // page box left
const X1 = PW - 8;            // page box right
const W = X1 - X0;
const SPLIT = X0 + 104;       // left / right columns of the header and buyer blocks
const LOGO_W = 58;
const LOGO_MAX_PX = 900;      // the logo is scaled down to this width before it goes in the PDF
const SIGNATURE_MAX_PX = 600; // same for the signature
const SIGNATURE_MAX_W = 30;   // mm: the signature above "Authorised Signatory" (about the caption width)
const SIGNATURE_MAX_H = 8.5;  // mm: about two lines of the bank details
const FOOT_H = 50;            // declaration / terms | bank details + signature

const TEAL = [11, 110, 110];
const TEAL_LIGHT = [224, 241, 239];
const INK = [17, 24, 39];
const MUTED = [90, 104, 104];
const LINE = [150, 170, 170];

// Services table columns: [key, title, width, align]
const COLS = [
  ['sl', 'Sl\nNo.', 10, 'center'],
  ['desc', 'Description of Services', 82, 'left'],
  ['sac', 'HSN/SAC', 20, 'center'],
  ['qty', 'Quantity', 19, 'center'],
  ['rate', 'Rate', 23, 'right'],
  ['per', 'per', 12, 'center'],
  ['amount', 'Amount', 28, 'right'],
];
// Tax summary columns: [title, width] — CGST + SGST, or IGST for an inter-state invoice.
const TAX_COLS = [['HSN/SAC', 30], ['Taxable Value', 34], ['CGST %', 18], ['CGST Amt', 30], ['SGST %', 18], ['SGST Amt', 30], ['Total Tax Amount', 34]];
const TAX_COLS_IGST = [['HSN/SAC', 34], ['Taxable Value', 44], ['IGST %', 30], ['IGST Amt', 44], ['Total Tax Amount', 42]];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (n) => round2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dash = (v) => (v === null || v === undefined || String(v).trim() === '' ? '-' : String(v));
const plural = (n, word) => `${n} ${word}${n !== 1 ? 's' : ''}`;
const shortId = (id) => (id ? String(id).slice(-8).toUpperCase() : '');

function fmtDate(val) { return formatDate(val, ''); }

/**
 * An image with its empty margins trimmed and scaled to at most `maxPx` wide, as a data URL
 * ({ url, ratio, format }), or null when it can't be loaded.
 * opaque: true → JPEG on white (the logo); false → PNG that keeps its transparency (the signature).
 */
async function loadTrimmedImage(src, { maxPx, opaque }) {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    // Ink: any visible pixel; for an opaque image (logo on white) also not near-white.
    const isInk = (i) => data[i + 3] > 16 && (!opaque || data[i] < 235 || data[i + 1] < 235 || data[i + 2] < 235);
    let top = height, left = width, right = -1, bottom = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!isInk((y * width + x) * 4)) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (right < left || bottom < top) return null;
    const srcW = right - left + 1;
    const srcH = bottom - top + 1;
    const scale = Math.min(1, maxPx / srcW);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(srcW * scale));
    out.height = Math.max(1, Math.round(srcH * scale));
    const octx = out.getContext('2d');
    if (opaque) {
      octx.fillStyle = '#fff'; // JPEG has no transparency: the logo sits on white like the page
      octx.fillRect(0, 0, out.width, out.height);
    }
    octx.drawImage(canvas, left, top, srcW, srcH, 0, 0, out.width, out.height);
    return opaque
      ? { url: out.toDataURL('image/jpeg', 0.92), ratio: srcH / srcW, format: 'JPEG' }
      : { url: out.toDataURL('image/png'), ratio: srcH / srcW, format: 'PNG' };
  } catch {
    return null;
  }
}

const loadLogo = () => loadTrimmedImage('/logo.png', { maxPx: LOGO_MAX_PX, opaque: true });

/** The authorised signatory's signature (Setting → Invoice Details), or null when none. */
async function loadSignature() {
  try {
    const res = await apiServiceHandler('GET', 'setting/invoice-signature');
    const dataUrl = res?.data?.data_url;
    return dataUrl ? loadTrimmedImage(dataUrl, { maxPx: SIGNATURE_MAX_PX, opaque: false }) : null;
  } catch {
    return null;
  }
}

async function loadCompany() {
  try {
    const res = await apiServiceHandler('GET', 'setting/invoice-company');
    return res?.data || {};
  } catch {
    return {};
  }
}

/** Everything the PDF prints, worked out from the invoice (and its order) first. */
function invoiceFacts(invoice, company, paymentMethodLabel) {
  const order = invoice.order_id || {};
  const courseItems = orderCourseItems(order);
  const sac = company.sac_code || '';
  const paidOn = invoice.payment_date || order.purchase_date || null;

  const lines = courseItems.length
    ? courseItems.map(item => {
        const days = Number(item.expiration_days) || 0;
        const learners = Number(item.learners) || 0;
        return {
          title: item.title || 'Course',
          subs: [
            `Online course on the LMS for ${plural(learners, 'learner')}.`,
            days > 0
              ? `Validity: learners can be assigned for ${plural(days, 'day')} from purchase${item.expires_at ? ` (until ${fmtDate(item.expires_at)})` : ''}.`
              : 'Validity: no expiry.',
          ],
          qty: learners,
          rate: item.unit_price,
          amount: item.line_total,
        };
      })
    : [{
        title: order.credit_id?.title || 'Credit Package',
        subs: ['Credits for the LMS.'],
        qty: 1,
        rate: invoice.sub_total,
        amount: invoice.sub_total,
      }];

  const expiries = courseItems.map(i => (i.expires_at ? new Date(i.expires_at).getTime() : null));
  const lastExpiry = expiries.length && expiries.every(Boolean) ? Math.max(...expiries) : null;
  let accessPeriod = '';
  if (courseItems.length) {
    accessPeriod = lastExpiry ? `${fmtDate(paidOn)} to ${fmtDate(lastExpiry)}` : `From ${fmtDate(paidOn)}${expiries.some(Boolean) ? '' : ' (no expiry)'}`;
  }

  const program = courseItems.length === 1 ? courseItems[0].title
    : courseItems.length > 1 ? `${plural(courseItems.length, 'course')}`
      : (order.credit_id?.title || 'Credit Package');

  const gst = invoiceGstLines(invoice);
  const subTotal = round2(invoice.sub_total);
  const discount = round2(invoice.discount);
  const tax = round2(gst.reduce((sum, l) => sum + (Number(l.amount) || 0), 0));
  const taxable = round2(subTotal - discount);
  const total = round2(invoice.total_amount);
  const roundOff = round2(total - (taxable + tax));

  const buyerState = invoice.bill_state || '';
  const buyerCode = gstStateCode(buyerState) || (invoice.bill_gst_no ? String(invoice.bill_gst_no).slice(0, 2) : '');
  const paid = String(invoice.payment_status || '').toLowerCase() === 'paid';

  return {
    lines, sac, gst, subTotal, discount, tax, taxable, total, roundOff,
    paid, paidOn, program, accessPeriod,
    buyerState, buyerCode,
    orderNo: invoice.order_no || order.order_no || shortId(order._id || invoice.order_id),
    payment: [paymentMethodLabel(invoice.payment_method), paid ? 'Paid' : String(invoice.payment_status || 'Pending')].filter(Boolean).join(' / '),
    reference: [invoice.transaction_id, invoice.transaction_id && paidOn ? fmtDate(paidOn) : ''].filter(Boolean).join(' / '),
  };
}

/**
 * Builds and downloads the tax invoice PDF.
 * @param {object} invoice the invoice with order_id (and its items) and org_id populated
 * @param {{ paymentMethodLabel?: (value: string) => string, creditNote?: boolean }} [opts]
 *   paymentMethodLabel names the stored payment method (see lib/paymentMethods.js
 *   usePaymentMethods); creditNote prints the invoice's credit note instead (when it has one);
 *   viewIn is a browser window (opened in the click, so it isn't blocked): the PDF is shown in it
 *   instead of being downloaded
 */
export async function generateInvoicePDF(invoice, { paymentMethodLabel = v => v || '', creditNote = false, viewIn = null } = {}) {
  // creditNote: the same document as a CREDIT NOTE (its own number and date) that cancels
  // this invoice — the amounts it reverses are the invoice's.
  const asCreditNote = Boolean(creditNote && invoice.credit_note_no);
  const [{ jsPDF }, company, logo, signature] = await Promise.all([import('jspdf'), loadCompany(), loadLogo(), loadSignature()]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const f = invoiceFacts(invoice, company, paymentMethodLabel);
  const currency = invoice.currency || 'INR';

  const font = (style, size, color = INK) => { doc.setFont('helvetica', style); doc.setFontSize(size); doc.setTextColor(...color); };
  // An array prints as one line per item (jsPDF's multi-line text).
  const text = (value, x, y, opts) => doc.text(Array.isArray(value) ? value.map(pdfSafe) : pdfSafe(value), x, y, opts);
  const wrap = (value, width) => doc.splitTextToSize(pdfSafe(value), width);
  const hline = (y, a = X0, b = X1) => doc.line(a, y, b, y);
  const vline = (x, a, b) => doc.line(x, a, x, b);
  const box = (x, y, w, h) => doc.rect(x, y, w, h);
  doc.setLineWidth(0.25);
  doc.setDrawColor(...LINE);

  /** A label over a value inside a grid cell. */
  function cell(x, y, w, h, label, value) {
    box(x, y, w, h);
    font('normal', 6.5, MUTED);
    text(label, x + 2, y + 3.6);
    font('bold', 8, INK);
    const lines = wrap(dash(value), w - 4).slice(0, 2);
    text(lines, x + 2, y + 7.6);
  }

  // ── Seller + TAX INVOICE ──────────────────────────────────────────────────────
  const headTop = 8;
  const headH = 44;
  box(X0, headTop, W, headH);
  vline(SPLIT, headTop, headTop + headH);

  let y = headTop + 4;
  if (logo) {
    doc.addImage(logo.url, logo.format, X0 + 3, y, LOGO_W, LOGO_W * logo.ratio);
    y += LOGO_W * logo.ratio + 4.5;
  } else {
    y += 4;
  }
  font('bold', 10, TEAL);
  text(dash(company.company_name), X0 + 3, y);
  y += 4.2;
  font('normal', 7.5, INK);
  const sellerLines = [
    company.address,
    [company.state, company.state_code ? `State Code: ${company.state_code}` : ''].filter(Boolean).join('  |  '),
    [`GSTIN/UIN: ${dash(company.gstin)}`, `PAN: ${dash(company.pan)}`].join('  |  '),
    [company.phone ? `Ph: ${company.phone}` : '', company.email ? `E-Mail: ${company.email}` : '', company.website].filter(Boolean).join('  |  '),
  ].filter(Boolean);
  sellerLines.forEach(line => {
    wrap(line, SPLIT - X0 - 6).slice(0, 2).forEach(part => { text(part, X0 + 3, y); y += 3.5; });
  });

  const rightW = X1 - SPLIT;
  doc.setFillColor(...TEAL);
  doc.rect(SPLIT, headTop, rightW, 9, 'F');
  font('bold', 13, [255, 255, 255]);
  text(asCreditNote ? 'CREDIT NOTE' : 'TAX INVOICE', SPLIT + rightW / 2, headTop + 6.4, { align: 'center' });
  const cellW = rightW / 2;
  const cellH = (headH - 9) / 3;
  const invoiceDate = fmtDate(invoice.issued_at || invoice.createdAt);
  const place = [f.buyerState, f.buyerCode].filter(Boolean).join(', ');
  (asCreditNote ? [
    ['Credit Note No.', invoice.credit_note_no, 'Dated', fmtDate(invoice.credit_note_date)],
    ['Against Invoice No.', invoice.invoice_no, 'Invoice Dated', invoiceDate],
    ['Order / Enrolment ID', f.orderNo, 'Place of Supply', place],
  ] : [
    ['Invoice No.', invoice.invoice_no, 'Dated', invoiceDate],
    ['Order / Enrolment ID', f.orderNo, 'Mode / Terms of Payment', f.payment],
    ['Reference No. & Date', f.reference, 'Place of Supply', place],
  ]).forEach(([l1, v1, l2, v2], row) => {
    const cy = headTop + 9 + row * cellH;
    cell(SPLIT, cy, cellW, cellH, l1, v1);
    cell(SPLIT + cellW, cy, cellW, cellH, l2, v2);
  });

  // ── Buyer + program ───────────────────────────────────────────────────────────
  const buyTop = headTop + headH;
  const buyH = 36;
  box(X0, buyTop, W, buyH);
  vline(SPLIT, buyTop, buyTop + buyH);
  y = buyTop + 4;
  font('normal', 6.5, MUTED);
  text('Buyer (Bill to)', X0 + 3, y);
  y += 4.2;
  font('bold', 9, INK);
  text(wrap(dash(invoice.bill_name || invoice.org_id?.org_name), SPLIT - X0 - 6)[0], X0 + 3, y);
  y += 4;
  font('normal', 7.5, INK);
  const pin = [invoice.bill_city, invoice.bill_pincode].filter(Boolean).join(' - ');
  const buyerLines = [
    invoice.bill_addr,
    [pin, invoice.bill_country].filter(Boolean).join(', '),
    `GSTIN/UIN: ${dash(invoice.bill_gst_no)}`,
    `State Name: ${dash(f.buyerState)}, Code: ${dash(f.buyerCode)}`,
    [`Mobile: ${dash(invoice.bill_phone || invoice.org_id?.org_phone)}`, `E-Mail: ${dash(invoice.bill_email || invoice.org_id?.org_email)}`].join('  |  '),
  ].filter(Boolean);
  buyerLines.forEach(line => {
    wrap(line, SPLIT - X0 - 6).slice(0, 2).forEach(part => { if (y < buyTop + buyH - 1.5) { text(part, X0 + 3, y); y += 3.5; } });
  });
  const buyCellH = buyH / 3;
  const orgId = invoice.org_id?._id || invoice.org_id;
  [
    ['Program / Batch', f.program, 'Student / LMS User ID', shortId(orgId)],
    ['Access Period', f.accessPeriod, 'Mode of Delivery', 'Online (LMS)'],
    ["Buyer's Order No.", invoice.po_number || '', 'Due Date', f.paid ? `Paid on ${fmtDate(f.paidOn)}` : fmtDate(invoice.createdAt)],
  ].forEach(([l1, v1, l2, v2], row) => {
    const cy = buyTop + row * buyCellH;
    cell(SPLIT, cy, cellW, buyCellH, l1, v1);
    cell(SPLIT + cellW, cy, cellW, buyCellH, l2, v2);
  });

  // ── Services table (rows; continues on more pages when needed) ─────────────────
  const colX = [];
  COLS.reduce((x, c) => { colX.push(x); return x + c[2]; }, X0);
  const totalsRows = [
    ['Sub Total', num(f.subTotal)],
    [invoice.promo_code || invoice.coupon_code ? `Less: Discount (${invoice.promo_code || invoice.coupon_code})` : 'Less: Discount', f.discount > 0 ? `(-) ${num(f.discount)}` : num(0)],
    ...f.gst.map(l => [`Output ${l.label}${l.percent == null ? '' : ` @ ${formatGstPercent(l.percent)}%`}`, num(l.amount)]),
    ['Round Off', num(f.roundOff)],
  ];
  const ROW = 5.2;
  const totalsH = totalsRows.length * ROW + 3;
  const BOTTOM_H = totalsH + 8 + 12 + 19 + 8 + FOOT_H + 10; // totals, Total band, words, tax table, tax words, declaration/bank, footer
  const bottomTop = PH - 8 - BOTTOM_H;

  function tableHeader(top) {
    doc.setFillColor(...TEAL);
    doc.rect(X0, top, W, 8, 'F');
    font('bold', 7.5, [255, 255, 255]);
    COLS.forEach(([, title, w, align], i) => {
      const x = align === 'right' ? colX[i] + w - 2 : align === 'center' ? colX[i] + w / 2 : colX[i] + 2;
      const parts = title.split('\n');
      text(parts, x, top + (parts.length > 1 ? 3.3 : 5.2), { align });
    });
    return top + 8;
  }
  function columnLines(top, bottom) {
    box(X0, top, W, bottom - top);
    colX.slice(1).forEach(x => vline(x, top, bottom));
  }

  // Each row's wrapped text and height, measured first so the rows can be split over pages.
  const rows = f.lines.map(line => {
    font('normal', 6.8, MUTED);
    const subs = line.subs.flatMap(sub => wrap(sub, COLS[1][2] - 7));
    font('bold', 8, INK);
    const titles = wrap(line.title, COLS[1][2] - 4);
    return { line, subs, titles, h: titles.length * 3.6 + subs.length * 3.1 + 3 };
  });
  const PAGE_END = PH - 8 - 2;
  /**
   * Whether row i starts a new page: rows fill a page to the bottom while more rows follow;
   * the last page needs room for the totals, so it always keeps at least the final row.
   */
  function needsNewPage(i, y0) {
    const rest = rows.slice(i).reduce((sum, r) => sum + r.h, 0);
    if (y0 + rest <= bottomTop - 2) return false;             // the rest and the totals fit here
    if (i === rows.length - 1) return true;                    // the final row goes with the totals
    return y0 + rows[i].h > PAGE_END;                          // this page is full
  }

  let tableTop = buyTop + buyH;
  y = tableHeader(tableTop) + 4;
  rows.forEach(({ line, subs, titles, h }, i) => {
    if (needsNewPage(i, y)) {
      columnLines(tableTop, PH - 8);
      doc.addPage();
      doc.setLineWidth(0.25);
      doc.setDrawColor(...LINE);
      tableTop = 8;
      font('italic', 7, MUTED);
      text(`${pdfSafe(invoice.invoice_no || '')} (continued)`, X1, 6, { align: 'right' });
      y = tableHeader(tableTop) + 4;
    }
    font('normal', 8, INK);
    text(String(i + 1), colX[0] + COLS[0][2] / 2, y, { align: 'center' });
    font('bold', 8, INK);
    text(titles, colX[1] + 2, y);
    font('normal', 8, INK);
    text(dash(f.sac), colX[2] + COLS[2][2] / 2, y, { align: 'center' });
    text(String(line.qty), colX[3] + COLS[3][2] / 2, y, { align: 'center' });
    text(num(line.rate), colX[4] + COLS[4][2] - 2, y, { align: 'right' });
    text('Nos', colX[5] + COLS[5][2] / 2, y, { align: 'center' });
    font('bold', 8, INK);
    text(num(line.amount), colX[6] + COLS[6][2] - 2, y, { align: 'right' });
    font('normal', 6.8, MUTED);
    text(subs, colX[1] + 5, y + titles.length * 3.6);
    y += h;
  });

  // Column lines down to the totals; the totals use the label area and the Amount column.
  columnLines(tableTop, bottomTop);
  y = bottomTop;
  box(X0, y, W, totalsH);
  vline(colX[6], y, y + totalsH);
  y += 4;
  totalsRows.forEach(([label, value]) => {
    font('normal', 7.8, INK);
    text(label, colX[6] - 3, y, { align: 'right' });
    font('bold', 7.8, INK);
    text(value, X1 - 2, y, { align: 'right' });
    y += ROW;
  });
  y = bottomTop + totalsH;
  doc.setFillColor(...TEAL_LIGHT);
  doc.rect(X0, y, W, 8, 'FD');
  vline(colX[6], y, y + 8);
  font('bold', 9.5, INK);
  text('Total', colX[6] - 3, y + 5.4, { align: 'right' });
  text(`${currency === 'INR' ? 'Rs.' : currency} ${num(f.total)}`, X1 - 2, y + 5.4, { align: 'right' });
  y += 8;

  // ── Amount in words ───────────────────────────────────────────────────────────
  box(X0, y, W, 12);
  font('normal', 6.5, MUTED);
  text('Amount Chargeable (in words)', X0 + 3, y + 3.8);
  text('E. & O.E', X1 - 3, y + 3.8, { align: 'right' });
  font('bold', 8.5, INK);
  text(wrap(amountInWords(f.total, currency), W - 8)[0], X0 + 3, y + 8.8);
  y += 12;

  // ── HSN/SAC tax summary ───────────────────────────────────────────────────────
  const ig = f.gst.find(l => l.key === 'igst');
  const taxCols = ig ? TAX_COLS_IGST : TAX_COLS;
  const taxX = [];
  taxCols.reduce((x, c) => { taxX.push(x); return x + c[1]; }, X0);
  const cg = f.gst.find(l => l.key === 'cgst') || { percent: 0, amount: 0 };
  const sg = f.gst.find(l => l.key === 'sgst') || { percent: 0, amount: 0 };
  const pct = (p) => (p == null ? '-' : `${formatGstPercent(p)}%`);
  const taxRows = ig ? [
    { bold: false, cells: [dash(f.sac), num(f.taxable), pct(ig.percent), num(ig.amount), num(f.tax)] },
    { bold: true, cells: ['Total', num(f.taxable), '', num(ig.amount), num(f.tax)] },
  ] : [
    { bold: false, cells: [dash(f.sac), num(f.taxable), pct(cg.percent), num(cg.amount), pct(sg.percent), num(sg.amount), num(f.tax)] },
    { bold: true, cells: ['Total', num(f.taxable), '', num(cg.amount), '', num(sg.amount), num(f.tax)] },
  ];
  doc.setFillColor(...TEAL);
  doc.rect(X0, y, W, 7, 'F');
  font('bold', 7, [255, 255, 255]);
  taxCols.forEach(([title, w], i) => text(title, taxX[i] + w / 2, y + 4.6, { align: 'center' }));
  const taxTop = y;
  y += 7;
  taxRows.forEach(row => {
    font(row.bold ? 'bold' : 'normal', 7.5, INK);
    row.cells.forEach((value, i) => {
      const w = taxCols[i][1];
      if (i === 0) text(value, taxX[i] + 2, y + 4.2);
      else text(value, taxX[i] + w - 2, y + 4.2, { align: 'right' });
    });
    hline(y + 6);
    y += 6;
  });
  box(X0, taxTop, W, y - taxTop);
  taxX.slice(1).forEach(x => vline(x, taxTop + 7, y));

  box(X0, y, W, 8);
  font('normal', 7, MUTED);
  text('Tax Amount (in words):', X0 + 3, y + 5.2);
  font('bold', 8, INK);
  text(wrap(amountInWords(f.tax, currency), W - 40)[0], X0 + 33, y + 5.2);
  y += 8;

  // ── Declaration + terms | bank details ────────────────────────────────────────
  const footTop = y;
  const footH = FOOT_H;
  const half = X0 + W / 2;
  box(X0, footTop, W, footH);
  vline(half, footTop, footTop + footH);
  y = footTop + 4;
  font('bold', 8, INK);
  text('Declaration', X0 + 3, y);
  y += 3.6;
  font('normal', 6.8, INK);
  wrap(dash(company.declaration), W / 2 - 6).slice(0, 4).forEach(part => { text(part, X0 + 3, y); y += 3; });
  y += 1.5;
  font('bold', 7.5, TEAL);
  text('Terms & Conditions', X0 + 3, y);
  y += 3.4;
  font('normal', 6.6, INK);
  String(company.terms || '').split('\n').map(t => t.trim()).filter(Boolean).forEach((term, i) => {
    wrap(`${i + 1}. ${term}`, W / 2 - 8).forEach((part, j) => {
      if (y > footTop + footH - 2) return;
      text(part, X0 + (j ? 6 : 3), y);
      y += 2.9;
    });
  });

  y = footTop + 4;
  font('bold', 8, INK);
  text("Company's Bank Details", half + 3, y);
  y += 4.2;
  [
    ["A/c Holder's Name", company.bank_account_name],
    ['Bank Name', company.bank_name],
    ['A/c No.', company.bank_account_no],
    ['Branch & IFS Code', [company.bank_branch, company.bank_ifsc].filter(Boolean).join(' & ')],
    ['UPI ID', company.upi_id],
  ].forEach(([label, value]) => {
    font('normal', 7.2, INK);
    text(`${label}`, half + 3, y);
    text(':', half + 28, y);
    font('bold', 7.2, INK);
    text(wrap(dash(value), W / 2 - 34)[0], half + 30, y);
    y += 3.7;
  });
  // "for COMPANY", then the signature (if one is set) sitting just above the caption and
  // centred on it, at about the height of two text lines, like a signed letter.
  const forY = footTop + 32;
  font('bold', 8, INK);
  text(`for ${pdfSafe(company.company_name || '')}`, X1 - 3, forY, { align: 'right' });
  const captionY = footTop + footH - 2.5;
  font('normal', 7, MUTED);
  const captionW = doc.getTextWidth('Authorised Signatory');
  if (signature) {
    let sw = SIGNATURE_MAX_W;
    let sh = sw * signature.ratio;
    if (sh > SIGNATURE_MAX_H) { sh = SIGNATURE_MAX_H; sw = sh / signature.ratio; }
    const bottom = captionY - 3;                                  // just above the caption
    const top = Math.max(forY + 2, bottom - sh);                  // never into "for COMPANY"
    sh = bottom - top;
    sw = Math.min(sw, sh / signature.ratio);
    const centre = X1 - 3 - captionW / 2;
    const x = Math.min(centre - sw / 2, X1 - 3 - sw);              // centred, inside the box
    // 'FAST' compresses the PNG (keeps the PDF small; the signature keeps its transparency).
    doc.addImage(signature.url, signature.format, x, top, sw, sh, 'signature', 'FAST');
  }
  text('Authorised Signatory', X1 - 3, captionY, { align: 'right' });

  // ── Footer ────────────────────────────────────────────────────────────────────
  y = footTop + footH + 4.5;
  if (String(company.jurisdiction || '').trim()) {
    font('bold', 7.5, TEAL);
    text(`SUBJECT TO ${pdfSafe(company.jurisdiction).toUpperCase()} JURISDICTION`, PW / 2, y, { align: 'center' });
  }
  font('normal', 6.8, MUTED);
  text(`This is a Computer Generated ${asCreditNote ? 'Credit Note' : 'Invoice'}`, PW / 2, y + 3.6, { align: 'center' });
  if (invoice.credit_note_no) {
    // Said on both documents: what cancels what, and why.
    font('bold', 7.5, [185, 28, 28]);
    const line = asCreditNote
      ? `Cancels invoice ${invoice.invoice_no || ''} in full.${invoice.credit_note_reason ? ` Reason: ${invoice.credit_note_reason}` : ''}`
      : `CANCELLED by credit note ${invoice.credit_note_no} dated ${fmtDate(invoice.credit_note_date)}.`;
    text(wrap(line, W - 10).slice(0, 2), PW / 2, y + 8, { align: 'center' });
  }

  const fileNo = asCreditNote ? invoice.credit_note_no : (invoice.invoice_no || 'invoice');
  if (viewIn) {
    viewIn.location.href = doc.output('bloburl');
    return;
  }
  doc.save(`${pdfSafe(fileNo).replace(/[^\w.-]+/g, '_')}.pdf`);
}
