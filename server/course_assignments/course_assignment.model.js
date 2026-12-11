import mongoose from "mongoose";
const Schema = mongoose.Schema;

const CourseAssignmentSchema = new Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
  topicId: { type: mongoose.Schema.Types.ObjectId, ref: "Topic", index: true },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: "Course", index: true },
  answers: Object,
  score: { type: Number, default: 0 },
  passed: { type: Boolean, default: false },
  attemptedAt: { type: Date, default: Date.now },
  // When the learner's access to the course ends: the expiry of the purchase (seat batch) the
  // learner came from, else assignment date + the course's expiration days. null = never
  // (also every assignment made before this field existed). Certificates earned stay.
  expiresAt: { type: Date, default: null }
});

// listCourseAssignment/listCourseAssignmentPagination (course_assignment.service.js)
// support filtering by userId and courseId together (e.g. checking a learner's
// assignment status for a specific course) — userId/courseId already each have
// a single-field index above; this compound index covers the combined lookup.
CourseAssignmentSchema.index({ userId: 1, courseId: 1 });
// Store owner pages and the super admin list filter by organization.
CourseAssignmentSchema.index({ organizationId: 1, attemptedAt: -1 });
// "Students enrolled" counts learners per course.
CourseAssignmentSchema.index({ courseId: 1, userId: 1 });
// Daily expiry reminders: assignments ending in the next few days (only those with a date).
CourseAssignmentSchema.index({ expiresAt: 1 }, { partialFilterExpression: { expiresAt: { $type: 'date' } } });

export default mongoose.model("course_assignments", CourseAssignmentSchema);
