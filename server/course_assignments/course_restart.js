// A learner whose access to a course ended starts it over when the organization buys the
// course again and re-assigns it (course_assignment.service.js → createCourseAssignment).
// Everything the learner did in the earlier run is removed, so the course plays exactly as it
// does for a new learner: chapters locked in order, quizzes and homework to do again, and the
// aptitude test (if the course has one) to take again.
//
// Removed: lesson progress, quiz attempts and activity locks, homework submissions (with their
// video files) and Zoom joins, the certificate record, the aptitude attempt.
// Kept: the learner's own notes and chapter reviews (their writing, not progress), and the
// earlier run itself as an expired course (expired_course.model.js) with a snapshot of what
// it achieved — captureEndedRun() before anything is removed, then saveEndedRun().
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import Topic from '../topics/topic.model.js';
import Progress from '../progress/progress.model.js';
import QuizAttempt from '../quiz_attempts/quiz_attempt.model.js';
import QuizLock, { VideoLock } from '../quiz_attempts/quiz_lock.model.js';
import QuizStart from '../quiz_attempts/quiz_start.model.js';
import TopicActivity, { allVideos } from '../topic_activity/topic_activity.model.js';
import CourseCompletion from '../course_completions/course_completion.model.js';
import AptitudeAttempt from '../aptitude_attempts/aptitude_attempt.model.js';
import Course from '../courses/course.model.js';
import ExpiredCourse from './expired_course.model.js';
import { getMyProgressReport } from '../reports/my_progress_report.service.js';
import { endedRun, runSnapshot } from './expired_course_rules.js';

const { ObjectId } = mongoose.Types;
const toId = (v) => new ObjectId(String(v));

// Same folder topic_activity.controller.js uploads homework videos to.
const SUBMISSION_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'private', 'assignment-submissions');

/** Deletes homework video files; a file already gone is fine, any other failure is logged. */
async function removeSubmissionFiles(names) {
    await Promise.all(names.map(async (name) => {
        try {
            await fs.rm(path.join(SUBMISSION_DIR, path.basename(name)), { force: true });
        } catch (err) {
            console.error(`[course restart] could not delete homework video ${name}:`, err.message);
        }
    }));
}

/**
 * What the learner's run of a course achieved, read while its assignments and progress still
 * exist (the progress report only counts assigned courses). Nothing is saved yet.
 * @param {{ userId: any, courseId: any, assignments: object[] }} run  the run's assignments
 * @returns {Promise<object>} the expired course record to save with saveEndedRun()
 */
export async function captureEndedRun({ userId, courseId, assignments }) {
    const uid = toId(userId);
    const cid = toId(courseId);
    const [report, completion, course] = await Promise.all([
        getMyProgressReport({ userId: String(uid), courseId: String(cid) }),
        CourseCompletion.findOne({ userId: uid, courseId: cid }).select('completedAt').lean(),
        Course.findById(cid).select('title').lean(),
    ]);
    const row = (report?.courses || []).find(c => String(c.courseId) === String(cid));
    const run = endedRun(assignments);
    return {
        userId: uid,
        courseId: cid,
        organizationId: run?.organizationId ?? null,
        courseTitle: course?.title || row?.course || '',
        assignedAt: run?.assignedAt ?? null,
        expiresAt: run?.expiresAt ?? null,
        snapshot: runSnapshot(row),
        certificateAt: completion?.completedAt || null,
    };
}

/**
 * Saves a captured run as an expired course.
 * @param {object} captured  from captureEndedRun()
 * @param {'reassigned'|'removed'} reason
 */
export async function saveEndedRun(captured, reason) {
    return (await ExpiredCourse.create({ ...captured, reason, endedAt: new Date() })).toObject();
}

/**
 * Removes everything a learner did in one course (see the top of this file).
 * @param {{ userId: any, courseId: any }} learnerCourse
 * @returns {Promise<{ progress: number, quizAttempts: number, homework: number, certificate: number, aptitude: number }>}
 *   how many records were removed of each kind
 */
export async function clearLearnerCourseProgress({ userId, courseId }) {
    const uid = toId(userId);
    const cid = toId(courseId);
    // Older quiz attempts may lack courseId: match them by the course's topics too.
    const topicIds = await Topic.distinct('_id', { courseId: cid });
    const activityFilter = { userId: uid, courseId: cid };
    const activities = await TopicActivity.find(activityFilter).select('videos submission').lean();
    const videoFiles = activities.flatMap(a => allVideos(a).map(v => v.file)).filter(Boolean);

    const [progress, quizAttempts, , , homework, certificate, aptitude] = await Promise.all([
        Progress.deleteMany({ userId: uid, courseId: cid }),
        QuizAttempt.deleteMany({ userId: uid, $or: [{ courseId: cid }, { topicId: { $in: topicIds } }] }),
        QuizLock.deleteMany({ userId: uid, courseId: cid }),
        VideoLock.deleteMany({ userId: uid, courseId: cid }),
        TopicActivity.deleteMany(activityFilter),
        CourseCompletion.deleteMany({ userId: uid, courseId: cid }),
        AptitudeAttempt.deleteMany({ userId: uid, courseId: cid }),
        QuizStart.deleteMany({ userId: uid, courseId: cid }),
    ]);
    await removeSubmissionFiles(videoFiles); // only once their records are gone

    return {
        progress: progress.deletedCount,
        quizAttempts: quizAttempts.deletedCount,
        homework: homework.deletedCount,
        certificate: certificate.deletedCount,
        aptitude: aptitude.deletedCount,
    };
}
