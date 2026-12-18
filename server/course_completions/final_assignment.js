import mongoose from 'mongoose';
import TopicActivity from '../topic_activity/topic_activity.model.js';
import { attemptState } from '../topic_activity/assignment_attempts.js';

/**
 * The certificate score is the average of the quizzes (certificate_score.js) — the final
 * assignment is reviewed by a person (approved / re-upload requested), so it has no mark to
 * average in (QA D1). Instead the certificate states the result: "Final assignment:
 * Approved" whenever the course has a final assignment and the learner's is approved.
 */

const { ObjectId } = mongoose.Types;
export const FINAL_ASSIGNMENT_APPROVED = 'Approved';

/**
 * @returns {Promise<'Approved'|null>} 'Approved' when the course has a Final Course Assignment
 *   and every assignment in it is approved for this learner; null otherwise (nothing to say)
 */
export async function finalAssignmentResult(userId, courseId) {
  const db = mongoose.connection.db;
  const course = new ObjectId(String(courseId));
  const chapterIds = await db.collection('chapters').distinct('_id', { courseId: course, isFinalAssignment: true, deletedAt: null });
  if (!chapterIds.length) return null;
  const topicIds = await db.collection('topics').distinct('_id', { chapterId: { $in: chapterIds }, video_type: 'assignment', deletedAt: null });
  if (!topicIds.length) return null;
  const records = await TopicActivity.find({ userId, topicId: { $in: topicIds }, type: 'assignment_done' }).lean();
  const approved = new Set(records.filter(r => attemptState(r) === 'approved').map(r => String(r.topicId)));
  return topicIds.every(id => approved.has(String(id))) ? FINAL_ASSIGNMENT_APPROVED : null;
}
