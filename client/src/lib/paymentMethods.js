'use client';
import { useState, useEffect } from 'react';
import apiServiceHandler from '../service/apiService';

// Payment methods come from SuperAdmin → Payments → Manage Payment Method.
// An invoice stores the method's slug (e.g. 'upi'); its name is what's shown.

/** Readable fallback for a stored value that isn't in the table ('bank_transfer' → 'Bank Transfer'). */
function formatRaw(value) {
  return String(value).replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// The standard methods' names (as seeded into the master list), used until the list has
// loaded and where it isn't loaded at all; and names for values older orders and invoices
// stored that aren't methods (how they were paid, not with what).
const STANDARD_NAMES = {
  card: 'Card', upi: 'UPI', wallet: 'Wallet', netbanking: 'Net Banking', cash: 'Cash',
  bank_transfer: 'Bank Transfer', cheque: 'Cheque', manual: 'Manual',
};
const OLDER_VALUE_NAMES = {
  razorpay: 'Razorpay (online)',
  online: 'Online (method not recorded)',
  offline: 'Offline (method not recorded)',
  none: 'No payment needed',
};

/**
 * The one name for a stored payment method value, everywhere it is shown: the master list's
 * name, else the standard / older value's name, else the value made readable.
 * @param {string} value the stored slug
 * @param {{ slug: string, name: string }[]} [methods] the master list, when loaded
 */
export function paymentMethodName(value, methods = []) {
  if (!value) return '—';
  const slug = String(value).toLowerCase();
  const hit = methods.find(m => m.slug === slug);
  return hit?.name || STANDARD_NAMES[slug] || OLDER_VALUE_NAMES[slug] || formatRaw(value);
}

/** The stored payment method value of an order (older orders: how it was paid). */
export function orderPaymentValue(order) {
  if (order?.payment_method) return order.payment_method;
  if (order?.razorpay_payment_id || String(order?.payment_gateway || '').toLowerCase() === 'razorpay') return 'razorpay';
  return order?.payment_mode || order?.payment_gateway || '';
}

// Methods paid through a bank or gateway (the server records them as an online payment);
// any other method (cash, cheque, bank transfer…) is received by hand.
const ONLINE_METHODS = new Set(['card', 'upi', 'netbanking', 'wallet', 'razorpay']);

/** Example text for the payment details box, for the chosen method's slug. */
export function paymentDetailsPlaceholder(slug) {
  if (!slug) return 'e.g. Transaction / reference no. and date';
  return ONLINE_METHODS.has(String(slug).toLowerCase())
    ? 'e.g. Transaction / UPI reference no., date'
    : 'e.g. Cheque no., bank, date received';
}

/**
 * @param {string} [currentValue] the value already on the record being edited —
 *   kept as a dropdown option even if that method was since deactivated.
 * @returns {{ options: {value: string, label: string}[], labelOf: (v: string) => string, loading: boolean,
 *   methods: { slug: string, name: string, status: string }[] }} `methods`: the whole master list
 *   `options` = active methods for a dropdown; `labelOf` names any stored value.
 */
export function usePaymentMethods(currentValue = '') {
  const [methods, setMethods] = useState([]); // every method that isn't deleted
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'payment-method/list')
      .then(res => { if (!cancelled) setMethods(Array.isArray(res?.data) ? res.data : []); })
      .catch(() => { /* labels fall back to the stored value */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const labelOf = value => paymentMethodName(value, methods);

  const options = methods
    .filter(m => m.status === 'active' || m.slug === currentValue)
    .map(m => ({ value: m.slug, label: m.name }));
  if (currentValue && !options.some(o => o.value === currentValue)) {
    options.unshift({ value: currentValue, label: paymentMethodName(currentValue) });
  }

  return { options, labelOf, loading, methods };
}
