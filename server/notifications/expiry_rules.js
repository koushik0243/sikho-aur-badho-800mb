// Which expiry reminder (if any) is due for something that expires at `expiresAt`.
// Pure functions (no database) so they can be unit-tested.
import { createHash } from 'node:crypto';
import { DAY_MS, formatAccessDate } from '../_helpers/accessExpiry.js';

// Reminders are sent 7 days and 1 day before expiry; tightest first.
export const REMINDER_THRESHOLDS = [
    { key: '1d', days: 1 },
    { key: '7d', days: 7 },
];
export const REMINDER_WINDOW_DAYS = Math.max(...REMINDER_THRESHOLDS.map(t => t.days));

const toTime = (value) => {
    if (!value) return NaN;
    return (value instanceof Date ? value : new Date(value)).getTime();
};

/**
 * '1d' when it expires within a day, '7d' within 7 days, null when it already expired, never
 * expires or is further away. Only the tightest applies: something assigned with 12 hours
 * left gets the 1-day reminder, not both.
 */
export function reminderThreshold(expiresAt, now = new Date()) {
    const left = toTime(expiresAt) - now.getTime();
    if (!Number.isFinite(left) || left <= 0) return null;
    const hit = REMINDER_THRESHOLDS.find(t => left <= t.days * DAY_MS);
    return hit ? hit.key : null;
}

/** Whole days left, rounded up ("expires in 3 days"); 0 when expired / no date. */
export function daysLeft(expiresAt, now = new Date()) {
    const left = toTime(expiresAt) - now.getTime();
    return Number.isFinite(left) && left > 0 ? Math.ceil(left / DAY_MS) : 0;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * When it ends, for reminder text — never a day rounded up (QA G9/E1): "within the hour",
 * "in 5 hours" (under a day), "in N days" beyond; "today" once it has passed.
 */
export function inDaysText(expiresAt, now = new Date()) {
    const left = toTime(expiresAt) - now.getTime();
    if (!Number.isFinite(left) || left <= 0) return 'today';
    if (left < HOUR_MS) return 'within the hour';
    if (left < DAY_MS) {
        const hours = Math.floor(left / HOUR_MS);
        return `in ${hours} hour${hours === 1 ? '' : 's'}`;
    }
    const n = daysLeft(expiresAt, now);
    return `in ${n} days`;
}

/** The end of the reminder window: anything expiring before it may need a reminder. */
export const reminderWindowEnd = (now = new Date()) => new Date(now.getTime() + REMINDER_WINDOW_DAYS * DAY_MS);

/** Dedupe keys: one reminder per thing and threshold, ever (re-runs never repeat one). */
export const seatReminderKey = (batchId, threshold) => `seat:${batchId}:${threshold}`;
export const accessReminderKey = (assignmentId, threshold) => `access:${assignmentId}:${threshold}`;
export const ownerAccessRef = (assignmentId, threshold) => `owner-access:${assignmentId}:${threshold}`;

/**
 * Groups due items by threshold: [{ threshold, items }], only thresholds that have items.
 * @template T
 * @param {T[]} items
 * @param {(item: T) => Date|string|null} expiresAtOf
 */
export function groupByThreshold(items, expiresAtOf, now = new Date()) {
    const groups = new Map();
    for (const item of items) {
        const threshold = reminderThreshold(expiresAtOf(item), now);
        if (!threshold) continue;
        if (!groups.has(threshold)) groups.set(threshold, []);
        groups.get(threshold).push(item);
    }
    return [...groups].map(([threshold, list]) => ({ threshold, items: list }));
}

/** "A, B, C and 4 more" — a short list for a notification message. */
export function shortList(names, max = 5) {
    const clean = names.filter(Boolean);
    if (clean.length <= max) {
        return clean.length > 1 ? `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}` : (clean[0] || '');
    }
    return `${clean.slice(0, max).join(', ')} and ${clean.length - max} more`;
}

/**
 * The store owner's note for learners whose access ends soon: only the learners (assignment +
 * threshold) not covered by an earlier note, so each is listed once per threshold.
 * @param {{ orgId: string, threshold: '1d'|'7d', items: Array<{ _id: any, learnerId: any, learnerName: string, courseTitle: string, expiresAt: Date }>,
 *           covered: Set<string> }} input  covered = refKeys of the owner's earlier notes
 * @returns {{ refKeys: string[], dedupeKey: string, title: string, message: string } | null}
 */
export function planOwnerAccessNote({ orgId, threshold, items, covered = new Set() }) {
    const pending = items
        .map(item => ({ ...item, ref: ownerAccessRef(item._id, threshold) }))
        .filter(item => !covered.has(item.ref))
        .sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt));
    if (!pending.length) return null;
    const refKeys = pending.map(item => item.ref);
    const digest = createHash('sha1').update([...refKeys].sort().join('|')).digest('hex').slice(0, 16);
    const learners = new Set(pending.map(item => String(item.learnerId ?? item.learnerName)));
    const count = learners.size;
    const when = threshold === '1d' ? 'within a day' : 'within 7 days';
    return {
        refKeys,
        dedupeKey: `owner-access:${orgId}:${threshold}:${digest}`,
        title: `Course access ends ${when} for ${count} learner${count === 1 ? '' : 's'}`,
        message: shortList(pending.map(item => `${item.learnerName} (${item.courseTitle}, ${formatAccessDate(item.expiresAt)})`)),
    };
}
