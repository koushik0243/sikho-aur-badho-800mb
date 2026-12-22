import mongoose from 'mongoose';
import { loadEnrollments, DROPOUT_DAYS } from './trainee_report.service.js';
import { getMyProgressReport } from './my_progress_report.service.js';
import { allVideos, isHomeworkDone } from '../topic_activity/topic_activity.model.js';

const { ObjectId } = mongoose.Types;
const oid = (v) => String(v || '');

/**
 * The selected course's own details: access dates and every homework assignment with the
 * learner's videos and review (Report → Learners with a course picked).
 * @returns {Promise<object>} { courseId, title, enrolled, assignedAt, expiresAt, assignments[] }
 */
async function courseDetail(db, learnerId, courseId) {
  const userId = new ObjectId(learnerId);
  const cId = new ObjectId(courseId);
  const [course, enrollment, chapters, topics] = await Promise.all([
    db.collection('courses').findOne({ _id: cId }, { projection: { title: 1 } }),
    db.collection('course_assignments').findOne({ userId, courseId: cId }, { projection: { attemptedAt: 1, expiresAt: 1 } }),
    db.collection('chapters').find({ courseId: { $in: [cId, courseId] }, deletedAt: null }).project({ title: 1, order: 1 }).toArray(),
    db.collection('topics').find({ courseId: cId, deletedAt: null, video_type: { $regex: /^assignment$/i } })
      .project({ title: 1, chapterId: 1, order: 1 }).toArray(),
  ]);
  const records = topics.length
    ? await db.collection('topic_activities').find({ userId, type: 'assignment_done', topicId: { $in: topics.map(t => t._id) } })
      .project({ topicId: 1, submission: 1, videos: 1, review: 1 }).toArray()
    : [];
  const recordOf = new Map(records.map(r => [oid(r.topicId), r]));
  const chapterOf = new Map(chapters.map(c => [oid(c._id), c]));

  const assignments = topics.map(t => {
    const r = recordOf.get(oid(t._id));
    const videos = allVideos(r);
    const ch = chapterOf.get(oid(t.chapterId));
    let status = 'not_submitted';
    if (r && isHomeworkDone(r)) status = 'approved';
    else if (r?.review?.status === 'reupload') status = 'reupload';
    else if (videos.length) status = 'pending';
    const lastUploadAt = videos.reduce((m, v) => (v.uploadedAt && (!m || v.uploadedAt > m) ? v.uploadedAt : m), null);
    return {
      topicId: oid(t._id),
      title: t.title || 'Assignment',
      chapter: ch?.title || 'Chapter',
      chapterOrder: ch?.order ?? 0,
      order: t.order ?? 0,
      videos: videos.length,
      videosApproved: videos.filter(v => v.decision?.status === 'approved').length,
      videosRejected: videos.filter(v => v.decision?.status === 'rejected').length,
      status, // approved | pending | reupload | not_submitted
      reviewerName: r?.review?.reviewerName || null,
      reviewedAt: r?.review?.reviewedAt || null,
      lastUploadAt,
    };
  }).sort((a, b) => a.chapterOrder - b.chapterOrder || a.order - b.order)
    .map(({ chapterOrder, order, ...rest }) => rest);

  return {
    courseId: oid(cId),
    title: course?.title || 'Course',
    enrolled: Boolean(enrollment),
    assignedAt: enrollment?.attemptedAt || null,
    expiresAt: enrollment?.expiresAt || null,
    assignments,
  };
}

/**
 * Time the learner spent, from what the app records: seconds of lesson video watched per
 * chapter (progress.watchedSeconds — credited watch time, never more than real time) and
 * seconds taken per quiz attempt (quiz_attempts.timeTakenSec, null on attempts from before
 * it was saved — those are left out of the totals and averages).
 * @returns {Promise<{ watchByChapter: Map<string, number>, quizByChapter: Map<string, number>, quizByTopic: Map<string, { total: number, timed: number, last: number | null }> }>}
 */
async function timeSpent(db, learnerId, courseIds) {
  const userId = new ObjectId(learnerId);
  const cIds = courseIds.map(id => new ObjectId(id));
  const [progress, attempts] = await Promise.all([
    db.collection('progresses').find({ userId, courseId: { $in: cIds }, watchedSeconds: { $gt: 0 } }).project({ topicId: 1, watchedSeconds: 1 }).toArray(),
    db.collection('quiz_attempts').find({ userId, courseId: { $in: cIds }, status: { $ne: 'pending' } })
      .project({ topicId: 1, chapterId: 1, timeTakenSec: 1, createdAt: 1 }).sort({ createdAt: 1 }).toArray(),
  ]);
  const topics = progress.length
    ? await db.collection('topics').find({ _id: { $in: progress.map(p => p.topicId) } }).project({ chapterId: 1 }).toArray()
    : [];
  const chapterOfTopic = new Map(topics.map(tp => [oid(tp._id), oid(tp.chapterId)]));
  const watchByChapter = new Map();
  progress.forEach(p => {
    const ch = chapterOfTopic.get(oid(p.topicId));
    if (ch) watchByChapter.set(ch, (watchByChapter.get(ch) || 0) + (Number(p.watchedSeconds) || 0));
  });
  const quizByChapter = new Map();
  const quizByTopic = new Map();
  attempts.forEach(a => {
    const sec = Number(a.timeTakenSec);
    if (!Number.isFinite(sec) || a.timeTakenSec === null || sec < 0) return;
    quizByChapter.set(oid(a.chapterId), (quizByChapter.get(oid(a.chapterId)) || 0) + sec);
    const q = quizByTopic.get(oid(a.topicId)) || { total: 0, timed: 0, last: null };
    q.total += sec; q.timed += 1; q.last = sec;
    quizByTopic.set(oid(a.topicId), q);
  });
  return { watchByChapter, quizByChapter, quizByTopic };
}

