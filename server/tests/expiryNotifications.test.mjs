import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_MS, addDays, assignmentExpiresAt, isAccessExpired, formatAccessDate, accessEndedMessage,
} from '../_helpers/accessExpiry.js';
import {
  reminderThreshold, daysLeft, inDaysText, reminderWindowEnd, groupByThreshold, shortList,
  seatReminderKey, accessReminderKey, ownerAccessRef, planOwnerAccessNote,
} from '../notifications/expiry_rules.js';
import { escapeHtml, orderItemsTable } from '../notifications/email_templates.js';
import { isSchedulerWorker } from '../notifications/scheduler.js';

const NOW = new Date('2026-12-11T03:30:00Z'); // 09:00 IST
const HOUR = 60 * 60 * 1000;
const at = (ms) => new Date(NOW.getTime() + ms);

// ── accessExpiry.js ─────────────────────────────────────────────────────────

test('addDays adds whole days to the second; non-positive or fractional days mean never', () => {
  assert.equal(addDays(NOW, 30).getTime(), NOW.getTime() + 30 * DAY_MS);
  assert.equal(addDays(NOW, 0), null);
  assert.equal(addDays(NOW, -3), null);
  assert.equal(addDays(NOW, 1.5), null);
  assert.equal(addDays(NOW, null), null);
  assert.equal(addDays('not a date', 5), null);
});

test('a seat from a live purchase: access ends with the purchase', () => {
  const batchEnd = at(10 * DAY_MS);
  assert.equal(assignmentExpiresAt({ seat: { expiresAt: batchEnd }, now: NOW, expirationDays: 90 }).getTime(), batchEnd.getTime());
});

test('a seat from a never-expiring purchase: access never ends (course days ignored)', () => {
  assert.equal(assignmentExpiresAt({ seat: { expiresAt: null }, now: NOW, expirationDays: 90 }), null);
});

test('a lapsed purchase used by a super admin: assignment date + course days, or never', () => {
  const lapsed = { expiresAt: at(-DAY_MS) };
  assert.equal(assignmentExpiresAt({ seat: lapsed, now: NOW, expirationDays: 30 }).getTime(), NOW.getTime() + 30 * DAY_MS);
  assert.equal(assignmentExpiresAt({ seat: lapsed, now: NOW, expirationDays: null }), null);
});

test('no seat (learner without an organization): assignment date + course days, or never', () => {
  assert.equal(assignmentExpiresAt({ seat: null, now: NOW, expirationDays: 7 }).getTime(), NOW.getTime() + 7 * DAY_MS);
  assert.equal(assignmentExpiresAt({ seat: null, now: NOW, expirationDays: undefined }), null);
});

test('isAccessExpired: no date never expires; the end moment itself is expired', () => {
  assert.equal(isAccessExpired(null, NOW), false);
  assert.equal(isAccessExpired(undefined, NOW), false);
  assert.equal(isAccessExpired(at(HOUR), NOW), false);
  assert.equal(isAccessExpired(NOW, NOW), true);
  assert.equal(isAccessExpired(at(-HOUR), NOW), true);
});

test('access-ended message names the date (business time zone)', () => {
  assert.equal(formatAccessDate('2026-12-10T20:00:00Z'), '11 Dec 2026'); // 01:30 IST next day
  assert.equal(accessEndedMessage('2026-12-10T20:00:00Z'), 'Your access to this course ended on 11 Dec 2026.');
  assert.equal(accessEndedMessage(null), 'Your access to this course has ended.');
});

// ── expiry_rules.js ─────────────────────────────────────────────────────────

test('reminderThreshold: 1d within a day, 7d within a week, otherwise none', () => {
  assert.equal(reminderThreshold(at(HOUR), NOW), '1d');
  assert.equal(reminderThreshold(at(DAY_MS), NOW), '1d');
  assert.equal(reminderThreshold(at(DAY_MS + 1), NOW), '7d');
  assert.equal(reminderThreshold(at(7 * DAY_MS), NOW), '7d');
  assert.equal(reminderThreshold(at(7 * DAY_MS + 1), NOW), null);
  assert.equal(reminderThreshold(at(-HOUR), NOW), null);  // already expired
  assert.equal(reminderThreshold(null, NOW), null);       // never expires
});

test('daysLeft rounds up; inDaysText reads naturally', () => {
  assert.equal(daysLeft(at(2.2 * DAY_MS), NOW), 3);
  assert.equal(daysLeft(at(-HOUR), NOW), 0);
  assert.equal(inDaysText(at(5 * HOUR), NOW), 'in 5 hours');        // hours, not "a day" (QA G9/E1)
  assert.equal(inDaysText(at(30 * 60 * 1000), NOW), 'within the hour');
  assert.equal(inDaysText(at(HOUR), NOW), 'in 1 hour');
  assert.equal(inDaysText(at(1.5 * DAY_MS), NOW), 'in 2 days');
  assert.equal(inDaysText(at(6.5 * DAY_MS), NOW), 'in 7 days');
  assert.equal(inDaysText(at(-HOUR), NOW), 'today');
  assert.equal(reminderWindowEnd(NOW).getTime(), NOW.getTime() + 7 * DAY_MS);
});

