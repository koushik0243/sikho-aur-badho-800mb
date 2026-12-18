// A learner's access to an assigned course (course_assignments.expiresAt, server
// _helpers/accessExpiry.js): it ends when the purchase it came from expires. null = never.
// Earned certificates stay viewable after it ends.

const DAY_MS = 24 * 60 * 60 * 1000;
const SOON_DAYS = 7; // "Expires in N days" from a week before
const DATE_ONLY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const TIME_OF_DAY = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit' });
const HOUR_MS = 60 * 60 * 1000;

const toDate = value => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Calendar days from `from` to `to` (0 = the same day, 1 = the next day), in local time. */
const calendarDays = (from, to) => Math.round(
  (new Date(to.getFullYear(), to.getMonth(), to.getDate()) - new Date(from.getFullYear(), from.getMonth(), from.getDate())) / DAY_MS,
);

/** "45 min" under an hour, else whole hours left, rounded down ("3 h"). */
const shortSpan = ms => (ms < HOUR_MS ? `${Math.max(1, Math.ceil(ms / 60000))} min` : `${Math.floor(ms / HOUR_MS)} h`);

/**
 * How long until something ends, never rounded up to a whole day (QA G9/E1): "Today (30 min)",
 * "Today (5 h)", "Tomorrow, 9:00 am", "3 days" (calendar days), "Ended"; '' for no date.
 */
export function timeLeftText(expiresAt, now = new Date()) {
  const end = toDate(expiresAt);
  if (!end) return '';
  const left = end.getTime() - now.getTime();
  if (left <= 0) return 'Ended';
  const days = calendarDays(now, end);
  if (days <= 0) return `Today (${shortSpan(left)})`;
  if (days === 1) return `Tomorrow, ${TIME_OF_DAY.format(end)}`;
  return `${days} days`;
}

/**
 * What to show for an access end date (call it outside render, e.g. when data loads — it
 * reads the clock):
 *   none     → never expires, label ''
 *   active   → "Valid till 12 Mar 2027"
 *   soon     → "Expires in 3 days" / "Expires tomorrow" / "Expires today" (within 7 days;
 *              calendar days, so "today" never means 23 hours from now)
 *   expired  → "Expired on 11 Dec 2026"
 * @returns {{ state: 'none'|'active'|'soon'|'expired', label: string, date: string, expired: boolean }}
 */
export function accessStatus(expiresAt, now = new Date()) {
  const end = toDate(expiresAt);
  if (!end) return { state: 'none', label: '', date: '', expired: false };
  const date = DATE_ONLY.format(end);
  const left = end.getTime() - now.getTime();
  if (left <= 0) return { state: 'expired', label: `Expired on ${date}`, date, expired: true };
  if (left <= SOON_DAYS * DAY_MS) {
    const days = calendarDays(now, end);
    const label = days <= 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`;
    return { state: 'soon', label, date, expired: false };
  }
  return { state: 'active', label: `Valid till ${date}`, date, expired: false };
}

/** The note on an expired course: "Your access to this course ended on 11 Dec 2026." */
export const accessEndedNote = status => (status?.date
  ? `Your access to this course ended on ${status.date}.`
  : 'Your access to this course has ended.');

/**
 * The server refused a course because the learner's access ended (403 "Your access to this
 * course ended on …"). Both error shapes of apiService (see courseAvailability.js).
 */
export function isAccessEndedError(err) {
  const status = err?.statusCode ?? err?.response?.status;
  return status === 403 && /access to this course (ended|has ended)/i.test(accessErrorMessage(err));
}

export const accessErrorMessage = err => String(err?.response?.data?.message || err?.message || '');
