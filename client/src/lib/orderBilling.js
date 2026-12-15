// Billing details, discount and place of supply for an order a super admin places for an
// organization (Organizations → Assign Course → Payment). The server checks the same rules
// again (server/orders/order.billing.js) and prices the order itself; this is for the form.
import { gstStateCode } from './invoiceWords';
import { gstFor } from './gstLines';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** States and union territories (with their GST codes), for the State field's suggestions. */
export const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh',
  'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Puducherry',
  'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand',
  'West Bengal',
];

export const EMPTY_BILLING = Object.freeze({
  name: '', gst_no: '', email: '', phone: '', address1: '', address2: '',
  city: '', state: '', country: 'India', pincode: '', po_number: '',
});

const ownerOf = (org) => (org?.ownerId && typeof org.ownerId === 'object' ? org.ownerId : {});
/**
 * The organization's email: its owner account's email (Organizations → Add / Edit → Owner
 * Account) when `ownerId` is populated, else the organization's own org_email.
 */
export const orgContactEmail = (org) => ownerOf(org).email || org?.org_email || '';
/** The organization's phone: its owner account's WhatsApp No, else the organization's own org_phone. */
export const orgContactPhone = (org) => ownerOf(org).whatsapp_no || org?.org_phone || '';

/** The organization's saved details as billing details (the form's starting values). */
export function billingFromOrg(org = {}) {
  return {
    ...EMPTY_BILLING,
    name: org.org_name || '',
    gst_no: org.org_gst_no || '',
    email: orgContactEmail(org),
    phone: orgContactPhone(org),
    address1: org.org_address1 || '',
    address2: org.org_address2 || '',
    city: org.org_city || '',
    state: org.org_state || '',
    country: org.org_country || 'India',
    pincode: org.org_zipcode || '',
  };
}

export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const isIndia = (country) => /^\s*india\s*$/i.test(country || 'India');

/** The billing details as shipping details ("Same as billing address"): no PO number. */
export function shippingFromBilling(b) {
  const { po_number: _po, ...ship } = b;
  return ship;
}

/**
 * The problem with a GSTIN ('' when it is blank or fine): its format, and that its first two
 * digits are the GST code of `state` (when the state is known).
 */
export function gstNoError(gstNo, state) {
  const gst = String(gstNo || '').replace(/\s/g, '').toUpperCase();
  if (!gst) return '';
  if (!GSTIN_RE.test(gst)) return 'GSTIN must be 15 characters, e.g. 09ABCDE1234F1Z5.';
  const code = gstStateCode(state);
  if (code && gst.slice(0, 2) !== code) return `This GSTIN is for state code ${gst.slice(0, 2)}; ${state} is ${code}.`;
  return '';
}

/**
 * Field → message for each problem (empty when the details can be sent). The same rules
 * check a shipping address (nameLabel 'Name').
 */
export function billingErrors(b, { nameLabel = 'Billing name' } = {}) {
  const e = {};
  const need = { name: nameLabel, email: 'Email', phone: 'Phone number', address1: 'Address', city: 'City', state: 'State', pincode: 'Pincode' };
  for (const [key, label] of Object.entries(need)) if (!String(b[key] || '').trim()) e[key] = `${label} is required.`;
  if (!e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim())) e.email = 'Enter a valid email address.';
  if (!e.phone && !/^\+?\d{7,15}$/.test(b.phone.replace(/[\s\-()]/g, ''))) e.phone = 'Enter a valid phone number.';
  if (!e.pincode) {
    const pin = b.pincode.replace(/\s/g, '');
    if (isIndia(b.country) ? !/^[1-9]\d{5}$/.test(pin) : !/^[A-Za-z0-9-]{3,10}$/.test(pin)) {
      e.pincode = isIndia(b.country) ? 'Enter a 6-digit pincode.' : 'Enter a valid postal code.';
    }
  }
  const gstError = gstNoError(b.gst_no, b.state);
  if (gstError) e.gst_no = gstError;
  return e;
}

