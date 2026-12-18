import mongoose from 'mongoose';
import TopicActivity from './topic_activity.model.js';
import { attemptState, attemptVideos, currentAttempt } from './assignment_attempts.js';
import { notify, storeOwnerRecipients, superAdminRecipients } from '../notifications/notification.service.js';
import { layoutEmail, escapeHtml } from '../notifications/email_templates.js';

// Assignment videos waiting for review (QA D6): the reviewers' queue, and the notice a
// reviewer gets when a learner uploads.

const { ObjectId } = mongoose.Types;
const ids = (list) => [...new Set(list.filter(Boolean).map(String))].filter(ObjectId.isValid).map(id => new ObjectId(id));
const byId = (docs) => new Map(docs.map(d => [String(d._id), d]));

/** Where each reviewer opens a learner's assignment for review. */
export function reviewLinks({ learnerId, orgId, courseId, chapterId }) {
  const qs = new URLSearchParams({ learnerId: String(learnerId), courseId: String(courseId || ''), chapterId: String(chapterId || '') });
  const adminQs = new URLSearchParams({ learnerId: String(learnerId), orgId: String(orgId || ''), courseId: String(courseId || ''), chapterId: String(chapterId || '') });
  return {
    owner: `/storeowner/assignment-result?${qs}`,
    superadmin: `/superadmin/assignment-result/review?${adminQs}`,
  };
}

/**
 * Everything waiting for review, oldest upload first. A super admin sees every organization;
 * a store owner only their own learners.
 * @param {{ role: 'superadmin'|'owner', orgId?: string }} who
 * @returns {Promise<{ count: number, items: object[] }>}
 */
export async function listReviewQueue(who) {
  const db = mongoose.connection.db;
  const filter = {
    type: 'assignment_done',
    'review.status': { $ne: 'approved' },
    $or: [{ 'videos.0': { $exists: true } }, { submission: { $ne: null } }],
  };
  if (who.role === 'owner') {
    const learners = await db.collection('users').distinct('_id', {
      user_type: 'employee', deletedAt: null, orgId: { $in: [new ObjectId(who.orgId), who.orgId] },
    });
    filter.userId = { $in: learners };
  }
  const waiting = (await TopicActivity.find(filter).lean()).filter(r => attemptState(r) === 'pending');
  if (!waiting.length) return { count: 0, items: [] };

  const [topics, users] = await Promise.all([
    db.collection('topics').find({ _id: { $in: ids(waiting.map(r => r.topicId)) }, deletedAt: null })
      .project({ title: 1, chapterId: 1, courseId: 1 }).toArray(),
    db.collection('users').find({ _id: { $in: ids(waiting.map(r => r.userId)) }, deletedAt: null })
      .project({ name: 1, email: 1, orgId: 1 }).toArray(),
  ]);
  const topicOf = byId(topics);
  const userOf = byId(users);
  const [courses, chapters, orgs] = await Promise.all([
    db.collection('courses').find({ _id: { $in: ids(topics.map(t => t.courseId)) } }).project({ title: 1 }).toArray(),
    db.collection('chapters').find({ _id: { $in: ids(topics.map(t => t.chapterId)) } }).project({ title: 1 }).toArray(),
    db.collection('organizations').find({ _id: { $in: ids(users.map(u => u.orgId)) } }).project({ org_name: 1 }).toArray(),
  ]);
  const courseOf = byId(courses);
  const chapterOf = byId(chapters);
  const orgOf = byId(orgs);

  const items = waiting.flatMap((r) => {
    const topic = topicOf.get(String(r.topicId));
    const learner = userOf.get(String(r.userId));
    if (!topic || !learner) return []; // deleted assignment or learner
    const attempt = currentAttempt(r);
    const videos = attemptVideos(r, attempt);
    const lastUploadAt = videos.reduce((t, v) => Math.max(t, new Date(v.uploadedAt || 0).getTime()), 0) || null;
    const where = { learnerId: learner._id, orgId: learner.orgId, courseId: topic.courseId, chapterId: topic.chapterId };
    return [{
      recordId: r._id,
      learnerId: learner._id,
      learnerName: learner.name || learner.email || 'Learner',
      orgId: learner.orgId || null,
      orgName: orgOf.get(String(learner.orgId))?.org_name || '',
      courseId: topic.courseId,
      courseTitle: courseOf.get(String(topic.courseId))?.title || 'Course',
      chapterId: topic.chapterId,
      chapterTitle: chapterOf.get(String(topic.chapterId))?.title || 'Chapter',
      topicId: topic._id,
      topicTitle: topic.title || 'Assignment',
      attempt,
      videos: videos.length,
      lastUploadAt: lastUploadAt ? new Date(lastUploadAt) : null,
      link: reviewLinks(where)[who.role === 'owner' ? 'owner' : 'superadmin'],
    }];
  });
  items.sort((a, b) => (a.lastUploadAt?.getTime() || 0) - (b.lastUploadAt?.getTime() || 0));
  return { count: items.length, items };
}

