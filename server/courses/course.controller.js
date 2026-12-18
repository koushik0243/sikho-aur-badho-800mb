import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import fs from 'fs';
import multer from 'multer';
import * as CourseHelper from './course.service.js';
import Course from './course.model.js';
import { requireSuperAdmin } from '../middleware/authMiddleware.js';
import { deletedCourseError, isCourseDeleted } from '../_helpers/deletedCourse.js';
import mongoose from 'mongoose';
import { requester, LEARNER } from '../middleware/accountAccess.js';
import CourseAssignment from '../course_assignments/course_assignment.model.js';
import { withParentCategories } from './course_category_parents.js';
import { deleteImpact, restoreCourse } from './course_archive.js';
import { assertLearnerCanAccessCourse, learnerCourseIdFilter } from '../_helpers/learnerCourseAccess.js';
import {
    initialVideoStatus, isLocalUploadPath, queueVideoConversion,
    isAllowedVideoName, ALLOWED_VIDEO_FORMATS_LABEL,
} from '../_helpers/videoConvert.js';
import { deleteVideoFiles } from '../_helpers/deleteVideoFiles.js';
import {
    MAX_INTRO_PDFS, MAX_INTRO_PDF_BYTES, MAX_INTRO_PDF_LABEL, isPdfName, assertValidIntroPdfs,
    introPdfRecord, parseKeepList, mergeIntroPdfs, deleteIntroPdfFiles,
} from './course_intro_pdfs.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const Router = express.Router();

// ── Multer configuration ──────────────────────────────────────────────────────
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const subfolder = { intro_video: 'videos', intro_pdfs: 'documents' }[file.fieldname] || 'images';
        const uploadDir = path.join(__dirname, '..', 'public', 'uploads', 'courses', subfolder);
        import('fs').then(({ default: fs }) => {
            fs.mkdirSync(uploadDir, { recursive: true });
            cb(null, uploadDir);
        });
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
    }
});

// Intro videos use the app-wide formats (videoConvert.js: MP4, WebM, MOV, AVI, MKV) with an
// 800 MB cap. Files that don't play in every browser are converted to MP4 after upload.
const badFile = (message) => Object.assign(new Error(message), { statusCode: 400 });

const fileFilter = (req, file, cb) => {
    if (file.fieldname === 'course_image') {
        if (!file.mimetype.startsWith('image/')) {
            return cb(badFile('Only image files are allowed for course image.'));
        }
    }
    if (file.fieldname === 'intro_video') {
        if (!isAllowedVideoName(file.originalname)) {
            return cb(badFile(`Please upload a video in ${ALLOWED_VIDEO_FORMATS_LABEL} format.`));
        }
    }
    if (file.fieldname === 'intro_pdfs' && !isPdfName(file.originalname)) {
        return cb(badFile('Only PDF files can be attached to the intro video.'));
    }
    cb(null, true);
};

// The intro video is capped at 800 MB = 838,860,800 bytes (the same cap as lesson videos;
// must match INTRO_VIDEO_LIMIT in client/src/lib/videoUpload.js). The course image keeps
// its 500 MB cap and each supporting PDF its 50 MB cap. multer's limit is one number for
// every field (the largest), so the tighter caps are checked in rejectOversizedFiles.
export const MAX_INTRO_VIDEO_BYTES = 800 * 1024 * 1024;
export const MAX_INTRO_VIDEO_LABEL = '800 MB';
const MAX_COURSE_IMAGE_BYTES = 500 * 1024 * 1024;

const upload = multer({ storage, fileFilter, limits: { fileSize: MAX_INTRO_VIDEO_BYTES } });
const courseUpload = upload.fields([
    { name: 'course_image', maxCount: 1 },
    { name: 'intro_video', maxCount: 1 },
    { name: 'intro_pdfs', maxCount: MAX_INTRO_PDFS },
]);

// Deletes this request's uploads (a failed save would otherwise leave up to 800 MB behind).
const removeUploadedFiles = (files) => {
    Object.values(files || {}).flat().forEach(f => fs.unlink(f.path, () => {}));
};

const sizeLimitError = (fieldname, fileName) => {
    if (fieldname === 'course_image') return 'Course image exceeds the 500 MB size limit.';
    if (fieldname === 'intro_pdfs') {
        return `${fileName ? `"${fileName}"` : 'A PDF'} exceeds the ${MAX_INTRO_PDF_LABEL} size limit for a PDF.`;
    }
    return `Intro video exceeds the ${MAX_INTRO_VIDEO_LABEL} size limit.`;
};

