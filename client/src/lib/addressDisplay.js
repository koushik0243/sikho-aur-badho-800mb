// Billing / shipping details as shown on the order and invoice pages. Orders keep them as
// billing / shipping objects ({ name, address1, address2, city, … }); invoices as bill_* /
// ship_* fields with the two address lines already joined into *_addr.

const text = (v) => (v == null ? '' : String(v).trim());

// Fields compared to decide whether the shipping details just repeat the billing details.
const COMPARED = ['name', 'email', 'phone', 'gst_no', 'address', 'city', 'state', 'country', 'pincode'];

/** A normalized address, or null when every field is empty. */
function normalize(a) {
  const out = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, text(v)]));
  return Object.values(out).some(Boolean) ? out : null;
}

/** An order's billing or shipping object → normalized address (null if missing / empty). */
export function orderAddress(a) {
  if (!a) return null;
  return normalize({
    name: a.name, email: a.email, phone: a.phone, gst_no: a.gst_no,
    address: [text(a.address1), text(a.address2)].filter(Boolean).join(', '),
    city: a.city, state: a.state, country: a.country, pincode: a.pincode, po_number: a.po_number,
  });
}

/** An invoice's bill_* (prefix 'bill') or ship_* ('ship') fields → normalized address. */
export function invoiceAddress(inv, prefix) {
  if (!inv) return null;
  const f = (name) => inv[`${prefix}_${name}`];
  return normalize({
    name: f('name'), email: f('email'), phone: f('phone'), gst_no: f('gst_no'), address: f('addr'),
    city: f('city'), state: f('state'), country: f('country'), pincode: f('pincode'),
    po_number: prefix === 'bill' ? inv.po_number : '',
  });
}

/** True when the shipping details are missing or repeat the billing details. */
export function sameAsBilling(billing, shipping) {
  if (!shipping) return true;
  if (!billing) return false;
  return COMPARED.every((k) => text(billing[k]).toLowerCase() === text(shipping[k]).toLowerCase());
}

/** [label, value] rows of a normalized address, without the empty ones. */
export function addressRows(a) {
  if (!a) return [];
  return [
    ['Name', a.name],
    ['Email', a.email],
    ['Phone', a.phone],
    ['GST No', a.gst_no],
    ['PO / Reference No', a.po_number],
    ['Address', a.address],
    ['City / State', [a.city, a.state].filter(Boolean).join(', ')],
    ['Country', a.country],
    ['Pincode', a.pincode],
  ].filter(([, value]) => value);
}
