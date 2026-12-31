import mongoose from 'mongoose';
import { makeOpenAI } from '../openai_usage/openai_client.js';
import QuizQuestion from './quiz_question.model.js';
import Topic from '../topics/topic.model.js';
import { selectedPool, requiredAnswers, quizBlockMessage } from '../quiz_attempts/quiz_minimum.js';
import { normalizeQuizSettings } from '../quiz_attempts/quiz_settings.js';
import { questionsForAttempt } from '../quiz_attempts/quiz_draw.service.js';
import { getLessonTranscript, limitTranscript } from '../topics/topic.transcript.js';
import { generateQuizQASet, lessonContentSection } from '../_helpers/quizQA.js';
import { lessonContextAfterEdit, lessonContextOf } from '../_helpers/qaHindi.js';

const { ObjectId } = mongoose.Types;

// QA origin: 'generated' (AI) or 'created' (hand-written by a super admin).
export const QA_STATUSES = ['generated', 'created'];

const buildQuery = (filters = {}) => {
  const query = { deletedAt: null };
  if (QA_STATUSES.includes(filters.status)) query.status = filters.status;
  if (filters.quizId && ObjectId.isValid(filters.quizId)) {
    query.quizId = new ObjectId(filters.quizId);
  }
  if (filters.courseId && ObjectId.isValid(filters.courseId)) {
    query.courseId = new ObjectId(filters.courseId);
  }
  if (filters.chapterId && ObjectId.isValid(filters.chapterId)) {
    query.chapterId = new ObjectId(filters.chapterId);
  }
  if (filters.difficulty) query.difficulty = filters.difficulty;
  if (filters.batchNumber) query.batchNumber = filters.batchNumber;
  return query;
};

// The lesson to generate from. A chapter has one lesson (one lesson video), so that is
// the one. Chapters made before that rule may hold several: then the one picked in the
// quiz modal (lessonId), which must be an active lesson of this chapter; without a pick,
// the chapter's first lesson with a video, then its first lesson of any kind.
async function findSourceLesson({ chapterId, lessonId }) {
  const base = { chapterId, video_type: 'lesson', deletedAt: null, status: 'active' };
  if (lessonId) {
    const lesson = await Topic.findOne({ ...base, _id: lessonId }).lean();
    if (!lesson) {
      const err = new Error('The selected lesson was not found in this chapter. Please pick another lesson.');
      err.statusCode = 404;
      throw err;
    }
    return { lessonWithVideo: lesson.videoUrl ? lesson : null, anyLesson: lesson };
  }
  const lessonWithVideo = await Topic.findOne({ ...base, videoUrl: { $nin: [null, ''] } }).sort({ order: 1 }).lean();
  const anyLesson = lessonWithVideo || await Topic.findOne(base).sort({ order: 1 }).lean();
  return { lessonWithVideo, anyLesson };
}

export const NO_LESSON_VIDEO_MESSAGE = 'The lesson video for this chapter does not exist. Add the lesson video first, then generate questions.';

