import mongoose from 'mongoose';

// The questions drawn for a learner's running attempt at a quiz (quiz_draw.js). Kept until the
// attempt is submitted, so reloading or reopening the quiz asks the same questions (they can't be
// re-rolled) and the submit is marked over exactly the ones asked.
const quizStartSchema = new mongoose.Schema({
  userId:      { type: mongoose.Schema.Types.ObjectId, ref: 'User',  required: true },
  topicId:     { type: mongoose.Schema.Types.ObjectId, ref: 'Topic', required: true },
  courseId:    { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
  level:       { type: String, default: null }, // the aptitude level the mix was drawn for
  questionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'QuizQuestion' }],
  submittingAt: { type: Date, default: null }, // set while the answers are being marked
}, { timestamps: true });

quizStartSchema.index({ userId: 1, topicId: 1 }, { unique: true });

export default mongoose.model('QuizStart', quizStartSchema, 'quiz_starts');