const rejectOversizedFiles = (files) => {
    const cap = { course_image: MAX_COURSE_IMAGE_BYTES, intro_pdfs: MAX_INTRO_PDF_BYTES };
    const tooLarge = Object.values(files || {}).flat()
        .find(f => f.size > (cap[f.fieldname] ?? MAX_INTRO_VIDEO_BYTES));
    if (!tooLarge) return;
    removeUploadedFiles(files);
    const err = new Error(sizeLimitError(tooLarge.fieldname, tooLarge.originalname));
    err.statusCode = 400;
    throw err;
};

// multer's own errors (file over 800 MB, more files than allowed) get a clear message.
const uploadError = (err) => {
    let message = null;
    if (err?.code === 'LIMIT_FILE_SIZE') message = sizeLimitError(err.field);
    else if (err?.code === 'LIMIT_UNEXPECTED_FILE' && err.field === 'intro_video') {
        message = 'Only one intro video can be uploaded.';
    } else if (err?.code === 'LIMIT_UNEXPECTED_FILE' && err.field === 'intro_pdfs') {
        message = `A course can have at most ${MAX_INTRO_PDFS} supporting PDFs.`;
    }
    if (!message) return err;
    return Object.assign(new Error(message), { statusCode: 400 });
};

/**
 * Checks this request's files before anything is saved: sizes, then that every PDF is a real
 * PDF. On failure the uploads are deleted and the error is thrown.
 */
const checkUploadedFiles = async (files) => {
    rejectOversizedFiles(files);
    try {
        await assertValidIntroPdfs(files?.intro_pdfs || []);
    } catch (err) {
        removeUploadedFiles(files);
        throw err;
    }
};

/**
 * Sets body.intro_pdfs from this request: the course's existing PDFs that the builder still
 * keeps (intro_pdfs_keep, a JSON list of their URLs; absent = keep them all), then the new
 * uploads. Leaves body.intro_pdfs unset when nothing about the PDFs changed.
 * @returns {string[]} URLs of the PDFs this save drops (deleted from disk once saved)
 */
const applyIntroPdfs = (body, files, existing = []) => {
    const keepUrls = parseKeepList(body.intro_pdfs_keep);
    delete body.intro_pdfs_keep;
    delete body.intro_pdfs; // only ever set from uploaded files
    const added = (files?.intro_pdfs || []).map(introPdfRecord);
    if (!added.length && keepUrls === null) return [];
    const { next, removed } = mergeIntroPdfs(existing, keepUrls, added);
    body.intro_pdfs = next;
    return removed;
};

// Helper: parse body + attach uploaded file paths
const parseBodyWithFiles = (req) => {
    const body = { ...req.body };
    // Parse JSON-stringified arrays sent via FormData
    ['catIds', 'subCatIds', 'tagIds', 'aptitudeSelectedQuestionIds'].forEach(key => {
        if (typeof body[key] === 'string') {
            try { body[key] = JSON.parse(body[key]); } catch { body[key] = [body[key]]; }
        }
    });
    // Aptitude settings arrive as a JSON string via FormData, or an object via JSON
    if (typeof body.aptitudeSettings === 'string') {
        try { body.aptitudeSettings = JSON.parse(body.aptitudeSettings); } catch { delete body.aptitudeSettings; }
    }
    // Boolean coercion from FormData strings
    if (body.enable_review !== undefined) body.enable_review = body.enable_review === 'true' || body.enable_review === true;
    if (body.qna_enabled !== undefined) body.qna_enabled = body.qna_enabled === 'true' || body.qna_enabled === true;
    if (body.autoplay_next !== undefined) body.autoplay_next = body.autoplay_next === 'true' || body.autoplay_next === true;
    if (body.aptitudeEnabled !== undefined) body.aptitudeEnabled = body.aptitudeEnabled === 'true' || body.aptitudeEnabled === true;
    // Number coercion
    if (body.max_students !== undefined) body.max_students = Number(body.max_students) || 0;
    // Attach uploaded file paths
    if (req.files?.course_image?.[0]) {
        const img = req.files.course_image[0];
        body.course_image = `/uploads/courses/images/${img.filename}`;
    }
    // The playback status is only ever set here, never taken from the request, and only an
    // upload can point intro_video at a local /uploads/ file.
    delete body.introVideoStatus;
    if (isLocalUploadPath(body.intro_video)) delete body.intro_video;
    if (req.files?.intro_video?.[0]) {
        const vid = req.files.intro_video[0];
        body.intro_video = `/uploads/courses/videos/${vid.filename}`;
    }
    return body;
};