/**
 * Tells the reviewers a learner uploaded a video for review: the store owner (bell + email) and
 * the super admins (bell). One notice per attempt — more videos in the same attempt add none.
 * Never throws.
 */
export async function notifyUploadForReview(record) {
  try {
    const db = mongoose.connection.db;
    const [topic, learner] = await Promise.all([
      db.collection('topics').findOne({ _id: record.topicId }, { projection: { title: 1, courseId: 1, chapterId: 1 } }),
      db.collection('users').findOne({ _id: record.userId }, { projection: { name: 1, orgId: 1 } }),
    ]);
    if (!topic || !learner) return;
    const attempt = currentAttempt(record);
    const count = attemptVideos(record, attempt).length;
    const course = await db.collection('courses').findOne({ _id: topic.courseId }, { projection: { title: 1 } });
    const links = reviewLinks({ learnerId: learner._id, orgId: learner.orgId, courseId: topic.courseId, chapterId: topic.chapterId });
    const name = learner.name || 'A learner';
    const what = `"${topic.title || 'Assignment'}"${course?.title ? ` (${course.title})` : ''}`;
    const title = `${name} uploaded a video for review`;
    const message = `${what}${attempt > 1 ? ` — attempt ${attempt}` : ''}. ${count} video${count === 1 ? '' : 's'} waiting for your review.`;
    const dedupeKey = `review:${record._id}:${attempt}`;

    const owners = await storeOwnerRecipients(learner.orgId);
    if (owners.length) {
      const html = layoutEmail({
        heading: 'A video is waiting for your review',
        greetingName: owners[0]?.name,
        bodyHtml: `<p style="margin:0 0 16px;"><strong>${escapeHtml(name)}</strong> uploaded a video for the assignment <strong>${escapeHtml(topic.title || 'Assignment')}</strong>${course?.title ? ` in <strong>${escapeHtml(course.title)}</strong>` : ''}.</p>
          <p style="margin:0 0 16px;">Review it and approve the assignment, or ask the learner to upload again.</p>`,
        cta: { label: 'Review the assignment', path: links.owner },
      });
      await notify({
        userIds: owners.map(o => o._id), type: 'assignment_review', title, message, link: links.owner, dedupeKey,
        email: { to: owners.map(o => o.email).filter(Boolean), subject: `${name} uploaded a video for review: ${topic.title || 'Assignment'}`, html },
      });
    }
    const admins = await superAdminRecipients();
    if (admins.length) {
      await notify({ userIds: admins.map(a => a._id), type: 'assignment_review', title, message, link: links.superadmin, dedupeKey });
    }
  } catch (err) {
    console.error('[review] upload notice failed:', err.message);
  }
}

/** Who may see the review queue: a super admin, or a store owner (their own learners). */
export const canSeeQueue = (who) => who?.role === 'superadmin' || (who?.role === 'owner' && Boolean(who.orgId));
