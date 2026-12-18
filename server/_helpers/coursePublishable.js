import mongoose from 'mongoose';
import Course from '../courses/course.model.js';
import Chapter from '../chapters/chapter.model.js';
import Topic from '../topics/topic.model.js';

/**
 * A course can be published only when it has at least one chapter holding both a lesson
 * (with its video) and a quiz. Anything less is a draft: a "Publish" request saves it as a draft, and a
 * published course that loses its last such chapter (the lesson, quiz or chapter is
 * deleted) goes back to draft.
 */

export const PUBLISHED = 'published';
export const DRAFT = 'draft';

const toId = (id) => (mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null);

/** True when the course has a live chapter with a live lesson and a live quiz. */
export async function isCoursePublishable(courseId) {
    const course = toId(courseId);
    if (!course) return false;
    const chapterIds = await Chapter.distinct('_id', { courseId: course, deletedAt: null, status: { $ne: 'inactive' } });
    if (!chapterIds.length) return false;
    const live = { chapterId: { $in: chapterIds }, deletedAt: null };
    // The lesson must have its video (QA B6/B7): a lesson without one can't be published.
    const withLesson = await Topic.distinct('chapterId', { ...live, video_type: 'lesson', videoUrl: { $nin: [null, ''] } });
    if (!withLesson.length) return false;
    return Boolean(await Topic.exists({ ...live, chapterId: { $in: withLesson }, video_type: 'quiz' }));
}

/** The status to save: 'published' becomes 'draft' when the course can't be published yet. */
export async function allowedCourseStatus(courseId, requested) {
    if (requested !== PUBLISHED) return requested;
    return (await isCoursePublishable(courseId)) ? PUBLISHED : DRAFT;
}

/**
 * Puts a published course back to draft when it no longer has a chapter with a lesson and
 * a quiz (after a lesson, quiz or chapter was deleted or moved). Resolves to true when it did.
 */
export async function unpublishIfIncomplete(courseId) {
    const course = toId(courseId);
    if (!course) return false;
    const isPublished = await Course.exists({ _id: course, deletedAt: null, status: PUBLISHED });
    if (!isPublished || await isCoursePublishable(course)) return false;
    const res = await Course.updateOne({ _id: course, deletedAt: null, status: PUBLISHED }, { $set: { status: DRAFT, updatedAt: new Date() } });
    return res.modifiedCount > 0;
}