/** The discount in Rs. on the course amount: { amount, error }. */
export function discountOn(courseAmount, { type, value }) {
  if (type === 'none' || !type) return { amount: 0, error: '' };
  const v = Number(value);
  if (String(value).trim() === '' || !Number.isFinite(v) || v <= 0) return { amount: 0, error: 'Enter a discount more than 0, or choose "No discount".' };
  if (type === 'percent') {
    if (v > 100) return { amount: 0, error: 'A percentage discount can be at most 100%.' };
    return { amount: round2(courseAmount * v / 100), error: '' };
  }
  if (v > courseAmount) return { amount: 0, error: "The discount can't be more than the course amount." };
  return { amount: round2(v), error: '' };
}

export const PROMO_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{0,29}$/;

/**
 * CGST + SGST ('intra') when the billing state is the company's state, IGST ('inter') when
 * it is another state; 'intra' when either is unknown (same rule as the server's gst_place.js).
 */
export function supplyTypeFor(billingState, companyState, companyStateCode) {
  const norm = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const billCode = gstStateCode(billingState);
  const companyCode = /^\d{2}$/.test(String(companyStateCode || '')) ? String(companyStateCode) : gstStateCode(companyState);
  if (billCode && companyCode) return billCode === companyCode ? 'intra' : 'inter';
  if (norm(billingState) && norm(companyState)) return norm(billingState) === norm(companyState) ? 'intra' : 'inter';
  return 'intra';
}

/**
 * What an order will cost, as the server will price it (orders/order.course_purchase.js): the
 * courses' line totals, less the discount, plus GST by the billing state (place of supply).
 * In the shape OrderCourseItems / PurchasedCoursesBlock show (order fields).
 * @param {{ lines: { courseId: string, title: string, unitPrice: number, learners: number }[],
 *   gstRates: { cgst: number, sgst: number, igst: number, companyState?: string, companyStateCode?: string } | null,
 *   billingState: string, discount: { type: string, value: string|number }, promoCode?: string }} input
 */
export function previewOrder({ lines, gstRates, billingState, discount, promoCode = '' }) {
  const items = lines.map(l => ({
    courseId: l.courseId, title: l.title, unit_price: l.unitPrice, learners: l.learners,
    line_total: round2(l.unitPrice * l.learners),
  }));
  const courseAmount = round2(items.reduce((sum, i) => sum + i.line_total, 0));
  const off = discountOn(courseAmount, discount);
  const taxable = round2(courseAmount - off.amount);
  const supplyType = gstRates ? supplyTypeFor(billingState, gstRates.companyState, gstRates.companyStateCode) : 'intra';
  // Same sums as the server (gstLines.js gstFor ↔ setting.service.js gstOnAmount).
  const { gstAmount, lines: gstLines } = gstFor(taxable, gstRates || { cgst: 0, sgst: 0, igst: 0 }, supplyType);
  const amountOf = (key) => gstLines.find(l => l.key === key)?.amount ?? 0;
  const r = gstRates || {};
  const split = !(gstAmount > 0) ? {} : supplyType === 'inter'
    ? { gst_rate: r.igst / 100, igst_rate: r.igst / 100, igst_amount: amountOf('igst') }
    : { gst_rate: (r.cgst + r.sgst) / 100, cgst_rate: r.cgst / 100, cgst_amount: amountOf('cgst'), sgst_rate: r.sgst / 100, sgst_amount: amountOf('sgst') };
  const promo = String(promoCode || '').trim().toUpperCase();
  return {
    items,
    courseAmount,
    discountError: off.error,
    discount_amount: off.amount,
    promo_code: promo || null,
    taxable,
    supplyType,
    lines: gstAmount > 0 ? gstLines : [],
    gst_amount: gstAmount,
    ...split,
    credit_amount: round2(taxable + gstAmount),
    learners: items.reduce((n, i) => n + i.learners, 0),
  };
}
