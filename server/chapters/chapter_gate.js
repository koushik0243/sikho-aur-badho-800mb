import mongoose from 'mongoose';
import Chapter from './chapter.model.js';
import Topic from '../topics/topic.model.js';
import Progress from '../progress/progress.model.js';
import QuizAttempt from '../quiz_attempts/quiz_attempt.model.js';
import CourseCompletion from '../course_completions/course_completion.model.js';
import TopicActivity, { HOMEWORK_DONE_FILTER } from '../topic_activity/topic_activity.model.js';

// Chapters of a course open one after another. A chapter is complete when:
//   • every lesson video in it is watched to 100%,
//   • every quiz in it is passed, and
//   • every assignment in it is approved by the store owner / super admin.
// Until then the learner can't take the quiz or send the assignment of any later chapter.
// A learner who already holds the course certificate is never blocked.

const oid = (id) => new mongoose.Types.ObjectId(String(id));
const forbidden = (message, code) => Object.assign(new Error(message), { status: 403, code });

/** Same kinds as the learner player: lesson, quiz, assignment or zoom. */
export const topicKind = (t) => {
    const vt = String(t?.video_type || '').toLowerCase().trim();
    if (vt === 'zoom_link') return 'zoom';
    if (vt === 'quiz' || vt === 'assignment') return vt;
    return 'lesson';
};

/** Live chapters of a course, in the order the learner sees them. */
const courseChapters = (courseId) => Chapter.find({ courseId: oid(courseId), deletedAt: null, status: { $ne: 'inactive' } })
    .sort({ order: 1, title: 1 }).select('_id title').lean();

/**
 * What the learner still has to do in these topics.
 * @returns {Promise<{ lessons: number, quizzes: number, assignments: number }>}
 */
export async function pendingWork({ userId, topics }) {
    const uid = oid(userId);
    const lessonIds = topics.filter(t => topicKind(t) === 'lesson' && t.videoUrl).map(t => t._id);
    const quizIds = topics.filter(t => topicKind(t) === 'quiz').map(t => t._id);
    const homeworkIds = topics.filter(t => topicKind(t) === 'assignment').map(t => t._id);
    const [watched, passed, approved] = await Promise.all([
        lessonIds.length ? Progress.distinct('topicId', { userId: uid, topicId: { $in: lessonIds }, completed: true }) : [],
        quizIds.length ? QuizAttempt.distinct('topicId', { userId: uid, topicId: { $in: quizIds }, passed: true }) : [],
        homeworkIds.length
            ? TopicActivity.distinct('topicId', { userId: uid, topicId: { $in: homeworkIds }, type: 'assignment_done', ...HOMEWORK_DONE_FILTER })
            : [],
    ]);
    return {
        lessons: lessonIds.length - watched.length,
        quizzes: quizIds.length - passed.length,
        assignments: homeworkIds.length - approved.length,
    };
}

function todoText({ lessons, quizzes, assignments }) {
    const todo = [];
    if (lessons > 0) todo.push('watch its lesson videos to 100%');
    if (quizzes > 0) todo.push('pass its quiz');
    if (assignments > 0) todo.push('get its assignment approved');
    return todo.length === 1 ? todo[0] : `${todo.slice(0, -1).join(', ')} and ${todo[todo.length - 1]}`;
}

/**
 * Throws 403 (code CHAPTER_LOCKED) unless every chapter before the topic's chapter is complete.
 * @param {{ userId: string, topic: { chapterId?: any, courseId?: any } }} args
 */
export async function assertPreviousChaptersComplete({ userId, topic }) {
    if (!topic?.chapterId || !topic?.courseId) return;
    if (await CourseCompletion.exists({ userId: oid(userId), courseId: oid(topic.courseId) })) return;
    const chapters = await courseChapters(topic.courseId);
    const idx = chapters.findIndex(c => String(c._id) === String(topic.chapterId));
    if (idx <= 0) return;
    const before = chapters.slice(0, idx);
    const topics = await Topic.find({ courseId: oid(topic.courseId), deletedAt: null, chapterId: { $in: before.map(c => c._id) } })
        .select('_id chapterId video_type videoUrl').lean();
    for (const ch of before) {
        const own = topics.filter(t => String(t.chapterId) === String(ch._id));
        const left = await pendingWork({ userId, topics: own });
        if (left.lessons > 0 || left.quizzes > 0 || left.assignments > 0) {
            throw forbidden(`Complete "${ch.title}" first — ${todoText(left)}.`, 'CHAPTER_LOCKED');
        }
    }
}
