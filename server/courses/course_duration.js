import mongoose from 'mongoose';
import Course from './course.model.js';
import Chapter from '../chapters/chapter.model.js';
import Topic from '../topics/topic.model.js';

// A course's length = its lesson videos added up. It is stored on the course
// (Course.lessonDurationSec, in seconds) so any page can read it straight away; it is
// recalculated whenever a lesson, a chapter or the course itself is saved or deleted
// (topic.service, chapter.service, course.service call refreshCourseDuration).

// Topic types that are not lesson videos (same as the learner player).
const NOT_LESSON_TYPES = ['quiz', 'zoom_link', 'assignment'];
const toInt = (field) => ({ $convert: { input: field, to: 'int', onError: 0, onNull: 0 } });
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const isId = (id) => id && mongoose.Types.ObjectId.isValid(String(id));

/**
 * Total length (seconds) of each course's lesson videos: the sum of every lesson's stored
 * duration (hr / min / sec, measured from the video on upload) in the chapters learners
 * see. Deleted lessons and deleted / inactive chapters don't count.
 * @param {Array} courseIds
 * @returns {Promise<Map<string, number>>} courseId → seconds (courses without lessons absent)
 */
export async function lessonDurationByCourse(courseIds) {
    const ids = [...new Set(courseIds.filter(isId).map(String))].map(oid);
    if (!ids.length) return new Map();
    const chapters = await Chapter.find({ courseId: { $in: ids }, deletedAt: null, status: { $ne: 'inactive' } })
        .select('_id courseId').lean();
    if (!chapters.length) return new Map();
    const courseOfChapter = new Map(chapters.map(c => [String(c._id), String(c.courseId)]));
    const rows = await Topic.aggregate([
        { $match: {
            courseId: { $in: ids }, chapterId: { $in: chapters.map(c => c._id) }, deletedAt: null,
            video_type: { $nin: NOT_LESSON_TYPES }, videoUrl: { $nin: [null, ''] },
        } },
        { $group: {
            _id: { courseId: '$courseId', chapterId: '$chapterId' },
            seconds: { $sum: { $add: [
                { $multiply: [toInt('$duration_hr'), 3600] },
                { $multiply: [toInt('$duration_min'), 60] },
                toInt('$duration_sec'),
            ] } },
        } },
    ]);
    // A lesson counts for its course only while its chapter is in that same course.
    const totals = new Map();
    for (const r of rows) {
        const courseId = String(r._id.courseId);
        if (courseOfChapter.get(String(r._id.chapterId)) !== courseId) continue;
        totals.set(courseId, (totals.get(courseId) || 0) + Math.max(0, r.seconds));
    }
    return totals;
}

/**
 * Recalculates and stores Course.lessonDurationSec for these courses (the course's
 * updatedAt is left alone — this is derived data, not an edit).
 * @returns {Promise<Map<string, number>>} courseId → stored seconds
 */
export async function refreshCourseDuration(...courseIds) {
    const ids = [...new Set(courseIds.flat().filter(isId).map(String))];
    if (!ids.length) return new Map();
    const totals = await lessonDurationByCourse(ids);
    const stored = new Map(ids.map(id => [id, totals.get(id) || 0]));
    await Course.bulkWrite([...stored].map(([id, seconds]) => ({
        updateOne: { filter: { _id: oid(id) }, update: { $set: { lessonDurationSec: seconds } } },
    })));
    return stored;
}

/**
 * refreshCourseDuration that never fails the request it follows: the lesson / chapter /
 * course is already saved, so a failure here is only logged (the next save fixes it).
 */
export async function refreshCourseDurationQuietly(...courseIds) {
    try {
        await refreshCourseDuration(...courseIds);
    } catch (err) {
        console.error(`[course-duration] could not update ${courseIds.flat().join(', ')}: ${err.message}`);
    }
}
