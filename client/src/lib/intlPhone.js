import COUNTRIES from './data/countries';

// A phone number with its country calling code, for an organization owner's WhatsApp No.
// The form keeps { iso, number }: the country picked for the code, and the number without it.
// Saved as "+<code> <digits>", e.g. "+91 9876543210". The server checks the same rule
// (server/users/user.controller.js, ownerWhatsappProblem).

export const DEFAULT_PHONE_ISO = 'IN';
const INDIA_DIAL = '91';
const INDIA_MOBILE_RE = /^[6-9]\d{9}$/;
const MIN_DIGITS = 6;
const MAX_DIGITS = 14;
const MAX_E164_DIGITS = 15;         // country code + number, by the international standard
const MAX_TYPED_LENGTH = 20;        // digits plus the spaces / '-' typed between them
const DIALS = new Set(COUNTRIES.map(c => c.dial));
// Calling codes shared by several countries → the one picked when only the code is known.
const MAIN_ISO_BY_DIAL = Object.freeze({
  1: 'US', 7: 'RU', 39: 'IT', 44: 'GB', 47: 'NO', 61: 'AU', 64: 'NZ',
  212: 'MA', 262: 'RE', 358: 'FI', 590: 'GP', 599: 'CW',
});

/** @param {string} iso @returns {{ name: string, iso: string, dial: string } | undefined} */
export const countryByIso = (iso) => COUNTRIES.find(c => c.iso === iso);
/** @param {string} name @returns {{ name: string, iso: string, dial: string } | undefined} */
export const countryByName = (name) => COUNTRIES.find(c => c.name === name);

/** The country to show for a calling code: `preferIso` when it has that code. */
function isoForDial(dial, preferIso) {
  if (preferIso && countryByIso(preferIso)?.dial === dial) return preferIso;
  return MAIN_ISO_BY_DIAL[dial] || COUNTRIES.find(c => c.dial === dial)?.iso || DEFAULT_PHONE_ISO;
}

/**
 * A saved number → form values. Numbers saved before the code was required have none;
 * those were Indian numbers, so they get +91.
 * @param {string} value
 * @param {string} [preferIso] the country to pick when several share the code (e.g. Canada for +1)
 * @returns {{ iso: string, number: string }}
 */
export function parseIntlPhone(value, preferIso) {
  const raw = String(value ?? '').trim();
  if (!raw) return { iso: preferIso || DEFAULT_PHONE_ISO, number: '' };
  const spaced = raw.match(/^\+(\d{1,3})[\s-]+(.*)$/);
  if (spaced && DIALS.has(spaced[1])) {
    return { iso: isoForDial(spaced[1], preferIso), number: spaced[2].replace(/\D/g, '') };
  }
  const digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+')) {
    for (let len = 3; len >= 1; len -= 1) {
      const dial = digits.slice(0, len);
      if (DIALS.has(dial)) return { iso: isoForDial(dial, preferIso), number: digits.slice(len) };
    }
  }
  if (digits.length === 12 && digits.startsWith(INDIA_DIAL)) return { iso: 'IN', number: digits.slice(2) };
  if (digits.length === 11 && digits.startsWith('0')) return { iso: 'IN', number: digits.slice(1) };
  return { iso: 'IN', number: digits };
}

/** Form values → the saved text, e.g. "+91 9876543210" ('' when no number). */
export function formatIntlPhone(iso, number) {
  const digits = String(number ?? '').replace(/\D/g, '');
  const country = countryByIso(iso);
  return digits && country ? `+${country.dial} ${digits}` : '';
}

/** What may be typed in the number box: digits, spaces and '-'. */
export const phoneNumberInput = (value) =>
  String(value ?? '').replace(/[^\d\s-]/g, '').slice(0, MAX_TYPED_LENGTH);

/** The problem with the number as a message, or '' when it is fine. */
export function intlPhoneProblem(iso, number, { required = false, label = 'WhatsApp number' } = {}) {
  const digits = String(number ?? '').replace(/\D/g, '');
  if (!digits) return required ? `${label} is required.` : '';
  const country = countryByIso(iso);
  if (!country) return 'Choose the country code.';
  if (country.dial === INDIA_DIAL) {
    return INDIA_MOBILE_RE.test(digits) ? '' : 'Enter the 10-digit mobile number after +91 (it starts with 6, 7, 8 or 9).';
  }
  if (digits.startsWith('0')) return `Leave out the leading 0 after +${country.dial}.`;
  const max = Math.min(MAX_DIGITS, MAX_E164_DIGITS - country.dial.length);
  if (digits.length < MIN_DIGITS || digits.length > max) return `Enter ${MIN_DIGITS}–${max} digits after +${country.dial}.`;
  return '';
}
