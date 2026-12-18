// The one date format shown everywhere (QA B17): "15 Dec 2026". The date is the one in India
// (Asia/Kolkata) whatever the browser's time zone, and the month names are fixed, so the
// server render and the browser always agree (also no hydration mismatch). The older screens
// showed "15-12-2026", "15 Dec 2026", "Dec 15, 2026" and "30 Sept 2026" side by side.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PARTS = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * @param {string|number|Date|null|undefined} value a date, timestamp or ISO text
 * @param {string|null} [fallback] shown when there is no valid date
 * @returns {string|null} e.g. "15 Dec 2026"
 */
export function formatDate(value, fallback = '—') {
  if (value === null || value === undefined || value === '') return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  const [year, month, day] = PARTS.format(d).split('-');
  return `${day} ${MONTHS[Number(month) - 1]} ${year}`;
}