/**
 * One learner, for the super admin: who they are, and per enrolled course the
 * progress / status (as on the Trainees report), chapters and best quiz scores.
 * Reuses the Trainees report's enrollments (status incl. dropout, last activity,
 * organization) and the learner's own progress report (chapters, phases, tests).
 * With `courseId`, everything is about that one course, plus its `course` details
 * (access dates and homework assignments).
 * @param {{ learnerId: string, courseId?: string | null }} params
 * @returns {Promise<object | null>} null when the user doesn't exist (or was deleted)
 */
export async function getTraineeDetailReport({ learnerId, courseId = null }) {
  const db = mongoose.connection.db;
  const user = await db.collection('users').findOne(
    { _id: new ObjectId(learnerId), deletedAt: null },
    { projection: { name: 1, email: 1, emp_id: 1, status: 1, user_type: 1, orgId: 1, createdAt: 1, lastLoginAt: 1 } },
  );
  if (!user) return null;

  const one = courseId && ObjectId.isValid(courseId) ? String(courseId) : undefined;
  const [{ rows }, progress, org, course] = await Promise.all([
    loadEnrollments({ userId: learnerId, courseId: one }),
    getMyProgressReport({ userId: learnerId, courseId: one }),
    ObjectId.isValid(user.orgId) ? db.collection('organizations').findOne({ _id: new ObjectId(user.orgId) }, { projection: { org_name: 1 } }) : null,
    one ? courseDetail(db, learnerId, one) : null,
  ]);

  const time = await timeSpent(db, learnerId, progress.courses.map(c => c.courseId));
  const enrollment = new Map(rows.map(r => [r.courseId, r]));
  const courses = progress.courses.map(c => {
    const r = enrollment.get(c.courseId);
    return {
      courseId: c.courseId,
      course: c.course,
      organization: r?.organization || null,
      enrolledAt: c.enrolledAt,
      completedAt: c.completedAt,
      lastActivity: r?.lastActivity || null,
      progress: c.progress,
      status: r?.status || c.status, // completed | in_progress | not_started | dropout
      chapters: c.chapters,
      chaptersDone: c.chaptersDone,
      quizzes: c.quizzes,
      quizPassed: c.quizPassed,
      quizFailed: c.quizFailed,
      avgBestScore: c.avgBestScore,
      certificate: Boolean(c.phases?.completion?.certificate),
      aptitude: c.phases?.aptitude?.done ? { level: c.phases.aptitude.level, score: c.phases.aptitude.score } : null,
      currentChapter: c.currentChapter,
    };
  }).sort((a, b) => new Date(b.enrolledAt) - new Date(a.enrolledAt));

  const lastActivity = rows.reduce((max, r) => (r.lastActivity && (!max || r.lastActivity > max) ? r.lastActivity : max), null);
  const countBy = (st) => courses.filter(c => c.status === st).length;

  return {
    learner: {
      id: oid(user._id),
      name: user.name || user.email || 'Learner',
      email: user.email || null,
      empId: user.emp_id || null,
      userType: user.user_type || null,
      accountStatus: user.status || 'active',
      organization: org?.org_name || [...new Set(rows.map(r => r.organization).filter(o => o && o !== '—'))].join(', ') || null,
      joinedAt: user.createdAt || null,
      lastLoginAt: user.lastLoginAt || null,
      lastActivity,
    },
    dropoutDays: DROPOUT_DAYS,
    totals: {
      courses: courses.length,
      completed: countBy('completed'),
      inProgress: countBy('in_progress'),
      notStarted: countBy('not_started'),
      dropout: countBy('dropout'),
      avgProgress: progress.totals.overall,
      chapters: progress.totals.chapters,
      chaptersDone: progress.totals.chaptersDone,
      testsPassed: progress.totals.testsPassed,
      testsFailed: progress.totals.testsFailed,
      avgBestScore: progress.totals.myScore,
      certificates: progress.totals.certificates,
    },
    courses,
    chapters: progress.chapterRows.map(c => ({
      courseId: c.courseId, course: c.course, chapterId: c.chapterId, chapter: c.chapter, order: c.order,
      lessons: c.lessons, lessonsDone: c.lessonsDone, quizzes: c.quizzes, quizPassed: c.quizPassed,
      attempts: c.attempts, bestScore: c.bestScore, progress: c.progress, status: c.status, result: c.result,
      watchSec: time.watchByChapter.get(c.chapterId) || 0,
      quizSec: time.quizByChapter.get(c.chapterId) || 0,
    })),
    tests: progress.tests.map(q => {
      const tm = time.quizByTopic.get(q.topicId);
      return { ...q, timedAttempts: tm?.timed || 0, totalSec: tm?.total || 0, avgSec: tm?.timed ? Math.round(tm.total / tm.timed) : null, lastSec: tm?.last ?? null };
    }),
    course, // null = every course
    generatedAt: new Date(),
  };
}
