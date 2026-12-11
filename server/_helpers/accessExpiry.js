// When a learner's access to an assigned course ends (course_assignments.expiresAt) and how
// that is shown. Pure functions (no database) so they can be unit-tested.

export const DAY_MS = 24 * 60 * 60 * 1000;

// Dates in messages and emails are shown in the business's time zone, not the server's.
const TIME_ZONE = process.env.APP_TIME_ZONE || 'Asia/Kolkata';
const DATE_FORMAT = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE });

const toDate = (value) => {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
};

/** `from` + `days` whole days (to the second); null when days isn't a positive whole number. */
export function addDays(from, days) {
    const n = Number(days);
    const start = toDate(from);
    if (!start || !Number.isInteger(n) || n < 1) return null;
    return new Date(start.getTime() + n * DAY_MS);
}

/**
 * When a new assignment's access ends.
 *  - The seat came from a purchase that is still valid → that purchase's expiry (null = never).
 *  - No seat (learner without an organization) or a lapsed purchase used by a super admin
 *    (ignoreExpiry) → the assignment date + the course's expiration days (null = never).
 * @param {{ seat?: { expiresAt?: Date|string|null } | null, now?: Date, expirationDays?: number|null }} input
 * @returns {Date|null}
 */
export function assignmentExpiresAt({ seat = null, now = new Date(), expirationDays = null } = {}) {
    if (seat) {
        const batchEnd = toDate(seat.expiresAt);
        if (!batchEnd) return null;                   // the purchase never expires
        if (batchEnd > now) return batchEnd;          // access ends with the purchase
    }
    return addDays(now, expirationDays);
}

/** True when the access end date has passed. No date (null) = never expires. */
export function isAccessExpired(expiresAt, now = new Date()) {
    const d = toDate(expiresAt);
    return Boolean(d) && d <= now;
}

/**
 * What assigning a course does, given the learner's current assignments of that course:
 *  - 'new'     → none yet: a plain assignment.
 *  - 'restart' → every one has ended: the course was bought again, so the learner starts it
 *                over (the old assignment and all progress in it are removed).
 *  - 'active'  → one still gives access: refused as already assigned.
 * @param {Array<{ expiresAt?: Date|string|null }>} assignments
 * @returns {'new'|'restart'|'active'}
 */
export function reassignPlan(assignments = [], now = new Date()) {
    if (!assignments.length) return 'new';
    return assignments.every(a => isAccessExpired(a.expiresAt, now)) ? 'restart' : 'active';
}

/** "11 Dec 2026"; '' for no / bad date. */
export function formatAccessDate(value) {
    const d = toDate(value);
    return d ? DATE_FORMAT.format(d) : '';
}

/** The message a learner gets when opening a course whose access has ended. */
export function accessEndedMessage(expiresAt) {
    const date = formatAccessDate(expiresAt);
    return date ? `Your access to this course ended on ${date}.` : 'Your access to this course has ended.';
}
