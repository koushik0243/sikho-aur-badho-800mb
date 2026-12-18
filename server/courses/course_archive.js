import mongoose from 'mongoose';
import Course from './course.model.js';
import { allowedCourseStatus, DRAFT } from '../_helpers/coursePublishable.js';

/**
 * Deleting a course archives it (QA B4 / A8).
 *
 * Before: the super admin sees what the course has (organizations that bought it, learners,
 * certificates) — deleteImpact. Deleting then hides it everywhere (deletedAt, status
 * 'deleted'), together with its chapters and lessons, but keeps every file: lesson videos,
 * intro video and PDFs used to be removed from disk, so a delete could never be undone.
 * Restore brings the course, its chapters and lessons back exactly as they were: the
 * status each had is kept in archivedStatus, and only the chapters and lessons archived with
 * the course (same deletedAt) come back — ones deleted on their own before stay deleted.
 */

const { ObjectId } = mongoose.Types;
const db = () => mongoose.connection.db;
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const oid = (id) => {
  if (!ObjectId.isValid(String(id))) throw httpError(400, 'A valid course is required.');
  return new ObjectId(String(id));
};

/**
 * What deleting the course would affect.
 * @returns {Promise<{ organizations: number, learners: number, certificates: number, paidOrders: number }>}
 */
export async function deleteImpact(courseId) {
  const id = oid(courseId);
  const [organizations, learners, certificates, paidOrders] = await Promise.all([
    db().collection('organization_courses').distinct('orgId', { courseId: id, deletedAt: null }).then(ids => ids.length),
    db().collection('course_assignments').distinct('userId', { courseId: id }).then(ids => ids.length),
    db().collection('course_completions').countDocuments({ courseId: id }),
    db().collection('orders').countDocuments({ deletedAt: null, status: 'success', 'items.courseId': id }),
  ]);
  return { organizations, learners, certificates, paidOrders };
}

// Pipeline updates: the current status is copied into archivedStatus, and copied back on restore.
const archiveSet = (deletedAt) => [{ $set: { archivedStatus: '$status', status: 'inactive', deletedAt, updatedAt: deletedAt } }];
const restoreSet = (now) => [
  { $set: { status: { $ifNull: ['$archivedStatus', 'active'] }, deletedAt: null, updatedAt: now } },
  { $unset: 'archivedStatus' },
];

/**
 * Archives a course with its chapters and lessons. Files stay on disk.
 * @returns {Promise<object|null>} the course as it was, or null when there is no such course
 */
export async function archiveCourse(courseId) {
  const id = oid(courseId);
  const deletedAt = new Date();
  const course = await Course.findOne({ _id: id, deletedAt: null }).lean();
  if (!course) return null;
  await Course.updateOne({ _id: id, deletedAt: null }, { $set: { deletedAt, status: 'deleted', archivedStatus: course.status || DRAFT, updatedAt: deletedAt } });
  await Promise.all([
    db().collection('chapters').updateMany({ courseId: id, deletedAt: null }, archiveSet(deletedAt)),
    db().collection('topics').updateMany({ courseId: id, deletedAt: null }, archiveSet(deletedAt)),
  ]);
  return course;
}

/**
 * Brings an archived course back with the chapters and lessons archived with it. It comes
 * back published only if it was and still qualifies (_helpers/coursePublishable.js).
 * @returns {Promise<{ _id, title, status }>}
 */
export async function restoreCourse(courseId) {
  const id = oid(courseId);
  const course = await Course.findOne({ _id: id, deletedAt: { $ne: null } }).lean();
  if (!course) throw httpError(404, 'Archived course not found.');
  const sameTitle = await Course.exists({
    _id: { $ne: id }, deletedAt: null, status: { $ne: 'deleted' },
    title: new RegExp(`^\\s*${String(course.title).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'),
  });
  if (sameTitle) throw httpError(409, `Another course is already called "${course.title}". Rename it first.`);

  const now = new Date();
  await Promise.all([
    db().collection('chapters').updateMany({ courseId: id, deletedAt: course.deletedAt }, restoreSet(now)),
    db().collection('topics').updateMany({ courseId: id, deletedAt: course.deletedAt }, restoreSet(now)),
  ]);
  await Course.updateOne({ _id: id }, { $set: { deletedAt: null, status: DRAFT, updatedAt: now }, $unset: { archivedStatus: '' } });
  const status = await allowedCourseStatus(id, course.archivedStatus || DRAFT);
  if (status !== DRAFT) await Course.updateOne({ _id: id }, { $set: { status } });
  return { _id: id, title: course.title, status };
}