export const generateAndSaveQuestions = async ({ courseId, chapterId, quizId, lessonId, courseTitle, chapterTitle }) => {
  const { lessonWithVideo, anyLesson } = await findSourceLesson({ chapterId, lessonId });
  // Quiz questions come from the chapter's lesson video: no video, nothing to generate from.
  if (!lessonWithVideo) {
    const err = new Error(NO_LESSON_VIDEO_MESSAGE);
    err.statusCode = 400;
    throw err;
  }

  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OpenAI API key is not configured. Set OPENAI_API_KEY in .env');
  }

  // Lesson video → compressed ≤ 24 MB copy → sent to OpenAI → transcript (cached on the
  // lesson; usually already made right after upload). A 409 while the copy is still being
  // made. Null when the video isn't a local upload — then title/description are used.
  let transcript = null;
  if (lessonWithVideo?.videoUrl) {
    try {
      transcript = limitTranscript(await getLessonTranscript(lessonWithVideo)) || null;
    } catch (err) {
      if (err.statusCode) throw err; // e.g. 409: the video is still being converted
      throw new Error(`Could not create the lesson script from the video: ${err.message}`);
    }
  }

  // Build the best available text context for generation
  const lessonDesc = anyLesson?.desc?.trim() || '';
  const lessonTitle = anyLesson?.title?.trim() || '';

  if (!transcript && !lessonDesc && !lessonTitle) {
    throw new Error('No lesson content found. Please add a lesson with a video or description before generating quiz questions.');
  }

  const contentSection = lessonContentSection({ transcript, courseTitle, chapterTitle, lessonTitle, lessonDesc });

  const client = makeOpenAI();

  // Up to 20 questions (8 beginner, 8 intermediate, 4 advanced) about the lesson's subject, in
  // Hindi whatever language the video was spoken in (see _helpers/quizQA.js).
  // Every question this quiz already has (hand-written or generated, selected or not) is
  // kept out of the new set: Re-Generate always gives new questions.
  const existing = (await QuizQuestion.find({ quizId, deletedAt: null }).select('question').lean()).map(q => q.question);
  const { questions, warning } = await generateQuizQASet({ client, contentSection, existing });

  const lastBatch = await QuizQuestion.findOne(
    { quizId, deletedAt: null },
    { batchNumber: 1 },
    { sort: { batchNumber: -1 } }
  ).lean();
  const batchNumber = (lastBatch?.batchNumber || 0) + 1;

  const VALID_DIFFICULTIES = ['beginner', 'intermediate', 'advanced'];
  const tierOf = (q) => String(q.difficulty || '').trim().toLowerCase(); // the model may write "Advanced"
  const docs = questions.map(q => ({
    courseId, chapterId, quizId,
    lessonId: anyLesson?._id || null,
    question: q.question || '',
    answer: q.answer || '',
    options: [],
    difficulty: VALID_DIFFICULTIES.includes(tierOf(q)) ? tierOf(q) : 'beginner',
    explanation: q.explanation || '',
    lessonContext: lessonContextOf(q),
    batchNumber,
    status: 'generated',
    deletedAt: null,
  }));

  // warning: set when fewer questions than usual were generated (see _helpers/quizQA.js).
  return { questions: await QuizQuestion.insertMany(docs), warning };
};

export const createQuestion = async (data) => {
  try {
    return await new QuizQuestion({
      courseId: data.courseId,
      chapterId: data.chapterId,
      quizId: data.quizId,
      lessonId: data.lessonId || null,
      question: data.question,
      answer: data.answer || '',
      options: data.options || [],
      difficulty: data.difficulty,
      explanation: data.explanation || '',
      batchNumber: data.batchNumber || 1,
      status: 'created',
    }).save();
  } catch (error) {
    throw error;
  }
};

export const editQuestion = async (editId) => {
  try {
    return await QuizQuestion.findOne({ _id: editId, deletedAt: null }).lean();
  } catch (error) {
    throw error;
  }
};

export const updateQuestion = async (updateId, data) => {
  try {
    const fields = [
      'courseId', 'chapterId', 'quizId', 'question', 'answer',
      'options', 'difficulty', 'explanation', 'batchNumber', 'lessonId'
    ];
    const updateFields = {};
    for (const field of fields) {
      if (data[field] !== undefined) updateFields[field] = data[field];
    }

    if (Object.keys(updateFields).length === 0) {
      return await QuizQuestion.findOne({ _id: updateId, deletedAt: null }).lean();
    }

    if (updateFields.answer !== undefined) {
      const stored = await QuizQuestion.findOne({ _id: updateId, deletedAt: null }).select('answer lessonContext').lean();
      const lessonContext = lessonContextAfterEdit(stored, updateFields.answer);
      if (lessonContext !== undefined) updateFields.lessonContext = lessonContext;
    }

    updateFields.updatedAt = new Date();

    return await QuizQuestion.findOneAndUpdate(
      { _id: updateId, deletedAt: null },
      { $set: updateFields },
      { returnDocument: 'before', runValidators: true }
    ).lean();
  } catch (error) {
    throw error;
  }
};

