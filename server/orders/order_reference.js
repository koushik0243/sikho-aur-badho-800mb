import crypto from 'node:crypto';

// The common reference of an order and its invoice: REF-7K3M9QXD. It is made once, when the
// order is saved, and copied onto the order's invoice, so the two documents — which have
// different numbers (ORD-…, INV-…) — are tied together by one code. Letters and digits that
// are easy to confuse (0/O, 1/I) are left out.

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LENGTH = 8;
export const REFERENCE_RE = /^REF-[A-HJ-NP-Z2-9]{8}$/;

/** A new reference number. */
export function newReferenceNo() {
  let code = '';
  for (const byte of crypto.randomBytes(LENGTH)) code += ALPHABET[byte % ALPHABET.length];
  return `REF-${code}`;
}
