import QuizAttempt from './quiz_attempt.model.js';
import QuizLock, { VideoLock } from './quiz_lock.model.js';
import Topic from '../topics/topic.model.js';
import { normalizeQuizSettings } from './quiz_settings.js';
import { assertChapterLessonsWatched, assertCanAttemptQuiz, requireLessonRewatch } from './quiz_rules.js';
import { assertPreviousChaptersComplete } from '../chapters/chapter_gate.js';
import { refreshCertificateScore } from '../course_completions/certificate_score.js';
import { selectedQuestions } from '../quiz_questions/quiz_question.service.js';
import { requiredAnswers, quizBlockMessage, countedAnswers, isAnsweredEntry, marksFor, marksScored, totalScoreOf, JUDGE_SCALE } from './quiz_minimum.js';
import { scoreAnswer } from '../_helpers/answerScoring.js';
import { runningAttempt, claimAttempt, releaseAttempt, finishAttempt } from './quiz_draw.service.js';

// Answers are marked a few at a time: a quiz may ask many questions.
const JUDGES_AT_ONCE = 8;

async function mapInBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  }
  return out;
}

/** The quiz's settings, selected questions, how many it asks, and why it can't be started ('' = it can). */
async function loadQuiz(topicId) {
  const topic = await Topic.findById(topicId).select('quizSettings chapterId courseId').lean();
  const settings = normalizeQuizSettings(topic?.quizSettings);
  const pool = topic ? await selectedQuestions(topic) : [];
  const required = requiredAnswers(settings, pool.length);
  return { topic, settings, pool, required, message: quizBlockMessage({ available: pool.length, required }) };
}

/** For the learner's quiz start screen. No questions or expected answers are returned. */
export const getQuizAvailability = async ({ topicId }) => {
  const { pool, required, message } = await loadQuiz(topicId);
  return { available: pool.length, required, message };
};

const refused = message => Object.assign(new Error(message), { status: 403 });

export const submitAttempt = async ({ userId, topicId, courseId, chapterId, answers, timeTakenSec = null }) => {
  if (answers.length === 0) throw new Error('No answers submitted.');

  // The quiz's own settings (course builder → Settings tab) decide the pass mark and the
  // attempts before a pass; quiz_rules.js adds: lessons watched first, and one extra
  // attempt after passing (see there).
  const { topic, settings, message } = await loadQuiz(topicId);
  await assertPreviousChaptersComplete({ userId, topic });
  await assertChapterLessonsWatched({ userId, topic });
  // Read before the standing: an earlier submit is then either still holding this draw or already
  // counted as an attempt.
  const running = await runningAttempt({ userId, topicId });
  const standing = await assertCanAttemptQuiz({ userId, topicId, settings });

  // Marked over the questions drawn for this attempt (quiz_draw.js), never a list from the request.
  if (!running) throw refused(message || 'This quiz was not started, or was already submitted. Please start the quiz again.');
  const asked = running.questions;
  const counted = countedAnswers(answers, asked, asked.length);
  const answeredCount = counted.filter(isAnsweredEntry).length;
  // When the time limit runs out the quiz is submitted as it stands.
  const timedOut = settings.timeLimitSeconds > 0 && timeTakenSec >= settings.timeLimitSeconds;
  if (answeredCount < asked.length && !timedOut) {
    throw refused(`Answer all ${asked.length} questions before submitting the quiz (${answeredCount} answered).`);
  }

  if (!await claimAttempt(running.start)) throw refused('This quiz was already submitted.');
  let attempt;
  try {
    attempt = await evaluateAndSave({ userId, topicId, courseId, chapterId, counted, asked, settings, timeTakenSec });
  } catch (error) {
    // Nothing saved: let the learner send the answers again.
    await releaseAttempt(running.start)
      .catch(err => console.error('Could not release the quiz attempt:', err?.message || err));
    throw error;
  }
  await finishAttempt(running.start)
    .catch(err => console.error('Could not clear the quiz draw:', err?.message || err));
  return afterSubmit({ attempt, userId, topic, courseId, standing });
};

/** Marks the answers and saves the attempt. */
async function evaluateAndSave({ userId, topicId, courseId, chapterId, counted, asked, settings, timeTakenSec }) {
  // Every question asked shares the 100 marks equally.
  const marks = marksFor(counted.length);
  const withMax = counted.map((a, i) => ({ ...a, maxScore: marks[i] }));

  // The question and its expected answer come from the server, never from the request
  // (QA C19/D12: answers are judged against the expected answer; off-topic scores 0).
  const questionOf = new Map(asked.map(q => [String(q._id), q]));
  const evaluations = await mapInBatches(withMax, JUDGES_AT_ONCE, (a) => {
    const q = questionOf.get(String(a.questionId));
    return scoreAnswer({
      kind: 'quiz', questionText: q?.question || '', expectedAnswer: q?.answer || '',
      lessonContext: q?.lessonContext || '', userAnswer: a.userAnswer, maxScore: JUDGE_SCALE,
    });
  });

  const evaluated = withMax.map((a, i) => ({
    ...a,
    aiScore:    marksScored(evaluations[i].score, a.maxScore),
    aiFeedback: evaluations[i].feedback,
  }));

  const totalScore = totalScoreOf(evaluated);
  const passed = totalScore >= settings.passingGrade;

  const attempt = await QuizAttempt.create({
    userId, topicId, courseId, chapterId,
    answers: evaluated,
    totalScore,
    passed,
    passingGrade: settings.passingGrade,
    timeTakenSec,
    status: 'evaluated',
    evaluatedAt: new Date(),
  });
  return attempt;
}

