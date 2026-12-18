import mongoose from 'mongoose';
import CourseCompletion from './course_completion.model.js';
import QuizAttempt from '../quiz_attempts/quiz_attempt.model.js';
import { loadCompletionFacts } from '../progress/course_progress.js';
import { certificateScore, certificateScoreOf } from './certificate_score.js';
import { ensureCertificateNo } from './certificate_number.js';
import { finalAssignmentResult } from './final_assignment.js';
import { getInvoiceCompany } from '../settings/invoice_company.service.js';
import { getInvoiceSignature } from '../settings/invoice_signature.service.js';

/**
 * Who signs the certificate (QA D4): the authorised signatory of Setting → Invoice Details —
 * the company name and its signature image (null when none is uploaded).
 */
async function certificateSignatory() {
  const [company, signature] = await Promise.all([
    getInvoiceCompany().catch(() => ({})),
    getInvoiceSignature().catch(() => null),
  ]);
  return { name: company?.company_name || '', signature: signature?.data_url || null };
}

const { ObjectId } = mongoose.Types;

/**
 * The chapters a certificate counts (QA C16/D11): the course's own chapters — not the Final
 * Course Assignment nor Bonus Content, which are chapters only in how they are stored.
 */
async function countedChapters(chapterIds = []) {
  const ids = chapterIds.map(id => String(id)).filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
  if (!ids.length) return 0;
  return mongoose.connection.db.collection('chapters').countDocuments({
    _id: { $in: ids }, isFinalAssignment: { $ne: true }, isBonus: { $ne: true },
  });
}

export const getCompletion = async ({ userId, courseId }) =>
  CourseCompletion.findOne({ userId, courseId }).lean();

export const listCompletions = async ({ userId }) =>
  CourseCompletion.find({ userId }).select('courseId completedAt score').lean();

/** The learner's submitted attempts on these quizzes (for the certificate score). */
const quizAttemptsOn = (userId, quizIds) => (quizIds.length
  ? QuizAttempt.find({ userId, topicId: { $in: quizIds }, status: { $ne: 'pending' } })
    .select('topicId totalScore answers.maxScore').lean()
  : Promise.resolve([]));

/**
 * Records the certificate the first time the course is completed — completed by the one
 * rule in progress/course_progress.js (every lesson video watched, every quiz passed and
 * every assignment approved). The certificate score is stamped on it (certificate_score.js).
 * An existing record is returned unchanged — the certificate is permanent.
 * @returns {Promise<{ record: object|null, reason?: string }>}
 */
export const markCourseComplete = async ({ userId, courseId }) => {
  const existing = await getCompletion({ userId, courseId });
  if (existing) return { record: existing };

  const facts = await loadCompletionFacts({ userIds: [userId], courseIds: [courseId] });
  // Same content the learner player shows: live chapters and their topics.
  const topics = facts.topics.filter(t => String(t.courseId) === String(courseId));
  const progress = facts.progressOf(userId, courseId);
  // A course with nothing to count (only Zoom sessions / documents) is completed by
  // opening it, as the player does.
  const done = progress.allDone || (facts.chapters.length > 0 && topics.length > 0 && progress.itemsTotal === 0);
  if (!done) return { record: null, reason: 'Course is not complete yet.' };

  const quizIds = facts.itemsOf(courseId).quizzes.map(id => new ObjectId(id));
  const score = certificateScore(await quizAttemptsOn(userId, quizIds), quizIds);
  const record = await CourseCompletion.findOneAndUpdate(
    { userId, courseId },
    {
      $setOnInsert: {
        userId, courseId,
        completedAt: new Date(),
        chapterIds: facts.chapters.map(c => c._id),
        topicIds: topics.map(t => t._id),
        score,
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();
  // The certificate's own number, from the moment it is issued.
  const certificateNo = await ensureCertificateNo(record);
  return { record: { ...record, certificate_no: certificateNo } };
};

/**
 * A learner's certificate for one course, as every viewer sees it — the learner on their
 * certificate page, the store owner and the super admin on theirs. Read-only: it never
 * records a completion (only the learner's own course / certificate page does that).
 * Completed / progress follow progress/course_progress.js; the score is the record's
 * stamped certificate score (certificate_score.js), or — finished but not recorded yet —
 * the same score worked out from the attempts.
 * @returns {Promise<{ completed: boolean, certified: boolean, certificateNo: string|null,
 *   signatory: { name: string, signature: string|null }|null, completedAt: Date|null, score: number|null,
 *   progress: number, itemsDone: number, itemsTotal: number, chapters: number,
 *   attempted: boolean, quizzesPassed: number, quizzesTotal: number, lastPassedAt: Date|null }>}
 */
export const getLearnerCourseStatus = async ({ userId, courseId }) => {
  const uid = new ObjectId(userId);
  const cid = new ObjectId(courseId);
  const facts = await loadCompletionFacts({ userIds: [uid], courseIds: [cid] });
  const record = facts.certificateOf(uid, cid);
  const progress = facts.progressOf(uid, cid);
  const quizIds = facts.itemsOf(cid).quizzes;
  const passed = facts.doneOf(uid, cid).passed;

  const attempts = await QuizAttempt.find({ userId: uid, courseId: cid })
    .select('topicId totalScore passed evaluatedAt createdAt answers.maxScore').lean();
  const quizSet = new Set(quizIds);
  let latestPassAt = null;
  for (const a of attempts) {
    if (!a.passed || !quizSet.has(String(a.topicId))) continue;
    const at = new Date(a.evaluatedAt || a.createdAt);
    if (!latestPassAt || at > latestPassAt) latestPassAt = at;
  }
  const completed = progress.completed;
  const score = record
    ? await certificateScoreOf(record)
    : (completed ? certificateScore(attempts, quizIds) : null);
  const [certificateNo, signatory] = await Promise.all([
    record ? ensureCertificateNo(record) : null,
    record || completed ? certificateSignatory() : null,
  ]);
  return {
    completed,
    certified: Boolean(record),
    // Printed on the certificate (QA D4): its own number (checked at /verify/<number>) and signatory.
    certificateNo,
    signatory,
    completedAt: record?.completedAt || (completed ? latestPassAt : null),
    score,
    // "Approved" when the course's Final Course Assignment is approved (QA D1), else null.
    finalAssignment: await finalAssignmentResult(uid, cid),
    progress: progress.percent,
    itemsDone: progress.itemsDone,
    itemsTotal: progress.itemsTotal,
    // The course's own chapters (not the Final Course Assignment nor Bonus Content) — as the
    // course had them when the certificate was earned.
    chapters: await countedChapters(record ? (record.chapterIds || []) : facts.chapters.map(c => c._id)),
    attempted: attempts.length > 0,
    quizzesPassed: quizIds.filter(id => passed.has(id)).length,
    quizzesTotal: quizIds.length,
    lastPassedAt: latestPassAt,
  };
};
