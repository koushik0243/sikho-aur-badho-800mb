import mongoose from 'mongoose';
import User from '../users/user.model.js';
import OrganizationCourse from '../organization_course/organization_course.model.js';
import OrgCreditAssignment from '../organization_credit_assignment/organization_credit_assignment.model.js';
import CourseAssignment from '../course_assignments/course_assignment.model.js';
import QuizAttempt from '../quiz_attempts/quiz_attempt.model.js';
import { loadEnrollments } from '../reports/trainee_report.service.js';
import { pct, avg } from '../reports/report_stats.js';
import CourseSeat from '../course_seats/course_seat.model.js';
import { summarizeSeat } from '../course_seats/course_seat.service.js';
import { bestQuizScores } from '../course_completions/certificate_score.js';

const { ObjectId } = mongoose.Types;

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const LOW_CREDIT_RATIO = 0.2; // matches the "Low" warning threshold already used elsewhere

const groupBy = (items, keyOf) => {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const list = groups.get(key);
    if (list) list.push(item); else groups.set(key, [item]);
  }
  return groups;
};

// Single aggregated read for the whole StoreOwner dashboard — one round trip instead of
// the page computing/faking each section separately. Every number here is derived from
// this org's own real records (learners, assigned courses, credits, progress, quiz
// attempts); nothing is a placeholder.
export const getDashboardSummary = async (orgId) => {
  if (!orgId || !ObjectId.isValid(orgId)) {
    const err = new Error('A valid orgId is required.');
    err.statusCode = 400;
    throw err;
  }
  const orgObjId = new ObjectId(orgId);
  const now = new Date();
  const monthAgo = new Date(now.getTime() - THIRTY_DAYS_MS);

  const [learners, orgCourses, creditAssignments, courseAssignments] = await Promise.all([
    User.find({ orgId: orgObjId, user_type: 'employee', orgRole: 'employee', deletedAt: null })
      .select('name email createdAt').lean(),
    OrganizationCourse.find({ orgId: orgObjId, deletedAt: null })
      .populate('courseId', 'title').lean(),
    OrgCreditAssignment.find({ orgId: orgObjId, deletedAt: null })
      .populate('creditId', 'limit_to price').lean(),
    CourseAssignment.find({ organizationId: orgObjId }).select('userId courseId attemptedAt').lean(),
  ]);
  const seats = await CourseSeat.find({ orgId: orgObjId }).lean();

  const learnerIds = learners.map(l => l._id);
  const learnerById = new Map(learners.map(l => [String(l._id), l]));
  const courseIds = orgCourses
    .map(oc => oc.courseId?._id ?? oc.courseId)
    .filter(Boolean);

  // Credits: same formula already established for the Credits/Subscription/AddLearner
  // pages — total limit_to across every purchased credit plan, minus how many distinct
  // learners have actually been given a course (one "use" per learner, not per course).
  const totalCredits = creditAssignments.reduce((sum, ca) => sum + (ca.creditId?.limit_to ?? 0), 0);
  const assignedLearnerCount = new Set(courseAssignments.map(ca => String(ca.userId))).size;
  const creditsLeft = Math.max(0, totalCredits - assignedLearnerCount);

  // Learner seats bought with course purchases (they replace credits for course orders):
  // seats left = unused learners in purchases that haven't expired for the store owner.
  const seatTotals = seats.map(seat => summarizeSeat(seat, now)).reduce((t, s) => ({
    bought: t.bought + (s.purchased || 0),
    left: t.left + (s.available || 0),
    expired: t.expired + (s.expired || 0),
  }), { bought: 0, left: 0, expired: 0 });

  const [quizAttempts, enrollment, employeeIds] = await Promise.all([
    learnerIds.length && courseIds.length
      // Only the fields used below — a full attempt carries every answer and AI feedback.
      ? QuizAttempt.find({ userId: { $in: learnerIds }, courseId: { $in: courseIds } })
        .select('userId courseId topicId passed totalScore answers.maxScore createdAt')
        .sort({ createdAt: -1 }).lean()
      : [],
    // Each enrollment's progress % and completed status, by the one completion rule
    // (progress/course_progress.js) — the figures the reports and the learner's own pages show.
    loadEnrollments({ orgId }),
    // The same people as Reports → Summary / Progress: this organization's employees.
    User.distinct('_id', { orgId: orgObjId, user_type: 'employee', deletedAt: null }),
  ]);
  const staff = new Set(employeeIds.map(String));
  const enrollments = enrollment.rows.filter(r => staff.has(r.learnerId));

  // Records are grouped once (by course / by learner) so the rollups below stay linear
  // in the number of records instead of learners × records.
  const enrollmentsByCourse = groupBy(enrollments, r => r.courseId);
  const enrollmentsByLearner = groupBy(enrollments, r => r.learnerId);
  const attemptsByLearner = groupBy(quizAttempts, a => String(a.userId));
  const assignmentsByLearner = groupBy(courseAssignments, ca => String(ca.userId));

  // Per course: the average course progress % of the learners enrolled in it (whole %,
  // rounded like Reports → Summary's "Average progress").
  const courseCompletion = orgCourses.map(oc => {
    const cid = String(oc.courseId?._id ?? oc.courseId ?? '');
    const rows = enrollmentsByCourse.get(cid) || [];
    const avgProgress = rows.length ? Math.round(rows.reduce((sum, r) => sum + r.progress, 0) / rows.length) : 0;
    return { label: oc.courseId?.title || 'Untitled Course', pct: avgProgress };
  });

  // Completion rate: the share of enrollments completed — the same figure as
  // Reports → Summary's "Store completion".
  const completionRate = pct(enrollments.filter(r => r.status === 'completed').length, enrollments.length) ?? 0;

  // Per-learner rollup: average quiz score + courses completed, for ranking.
  const performerRows = learners.map(l => {
    const lid = String(l._id);
    const attempts = attemptsByLearner.get(lid) || [];
    const coursesAssignedToLearner = new Set(
      (assignmentsByLearner.get(lid) || []).map(ca => String(ca.courseId))
    ).size;
    // Courses completed (one completion rule), not courses with a passed quiz.
    const coursesPassed = (enrollmentsByLearner.get(lid) || []).filter(r => r.status === 'completed').length;
    // The learner's own "My score": the average of their BEST score on each quiz
    // (certificate_score.js, rounded like reports/my_progress_report.service.js) — not every attempt.
    const best = [...bestQuizScores(attempts).values()];
    const avgScore = best.length ? Math.round(avg(best)) : null;
    return {
      name: l.name,
      avgScore,
      coursesPassed,
      coursesAssigned: coursesAssignedToLearner,
      attemptCount: attempts.length,
    };
  });

  // Only rank learners who've actually attempted something — an untouched learner is
  // neither a "top" nor "bottom" performer, just not-yet-started.
  const ranked = performerRows.filter(p => p.attemptCount > 0).sort((a, b) => b.avgScore - a.avgScore);
  const topPerformers = ranked.slice(0, 4);
  // Bottom performers must never overlap with top — with <=4 ranked learners total,
  // there's no separate "bottom" group yet (everyone's already shown as top), so it
  // stays empty rather than showing the same people twice under contradictory labels.
  const bottomPerformers = ranked.length > 4 ? ranked.slice(-4).reverse() : [];

  // Recent activity — merged real timeline: quiz attempts, new learners, low-credit warning.
  const activity = [];
  quizAttempts.slice(0, 20).forEach(a => {
    const learner = learnerById.get(String(a.userId));
    activity.push({
      text: `${learner?.name || 'A learner'} ${a.passed ? 'passed' : 'attempted'} a quiz — score ${a.totalScore}/100`,
      date: a.createdAt,
    });
  });
  learners
    .filter(l => l.createdAt && new Date(l.createdAt) >= monthAgo)
    .forEach(l => activity.push({ text: `${l.name} added as a new learner`, date: l.createdAt }));
  if (seatTotals.bought === 0 && totalCredits > 0 && creditsLeft <= totalCredits * LOW_CREDIT_RATIO) {
    activity.push({ text: `Credits low — ${creditsLeft} remaining of ${totalCredits}`, date: now });
  }
  activity.sort((a, b) => new Date(b.date) - new Date(a.date));

  // "Courses assigned" (QA C8): courses of the organization actually given to learners —
  // not courses only bought, whose learners still wait in the seats. "New this month" is by
  // the first time each course was given.
  const ownCourses = new Set(courseIds.map(String));
  const firstGiven = new Map();
  for (const ca of courseAssignments) {
    const cid = String(ca.courseId ?? '');
    if (!ownCourses.has(cid)) continue;
    const at = ca.attemptedAt ? new Date(ca.attemptedAt) : null;
    const prev = firstGiven.get(cid);
    if (!firstGiven.has(cid) || (at && (!prev || at < prev))) firstGiven.set(cid, at);
  }

  return {
    learnerCount: learners.length,
    newLearnersThisMonth: learners.filter(l => l.createdAt && new Date(l.createdAt) >= monthAgo).length,
    coursesAssignedCount: firstGiven.size,
    newCoursesThisMonth: [...firstGiven.values()].filter(d => d && d >= monthAgo).length,
    coursesBoughtCount: orgCourses.length,
    completionRate,
    totalCredits,
    creditsLeft,
    isLowOnCredits: totalCredits > 0 && creditsLeft <= totalCredits * LOW_CREDIT_RATIO,
    seatsBought: seatTotals.bought,
    seatsLeft: seatTotals.left,
    seatsExpired: seatTotals.expired,
    courseCompletion,
    topPerformers,
    bottomPerformers,
    activity: activity.slice(0, 8),
  };
};
