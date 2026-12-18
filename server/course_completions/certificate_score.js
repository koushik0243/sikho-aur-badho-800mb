import mongoose from 'mongoose';

// ── The score on a course certificate ───────────────────────────────────────
// ONE score per certificate, whoever looks at it (the learner, their store owner, a super
// admin) and wherever (certificate page and PDF, reports, achievements).
//
// It is the average of the learner's BEST score on each quiz of the course, as a whole %.
// A quiz's score is its best attempt because, once a quiz is passed, the learner may take
// it one more time and "the better of the two counts" (quiz_rules.js, the course player).
// Each quiz's best is rounded to a whole % first — the figure shown for that quiz — and the
// average of those is rounded again, so anyone can check it from the quiz scores shown.
// A course without quizzes has no score (shown as "—").
//
// The score is stamped on the course_completions record when the certificate is issued
// (only the quizzes the course held then count), and refreshed when a later attempt
// improves a quiz. Every viewer reads that stamp; a record from before the stamp existed
// is scored by the same function (scripts/backfill-certificate-scores.mjs stamps those).

const { ObjectId } = mongoose.Types;

/** An attempt's score in %: totalScore out of the answers' max marks (100 on every current quiz). */
export const attemptPct = (a) => {
  const max = (a?.answers || []).reduce((s, x) => s + (Number(x.maxScore) || 0), 0);
  const score = Number(a?.totalScore) || 0;
  return max > 0 ? Math.min(100, (score / max) * 100) : score;
};

/**
 * Each quiz's best score as a whole %.
 * @param {Array<{ topicId: any, totalScore?: number, answers?: Array }>} attempts submitted attempts
 * @param {Iterable<any>|null} [quizIds] only these quizzes count (null = every quiz attempted)
 * @returns {Map<string, number>} quiz topic id → best score
 */
export function bestQuizScores(attempts = [], quizIds = null) {
  const only = quizIds ? new Set([...quizIds].map(String)) : null;
  const best = new Map();
  for (const a of attempts) {
    const id = String(a.topicId?._id || a.topicId || '');
    if (!id || (only && !only.has(id))) continue;
    best.set(id, Math.max(best.get(id) ?? 0, Math.round(attemptPct(a))));
  }
  return best;
}

/** The average of whole-% scores, rounded to a whole %; null when there are none. */
export function averageScore(scores = []) {
  const list = [...scores].filter(v => Number.isFinite(v));
  return list.length ? Math.round(list.reduce((s, v) => s + v, 0) / list.length) : null;
}

/** The certificate score from a learner's attempts on the course's quizzes. */
export const certificateScore = (attempts, quizIds = null) => averageScore(bestQuizScores(attempts, quizIds).values());

// ── Database ────────────────────────────────────────────────────────────────

const oid = (v) => new ObjectId(String(v));

/** The quizzes a certificate covers: the quiz topics the course held when it was issued. */
async function certificateQuizIds(record) {
  const ids = (record?.topicIds || []).map(String).filter(ObjectId.isValid).map(oid);
  if (!ids.length) return [];
  const quizzes = await mongoose.connection.db.collection('topics')
    .find({ _id: { $in: ids }, video_type: { $regex: /^\s*quiz\s*$/i } }).project({ _id: 1 }).toArray();
  return quizzes.map(q => q._id);
}

/**
 * Scores a certificate record from the learner's attempts (does not save it).
 * @param {{ userId: any, topicIds?: any[] }} record a course_completions record
 * @returns {Promise<number|null>}
 */
export async function scoreCertificate(record) {
  const quizIds = await certificateQuizIds(record);
  if (!quizIds.length) return null;
  const attempts = await mongoose.connection.db.collection('quiz_attempts')
    .find({ userId: oid(record.userId), topicId: { $in: quizIds }, status: { $ne: 'pending' } })
    .project({ topicId: 1, totalScore: 1, 'answers.maxScore': 1 }).toArray();
  return certificateScore(attempts, quizIds);
}

/** The record's score: the stamp, or (a record from before the stamp) the same score worked out now. */
export const certificateScoreOf = async (record) => {
  if (!record) return null;
  return record.score !== undefined ? record.score : scoreCertificate(record);
};

/**
 * Re-scores a learner's certificate for a course after a quiz attempt, so an improved
 * quiz shows on the certificate too. Does nothing when there is no certificate yet.
 * @returns {Promise<number|null|undefined>} the new score (undefined = no certificate)
 */
export async function refreshCertificateScore({ userId, courseId }) {
  if (!ObjectId.isValid(String(userId)) || !ObjectId.isValid(String(courseId))) return undefined;
  const completions = mongoose.connection.db.collection('course_completions');
  const record = await completions.findOne({ userId: oid(userId), courseId: oid(courseId) });
  if (!record) return undefined;
  const score = await scoreCertificate(record);
  if (record.score !== score) await completions.updateOne({ _id: record._id }, { $set: { score } });
  return score;
}
