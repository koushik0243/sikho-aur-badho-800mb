// WhatsApp numbers are saved as typed: "+91 9876543210" (organization forms), "9876543210"
// or "98765 43210" (learner forms). For the duplicate check these are all the same number.
// Pure functions only, so they can be unit tested.

const SEP = '[\\s-]*';
const MIN_DIGITS = 7;
const INDIA = '91';
const INDIA_LOCAL_DIGITS = 10;

const spell = (digits) => digits.split('').join(SEP);

/**
 * A pattern matching every way of writing the same number: spaces, '-' and a leading '+'
 * are ignored, and an Indian 10-digit number matches with or without +91.
 * @param {unknown} raw the number as entered
 * @returns {RegExp|null} null when there are too few digits to compare
 */
export function samePhonePattern(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length < MIN_DIGITS) return null;
  const indianLocal = digits.length === INDIA_LOCAL_DIGITS ? digits
    : digits.length === INDIA.length + INDIA_LOCAL_DIGITS && digits.startsWith(INDIA) ? digits.slice(INDIA.length)
      : null;
  const core = indianLocal ? `(?:${spell(INDIA)}${SEP})?${spell(indianLocal)}` : spell(digits);
  return new RegExp(`^\\s*\\+?${SEP}${core}\\s*$`);
}

/** Whether two entered numbers are the same number. */
export function isSamePhone(a, b) {
  const pattern = samePhonePattern(a);
  return pattern ? pattern.test(String(b ?? '')) : String(a ?? '').trim() !== '' && String(a).trim() === String(b ?? '').trim();
}
