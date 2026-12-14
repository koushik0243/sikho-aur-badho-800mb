// A learner's WhatsApp number: 10 digits, optionally after a '+' country code
// ("9876543210", "98765 43210", "+91 9876543210", "+919876543210", "+1-2025550123"); no letters.
// Spaces and '-' are ignored when checking. The server checks the same rule
// (server/users/user.controller.js).
export const WHATSAPP_RE = /^(\+\d{1,3})?\d{10}$/;
const compact = (v) => String(v ?? '').trim().replace(/[\s-]/g, '');

export const WHATSAPP_FORMAT_MESSAGE = 'Enter a 10-digit WhatsApp number, or + country code and 10 digits (digits only).';

/** The problem with a WhatsApp number as an error message, or '' when it is fine. */
export function whatsappProblem(value, { required = false } = {}) {
  const v = String(value ?? '').trim();
  if (!v) return required ? 'WhatsApp No is required.' : '';
  return WHATSAPP_RE.test(compact(v)) ? '' : WHATSAPP_FORMAT_MESSAGE;
}

/** What may be typed into a phone field: digits, spaces and '-', with a '+' only at the start. */
export function phoneInput(value) {
  const kept = String(value ?? '').replace(/[^0-9+\s-]/g, '').replace(/^\s+/, '');
  return kept.charAt(0) + kept.slice(1).replace(/\+/g, '');
}
