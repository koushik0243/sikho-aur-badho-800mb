import mongoose from 'mongoose';
import Topic from './topic.model.js';
import QuizQuestion from '../quiz_questions/quiz_question.model.js';
import { CLEARED_LESSON_VIDEO, deleteVideoFiles } from '../_helpers/deleteVideoFiles.js';
import { isCourseDeleted, isChapterOfDeletedCourse } from '../_helpers/deletedCourse.js';
import { unpublishIfIncomplete } from '../_helpers/coursePublishable.js';
import { refreshCourseDurationQuietly } from '../courses/course_duration.js';
import { quizSettingsError } from '../quiz_attempts/quiz_settings.js';

// What a course needs to stay published: a chapter with a lesson and a quiz.
const COUNTS_FOR_PUBLISHING = new Set(['lesson', 'quiz']);

// A deleted course's lessons are not shown to anyone (_helpers/deletedCourse.js).
const ofDeletedCourse = async (filters = {}) =>
    (await isCourseDeleted(filters.courseId)) || (await isChapterOfDeletedCourse(filters.chapterId));

const { ObjectId } = mongoose.Types;

const buildQuery = (filters = {}) => {
    const query = { deletedAt: null };
    if (filters.status) query.status = filters.status;
    if (filters.courseId && ObjectId.isValid(filters.courseId)) {
        query.courseId = new ObjectId(filters.courseId);
    }
    if (filters.chapterId && ObjectId.isValid(filters.chapterId)) {
        query.chapterId = new ObjectId(filters.chapterId);
    }
    return query;
};

// A lesson video's length is stored as hours / minutes / seconds (strings of whole numbers).
// Anything else sent in (negative, fractional, text) is stored as '0'.
const DURATION_FIELDS = ['duration_hr', 'duration_min', 'duration_sec'];
const MAX_DURATION_PART = 9999;
function cleanDurationPart(value) {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 && n <= MAX_DURATION_PART ? String(n) : '0';
}

// "How many videos can upload?" on an assignment: a whole number from 1 to 50.
const MAX_VIDEOS_LIMIT = 50;
function cleanMaxVideos(value) {
    if (value === undefined) return undefined;
    if (value === null || value === '') return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > MAX_VIDEOS_LIMIT) {
        const err = new Error(`"How many videos can upload?" must be a whole number from 1 to ${MAX_VIDEOS_LIMIT}.`);
        err.statusCode = 400;
        throw err;
    }
    return n;
}

// A chapter has at most one quiz. Its questions are generated from the chapter's lesson
// video, so a second quiz is never needed.
async function assertChapterHasNoQuiz(chapterId) {
    if (!chapterId || !ObjectId.isValid(chapterId)) return;
    const existing = await Topic.exists({ chapterId: new ObjectId(chapterId), video_type: 'quiz', deletedAt: null });
    if (!existing) return;
    const err = new Error('This chapter already has a quiz. Edit the existing quiz instead of adding a new one.');
    err.statusCode = 409;
    throw err;
}

export const ONE_LESSON_MESSAGE = 'This chapter already has a lesson. Each chapter can have only one lesson — edit the existing lesson (and add its video if it has none).';

// A chapter has at most one lesson (one lesson video); its quiz is generated from it.
// `exceptId` is the lesson being edited (it may stay in its own chapter).
export async function assertChapterHasNoLesson(chapterId, exceptId = null) {
    if (!chapterId || !ObjectId.isValid(chapterId)) return;
    const filter = { chapterId: new ObjectId(chapterId), video_type: 'lesson', deletedAt: null };
    if (exceptId && ObjectId.isValid(exceptId)) filter._id = { $ne: new ObjectId(exceptId) };
    if (!(await Topic.exists(filter))) return;
    const err = new Error(ONE_LESSON_MESSAGE);
    err.statusCode = 409;
    throw err;
}

// Lesson-video fields only the server sets (topic.controller.js / topic.transcript.js).
const COMPRESSED_FIELDS = [
    'compressedVideoUrl', 'compressedSourceUrl', 'compressedVideoStatus',
    'compressedVideoSize', 'compressedVideoError', 'compressedVideoStartedAt',
    'compressedVideoProgress', 'compressedVideoEtaSec',
];

// Course-builder details of a lesson that learners and store owners never need: the
// compressed copy for QA generation (they watch videoUrl) and the transcript.
const BUILDER_ONLY_FIELDS = [
    ...COMPRESSED_FIELDS,
    'transcript', 'transcriptVideoUrl', 'transcriptStatus', 'transcriptError', 'transcriptUpdatedAt',
];

