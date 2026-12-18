import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  videoAttempt, reviewHistory, currentAttempt, attemptState, uploadCheck, reviewCheck,
  videoEditProblem, deleteProblem,
} from '../topic_activity/assignment_attempts.js';

const vid = (file, attempt) => ({ file, ...(attempt ? { attempt } : {}) });
const rev = (status, attempt) => ({ status, note: '', reviewerName: 'R', ...(attempt ? { attempt } : {}) });

// ── Records in the shape saved before attempts existed ───────────────────────
test('old video with no attempt counts as attempt 1', () => {
  assert.equal(videoAttempt({ file: 'a.mp4' }), 1);
  assert.equal(videoAttempt({ file: 'a.mp4', attempt: 3 }), 3);
  assert.equal(videoAttempt(null), 1);
});

test('old record: its single latest decision is the whole history', () => {
  const old = { videos: [vid('a')], review: rev('reupload') };
  assert.deepEqual(reviewHistory(old).map(r => [r.status, r.attempt]), [['reupload', 1]]);
  assert.equal(currentAttempt(old), 2);
  assert.equal(attemptState(old), 'rejected');
});

test('old record with only `submission` (no videos list) still works', () => {
  const old = { submission: vid('a'), review: rev('pending') };
  assert.equal(attemptState(old), 'pending');
  assert.equal(reviewHistory(old).length, 0); // "waiting" is not a decision
});

test('old "Mark as Done" (no video, no review) stays complete', () => {
  assert.equal(attemptState({ submission: null, review: null }), 'approved');
});

// ── Where the homework stands ────────────────────────────────────────────────
test('no record yet: open, attempt 1', () => {
  assert.equal(attemptState(null), 'open');
  assert.equal(currentAttempt(null), 1);
});

test('after a rejection the next attempt opens; its upload makes it pending again', () => {
  const rejected = { videos: [vid('a', 1)], review: rev('reupload', 1), reviews: [rev('reupload', 1)] };
  assert.equal(attemptState(rejected), 'rejected');
  assert.equal(currentAttempt(rejected), 2);
  const resent = { ...rejected, videos: [vid('a', 1), vid('b', 2)], review: rev('pending', 2) };
  assert.equal(attemptState(resent), 'pending');
  assert.equal(currentAttempt(resent), 2);
});

test('history keeps every decision, oldest first', () => {
  const r = { videos: [vid('a', 1), vid('b', 2)], review: rev('approved', 2), reviews: [rev('reupload', 1), rev('approved', 2)] };
  assert.deepEqual(reviewHistory(r).map(x => `${x.attempt}:${x.status}`), ['1:reupload', '2:approved']);
  assert.equal(attemptState(r), 'approved');
});

// ── Can the learner upload now? ──────────────────────────────────────────────
test('upload: first video is allowed', () => {
  assert.deepEqual(uploadCheck(null, 1), { ok: true, attempt: 1, used: 0, newAttempt: false });
});

test('upload: closed while the attempt is pending and at its limit', () => {
  const r = { videos: [vid('a', 1)], review: rev('pending', 1) };
  const res = uploadCheck(r, 1);
  assert.equal(res.ok, false);
  assert.match(res.message, /wait for your reviewer/);
});

test('upload: more videos can join a pending attempt up to the limit', () => {
  const r = { videos: [vid('a', 1)], review: rev('pending', 1) };
  assert.equal(uploadCheck(r, 3).ok, true);
  assert.equal(uploadCheck(r, 3).attempt, 1);
});

test('upload: reopened after a rejection, with a fresh allowance (old videos do not count)', () => {
  const r = { videos: [vid('a', 1)], review: rev('reupload', 1), reviews: [rev('reupload', 1)] };
  assert.deepEqual(uploadCheck(r, 1), { ok: true, attempt: 2, used: 0, newAttempt: true });
});

test('upload: reopened after rejection for an old record at its total limit', () => {
  const old = { videos: [vid('a'), vid('b')], review: rev('reupload') };
  const res = uploadCheck(old, 2);
  assert.equal(res.ok, true);
  assert.equal(res.attempt, 2);
});

test('upload: closed once approved', () => {
  const r = { videos: [vid('a', 1)], review: rev('approved', 1), reviews: [rev('approved', 1)] };
  assert.deepEqual(uploadCheck(r, 5), { ok: false, message: 'This assignment is already complete.' });
});