test('dedupe keys are stable per thing and threshold', () => {
  assert.equal(seatReminderKey('b1', '7d'), 'seat:b1:7d');
  assert.equal(accessReminderKey('a1', '1d'), 'access:a1:1d');
  assert.equal(ownerAccessRef('a1', '1d'), 'owner-access:a1:1d');
  assert.notEqual(seatReminderKey('b1', '7d'), seatReminderKey('b1', '1d'));
});

test('groupByThreshold drops items outside the window', () => {
  const items = [{ id: 1, e: at(HOUR) }, { id: 2, e: at(3 * DAY_MS) }, { id: 3, e: at(30 * DAY_MS) }, { id: 4, e: null }];
  const groups = Object.fromEntries(groupByThreshold(items, i => i.e, NOW).map(g => [g.threshold, g.items.map(i => i.id)]));
  assert.deepEqual(groups, { '1d': [1], '7d': [2] });
});

test('shortList joins and truncates', () => {
  assert.equal(shortList([]), '');
  assert.equal(shortList(['A']), 'A');
  assert.equal(shortList(['A', 'B', 'C']), 'A, B and C');
  assert.equal(shortList(['A', 'B', 'C', 'D'], 2), 'A, B and 2 more');
});

test('owner note lists only learners not covered before, with a stable dedupe key', () => {
  const items = [
    { _id: 'a2', learnerId: 'u2', learnerName: 'Ravi', courseTitle: 'GST', expiresAt: at(3 * DAY_MS) },
    { _id: 'a1', learnerId: 'u1', learnerName: 'Asha', courseTitle: 'GST', expiresAt: at(2 * DAY_MS) },
    { _id: 'a3', learnerId: 'u1', learnerName: 'Asha', courseTitle: 'Excel', expiresAt: at(4 * DAY_MS) },
  ];
  const first = planOwnerAccessNote({ orgId: 'o1', threshold: '7d', items });
  assert.equal(first.title, 'Course access ends within 7 days for 2 learners');
  assert.match(first.message, /^Asha \(GST, 13 Dec 2026\), Ravi \(GST, 14 Dec 2026\) and Asha \(Excel, 15 Dec 2026\)$/);
  assert.deepEqual(first.refKeys, ['owner-access:a1:7d', 'owner-access:a2:7d', 'owner-access:a3:7d']);
  // Same input again → same key (the unique index stops a repeat).
  assert.equal(planOwnerAccessNote({ orgId: 'o1', threshold: '7d', items: [...items].reverse() }).dedupeKey, first.dedupeKey);
  // Everything covered → nothing to send.
  assert.equal(planOwnerAccessNote({ orgId: 'o1', threshold: '7d', items, covered: new Set(first.refKeys) }), null);
  // A new learner later → a note with only them.
  const later = planOwnerAccessNote({
    orgId: 'o1', threshold: '7d', covered: new Set(first.refKeys),
    items: [...items, { _id: 'a4', learnerId: 'u4', learnerName: 'Meena', courseTitle: 'GST', expiresAt: at(5 * DAY_MS) }],
  });
  assert.deepEqual(later.refKeys, ['owner-access:a4:7d']);
  assert.equal(later.title, 'Course access ends within 7 days for 1 learner');
  assert.notEqual(later.dedupeKey, first.dedupeKey);
  // The 1-day threshold is separate from the 7-day one.
  assert.equal(planOwnerAccessNote({ orgId: 'o1', threshold: '1d', items, covered: new Set(first.refKeys) }).refKeys.length, 3);
});

// ── email_templates.js / scheduler.js ───────────────────────────────────────

test('email values are HTML-escaped', () => {
  assert.equal(escapeHtml('<b>"A&B"</b>'), '&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;');
  const table = orderItemsTable([{ title: '<script>x</script>', learners: 3, line_total: 1500 }]);
  assert.ok(!table.includes('<script>'));
  assert.ok(table.includes('Rs. 1,500.00'));
});

test('the reminder job is scheduled by worker 0 or a single process only', () => {
  assert.equal(isSchedulerWorker({}), true);
  assert.equal(isSchedulerWorker({ WORKER_INDEX: '0' }), true);
  assert.equal(isSchedulerWorker({ WORKER_INDEX: '1' }), false);
  assert.equal(isSchedulerWorker({ WORKER_INDEX: '3' }), false);
});