/** A topic (or list of topics) without the course-builder-only fields. */
export function withoutBuilderFields(data) {
    const strip = (t) => {
        if (!t || typeof t !== 'object') return t;
        const copy = { ...t };
        BUILDER_ONLY_FIELDS.forEach(f => delete copy[f]);
        return copy;
    };
    return Array.isArray(data) ? data.map(strip) : strip(data);
}

/** 400 for quiz settings that can't be saved (quiz_settings.js). */
function assertQuizSettings(settings) {
    const message = quizSettingsError(settings);
    if (message) throw Object.assign(new Error(message), { statusCode: 400 });
}

export const createTopic = async (data) => {
    try {
        assertQuizSettings(data.quizSettings);
        if (data.video_type === 'quiz') await assertChapterHasNoQuiz(data.chapterId);
        if (data.video_type === 'lesson') await assertChapterHasNoLesson(data.chapterId);
        const created = await new Topic({
            courseId: data.courseId,
            chapterId: data.chapterId,
            title: data.title,
            desc: data.desc || '',
            video_type: data.video_type || 'file',
            imageUrl: data.imageUrl || null,
            videoUrl: data.videoUrl || null,
            videoStatus: data.videoStatus || null, // set by the controller, never from the request
            ...Object.fromEntries(COMPRESSED_FIELDS.filter(f => data[f] !== undefined).map(f => [f, data[f]])),
            duration_hr: cleanDurationPart(data.duration_hr),
            duration_min: cleanDurationPart(data.duration_min),
            duration_sec: cleanDurationPart(data.duration_sec),
            attachments: data.attachments || [],
            maxVideos: data.video_type === 'assignment' ? (cleanMaxVideos(data.maxVideos) ?? null) : null,
            quizSettings: data.quizSettings || null,
            order: data.order,
            isPreview: data.isPreview !== undefined ? data.isPreview : false,
            isPublished: data.isPublished !== undefined ? data.isPublished : true,
            status: data.status || 'active'
        }).save();
        // A new lesson video adds to its course's stored length.
        await refreshCourseDurationQuietly(created.courseId);
        return created;
    } catch (error) {
        throw error;
    }
};

export const editTopic = async (editId) => {
    try {
        return await Topic.findOne({ _id: editId, deletedAt: null }).lean();
    } catch (error) {
        throw error;
    }
};

export const updateTopic = async (updateId, data) => {
    try {
        const fields = [
            'courseId', 'chapterId', 'title', 'desc', 'video_type',
            'imageUrl', 'videoUrl', 'duration_hr', 'duration_min', 'duration_sec', 'attachments',
            'quizSettings', 'order', 'isPreview', 'isPublished', 'status', 'maxVideos',
            'videoStatus', ...COMPRESSED_FIELDS // set by the controller, never from the request
        ];
        // Moving a lesson into another chapter, or turning a topic into a lesson, must not
        // give that chapter a second lesson. (Editing a lesson in place is always allowed,
        // also in chapters that got several lessons before this rule existed.)
        if (data.chapterId !== undefined || data.video_type === 'lesson') {
            const current = await Topic.findOne({ _id: updateId, deletedAt: null }).select('chapterId video_type').lean();
            const type = data.video_type ?? current?.video_type;
            const targetChapter = String(data.chapterId ?? current?.chapterId ?? '');
            const changes = current && (targetChapter !== String(current.chapterId) || current.video_type !== 'lesson');
            if (changes && type === 'lesson') await assertChapterHasNoLesson(targetChapter, updateId);
        }
        assertQuizSettings(data.quizSettings);
        if (data.maxVideos !== undefined) data = { ...data, maxVideos: cleanMaxVideos(data.maxVideos) };
        const updateFields = {};
        for (const field of fields) {
            if (data[field] !== undefined) updateFields[field] = data[field];
        }
        for (const field of DURATION_FIELDS) {
            if (updateFields[field] !== undefined) updateFields[field] = cleanDurationPart(updateFields[field]);
        }

        if (Object.keys(updateFields).length === 0) {
            return await Topic.findOne({ _id: updateId, deletedAt: null }).lean();
        }

        updateFields.updatedAt = new Date();

        // The course it belonged to, in case this update moves it to another course.
        const previousCourseId = updateFields.courseId !== undefined
            ? (await Topic.findOne({ _id: updateId }).select('courseId').lean())?.courseId
            : null;
        const saved = await Topic.findOneAndUpdate(
            { _id: updateId, deletedAt: null },
            { $set: updateFields },
            // the saved lesson — the builder reads the new video/image path from it
            { returnDocument: 'after', runValidators: true }
        ).lean();
        // A lesson / quiz moved to another chapter or turned into another type can leave its
        // course without a chapter that has both: the course is then a draft again.
        if (saved && (updateFields.chapterId !== undefined || updateFields.video_type !== undefined || updateFields.courseId !== undefined)) {
            await unpublishIfIncomplete(saved.courseId);
        }
        // Its course's stored lesson-video length (and the old course's, if it moved).
        if (saved) await refreshCourseDurationQuietly(saved.courseId, previousCourseId);
        return saved;
    } catch (error) {
        throw error;
    }
};

