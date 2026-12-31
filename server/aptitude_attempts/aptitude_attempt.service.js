import AptitudeAttempt from './aptitude_attempt.model.js';
import AptitudeStart from './aptitude_start.model.js';
import AptitudeQuestion from '../aptitude_questions/aptitude_question.model.js';
import Course from '../courses/course.model.js';
import { testEntries } from './aptitude_marking.js';
import { marksScored, totalScoreOf, JUDGE_SCALE } from '../quiz_attempts/quiz_minimum.js';
import { scoreAnswer } from '../_helpers/answerScoring.js';

const MAX_TEST_SECONDS = 86400;
const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });
const elapsedSince = (startedAt, now = Date.now()) =>
  Math.min(MAX_TEST_SECONDS, Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)));

/**
 * The learner's start of a course's aptitude test (QA G5/C15): { startedAt, elapsedSec,
 * questionIds } — the seconds the server counts since it started and the questions it started
 * with — or null when it hasn't been started.
 */
export async function getTestStart({ userId, courseId }) {
  const start = await AptitudeStart.findOne({ userId, courseId }).lean();
  if (!start || start.submittedAt) return null;
  return { startedAt: start.startedAt, elapsedSec: elapsedSince(start.startedAt), questionIds: start.questionIds || [] };
}

/**
 * Starts the test — or returns the start already recorded, so reopening the page resumes the
 * same clock. Refused (409) once the test was taken: it is taken once.
 */
export async function startTest({ userId, courseId }) {
  if (await AptitudeAttempt.exists({ userId, courseId })) throw conflict('You have already taken this aptitude test.');
  const questionIds = (await questionsOf(courseId, await selectedIdsOf(courseId))).map(q => q._id);
  const start = await AptitudeStart.findOneAndUpdate(
    { userId, courseId },
    { $setOnInsert: { startedAt: new Date(), submittedAt: null, questionIds } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  if (start.submittedAt) throw conflict('You have already taken this aptitude test.');
  return { startedAt: start.startedAt, elapsedSec: elapsedSince(start.startedAt), questionIds: start.questionIds || [] };
}

/**
 * Claims the one submission of the test. Returns { seconds since it started, questionIds it
 * started with } (nulls when it was started before start times were recorded). Throws 409 when
 * it was already submitted.
 */
async function claimSubmission({ userId, courseId }) {
  if (await AptitudeAttempt.exists({ userId, courseId })) throw conflict('You have already taken this aptitude test.');
  const now = new Date();
  const claimed = await AptitudeStart.findOneAndUpdate(
    { userId, courseId, submittedAt: null },
    { $set: { submittedAt: now } },
    { returnDocument: 'before' },
  ).lean();
  if (claimed) return { seconds: elapsedSince(claimed.startedAt, now.getTime()), questionIds: claimed.questionIds };
  if (await AptitudeStart.exists({ userId, courseId })) throw conflict('This aptitude test was already submitted.');
  return { seconds: null, questionIds: null }; // no start record (opened before start times were recorded): one submit still allowed
}

function computeLevel(score) {
  if (score <= 60) return 'beginner';
  if (score <= 80) return 'intermediate';
  return 'expert';
}

export const submitAttempt = async ({ userId, courseId, answers, timeTakenSec = null }) => {
  const n = answers.length;
  if (n === 0) throw new Error('No answers submitted.');
  // Taken once (QA G5/C15); the time taken is the server's, from the recorded start.
  const { seconds, questionIds } = await claimSubmission({ userId, courseId });
  try {
    return await evaluateAndSave({ userId, courseId, answers, questionIds, timeTakenSec: seconds ?? timeTakenSec });
  } catch (err) {
    // Not saved: let the learner send the answers again.
    await AptitudeStart.updateOne({ userId, courseId }, { $set: { submittedAt: null } }).catch(() => {});
    throw err;
  }
};

/** The questions the course's aptitude test asks today; none when it has no test. */
async function selectedIdsOf(courseId) {
  const course = await Course.findById(courseId).select('aptitudeEnabled aptitudeSelectedQuestionIds').lean();
  return course?.aptitudeEnabled ? course.aptitudeSelectedQuestionIds || [] : [];
}

/** Those of `ids` that are still questions of this course, with their expected answers. */
async function questionsOf(courseId, ids) {
  if (!ids.length) return [];
  return AptitudeQuestion.find({ _id: { $in: ids }, courseId, deletedAt: null }).select('question answer lessonContext').lean();
}

/**
 * The questions a submit is marked over: the ones the learner started with, else the course's
 * current ones. Looked up server-side, so the request never supplies them.
 */
async function testPool(courseId, startedIds) {
  const pool = await questionsOf(courseId, startedIds?.length ? startedIds : await selectedIdsOf(courseId));
  if (!pool.length) throw Object.assign(new Error('This course has no aptitude test.'), { statusCode: 400 });
  return pool;
}

async function evaluateAndSave({ userId, courseId, answers, questionIds, timeTakenSec }) {
  const pool = await testPool(courseId, questionIds);
  const withMax = testEntries(pool, answers);
  const contextOf = new Map(pool.map(q => [String(q._id), q.lessonContext || '']));

  const evaluations = await Promise.all(
    withMax.map(a => scoreAnswer({
      kind: 'aptitude', questionText: a.questionText, expectedAnswer: a.originalAnswer,
      lessonContext: contextOf.get(a.questionId), userAnswer: a.userAnswer, maxScore: JUDGE_SCALE,
    }))
  );

  const evaluated = withMax.map((a, i) => ({
    ...a,
    aiScore:    marksScored(evaluations[i].score, a.maxScore),
    aiFeedback: evaluations[i].feedback,
  }));

  const totalScore = totalScoreOf(evaluated);
  const level = computeLevel(totalScore);

  const attempt = await AptitudeAttempt.create({
    userId, courseId,
    answers: evaluated,
    totalScore,
    level,
    timeTakenSec,
    status: 'evaluated',
    evaluatedAt: new Date(),
  });

  return attempt;
}

export const listAttempts = async ({ userId, courseId }) => {
  const query = { userId };
  if (courseId) query.courseId = courseId;
  return await AptitudeAttempt.find(query)
    .populate('courseId', 'title')
    .sort({ createdAt: -1 })
    .lean();
};
