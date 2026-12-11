import mongoose from 'mongoose';

// One earlier run of a course by a learner, kept after the learner's access ended and the
// course was assigned again (the learner starts over) or removed from the learner. The
// learner's progress records of that run are removed (course_restart.js), so what the run
// achieved is kept here as a snapshot, the same figures the learner dashboard showed for it.
// Shown as an "Expired Course" to the learner, the store owner and the super admin. Never edited.
const ExpiredCourseSchema = new mongoose.Schema({
  userId:         { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null },
  courseId:       { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  courseTitle:    { type: String, default: '' },          // the title then (a course can be renamed or deleted)
  assignedAt:     { type: Date, default: null },          // when the run was assigned
  expiresAt:      { type: Date, default: null },          // when its access ended
  endedAt:        { type: Date, default: Date.now },      // when it was moved here
  reason:         { type: String, enum: ['reassigned', 'removed'], required: true },
  // my_progress_report.service.js course row: progress %, status, chapters (done), quizzes
  // (passed), average best score and the phases (aptitude, lessons, quizzes, activities,
  // completion) — the shape the learner course card reads (courseCardData.js courseState).
  snapshot:       { type: mongoose.Schema.Types.Mixed, default: null },
  certificateAt:  { type: Date, default: null },          // certificate earned in this run (null = none)
}, { versionKey: false });

// A learner's expired courses, newest first (learner pages, learner detail pages).
ExpiredCourseSchema.index({ userId: 1, endedAt: -1 });

export default mongoose.model('ExpiredCourse', ExpiredCourseSchema, 'expired_courses');
