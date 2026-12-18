import mongoose from 'mongoose';
import QuizAttempt from './quiz_attempt.model.js';
import Topic from '../topics/topic.model.js';
import Progress from '../progress/progress.model.js';
import CourseCompletion from '../course_completions/course_completion.model.js';

// When a learner may take (submit) a chapter's quiz:
//
//  1. Every lesson video of the quiz's chapter must be watched to 100% first.
//     (A learner who already holds the course certificate is never blocked.)
//     A FAILED attempt (before the quiz is first passed) starts that over: the chapter's lesson
//     videos count as unwatched again (requireLessonRewatch below), so the learner must watch
//     the complete lesson video once more before trying the quiz again.
//  2. Until the quiz is passed, its own "Attempts allowed" setting applies.
//  3. Once it is passed (which opens the next chapter), the learner may take it exactly
//     ONE more time to improve the score. The better of the passing attempt and that one
//     counts (reports and the certificate already use the best score per quiz), and the
//     quiz is then closed. Only a SUBMITTED quiz is an attempt: one started and left
//     unfinished is not saved, so it never uses up a try.

// Topic types that are not watchable lessons (same as the learner player's getTopicType).
const NOT_LESSON_TYPES = ['quiz', 'zoom_link', 'assignment'];
export const IMPROVEMENT_ATTEMPTS = 1;

const forbidden = (message, code) => Object.assign(new Error(message), { status: 403, code });
const oid = (id) => new mongoose.Types.ObjectId(String(id));

/** The lessons with a video in a chapter (the ones that must be watched). */
async function chapterLessonIds(chapterId) {
    const lessons = await Topic.find({
        chapterId: oid(chapterId),
        deletedAt: null,
        video_type: { $nin: NOT_LESSON_TYPES },
        videoUrl: { $nin: [null, ''] },
    }).select('_id').lean();
    return lessons.map(t => t._id);
}

/**
 * Throws 403 unless every lesson video of the topic's chapter is fully watched.
 * `what` names what is being unlocked, for the message: 'quiz' or 'assignment'.
 */
export async function assertChapterLessonsWatched({ userId, topic, what = 'quiz' }) {
    if (!topic?.chapterId) return;
    const lessonIds = await chapterLessonIds(topic.chapterId);
    if (lessonIds.length === 0) return;
    if (topic.courseId && await CourseCompletion.exists({ userId: oid(userId), courseId: oid(topic.courseId) })) return;
    const watched = await Progress.countDocuments({ userId: oid(userId), topicId: { $in: lessonIds }, completed: true });
    if (watched < lessonIds.length) {
        const action = what === 'assignment' ? 'sending its assignment' : 'taking its quiz';
        throw forbidden(
            lessonIds.length === 1
                ? `Watch the lesson video of this chapter to 100% before ${action}.`
                : `Watch every lesson video of this chapter to 100% before ${action}.`,
            'LESSON_NOT_WATCHED',
        );
    }
}

/**
 * The learner's standing on one quiz, from their submitted attempts.
 * @returns {{ attempts: number, passed: boolean, attemptsAfterPass: number, bestScore: number|null }}
 */
export async function quizStanding({ userId, topicId }) {
    const attempts = await QuizAttempt.find({ userId: oid(userId), topicId: oid(topicId) })
        .select('passed totalScore createdAt').sort({ createdAt: 1, _id: 1 }).lean();
    const firstPass = attempts.findIndex(a => a.passed);
    return {
        attempts: attempts.length,
        passed: firstPass !== -1,
        attemptsAfterPass: firstPass === -1 ? 0 : attempts.length - firstPass - 1,
        bestScore: attempts.length ? Math.max(...attempts.map(a => Number(a.totalScore) || 0)) : null,
    };
}

/**
 * After a failed attempt at a quiz the learner has not passed yet: the chapter's lesson videos
 * are unwatched again (watch record back to 0, not completed), so the usual rule 1 above makes
 * them watch the whole lesson video once more before the next attempt. Not applied to a learner
 * who already holds the course certificate (never blocked), nor after the quiz was passed
 * (the extra attempt may fail without it).
 * @returns {Promise<boolean>} whether the lessons were reset
 */
export async function requireLessonRewatch({ userId, topic }) {
    if (!topic?.chapterId) return false;
    if (topic.courseId && await CourseCompletion.exists({ userId: oid(userId), courseId: oid(topic.courseId) })) return false;
    const lessonIds = await chapterLessonIds(topic.chapterId);
    if (lessonIds.length === 0) return false;
    await Progress.updateMany(
        { userId: oid(userId), topicId: { $in: lessonIds } },
        { $set: { completed: false, percentage: 0, watchedSeconds: 0, lastPosition: 0, reportedAt: null } },
    );
    return true;
}

/** Throws 403 when the learner may not submit another attempt at this quiz. */
export async function assertCanAttemptQuiz({ userId, topicId, settings }) {
    const standing = await quizStanding({ userId, topicId });
    if (standing.passed) {
        if (standing.attemptsAfterPass >= IMPROVEMENT_ATTEMPTS) {
            throw forbidden(
                `You have already used your extra attempt at this quiz. Your best score (${standing.bestScore}%) is your final score.`,
                'QUIZ_CLOSED',
            );
        }
        return standing; // the one improvement attempt — not limited by "Attempts allowed"
    }
    if (settings.attemptsAllowed > 0 && standing.attempts >= settings.attemptsAllowed) {
        throw forbidden(
            `No attempts left — this quiz allows ${settings.attemptsAllowed} attempt${settings.attemptsAllowed === 1 ? '' : 's'}.`,
            'NO_ATTEMPTS_LEFT',
        );
    }
    return standing;
}
