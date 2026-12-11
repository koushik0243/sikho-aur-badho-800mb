import mongoose from 'mongoose';
import { loadEnrollments, DROPOUT_DAYS } from './trainee_report.service.js';
import { getMyProgressReport } from './my_progress_report.service.js';

const { ObjectId } = mongoose.Types;
const oid = (v) => String(v || '');

/**
 * One learner, for the super admin: who they are, and per enrolled course the
 * progress / status (as on the Trainees report), chapters and best quiz scores.
 * Reuses the Trainees report's enrollments (status incl. dropout, last activity,
 * organization) and the learner's own progress report (chapters, phases, tests).
 * @param {{ learnerId: string }} params
 * @returns {Promise<object | null>} null when the user doesn't exist (or was deleted)
 */
export async function getTraineeDetailReport({ learnerId }) {
  const db = mongoose.connection.db;
  const user = await db.collection('users').findOne(
    { _id: new ObjectId(learnerId), deletedAt: null },
    { projection: { name: 1, email: 1, emp_id: 1, status: 1, user_type: 1, orgId: 1, createdAt: 1, lastLoginAt: 1 } },
  );
  if (!user) return null;

  const [{ rows }, progress, org] = await Promise.all([
    loadEnrollments({ userId: learnerId }),
    getMyProgressReport({ userId: learnerId }),
    ObjectId.isValid(user.orgId) ? db.collection('organizations').findOne({ _id: new ObjectId(user.orgId) }, { projection: { org_name: 1 } }) : null,
  ]);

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
    })),
    tests: progress.tests,
    generatedAt: new Date(),
  };
}
