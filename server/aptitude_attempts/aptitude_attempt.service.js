import AptitudeAttempt from './aptitude_attempt.model.js';
import AptitudeStart from './aptitude_start.model.js';
import AptitudeQuestion from '../aptitude_questions/aptitude_question.model.js';
import { scoreAnswer } from '../_helpers/answerScoring.js';

const MAX_TEST_SECONDS = 86400;
const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });
const elapsedSince = (startedAt, now = Date.now()) =>
  Math.min(MAX_TEST_SECONDS, Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000)));

/**
 * The learner's start of a course's aptitude test (QA G5/C15): { startedAt, elapsedSec } — the
 * seconds the server counts since it started — or null when it hasn't been started.
 */
export async function getTestStart({ userId, courseId }) {
  const start = await AptitudeStart.findOne({ userId, courseId }).lean();
  if (!start || start.submittedAt) return null;
  return { startedAt: start.startedAt, elapsedSec: elapsedSince(start.startedAt) };
}

/**
 * Starts the test — or returns the start already recorded, so reopening the page resumes the
 * same clock. Refused (409) once the test was taken: it is taken once.
 */
export async function startTest({ userId, courseId }) {
  if (await AptitudeAttempt.exists({ userId, courseId })) throw conflict('You have already taken this aptitude test.');
  const start = await AptitudeStart.findOneAndUpdate(
    { userId, courseId },
    { $setOnInsert: { startedAt: new Date(), submittedAt: null } },
    { upsert: true, returnDocument: 'after' },
  ).lean();
  if (start.submittedAt) throw conflict('You have already taken this aptitude test.');
  return { startedAt: start.startedAt, elapsedSec: elapsedSince(start.startedAt) };
}

/**
 * Claims the one submission of the test. Returns the seconds since it started (null when it
 * was started before start times were recorded). Throws 409 when it was already submitted.
 */
async function claimSubmission({ userId, courseId }) {
  if (await AptitudeAttempt.exists({ userId, courseId })) throw conflict('You have already taken this aptitude test.');
  const now = new Date();
  const claimed = await AptitudeStart.findOneAndUpdate(
    { userId, courseId, submittedAt: null },
    { $set: { submittedAt: now } },
    { returnDocument: 'before' },
  ).lean();
  if (claimed) return elapsedSince(claimed.startedAt, now.getTime());
  if (await AptitudeStart.exists({ userId, courseId })) throw conflict('This aptitude test was already submitted.');
  return null; // no start record (opened before start times were recorded): one submit still allowed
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
  const serverSeconds = await claimSubmission({ userId, courseId });
  try {
    return await evaluateAndSave({ userId, courseId, answers, timeTakenSec: serverSeconds ?? timeTakenSec });
  } catch (err) {
    // Not saved: let the learner send the answers again.
    await AptitudeStart.updateOne({ userId, courseId }, { $set: { submittedAt: null } }).catch(() => {});
    throw err;
  }
};

async function evaluateAndSave({ userId, courseId, answers, timeTakenSec }) {
  const n = answers.length;

  // Look up question text + the expected answer server-side — never trust these
  // from the client, since the learner must not be able to see/tamper with the
  // reference answer before (or while) answering.
  const questionIds = answers.map(a => a.questionId);
  const questions = await AptitudeQuestion.find({ _id: { $in: questionIds } })
    .select('question answer')
    .lean();
  const questionMap = new Map(questions.map(q => [String(q._id), q]));

  const base = Math.floor(100 / n);
  const remainder = 100 - base * n;

  const withMax = answers.map((a, i) => {
    const q = questionMap.get(String(a.questionId));
    return {
      questionId: a.questionId,
      questionText: q?.question || '',
      originalAnswer: q?.answer || '',
      userAnswer: a.userAnswer || '',
      status: a.status || 'skipped',
      maxScore: i === n - 1 ? base + remainder : base,
    };
  });

  const evaluations = await Promise.all(
    withMax.map(a => scoreAnswer({
      kind: 'aptitude', questionText: a.questionText, expectedAnswer: a.originalAnswer, userAnswer: a.userAnswer, maxScore: a.maxScore,
    }))
  );

  const evaluated = withMax.map((a, i) => ({
    ...a,
    aiScore:    evaluations[i].score,
    aiFeedback: evaluations[i].feedback,
  }));

  const totalScore = Math.min(100, Math.round(evaluated.reduce((s, a) => s + a.aiScore, 0)));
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