/** What follows a saved attempt. */
async function afterSubmit({ attempt, userId, topic, courseId, standing }) {
  // A failed attempt (the quiz not passed yet): the learner must watch the complete lesson
  // video once more before the next attempt (quiz_rules.js requireLessonRewatch).
  const rewatchRequired = !attempt.passed && !standing.passed ? await requireLessonRewatch({ userId, topic }) : false;

  // The extra attempt after passing may improve the quiz's best score — and with it the
  // score on a certificate already earned (certificate_score.js). Use the topic's own
  // course; never fail the submitted attempt over it.
  await refreshCertificateScore({ userId, courseId: topic?.courseId || courseId })
    .catch(err => console.error('Certificate score refresh failed:', err?.message || err));

  return { ...attempt.toObject(), rewatchRequired };
};

export const getAttemptHistory = async ({ userId, topicId }) => {
  return await QuizAttempt.find({ userId, topicId })
    .select('totalScore passed createdAt')
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();
};

export const getAttemptsByCourse = async ({ userId, courseId, chapterId }) => {
  const query = { userId, courseId };
  if (chapterId) query.chapterId = chapterId;
  return await QuizAttempt.find(query)
    .populate('topicId',   'title')
    .populate('chapterId', 'title')
    .sort({ createdAt: -1 })
    .lean();
};

// `userIds` (a store owner's learners) limits the attempts to those learners; omit for all.
export const getAttemptsByCourseAdmin = async ({ courseId, userIds = null }) => {
  const query = { courseId };
  if (userIds) query.userId = { $in: userIds };
  return await QuizAttempt.find(query)
    .populate('userId',    'name email')
    .populate('topicId',   'title')
    .populate('chapterId', 'title')
    .sort({ createdAt: -1 })
    .lean();
};

// ── Quiz / video activity locks ──────────────────────────────────────────────
// The holding tab heartbeats every ~15s; a lock that misses a few beats lapses.
export const QUIZ_LOCK_TTL_MS = 45 * 1000;

const acquireLock = (Model, { userId, courseId, topicId, ownerId }) => Model.findOneAndUpdate(
  { userId, courseId },
  { userId, courseId, topicId, ownerId: ownerId || null, expiresAt: new Date(Date.now() + QUIZ_LOCK_TTL_MS) },
  { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
).lean();

// With ownerId, only that tab's lock is released — another tab may have taken
// it over since.
const releaseLock = (Model, { userId, courseId, ownerId }) =>
  Model.deleteOne(ownerId ? { userId, courseId, ownerId } : { userId, courseId });

// Active lock for this learner + course, or null. The TTL index only sweeps
// about once a minute, so expiry is also checked here.
const getLock = (Model, { userId, courseId }) =>
  Model.findOne({ userId, courseId, expiresAt: { $gt: new Date() } })
    .select('topicId ownerId expiresAt createdAt')
    .lean();

export const acquireQuizLock  = (args) => acquireLock(QuizLock, args);
export const releaseQuizLock  = (args) => releaseLock(QuizLock, args);
export const getQuizLock      = (args) => getLock(QuizLock, args);

// Quiz heartbeat. The most recent activity wins: if a lesson video of this
// course started playing in another tab/device after the quiz began, the quiz
// is cancelled — its lock is dropped and { cancelled: true } is returned so
// the quiz tab resets.
export const heartbeatQuizLock = async ({ userId, courseId, topicId, ownerId }) => {
  const [quizLock, videoLock] = await Promise.all([
    getLock(QuizLock, { userId, courseId }),
    getLock(VideoLock, { userId, courseId }),
  ]);
  const videoElsewhere = videoLock && (!ownerId || videoLock.ownerId !== ownerId);
  const quizStartedAt  = quizLock?.createdAt ? new Date(quizLock.createdAt).getTime() : Date.now();
  if (videoElsewhere && new Date(videoLock.createdAt).getTime() >= quizStartedAt - 1000) {
    await releaseLock(QuizLock, { userId, courseId, ownerId });
    return { cancelled: true };
  }
  const lock = await acquireLock(QuizLock, { userId, courseId, topicId, ownerId });
  return { cancelled: false, lock };
};

export const acquireVideoLock = (args) => acquireLock(VideoLock, args);
export const releaseVideoLock = (args) => releaseLock(VideoLock, args);
export const getVideoLock     = (args) => getLock(VideoLock, args);