export const listTopic = async (filters = {}) => {
    try {
        if (await ofDeletedCourse(filters)) return [];
        const query = buildQuery(filters);
        return await Topic.find(query).sort({ order: 1, title: 1 }).lean();
    } catch (error) {
        throw error;
    }
};

export const listTopicPagination = async (page, limit, filters = {}) => {
    try {
        if (await ofDeletedCourse(filters)) return [];
        const query = buildQuery(filters);
        return await Topic.find(query)
            .sort({ order: 1, title: 1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();
    } catch (error) {
        throw error;
    }
};

export const getTopicCount = async (filters = {}) => {
    try {
        if (await ofDeletedCourse(filters)) return 0;
        const query = buildQuery(filters);
        return await Topic.countDocuments(query);
    } catch (error) {
        throw error;
    }
};

// A chapter's quiz is generated from its lesson video, so once the chapter has no lesson
// left its quiz goes too: the quiz topic and its questions are deleted (soft, like every
// delete here; learners' past attempts are kept). Chapters that still hold another lesson
// (made before the one-lesson rule) keep their quiz. Returns the deleted quizzes' ids.
async function deleteQuizOfLessonlessChapter(chapterId, deletedAt) {
    if (!chapterId) return [];
    const lessonLeft = await Topic.exists({ chapterId, video_type: 'lesson', deletedAt: null });
    if (lessonLeft) return [];
    const quizzes = await Topic.find({ chapterId, video_type: 'quiz', deletedAt: null }).select('_id').lean();
    if (!quizzes.length) return [];
    const quizIds = quizzes.map(q => q._id);
    await Topic.updateMany({ _id: { $in: quizIds }, deletedAt: null }, { $set: { deletedAt, status: 'inactive' } });
    await QuizQuestion.updateMany({ quizId: { $in: quizIds }, deletedAt: null }, { $set: { deletedAt } });
    return quizIds.map(String);
}

// Deleting a lesson also removes its uploaded video and the video's compressed copy from
// disk (_helpers/deleteVideoFiles.js), and the chapter's quiz (deleteQuizOfLessonlessChapter).
// Resolves to the deleted topic with `removedQuizIds` (ids of quizzes deleted with it), or null.
export const deleteTopic = async (delId) => {
    try {
        const deletedAt = new Date();
        const deleted = await Topic.findOneAndUpdate(
            { _id: delId, deletedAt: null },
            { $set: { deletedAt, status: 'inactive', ...CLEARED_LESSON_VIDEO } },
            { returnDocument: 'before' }
        ).lean();
        if (!deleted) return null;
        // The lesson video and its compressed (≤ 24 MB) copy for QA generation.
        await deleteVideoFiles([deleted.videoUrl, deleted.compressedVideoUrl]);
        const removedQuizIds = deleted.video_type === 'lesson'
            ? await deleteQuizOfLessonlessChapter(deleted.chapterId, deletedAt)
            : [];
        // Without a chapter that has a lesson and a quiz the course is a draft again.
        if (COUNTS_FOR_PUBLISHING.has(deleted.video_type)) await unpublishIfIncomplete(deleted.courseId);
        await refreshCourseDurationQuietly(deleted.courseId);
        return { ...deleted, removedQuizIds };
    } catch (error) {
        throw error;
    }
};

export const checkTopicTitle = async (title, courseId, chapterId, excludeId = null) => {
    try {
        const query = {
            title: { $regex: `^${title}$`, $options: 'i' },
            courseId,
            chapterId,
            deletedAt: null
        };
        if (excludeId) query._id = { $ne: excludeId };
        const existing = await Topic.findOne(query).lean();
        return { isDuplicate: !!existing };
    } catch (error) {
        throw error;
    }
};