// An uploaded intro video is probed: one that already plays in every browser is
// 'ready'; anything else is 'processing' until videoConvert.js turns it into an MP4.
const parseBodyWithIntroVideo = async (req) => {
    const body = parseBodyWithFiles(req);
    // Every chosen sub-category / child category comes with its parent (QA A10).
    Object.assign(body, await withParentCategories(body));
    const vid = req.files?.intro_video?.[0];
    if (!vid) return body;
    try {
        body.introVideoStatus = await initialVideoStatus(vid.path);
    } catch (probeErr) {
        const err = new Error(`${probeErr.message} Please upload a video in ${ALLOWED_VIDEO_FORMATS_LABEL} format.`);
        err.statusCode = 400;
        throw err;
    }
    return body;
};

const afterIntroVideoSaved = (course) => {
    if (course?.introVideoStatus !== 'processing' || !course.intro_video) return;
    queueVideoConversion({
        model: Course, id: course._id, field: 'intro_video', statusField: 'introVideoStatus', url: course.intro_video,
    });
};

const createCourse = async (req, res, next) => {
    courseUpload(req, res, async (err) => {
        if (err) return next(uploadError(err));
        try {
            await checkUploadedFiles(req.files);
            const userId = req.user?._id || null;
            const body = await parseBodyWithIntroVideo(req);
            applyIntroPdfs(body, req.files);
            const data = await CourseHelper.createCourse(body, userId);
            if (req.files?.intro_video?.[0]) afterIntroVideoSaved(data);
            res.status(200).json({ status: 200, message: "Successfully added.", data });
        } catch (error) {
            removeUploadedFiles(req.files);
            next(error);
        }
    });
};

/**
 * One course, as GET /course/:id returns it (also used by the learner course bundle).
 * A deleted course throws a 410 instead of giving an empty reply, so store owner and
 * learner screens can show "deleted, no longer available". An unknown course is null.
 */
export async function getCourseForViewer(courseId) {
    const data = await CourseHelper.editCourse(courseId);
    if (!data && await isCourseDeleted(courseId)) throw deletedCourseError();
    return data;
}

