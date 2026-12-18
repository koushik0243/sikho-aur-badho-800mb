import mongoose from 'mongoose';

// A learner's earned certificate for a course. Written once, the first time the
// learner finishes every chapter, and never removed — so content the admin adds
// to the course later (new chapters/topics) can't take the certificate away.
// chapterIds / topicIds snapshot what the course held at completion: anything
// not listed was added afterwards and is shown inactive to this learner.
const courseCompletionSchema = new mongoose.Schema({
  userId:      { type: mongoose.Schema.Types.ObjectId, ref: 'User',   required: true },
  courseId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  completedAt: { type: Date, required: true },
  chapterIds:  [{ type: mongoose.Schema.Types.ObjectId, ref: 'Chapter' }],
  topicIds:    [{ type: mongoose.Schema.Types.ObjectId, ref: 'Topic' }],
  // The certificate score (certificate_score.js): average of the best score on each quiz,
  // whole %; null for a course without quizzes. Stamped at issue, refreshed by later attempts.
  score:       { type: Number },
  // The certificate's own number, printed on it and checked at /verify/<number> (QA D4):
  // "CERT-XXXX-XXXX", unique, given at issue (older records get one the next time it is viewed).
  certificate_no: { type: String },
}, { timestamps: true });

courseCompletionSchema.index({ userId: 1, courseId: 1 }, { unique: true });
courseCompletionSchema.index({ certificate_no: 1 }, { unique: true, partialFilterExpression: { certificate_no: { $type: 'string' } } });

export default mongoose.model('CourseCompletion', courseCompletionSchema, 'course_completions');