// ── Reviewer's final decision ────────────────────────────────────────────────
test('review: reject a pending attempt closes that attempt', () => {
  const r = { videos: [vid('a', 1), vid('b', 2)], review: rev('pending', 2), reviews: [rev('reupload', 1)] };
  assert.deepEqual(reviewCheck(r, 'reupload'), { ok: true, attempt: 2 });
});

test('review: cannot reject twice before the learner re-uploads', () => {
  const r = { videos: [vid('a', 1)], review: rev('reupload', 1), reviews: [rev('reupload', 1)] };
  assert.equal(reviewCheck(r, 'reupload').ok, false);
});

test('review: cannot reject when nothing was uploaded', () => {
  assert.equal(reviewCheck(null, 'reupload').ok, false);
});

test('review: approving after a rejection (no re-upload) approves the rejected attempt', () => {
  const r = { videos: [vid('a', 1)], review: rev('reupload', 1), reviews: [rev('reupload', 1)] };
  assert.deepEqual(reviewCheck(r, 'approved'), { ok: true, attempt: 1 });
});

test('review: approve without any video is still allowed', () => {
  assert.deepEqual(reviewCheck(null, 'approved'), { ok: true, attempt: 1 });
});

test('review: nothing can change once approved', () => {
  const r = { videos: [vid('a', 1)], review: rev('approved', 1), reviews: [rev('approved', 1)] };
  assert.equal(reviewCheck(r, 'approved').ok, false);
  assert.equal(reviewCheck(r, 'reupload').ok, false);
});

// ── Per-video comments / decisions and deletes ───────────────────────────────
test('reviewer can edit only the latest attempt\'s videos', () => {
  const r = { videos: [vid('a', 1), vid('b', 2)], review: rev('pending', 2), reviews: [rev('reupload', 1)] };
  assert.match(videoEditProblem(r, 1), /earlier attempt/);
  assert.equal(videoEditProblem(r, 2), '');
  assert.equal(videoEditProblem(r, 3), 'Video not found.');
});

test('reviewer can still comment on a just-rejected attempt before the re-upload', () => {
  const r = { videos: [vid('a', 1)], review: rev('reupload', 1), reviews: [rev('reupload', 1)] };
  assert.equal(videoEditProblem(r, 1), '');
});

test('learner can delete only a waiting video of the current attempt', () => {
  const r = { videos: [vid('a', 1), vid('b', 2)], review: rev('pending', 2), reviews: [rev('reupload', 1)] };
  assert.match(deleteProblem(r, 1), /history/);
  assert.equal(deleteProblem(r, 2), '');
  const rejected = { videos: [vid('a', 1)], review: rev('reupload', 1), reviews: [rev('reupload', 1)] };
  assert.match(deleteProblem(rejected, 1), /history/);
});

// Per-video Approve / Reject marks (before the assignment's final decision).
import { rejectedVideoNumbers, videoDecisionProblem } from '../topic_activity/assignment_attempts.js';

const withMarks = (...marks) => ({
  submission: { file: 'x' },
  videos: marks.map(status => ({ attempt: 1, decision: status ? { status } : null })),
  review: undefined,
});

test('the videos marked Rejected are listed, and block approving the assignment', () => {
  const r = withMarks('approved', 'rejected', null, 'rejected');
  assert.deepEqual(rejectedVideoNumbers(r), [2, 4]);
  const check = reviewCheck(r, 'approved');
  assert.equal(check.ok, false);
  assert.match(check.message, /Videos 2, 4 are marked Rejected/);
  assert.equal(reviewCheck(r, 'reupload').ok, true);          // the assignment can still be rejected
  assert.equal(reviewCheck(withMarks('approved', null), 'approved').ok, true);
});

test('a video can be marked while the attempt waits, not after the attempt was decided', () => {
  assert.equal(videoDecisionProblem(withMarks(null, null), 2), '');
  assert.match(videoDecisionProblem(withMarks(null), 3), /not found/i);
  const approved = { ...withMarks('approved'), review: { status: 'approved', attempt: 1 } };
  assert.match(videoDecisionProblem(approved, 1), /already approved/);
});
