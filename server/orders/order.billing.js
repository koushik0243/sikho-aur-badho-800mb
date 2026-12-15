import { gstStateCode } from '../settings/gst_place.js';

// Billing details and discount a super admin enters for a course order they place for an
// organization (Organizations → Assign Course → Payment; order.course_purchase.js), and the
// billing + shipping details a store owner enters at their cart before paying
// (order.razorpay_checkout.js). The details go on the order and its invoice (and, if asked,
// onto the organization); the discount comes off the course amount before GST.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// GSTIN: 2-digit state code, PAN (5 letters, 4 digits, 1 letter), entity no., 'Z', check char.
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PROMO_RE = /^[A-Z0-9][A-Z0-9_-]{0,29}$/;
export const DISCOUNT_TYPES = ['none', 'amount', 'percent'];

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * The organization's saved details as billing details (to pre-fill / fall back on). Email and
 * phone are the owner account's email and WhatsApp No when `ownerId` is populated, else the
 * organization's own org_email / org_phone (same as client/src/lib/orderBilling.js).
 */
export function billingFromOrg(org = {}) {
  // An unpopulated ownerId (a bare ObjectId) has no email / whatsapp_no, so it falls back.
  const owner = org.ownerId && typeof org.ownerId === 'object' ? org.ownerId : {};
  return {
    name: org.org_name || '',
    gst_no: org.org_gst_no || '',
    email: owner.email || org.org_email || '',
    phone: owner.whatsapp_no || org.org_phone || '',
    address1: org.org_address1 || '',
    address2: org.org_address2 || '',
    city: org.org_city || '',
    state: org.org_state || '',
    country: org.org_country || 'India',
    pincode: org.org_zipcode || '',
    po_number: '',
  };
}

/**
 * Checks the billing details for a tax invoice. Required: name, email, phone, address
 * line 1, city, state, pincode, country. GSTIN optional (unregistered buyers), but when
 * given it must be valid and its state code must match the billing state.
 * @returns {{ name, gst_no, email, phone, address1, address2, city, state, country, pincode, po_number }}
 */
export function parseBilling(raw) {
  return parseAddress(raw, 'billing');
}

/**
 * Checks the shipping details of an order (same rules as the billing details, no PO number).
 * @returns {{ name, gst_no, email, phone, address1, address2, city, state, country, pincode }}
 */
export function parseShipping(raw) {
  const { po_number: _po, ...ship } = parseAddress(raw, 'shipping');
  return ship;
}

/** Billing or shipping details (`who`), checked; the messages name which one is wrong. */
function parseAddress(raw, who) {
  const ship = who === 'shipping';
  const label = (field) => (ship ? `shipping ${field}` : field);
  if (!raw || typeof raw !== 'object') throw badRequest(`Please enter the ${who} details.`);
  const b = {
    name: text(raw.name, 200),
    gst_no: text(raw.gst_no, 15).toUpperCase().replace(/\s/g, ''),
    email: text(raw.email, 254).toLowerCase(),
    phone: text(raw.phone, 20),
    address1: text(raw.address1, 250),
    address2: text(raw.address2, 250),
    city: text(raw.city, 100),
    state: text(raw.state, 100),
    country: text(raw.country, 100) || 'India',
    pincode: text(raw.pincode, 10).replace(/\s/g, ''),
    po_number: text(raw.po_number, 50),
  };
  const missing = [
    ['name', `${who} name`], ['email', `${who} email`], ['phone', `${who} phone number`],
    ['address1', `${who} address`], ['city', label('city')], ['state', label('state')], ['pincode', label('pincode')],
  ].filter(([key]) => !b[key]).map(([, field]) => field);
  if (missing.length) throw badRequest(`Please enter the ${missing.join(', ')}.`);
  if (!EMAIL_RE.test(b.email)) throw badRequest(`Please enter a valid ${who} email address.`);
  if (!/^\+?\d{7,15}$/.test(b.phone.replace(/[\s\-()]/g, ''))) throw badRequest(`Please enter a valid ${who} phone number.`);
  const india = /^india$/i.test(b.country);
  if (india && !/^[1-9]\d{5}$/.test(b.pincode)) throw badRequest(`Please enter a valid 6-digit ${label('pincode')}.`);
  if (!india && !/^[A-Za-z0-9-]{3,10}$/.test(b.pincode)) throw badRequest(`Please enter a valid ${label('postal code')}.`);
  if (b.gst_no) {
    if (!GSTIN_RE.test(b.gst_no)) throw badRequest(`${ship ? 'The shipping GSTIN' : 'GSTIN'} must be 15 characters, e.g. 09ABCDE1234F1Z5.`);
    const stateCode = gstStateCode(b.state);
    if (stateCode && b.gst_no.slice(0, 2) !== stateCode) {
      throw badRequest(`The ${ship ? 'shipping ' : ''}GSTIN starts with ${b.gst_no.slice(0, 2)}, but ${b.state}'s GST state code is ${stateCode}. Please check the GSTIN or the ${who} state.`);
    }
  }
  return b;
}

/** "Other benefits" given with the order (free text, up to 500 characters); null when none. */
export function parseBenefitsNote(raw) {
  const note = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (note.length > 500) throw badRequest('Other benefits can be at most 500 characters.');
  return note || null;
}

/**
 * The discount on the course amount (before GST): none, a fixed amount (Rs.) or a percent,
 * with an optional promo code recorded with it.
 * @param {{ type?: string, value?: number|string, promoCode?: string }} raw
 * @param {number} courseAmount  sum of the courses' line totals
 * @returns {{ type: 'amount'|'percent'|null, value: number|null, amount: number, promo_code: string|null }}
 */
export function parseDiscount(raw = {}, courseAmount = 0) {
  const type = DISCOUNT_TYPES.includes(raw?.type) ? raw.type : 'none';
  const promo = text(raw?.promoCode, 30).toUpperCase().replace(/\s/g, '');
  if (promo && !PROMO_RE.test(promo)) throw badRequest('A promo code can only have letters, numbers, - and _ (up to 30).');
  if (type === 'none') return { type: null, value: null, amount: 0, promo_code: promo || null };

  const value = round2(raw?.value);
  if (!(value > 0)) throw badRequest('Please enter the discount (more than 0), or choose "No discount".');
  let amount;
  if (type === 'percent') {
    if (value > 100) throw badRequest('A percentage discount can be at most 100%.');
    amount = round2(courseAmount * value / 100);
  } else {
    if (value > courseAmount) throw badRequest(`The discount can't be more than the course amount (Rs. ${round2(courseAmount).toFixed(2)}).`);
    amount = value;
  }
  return { type, value, amount, promo_code: promo || null };
}
