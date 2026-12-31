import QuizStart from './quiz_start.model.js';
import AptitudeAttempt from '../aptitude_attempts/aptitude_attempt.model.js';
import Course from '../courses/course.model.js';
import QuizQuestion from '../quiz_questions/quiz_question.model.js';
import { drawQuestions, isAptitudeLevel, shuffled } from './quiz_draw.js';

// A submit that never finished (the server stopped mid-marking) stops blocking after this long.
export const SUBMIT_STALE_MS = 5 * 60 * 1000;
const DUPLICATE_KEY = 11000;

// One draw per learner and quiz rests on the unique index, and production doesn't build indexes
// by itself (autoIndex is off there), so it is built before the first draw.
let indexed = null;
const ensureIndexes = () => (indexed ??= QuizStart.createIndexes().catch((error) => {
  indexed = null; // try again next time
  console.error('Could not build the quiz_starts index:', error?.message || error);
}));

const isSubmitting = start => Boolean(start.submittingAt) && Date.now() - new Date(start.submittingAt).getTime() < SUBMIT_STALE_MS;

/** The learner's level from the course's aptitude test; null when the course has none. */
async function aptitudeLevel({ userId, courseId }) {
  if (!courseId) return null;
  const course = await Course.findById(courseId).select('aptitudeEnabled').lean();
  if (!course?.aptitudeEnabled) return null;
  const attempt = await AptitudeAttempt.findOne({ userId, courseId }).sort({ createdAt: -1 }).select('level').lean();
  return isAptitudeLevel(attempt?.level) ? attempt.level : null;
}

/**
 * The questions of the learner's current attempt: the ones drawn earlier while they still fit
 * (all still selected, same number, same level) or are being marked, otherwise a new draw, which
 * is remembered. What is stored wins, so two tabs starting together get the same questions.
 */
export async function questionsForAttempt({ userId, topic, pool, count }) {
  await ensureIndexes();
  const level = await aptitudeLevel({ userId, courseId: topic.courseId });
  const key = { userId, topicId: topic._id };
  const byId = new Map(pool.map(q => [String(q._id), q]));
  const questionsOf = start => shuffled((start?.questionIds || []).map(id => byId.get(String(id))).filter(Boolean));

  const running = await QuizStart.findOne(key).lean();
  const fits = running && running.level === level && running.questionIds.length === count
    && running.questionIds.every(id => byId.has(String(id)));
  if (running && (fits || isSubmitting(running))) return questionsOf(running);

  const fields = {
    courseId: topic.courseId || null, level, submittingAt: null,
    questionIds: drawQuestions(pool, count, level).map(q => q._id),
  };
  if (running) {
    // Replace the draw that no longer fits, unless another request changed it meanwhile.
    await QuizStart.updateOne({ _id: running._id, updatedAt: running.updatedAt }, { $set: fields });
  } else {
    await QuizStart.updateOne(key, { $setOnInsert: fields }, { upsert: true })
      .catch((error) => { if (error?.code !== DUPLICATE_KEY) throw error; });
  }
  return questionsOf(await QuizStart.findOne(key).lean());
}

/**
 * The running attempt and its questions (with their expected answers), or null when the quiz
 * wasn't started. A question deleted since is left out.
 */
export async function runningAttempt({ userId, topicId }) {
  const start = await QuizStart.findOne({ userId, topicId }).lean();
  if (!start) return null;
  const questions = await QuizQuestion.find({ _id: { $in: start.questionIds }, deletedAt: null }).lean();
  return questions.length ? { start, questions } : null;
}

/**
 * Marks the attempt as being submitted; false when another submit has it. The draw stays until
 * the result is saved, so no new questions can be drawn while the answers are being marked.
 */
export const claimAttempt = async (start) => Boolean(await QuizStart.findOneAndUpdate(
  { _id: start._id, $or: [{ submittingAt: null }, { submittingAt: { $lt: new Date(Date.now() - SUBMIT_STALE_MS) } }] },
  { $set: { submittingAt: new Date() } },
).lean());

/** Lets the learner send the answers again after their result could not be saved. */
export const releaseAttempt = (start) => QuizStart.updateOne({ _id: start._id }, { $set: { submittingAt: null } });

/** The result is saved: the next attempt draws afresh. */
export const finishAttempt = (start) => QuizStart.deleteOne({ _id: start._id });
