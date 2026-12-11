// Text helpers for the tax invoice PDF (lib/generateInvoicePDF.js).

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven',
  'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

/** 0–99 in words ("Forty Two"). */
function twoDigits(n) {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`;
}

/** 0–999 in words ("Four Hundred Five"). */
function threeDigits(n) {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : '', rest ? twoDigits(rest) : ''].filter(Boolean).join(' ');
}

/** A whole number in words, Indian system (crore, lakh, thousand). 0 → "Zero". */
export function numberInWords(value) {
  let n = Math.floor(Math.abs(Number(value) || 0));
  if (n === 0) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  if (crore) parts.push(`${numberInWords(crore)} Crore`);
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  return parts.join(' ');
}

/** "INR Four Thousand Two Hundred Forty Eight and Twenty Paise Only". */
export function amountInWords(amount, currency = 'INR') {
  const paiseTotal = Math.round(Math.abs(Number(amount) || 0) * 100);
  const rupees = Math.floor(paiseTotal / 100);
  const paise = paiseTotal % 100;
  return `${currency} ${numberInWords(rupees)}${paise ? ` and ${twoDigits(paise)} Paise` : ''} Only`;
}

// GST state / union territory codes (first two digits of a GSTIN).
const GST_STATE_CODES = {
  'jammu and kashmir': '01', 'himachal pradesh': '02', punjab: '03', chandigarh: '04', uttarakhand: '05',
  haryana: '06', delhi: '07', rajasthan: '08', 'uttar pradesh': '09', bihar: '10', sikkim: '11',
  'arunachal pradesh': '12', nagaland: '13', manipur: '14', mizoram: '15', tripura: '16', meghalaya: '17',
  assam: '18', 'west bengal': '19', jharkhand: '20', odisha: '21', orissa: '21', chhattisgarh: '22',
  'madhya pradesh': '23', gujarat: '24', 'dadra and nagar haveli and daman and diu': '26', maharashtra: '27',
  karnataka: '29', goa: '30', lakshadweep: '31', kerala: '32', 'tamil nadu': '33', puducherry: '34',
  pondicherry: '34', 'andaman and nicobar islands': '35', telangana: '36', 'andhra pradesh': '37', ladakh: '38',
  'new delhi': '07', 'nct of delhi': '07', 'daman and diu': '26', 'dadra and nagar haveli': '26',
};

/** The GST code of a state name ("Uttar Pradesh" → "09"), or '' when unknown. */
export function gstStateCode(stateName) {
  const key = String(stateName || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  return GST_STATE_CODES[key] || '';
}

/**
 * Text the PDF's built-in fonts can print (they cover Latin-1 only): dashes, curly quotes,
 * the rupee sign and the ellipsis become plain equivalents; anything else unsupported is dropped.
 */
export function pdfSafe(value) {
  return String(value ?? '')
    .replace(/[‒-―−]/g, '-')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”‟]/g, '"')
    .replace(/₹/g, 'Rs.')
    .replace(/…/g, '...')
    .replace(/ /g, ' ')
    .replace(/[^\n -ÿ]/g, '');
}