export const listQuestions = async (filters = {}) => {
  try {
    const query = buildQuery(filters);
    return await QuizQuestion.find(query).sort({ batchNumber: 1, createdAt: 1 }).lean();
  } catch (error) {
    throw error;
  }
};

// Every question selected for a quiz (Topic.quizSettings.selectedQuestionIds) that still exists.
// Nothing selected means no questions: the quiz's other questions are never used in their place.
export const selectedQuestions = async (topic) => {
  const selectedIds = topic?.quizSettings?.selectedQuestionIds;
  if (!Array.isArray(selectedIds) || selectedIds.length === 0) return [];
  // The Final Course Assignment has no questions of its own: its selection is picked
  // from the course's other chapter quizzes.
  const scope = topic.quizSettings.isFinalAssignment
    ? { courseId: String(topic.courseId) }
    : { quizId: String(topic._id) };
  const questions = await QuizQuestion.find(buildQuery(scope)).sort({ batchNumber: 1, createdAt: 1 }).lean();
  return selectedPool(questions, selectedIds);
};

// The learner's quiz: the quiz's "Number of Questions to Answer" out of the selected ones, mixed by
// the learner's aptitude level (quiz_attempts/quiz_draw.js), in random order (never the builder's).
// None when the quiz can't be taken (too few selected).
export const listQuestionsForLearner = async ({ quizId, userId }) => {
  if (!quizId || !ObjectId.isValid(quizId)) return [];
  const topic = await Topic.findById(quizId).select('courseId quizSettings').lean();
  const pool = await selectedQuestions(topic);
  const count = requiredAnswers(normalizeQuizSettings(topic?.quizSettings), pool.length);
  if (quizBlockMessage({ available: pool.length, required: count })) return [];
  return questionsForAttempt({ userId, topic, pool, count });
};

export const listQuestionsPagination = async (page, limit, filters = {}) => {
  try {
    const query = buildQuery(filters);
    return await QuizQuestion.find(query)
      .sort({ batchNumber: 1, createdAt: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();
  } catch (error) {
    throw error;
  }
};

export const getQuestionCount = async (filters = {}) => {
  try {
    const query = buildQuery(filters);
    return await QuizQuestion.countDocuments(query);
  } catch (error) {
    throw error;
  }
};

export const deleteQuestion = async (delId) => {
  try {
    return await QuizQuestion.findOneAndUpdate(
      { _id: delId, deletedAt: null },
      { $set: { deletedAt: new Date() } },
      { returnDocument: 'before' }
    ).lean();
  } catch (error) {
    throw error;
  }
};

// Bulk permanent delete (Generated QA or Selected Questions: tick questions → "Delete"): removes the question
// documents and drops their ids from any quiz topic's saved selection.
export const permanentDeleteQuestions = async (ids) => {
  const oids = [...new Set((ids || []).map(String))]
    .filter(id => mongoose.isValidObjectId(id))
    .map(id => new mongoose.Types.ObjectId(id));
  if (!oids.length) return { deletedCount: 0 };
  const { deletedCount } = await QuizQuestion.deleteMany({ _id: { $in: oids } });
  const both = [...oids, ...oids.map(String)]; // selections may hold ids as ObjectId or string
  await Topic.updateMany(
    { 'quizSettings.selectedQuestionIds': { $in: both } },
    { $pull: { 'quizSettings.selectedQuestionIds': { $in: both } } }
  );
  return { deletedCount };
};

// Permanent delete (Generated QA "delete" icon): removes the question document
// and drops its id from any quiz topic's saved selection.
export const permanentDeleteQuestion = async (delId) => {
  const oid = new mongoose.Types.ObjectId(delId);
  const deleted = await QuizQuestion.findOneAndDelete({ _id: oid }).lean();
  if (!deleted) return null;
  await Topic.updateMany(
    { 'quizSettings.selectedQuestionIds': { $in: [oid, String(oid)] } },
    { $pull: { 'quizSettings.selectedQuestionIds': { $in: [oid, String(oid)] } } }
  );
  return deleted;
};