const editCourse = async (req, res, next) => {
    try {
        // A learner may open only a course assigned to them (404 otherwise). Its details stay
        // readable after access ended (certificate page); the lessons don't (learner-bundle).
        await assertLearnerCanAccessCourse(req, req.params.id, { allowExpired: true });
        const data = await getCourseForViewer(req.params.id);
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

const updateCourse = async (req, res, next) => {
    courseUpload(req, res, async (err) => {
        if (err) return next(uploadError(err));
        try {
            await checkUploadedFiles(req.files);
            const body = await parseBodyWithIntroVideo(req);
            const current = mongoose.isValidObjectId(req.params.id)
                ? await Course.findOne({ _id: req.params.id, deletedAt: null }).select('intro_pdfs').lean()
                : null;
            const droppedPdfs = applyIntroPdfs(body, req.files, current?.intro_pdfs || []);
            const data = await CourseHelper.updateCourse(req.params.id, body);
            if (!data) removeUploadedFiles(req.files); // no such course: nothing references the upload
            // updateCourse returns the course as it was *before* the update, so use what was saved.
            else {
                if (req.files?.intro_video?.[0]) {
                    afterIntroVideoSaved({ _id: data._id, ...body });
                    // The intro video it replaced is no longer used: remove it from disk.
                    // deleteVideoFiles keeps a file another course or lesson still points at.
                    if (data.intro_video && data.intro_video !== body.intro_video) void deleteVideoFiles([data.intro_video]);
                }
                // PDFs the builder removed (kept on disk while another course still lists them).
                if (droppedPdfs.length) void deleteIntroPdfFiles(droppedPdfs);
            }
            res.status(200).json({ status: 200, message: "Successfully updated.", data });
        } catch (error) {
            removeUploadedFiles(req.files);
            next(error);
        }
    });
};

/**
 * The course list for an account, as GET /course/list returns it (also used by the learner
 * dashboard bundle). A learner gets only the courses assigned to them — the learner pages use
 * this list to fill in their own courses' details, and the whole catalogue is neither needed
 * nor theirs to see.
 * @param {object|null} me  the signed-in account from requester(req)
 */
export async function listCoursesFor(me, { status, catId, level, createdBy } = {}) {
    const ids = me?.user_type === LEARNER
        ? await CourseAssignment.distinct('courseId', { userId: new mongoose.Types.ObjectId(String(me._id)) })
        : undefined;
    return CourseHelper.listCourse({ status, catId, level, createdBy, ids });
}

const listCourse = async (req, res, next) => {
    try {
        const { status, catId, level, createdBy } = req.query;
        const data = await listCoursesFor(await requester(req), { status, catId, level, createdBy });
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

const listCoursesWithStats = async (req, res, next) => {
    try {
        const { status } = req.query;
        // A learner sees only their assigned courses (undefined = no limit for other accounts).
        const ids = await learnerCourseIdFilter(req);
        const data = await CourseHelper.listCoursesWithStats({ status, ids });
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

const listCoursePagination = async (req, res, next) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;
        const { status, catId, level, createdBy, search, catIds, subCatIds } = req.query;
        // A learner pages through only their assigned courses, like GET /list.
        const ids = await learnerCourseIdFilter(req);
        // ?archived=true: the deleted (archived) courses — super admin only (QA B4).
        const archived = req.query.archived === 'true' && (await requester(req))?.user_type === 'superadmin';
        const filters = { status, catId, level, createdBy, search, catIds, subCatIds, ids, archived };

        const [courses, total] = await Promise.all([
            CourseHelper.listCoursePagination(page, limit, filters),
            CourseHelper.getCourseCount(filters)
        ]);
        res.status(200).json({
            status: 200,
            message: "Successfully fetched.",
            data: courses,
            total,
            totalPages: Math.ceil(total / limit),
            currentPage: page
        });
    } catch (error) {
        next(error);
    }
};

const deleteCourse = async (req, res, next) => {
    try {
        const data = await CourseHelper.deleteCourse(req.params.id);
        res.status(200).json({ status: 200, message: "Successfully deleted.", data });
    } catch (error) {
        next(error);
    }
};

// GET /course/delete-impact/:id — what deleting would affect (shown in the confirmation).
const courseDeleteImpact = async (req, res, next) => {
    try {
        const data = await deleteImpact(req.params.id);
        res.status(200).json({ status: 200, message: "Successfully fetched.", data });
    } catch (error) {
        next(error);
    }
};

// POST /course/restore/:id — brings an archived course back (course_archive.js).
const restoreArchivedCourse = async (req, res, next) => {
    try {
        const data = await restoreCourse(req.params.id);
        const how = data.status === 'published' ? 'published again' : 'as a draft';
        res.status(200).json({ status: 200, message: `"${data.title}" is restored ${how}.`, data });
    } catch (error) {
        next(error);
    }
};

const checkCourseTitle = async (req, res, next) => {
    try {
        const { title, catId, excludeId } = req.query;
        if (!title || !catId) {
            return res.status(400).json({ status: 400, message: "title and catId are required." });
        }
        const data = await CourseHelper.checkCourseTitle(title, catId, excludeId || null);
        res.status(200).json({ status: 200, message: "Successfully checked.", data });
    } catch (error) {
        next(error);
    }
};

// Only super admins build courses. The guard runs before multer, so a non-admin's
// upload (intro video up to 800 MB) is never written to disk.
Router.post('/create', requireSuperAdmin, createCourse);
Router.get('/list', listCourse);
Router.get('/list-with-stats', listCoursesWithStats);
Router.get('/list-pagination', listCoursePagination);
Router.get('/check', checkCourseTitle);
Router.get('/edit/:id', editCourse);
Router.put('/update/:id', requireSuperAdmin, updateCourse);
Router.get('/delete/:id', requireSuperAdmin, deleteCourse);
Router.get('/delete-impact/:id', requireSuperAdmin, courseDeleteImpact);
Router.post('/restore/:id', requireSuperAdmin, restoreArchivedCourse);
Router.get('/:id', editCourse);

export default Router;
