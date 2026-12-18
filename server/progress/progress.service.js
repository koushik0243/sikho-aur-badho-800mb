import mongoose from 'mongoose';
import Progress from './progress.model.js';
import { getLearnerCourseProgress } from './course_progress.js';
import { creditedWatchSeconds, completionThreshold } from './watch_credit.js';
import { lessonDurationSec } from './lesson_duration.js';

// A lesson video counts as watched only once it has been watched to the end (100%) —
// the chapter's quiz can't be taken before that. The watched time and the video's length
// are checked here, not taken from the player (watch_credit.js, lesson_duration.js).

export const updateProgress = async ({ userId, courseId, topicId, watchedSeconds, durationSeconds, lastPosition }) => {
  // Completion gates the next topic in the chapter, so it must never regress —
  // re-watching a finished video from the start reports a low watchedSeconds.
  const existing = await Progress.findOne({ userId, topicId }).select('watchedSeconds completed reportedAt updatedAt').lean();
  const duration = await lessonDurationSec(topicId, durationSeconds);
  const now = Date.now();
  const since = existing ? (existing.reportedAt || existing.updatedAt) : null;
  const bestWatched = creditedWatchSeconds({
    reportedSeconds: watchedSeconds,
    durationSeconds: duration,
    prevWatched: existing?.watchedSeconds || 0,
    sinceMs: since ? new Date(since).getTime() : null,
    nowMs: now,
  });
  const completed = existing?.completed === true
    || (duration > 0 && bestWatched >= completionThreshold(duration));
  // 100% only once completed: rounded down and at most 99% before that, so the learner is
  // never shown "100%" for a lesson that doesn't yet unlock the chapter's quiz.
  const watchedPct = duration > 0 ? Math.floor((bestWatched / duration) * 100) : 0;
  const pct = completed ? 100 : Math.min(99, watchedPct);
  // Where the player resumes: not past what has been counted as watched (until finished),
  // so resuming can't skip ahead either.
  const resumeAt = Math.max(0, Math.floor(Number(lastPosition ?? watchedSeconds) || 0));

  return await Progress.findOneAndUpdate(
    { userId, topicId },
    {
      userId, courseId, topicId,
      watchedSeconds:  bestWatched,
      durationSeconds: Math.floor(duration),
      percentage:      pct,
      lastPosition:    completed ? Math.min(resumeAt, Math.floor(duration) || resumeAt) : Math.min(resumeAt, bestWatched),
      completed,
      reportedAt:      new Date(now),
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  ).lean();
};

/**
 * A learner's progress on a course: the per-lesson watch records (`topics`, which the player
 * uses for each video) and the course completion figure. overallPercent is the ONE course
 * progress % shown everywhere (course_progress.js: lessons watched, quizzes passed and
 * assignments approved, out of all of them) — not watch time, which only covered the videos
 * already opened and ignored quizzes and assignments.
 */
export const getCourseProgress = async ({ userId, courseId }) => {
  const [records, progress] = await Promise.all([
    Progress.find({
      userId,
      courseId: new mongoose.Types.ObjectId(courseId),
    }).lean(),
    getLearnerCourseProgress({ userId, courseId }),
  ]);

  return {
    overallPercent: progress.percent,
    completed: progress.completed,
    itemsDone: progress.itemsDone,
    itemsTotal: progress.itemsTotal,
    chapters: progress.chapters,
    topics: records,
  };
};
