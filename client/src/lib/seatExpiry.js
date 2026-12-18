// Course seat (learner) expiry, as the server reports it on course-seat/list and list-all:
// each purchase's learners stay usable until purchase time + the course's expiration days.
// `available` counts unused learners in live purchases, `expired` unused learners in expired
// ones, `nextExpiry` is when the soonest of the available learners expire (null = never).

const DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
});
const DATE_ONLY = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export const SEATS_EXPIRED_MESSAGE =
  'The learners bought for this course have expired. Buy the course again to assign it to learners.';

const toDate = value => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "6 Feb 2027, 10:15 am" ("6 Feb 2027" with { dateOnly: true }); '' for no / bad date. */
export function formatSeatExpiry(date, { dateOnly = false } = {}) {
  const d = toDate(date);
  if (!d) return '';
  return (dateOnly ? DATE_ONLY : DATE_TIME).format(d);
}

/** True when no learner is left and only expired (lapsed) learners remain. */
export function isSeatExpired(seat) {
  return Boolean(seat) && (Number(seat.available) || 0) === 0 && (Number(seat.expired) || 0) > 0;
}

/**
 * What a course's learners look like now:
 *   expired  → none available, some lapsed ("Expired: 3 unused learners lapsed")
 *   expires  → available until `nextExpiry` ("Expires 6 Feb 2027, 10:15 am")
 *   noExpiry → available and never expire ("No expiry")
 *   none     → nothing available and nothing lapsed (all used / none bought), label ''
 */
export function seatStatus(seat) {
  const available = Number(seat?.available) || 0;
  const expired = Number(seat?.expired) || 0;
  const expiresAt = formatSeatExpiry(seat?.nextExpiry);
  if (available === 0 && expired > 0) {
    return { state: 'expired', available, expired, expiresAt: '', label: `Expired: ${plural(expired, 'unused learner')} lapsed` };
  }
  if (available > 0 && expiresAt) {
    return { state: 'expires', available, expired, expiresAt, label: `Expires ${expiresAt}` };
  }
  if (available > 0) {
    return { state: 'noExpiry', available, expired, expiresAt: '', label: 'No expiry' };
  }
  return { state: 'none', available, expired, expiresAt: '', label: '' };
}

/** Purchases that still have learners to assign (not expired, remaining > 0), soonest expiry first. */
export function liveBatches(seat) {
  const batches = Array.isArray(seat?.batches) ? seat.batches : [];
  return batches
    .filter(b => !b.expired && (Number(b.remaining) || 0) > 0)
    .sort((a, b) => (toDate(a.expiresAt)?.getTime() ?? Infinity) - (toDate(b.expiresAt)?.getTime() ?? Infinity));
}

/** One line per live purchase, e.g. "2 of 5 learners left · expires 6 Feb 2027, 10:15 am". */
export function batchLines(seat) {
  return liveBatches(seat).map(b => {
    const expiresAt = formatSeatExpiry(b.expiresAt);
    return `${b.remaining} of ${plural(Number(b.learners) || 0, 'learner')} left · ${expiresAt ? `expires ${expiresAt}` : 'no expiry'}`;
  });
}

/**
 * A course's seat validity — how long learners bought now can be assigned (course
 * expiration_days; none = never expires), for the course card, cart and checkout (QA C6/G8).
 * @param {number|string|null|undefined} days
 * @returns {{ short: string, long: string, expires: boolean }}
 *   short: "10-day validity" / "No expiry"; long: a sentence for the cart.
 */
export function courseValidity(days) {
  const n = Number(days);
  if (!(n > 0)) {
    return { short: 'No expiry', long: 'No expiry — learners can be assigned at any time.', expires: false };
  }
  const span = `${n} day${n === 1 ? '' : 's'}`;
  return {
    short: `${n}-day validity`,
    long: `Valid for ${span} from purchase — assign learners within ${span}.`,
    expires: true,
  };
}
