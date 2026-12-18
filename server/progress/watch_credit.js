// How much of a lesson video a progress report may count as watched (QA C5).
//
// The player reports the position it has reached about every 10 seconds while it plays.
// Nothing the browser sends can be trusted on its own — playback speed can be raised to
// 16x from the console and a report can be sent by hand — so the server allows a report
// to move the watched time forward by no more than the time that really passed since the
// previous report, at the fastest speed the player offers (10x), plus a little grace for
// timer and network jitter. A pause between reports counts for at most MAX_GAP_SECS, so
// leaving a lesson open does not bank time to skip ahead with later.
// A report that claims more is not refused: it is counted only up to that limit, and the
// rest is counted by later reports as the learner keeps watching.

export const MAX_PLAYBACK_RATE = 10;  // the player's fastest speed (learner course page SPEEDS)
export const GRACE_SECS = 15;
export const MAX_GAP_SECS = 5 * 60;
// A video counts as watched once it reaches its end; allow for rounding and for a browser
// reading the length a little shorter than ffmpeg does.
export const END_TOLERANCE_SECS = 2;

export const completionThreshold = (durationSeconds) => Math.max(0, durationSeconds - END_TOLERANCE_SECS);

/**
 * @param {object} input
 * @param {number} input.reportedSeconds  the position the player reports
 * @param {number} input.durationSeconds  the video's length (the server's, when it knows it)
 * @param {number} input.prevWatched      watched seconds already counted (0 for a first report)
 * @param {number|null} input.sinceMs     when the previous report was counted (null: none yet)
 * @param {number} input.nowMs
 * @returns {number} the watched seconds to keep: never below prevWatched
 */
export function creditedWatchSeconds({ reportedSeconds, durationSeconds, prevWatched = 0, sinceMs = null, nowMs }) {
  const duration = durationSeconds > 0 ? durationSeconds : Infinity;
  const reported = Math.min(Math.max(0, Math.floor(Number(reportedSeconds) || 0)), duration);
  const elapsedSecs = sinceMs == null ? 0 : Math.min(Math.max(0, (nowMs - sinceMs) / 1000), MAX_GAP_SECS);
  const allowed = prevWatched + elapsedSecs * MAX_PLAYBACK_RATE + GRACE_SECS;
  return Math.max(prevWatched, Math.floor(Math.min(reported, allowed, duration)));
}
