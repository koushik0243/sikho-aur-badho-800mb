import crypto from 'crypto';
import mongoose from 'mongoose';
import CourseCompletion from './course_completion.model.js';
import { certificateScoreOf } from './certificate_score.js';
import { finalAssignmentResult } from './final_assignment.js';

// A certificate's own number (QA D4): "CERT-XXXX-XXXX" (8 random hex digits), unique per
// certificate and stored on its course_completions record, so the number printed on the
// certificate can be checked by anyone at /verify/<number>.

export const CERTIFICATE_NO_RE = /^CERT-[0-9A-F]{4}-[0-9A-F]{4}$/;
const TRIES = 5;

export function newCertificateNo() {
  const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `CERT-${hex.slice(0, 4)}-${hex.slice(4)}`;
}

// The unique index on certificate_no (production builds no indexes automatically, db.js).
let indexReady = null;
const ensureIndex = () => {
  indexReady ??= CourseCompletion.createIndexes().catch((err) => {
    indexReady = null;
    console.error('[certificate] course_completions indexes:', err.message);
  });
  return indexReady;
};

/** The record's certificate number, giving it one first if it has none. */
export async function ensureCertificateNo(record) {
  if (!record?._id) return null;
  if (record.certificate_no) return record.certificate_no;
  await ensureIndex();
  for (let i = 0; i < TRIES; i += 1) {
    const no = newCertificateNo();
    try {
      const res = await CourseCompletion.updateOne(
        { _id: record._id, certificate_no: { $exists: false } }, { $set: { certificate_no: no } },
      );
      if (res.modifiedCount) return no;
      // Numbered at the same moment by another request: use that number.
      const now = await CourseCompletion.findById(record._id).select('certificate_no').lean();
      if (now?.certificate_no) return now.certificate_no;
    } catch (err) {
      if (err?.code !== 11000) throw err; // the same number twice (very rare): pick another
    }
  }
  throw new Error('Could not give the certificate a number.');
}

/**
 * What a public check of a certificate number shows (no sign-in): the learner, the course,
 * the issue date and the certificate score — or null when there is no such certificate.
 */
export async function verifyCertificate(certificateNo) {
  const no = String(certificateNo || '').trim().toUpperCase();
  if (!CERTIFICATE_NO_RE.test(no)) return null;
  const record = await CourseCompletion.findOne({ certificate_no: no }).lean();
  if (!record) return null;
  const db = mongoose.connection.db;
  const [learner, course] = await Promise.all([
    db.collection('users').findOne({ _id: record.userId }, { projection: { name: 1, orgId: 1 } }),
    db.collection('courses').findOne({ _id: record.courseId }, { projection: { title: 1 } }),
  ]);
  const org = learner?.orgId
    ? await db.collection('organizations').findOne({ _id: learner.orgId }, { projection: { org_name: 1 } })
    : null;
  return {
    certificateNo: no,
    learnerName: learner?.name || 'Learner',
    organization: org?.org_name || '',
    courseTitle: course?.title || 'Course',
    issuedOn: record.completedAt,
    score: await certificateScoreOf(record),
    finalAssignment: await finalAssignmentResult(record.userId, record.courseId),
  };
}
