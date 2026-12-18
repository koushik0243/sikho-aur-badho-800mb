import { allVideos, isHomeworkDone } from './topic_activity.model.js';

// Homework is reviewed in attempts. Attempt 1 is every video the learner sends until a
// reviewer decides. "Rejected" closes that attempt and opens the next one: the learner
// uploads again (with a fresh "How many videos can upload?" allowance), and the rejected
// videos, their comments and the decision all stay on the record as history.
// "Approved" closes the homework for good. The latest attempt is what counts.
//
// Records saved before attempts existed keep working: their videos have no `attempt`
// (= attempt 1) and only the latest decision is in `review` (no `reviews` list).

/** The attempt a video belongs to (older videos have none = attempt 1). */
export const videoAttempt = (v) => (Number.isInteger(v?.attempt) && v.attempt >= 1 ? v.attempt : 1);

/** The highest attempt that has a video (0 when nothing was uploaded). */
export const latestVideoAttempt = (r) => allVideos(r).reduce((m, v) => Math.max(m, videoAttempt(v)), 0);

/**
 * Every Approved / Rejected decision on the homework, oldest first, each with its attempt.
 * Older records only kept the latest decision (`review`), so that one is all there is.
 */
export function reviewHistory(r) {
  if (Array.isArray(r?.reviews) && r.reviews.length) {
    return r.reviews.map(rv => ({ ...rv, attempt: Number.isInteger(rv.attempt) && rv.attempt >= 1 ? rv.attempt : 1 }));
  }
  const rv = r?.review;
  if (rv && (rv.status === 'approved' || rv.status === 'reupload')) return [{ ...rv, attempt: latestVideoAttempt(r) || 1 }];
  return [];
}

/** The attempt the learner is on now: one after the last rejected attempt. */
export function currentAttempt(r) {
  const rejected = reviewHistory(r).filter(rv => rv.status === 'reupload').map(rv => rv.attempt);
  return rejected.length ? Math.max(...rejected) + 1 : 1;
}

/** The videos of one attempt, each with its place in the whole list (`index`, 0-based). */
export const attemptVideos = (r, attempt) => allVideos(r)
  .map((v, index) => ({ v, index }))
  .filter(x => videoAttempt(x.v) === attempt);

/**
 * Where the homework stands:
 *   approved — complete (a reviewer approved it, or an old pre-video "Mark as Done")
 *   pending  — the current attempt has videos, waiting for the reviewer
 *   rejected — the last attempt was rejected and nothing new is uploaded yet
 *   open     — nothing sent yet
 */
export function attemptState(r) {
  if (isHomeworkDone(r)) return 'approved';
  if (attemptVideos(r, currentAttempt(r)).length > 0) return 'pending';
  return currentAttempt(r) > 1 ? 'rejected' : 'open';
}

const videosWord = (n) => (n === 1 ? 'the video' : `all ${n} videos`);

/**
 * Can the learner upload a video now? Yes until the homework is approved, as long as the
 * current attempt is under the video limit. While an attempt waits for review the learner
 * may add videos to it (up to the limit); a new attempt opens only after a rejection.
 * @returns {{ ok: true, attempt: number, used: number, newAttempt: boolean } | { ok: false, message: string }}
 */
export function uploadCheck(r, limit) {
  const state = attemptState(r);
  if (state === 'approved') return { ok: false, message: 'This assignment is already complete.' };
  const attempt = currentAttempt(r);
  const used = attemptVideos(r, attempt).length;
  if (used >= limit) {
    return { ok: false, message: `You have uploaded ${videosWord(limit)} allowed for this attempt. Please wait for your reviewer's decision.` };
  }
  return { ok: true, attempt, used, newAttempt: state === 'rejected' };
}

/**
 * Can a reviewer give this final decision now, and which attempt does it close?
 * Approve: any time until approved (even with no video). Reject: only an attempt that has
 * videos waiting — a rejected attempt can't be rejected again before the learner re-uploads.
 * @returns {{ ok: true, attempt: number } | { ok: false, message: string }}
 */
export function reviewCheck(r, status) {
  const state = attemptState(r);
  if (state === 'approved') return { ok: false, message: 'This assignment is already approved — it can no longer be changed.' };
  const attempt = currentAttempt(r);
  if (status === 'reupload') {
    if (state === 'rejected') return { ok: false, message: 'This attempt was already rejected — the learner has been asked to upload again.' };
    if (state === 'open') return { ok: false, message: 'The learner has not uploaded a video yet — there is nothing to reject.' };
    return { ok: true, attempt };
  }
  // A video the reviewer marked Rejected must be approved (or the assignment rejected) first.
  if (state === 'pending') {
    const rejected = rejectedVideoNumbers(r);
    if (rejected.length) {
      return { ok: false, message: `${rejected.length === 1 ? `Video ${rejected[0]} is` : `Videos ${rejected.join(', ')} are`} marked Rejected. Approve ${rejected.length === 1 ? 'it' : 'them'} first, or reject the assignment.` };
    }
  }
  // Approving after a rejection (before a re-upload) approves the attempt that was rejected.
  return { ok: true, attempt: state === 'rejected' ? attempt - 1 : attempt };
}

/** The numbers (1-based) of the current attempt's videos the reviewer has marked Rejected. */
export function rejectedVideoNumbers(r) {
  const attempt = currentAttempt(r);
  return allVideos(r)
    .map((v, i) => ({ v, n: i + 1 }))
    .filter(({ v }) => videoAttempt(v) === attempt && v.decision?.status === 'rejected')
    .map(({ n }) => n);
}

/**
 * Can a reviewer mark video `n` Approved / Rejected now? Same limits as commenting, and not
 * once the attempt was rejected (the learner has been asked to upload again).
 * @returns {string} why not, or '' when allowed
 */
export function videoDecisionProblem(r, n) {
  const problem = videoEditProblem(r, n);
  if (problem) return problem;
  if (attemptState(r) === 'rejected') return 'This attempt was already rejected — the learner has been asked to upload again.';
  return '';
}

/**
 * Can a reviewer still comment on / approve / reject video `n` (1-based)? Only videos of
 * the latest attempt that has videos — earlier attempts are reviewed history.
 * @returns {string} why not, or '' when allowed
 */
export function videoEditProblem(r, n) {
  const list = allVideos(r);
  if (!Number.isInteger(n) || n < 1 || n > list.length) return 'Video not found.';
  if (attemptState(r) === 'approved') return 'This assignment is already approved — its videos can no longer be changed.';
  if (videoAttempt(list[n - 1]) < latestVideoAttempt(r)) return 'This video is from an earlier attempt that was already reviewed — it is kept as history and can no longer be changed.';
  return '';
}

/**
 * Can the learner delete video `n` (1-based)? Only a video of the current attempt while it
 * waits for review — reviewed videos are kept as history.
 * @returns {string} why not, or '' when allowed
 */
export function deleteProblem(r, n) {
  const list = allVideos(r);
  if (!Number.isInteger(n) || n < 1 || n > list.length) return 'Video not found.';
  if (attemptState(r) === 'approved') return 'This assignment is approved — its videos can no longer be changed.';
  if (videoAttempt(list[n - 1]) !== currentAttempt(r)) return 'This video was already reviewed — it is kept in your assignment history.';
  return '';
}
