import mongoose from 'mongoose';
import Progress from './progress.model.js';

// A lesson video counts as watched only once it has been watched to the end (100%) —
// the chapter's quiz can't be taken before that. The player reports whole seconds
// (and the full duration when the video ends), so allow one second for rounding.
const END_TOLERANCE_SECS = 1;

function completionThreshold(durationSeconds) {
  return Math.max(0, durationSeconds - END_TOLERANCE_SECS);
}

export const updateProgress = async ({ userId, courseId, topicId, watchedSeconds, durationSeconds, lastPosition }) => {
  // Completion gates the next topic in the chapter, so it must never regress —
  // re-watching a finished video from the start reports a low watchedSeconds.
  const existing = await Progress.findOne({ userId, topicId }).select('watchedSeconds completed').lean();
  const bestWatched = Math.max(Math.floor(watchedSeconds), existing?.watchedSeconds || 0);
  const completed = existing?.completed === true
    || (durationSeconds > 0 && bestWatched >= completionThreshold(durationSeconds));
  // 100% only once completed: rounded down and at most 99% before that, so the learner is
  // never shown "100%" for a lesson that doesn't yet unlock the chapter's quiz.
  const watchedPct = durationSeconds > 0 ? Math.floor((bestWatched / durationSeconds) * 100) : 0;
  const pct = completed ? 100 : Math.min(99, watchedPct);

  return await Progress.findOneAndUpdate(
    { userId, topicId },
    {
      userId, courseId, topicId,
      watchedSeconds:  bestWatched,
      durationSeconds: Math.floor(durationSeconds),
      percentage:      pct,
      lastPosition:    Math.floor(lastPosition ?? watchedSeconds),
      completed,
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  ).lean();
};

export const getCourseProgress = async ({ userId, courseId }) => {
  const records = await Progress.find({
    userId,
    courseId: new mongoose.Types.ObjectId(courseId),
  }).lean();

  const totalDuration = records.reduce((s, r) => s + (r.durationSeconds || 0), 0);
  const totalWatched  = records.reduce((s, r) => s + Math.min(r.watchedSeconds || 0, r.durationSeconds || 0), 0);
  const overallPercent = totalDuration > 0 ? Math.min(100, Math.round((totalWatched / totalDuration) * 100)) : 0;

  return { overallPercent, topics: records };
};
