import mongoose from 'mongoose';

// When a learner started a course's aptitude test (QA G5/C15). The test is taken once and its
// clock runs from this moment, so reloading or reopening the page resumes the same test with the
// time left — it never starts the timer again. `submittedAt` is set when the answers are sent,
// so a second submit is refused.
const aptitudeStartSchema = new mongoose.Schema({
  userId:      { type: mongoose.Schema.Types.ObjectId, ref: 'User',   required: true },
  courseId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  startedAt:   { type: Date, required: true },
  // The test's questions at that moment: what the submit is marked over, even if the course's
  // selection changes meanwhile. Empty for starts recorded before this was kept.
  questionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'aptitude_questions' }],
  submittedAt: { type: Date, default: null },
});

aptitudeStartSchema.index({ userId: 1, courseId: 1 }, { unique: true });

export default mongoose.model('aptitude_starts', aptitudeStartSchema);
