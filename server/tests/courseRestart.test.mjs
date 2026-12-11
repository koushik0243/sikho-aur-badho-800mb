import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY_MS, reassignPlan } from '../_helpers/accessExpiry.js';

const NOW = new Date('2026-12-11T03:30:00Z');
const at = (ms) => new Date(NOW.getTime() + ms);

test('no assignment yet: a plain assignment', () => {
  assert.equal(reassignPlan([], NOW), 'new');
  assert.equal(reassignPlan(undefined, NOW), 'new');
});

test('access still running: refused as already assigned', () => {
  assert.equal(reassignPlan([{ expiresAt: at(DAY_MS) }], NOW), 'active');
});

test('an assignment that never expires stays active', () => {
  assert.equal(reassignPlan([{ expiresAt: null }], NOW), 'active');
  assert.equal(reassignPlan([{}], NOW), 'active');
});

test('access ended (at or before now): the course restarts', () => {
  assert.equal(reassignPlan([{ expiresAt: at(-DAY_MS) }], NOW), 'restart');
  assert.equal(reassignPlan([{ expiresAt: NOW }], NOW), 'restart');
  assert.equal(reassignPlan([{ expiresAt: at(-DAY_MS).toISOString() }], NOW), 'restart');
});

test('duplicates: restart only when every one has ended', () => {
  assert.equal(reassignPlan([{ expiresAt: at(-2 * DAY_MS) }, { expiresAt: at(-DAY_MS) }], NOW), 'restart');
  assert.equal(reassignPlan([{ expiresAt: at(-DAY_MS) }, { expiresAt: at(DAY_MS) }], NOW), 'active');
  assert.equal(reassignPlan([{ expiresAt: at(-DAY_MS) }, { expiresAt: null }], NOW), 'active');
});

// ── expired_course_rules.js ─────────────────────────────────────────────────
import { endedRun, runSnapshot } from '../course_assignments/expired_course_rules.js';

test('endedRun: no assignments → null', () => {
  assert.equal(endedRun([]), null);
});

test('endedRun: the latest assigned run gives the dates and organization', () => {
  const run = endedRun([
    { attemptedAt: at(-90 * DAY_MS), expiresAt: at(-60 * DAY_MS), organizationId: 'old' },
    { attemptedAt: at(-30 * DAY_MS), expiresAt: at(-DAY_MS), organizationId: 'org' },
  ]);
  assert.equal(run.assignedAt.getTime(), at(-30 * DAY_MS).getTime());
  assert.equal(run.expiresAt.getTime(), at(-DAY_MS).getTime());
  assert.equal(run.organizationId, 'org');
});

test('runSnapshot keeps the card figures of the report row', () => {
  const row = { progress: 50, status: 'in_progress', chapters: 4, chaptersDone: 2, quizzes: 3, quizPassed: 1, avgBestScore: 72,
    phases: { lessons: { done: 3, total: 6, status: 'in_progress' } }, course: 'Ignored', learnerId: 'x' };
  const snap = runSnapshot(row);
  assert.deepEqual({ ...snap, completedAt: undefined }, { progress: 50, status: 'in_progress', completedAt: undefined, chapters: 4, chaptersDone: 2,
    quizzes: 3, quizPassed: 1, avgBestScore: 72, phases: { lessons: { done: 3, total: 6, status: 'in_progress' } } });
  assert.equal(snap.completedAt, null);
  assert.equal('course' in snap, false);
});

test('runSnapshot without a report row: not started, 0%', () => {
  const snap = runSnapshot(null);
  assert.equal(snap.progress, 0);
  assert.equal(snap.status, 'not_started');
});
