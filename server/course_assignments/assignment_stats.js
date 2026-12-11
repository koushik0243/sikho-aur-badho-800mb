import mongoose from 'mongoose';
import User from '../users/user.model.js';
import Course from '../courses/course.model.js';

// Learner and course-assignment totals for the learner management pages
// (store owner Users, super admin User Course Assignments): GET /course-assignment/stats.
//
// A "course assignment" is one course given to one learner, counted once however many
// assignment records exist for that pair (an organization that bought a course twice can
// hold two records for the same learner). Only current learners (not deleted) and live
// courses (not deleted) count.

const { ObjectId } = mongoose.Types;

const EMPTY = Object.freeze({
  learners: 0,
  assignments: 0,
  learnersWithCourses: 0,
  learnersWithoutCourses: 0,
  coursesAssigned: 0,
  coursesForAllLearners: 0,
});

/**
 * @param {{ orgId?: string|ObjectId|null }} [opts]  one organization; omitted = the whole platform
 * @returns {Promise<{ learners: number, assignments: number, learnersWithCourses: number,
 *   learnersWithoutCourses: number, coursesAssigned: number, coursesForAllLearners: number }>}
 *   coursesAssigned — different courses given to at least one learner;
 *   coursesForAllLearners — courses every one of the learners has.
 */
export async function learnerAssignmentStats({ orgId = null } = {}) {
  if (orgId && !ObjectId.isValid(String(orgId))) {
    throw Object.assign(new Error('A valid organization is required.'), { statusCode: 400 });
  }
  const org = orgId ? new ObjectId(String(orgId)) : null;
  const learnerMatch = { user_type: 'employee', orgRole: 'employee', deletedAt: null, ...(org ? { orgId: org } : {}) };
  const deletedCourses = await Course.find({ deletedAt: { $ne: null } }).distinct('_id');

  const [result] = await User.aggregate([
    { $match: learnerMatch },
    {
      $lookup: {
        from: 'course_assignments',
        localField: '_id',
        foreignField: 'userId',
        as: 'a',
        pipeline: [
          { $match: { courseId: { $ne: null, $nin: deletedCourses }, ...(org ? { organizationId: org } : {}) } },
          { $project: { _id: 0, courseId: 1 } },
        ],
      },
    },
    { $project: { courses: { $setUnion: ['$a.courseId', []] } } },
    {
      $facet: {
        totals: [{
          $group: {
            _id: null,
            learners: { $sum: 1 },
            assignments: { $sum: { $size: '$courses' } },
            learnersWithCourses: { $sum: { $cond: [{ $gt: [{ $size: '$courses' }, 0] }, 1, 0] } },
          },
        }],
        perCourse: [{ $unwind: '$courses' }, { $group: { _id: '$courses', learners: { $sum: 1 } } }],
      },
    },
  ]);

  const totals = result?.totals?.[0];
  if (!totals) return { ...EMPTY };
  const perCourse = result.perCourse || [];
  return {
    learners: totals.learners,
    assignments: totals.assignments,
    learnersWithCourses: totals.learnersWithCourses,
    learnersWithoutCourses: totals.learners - totals.learnersWithCourses,
    coursesAssigned: perCourse.length,
    coursesForAllLearners: perCourse.filter(c => c.learners === totals.learners).length,
  };
}
