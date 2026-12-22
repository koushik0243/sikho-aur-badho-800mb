'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import apiServiceHandler from '../../../service/apiService';
import { ReportTable, ShareCell, Badge } from './ReportParts';
import ExpiredCoursesTable from '../../ExpiredCourses/ExpiredCoursesTable';
import { dateLabel, durationText } from './reportFormat';
import { TRAINEE_STATUS, percentText } from './traineeData';
import { CHAPTER_STATUS, QUIZ_RESULT } from '../../StoreOwner/Reports/employeeProgressData';
import s from './Report.module.css';

// One learner's full report: shared by the super admin (Trainees → a name, Report → Learners)
// and the store owner (Report → Learners). The data is GET /report/trainees/:id or
// GET /org-report/learners/:id — the same shape. With ?courseId= it is about that one course,
// and `report.course` adds its access dates and homework assignments.

export const OBJECT_ID = /^[a-f\d]{24}$/i;
const LEVEL = { beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' };
const ACCOUNT_STATUS = { active: 'Active', inactive: 'Inactive', suspended: 'Suspended', deleted: 'Deleted' };
/** A homework assignment's state for the learner (report.course.assignments[].status). */
export const ASSIGNMENT_STATUS = {
  approved:      { label: 'Approved', tone: 'ok', rgb: [21, 128, 61] },
  pending:       { label: 'Waiting for review', tone: 'info', rgb: [29, 78, 216] },
  reupload:      { label: 'Rejected', tone: 'critical', rgb: [185, 28, 28] },
  not_submitted: { label: 'Not submitted', tone: null, rgb: [107, 114, 128] },
};

const StatusText = ({ status }) => (
  <span className={`${s.status} ${s[`tstatus_${status}`] || ''}`}>{TRAINEE_STATUS[status]?.label || CHAPTER_STATUS[status] || status}</span>
);
const QuizResult = ({ result }) => {
  const r = QUIZ_RESULT[result];
  if (!r) return '—';
  return r.tone ? <Badge tone={r.tone} label={r.label} /> : <span className={s.subText}>{r.label}</span>;
};

/**
 * Loads one learner's report (optionally for one course), keyed by learner + course so a new
 * pick shows "Loading" without a reset in an effect.
 * @param {string} learnerId
 * @param {(id: string) => string} urlFor  the API path for a learner id
 * @param {string} [courseId]  '' = every course
 * @returns {{ loading: boolean, report: object | null, error: string }}
 */
export function useLearnerReport(learnerId, urlFor, courseId = '') {
  const [result, setResult] = useState({ key: null, data: null, error: '' });
  const valid = OBJECT_ID.test(learnerId || '') && (!courseId || OBJECT_ID.test(courseId));
  const url = valid ? urlFor(learnerId) : '';
  const key = `${learnerId}|${courseId}`;

  useEffect(() => {
    if (!url) return undefined;
    let cancelled = false;
    // Timestamp defeats apiServiceHandler's GET cache so fresh progress shows.
    const q = new URLSearchParams({ t: String(Date.now()) });
    if (courseId) q.set('courseId', courseId);
    apiServiceHandler('GET', `${url}?${q}`)
      .then(res => { if (!cancelled) setResult({ key, data: res?.data || null, error: res?.data ? '' : 'Learner not found.' }); })
      .catch(err => {
        // GET errors can arrive wrapped (statusCode) or as the raw axios error (response.status).
        const status = err?.statusCode ?? err?.response?.status;
        const message = status === 404 ? 'Learner not found.' : (err?.response?.data?.message || err?.message || 'Failed to load the learner.');
        if (!cancelled) setResult({ key, data: null, error: message });
      });
    return () => { cancelled = true; };
  }, [url, courseId, key]);

  if (!valid) return { loading: false, report: null, error: learnerId ? 'Learner not found.' : '' };
  const current = result.key === key;
  return { loading: !current, report: current ? result.data : null, error: current ? result.error : '' };
}

/** Builds the learner PDF (View PDF → 'blob', Export PDF → 'save'). */
export async function buildLearnerPdf(report, output, label = 'Trainee') {
  const { generateTraineeDetailPDF } = await import('../../../lib/generateTraineeDetailPDF');
  return generateTraineeDetailPDF(report, { output, label });
}

/** Summary tiles, who the learner is, enrolled / expired courses, chapters and quiz results. */
/** The selected course: access dates, where the learner is, aptitude and certificate. */
function CourseCard({ course, row }) {
  const expired = course.expiresAt && new Date(course.expiresAt) < new Date();
  return (
    <section className={s.card} aria-labelledby="course-h">
      <h2 id="course-h" className={s.cardTitle}>Course · {course.title}</h2>
      {!course.enrolled && !row ? (
        <p className={s.note}>This learner is not enrolled in this course.</p>
      ) : (
        <ul className={s.statRow}>
          <li><span className={s.statLabel}>Status</span><span className={s.statValue}>{row ? <StatusText status={row.status} /> : '—'}</span></li>
          <li><span className={s.statLabel}>Progress</span><span className={s.statValue}>{row ? `${row.progress}%` : '—'}</span></li>
          <li><span className={s.statLabel}>Assigned on</span><span className={s.statValue}>{course.assignedAt ? dateLabel(course.assignedAt) : (row ? dateLabel(row.enrolledAt) : '—')}</span></li>
          <li><span className={s.statLabel}>{expired ? 'Access ended' : 'Access until'}</span><span className={s.statValue}>{course.expiresAt ? dateLabel(course.expiresAt) : 'No expiry'}</span></li>
          <li><span className={s.statLabel}>Now on</span><span className={s.statValue}>{row?.currentChapter?.title || (row?.status === 'completed' ? 'Finished' : '—')}</span></li>
          <li><span className={s.statLabel}>Aptitude</span><span className={s.statValue}>{row?.aptitude ? `${LEVEL[row.aptitude.level] || 'Taken'}${row.aptitude.score !== null ? ` · ${row.aptitude.score}%` : ''}` : 'Not taken'}</span></li>
          <li><span className={s.statLabel}>Certificate</span><span className={s.statValue}>{row?.certificate ? `Earned${row.completedAt ? ` ${dateLabel(row.completedAt)}` : ''}` : 'Not yet'}</span></li>
          <li><span className={s.statLabel}>Last activity</span><span className={s.statValue}>{row?.lastActivity ? dateLabel(row.lastActivity) : 'Never'}</span></li>
        </ul>
      )}
    </section>
  );
}

const AssignmentStatus = ({ status }) => {
  const a = ASSIGNMENT_STATUS[status];
  if (!a) return '—';
  return a.tone ? <Badge tone={a.tone} label={a.label} /> : <span className={s.subText}>{a.label}</span>;
};

export default function LearnerReportBody({ report, learnerId, quizResultPath = '' }) {
  const l = report.learner;
  const t = report.totals;
  const manyCourses = report.courses.length > 1;
  const course = report.course || null; // set when one course was picked
  const courseRow = course ? report.courses.find(c => c.courseId === course.courseId) || null : null;
  const assignments = course?.assignments || [];
  const approved = assignments.filter(a => a.status === 'approved').length;

  return (
    <div className={s.sections}>
      <section className={s.tiles} aria-label="Summary">
        <div className={`${s.tile} ${s.tileHero}`}>
          <span className={s.tileLabel}>Average progress</span>
          <span className={s.heroValue}>{percentText(t.avgProgress)}</span>
        </div>
        {course ? (
          <div className={s.tile}>
            <span className={s.tileLabel}>Assignments approved</span>
            <span className={s.tileValue}>{approved} <small className={s.tileSub}>of {assignments.length}</small></span>
          </div>
        ) : (
          <div className={s.tile}>
            <span className={s.tileLabel}>Courses</span>
            <span className={s.tileValue}>{t.courses} <small className={s.tileSub}>{t.completed} completed</small></span>
          </div>
        )}
        <div className={s.tile}>
          <span className={s.tileLabel}>Chapters done</span>
          <span className={s.tileValue}>{t.chaptersDone} <small className={s.tileSub}>of {t.chapters}</small></span>
        </div>
        <div className={s.tile}>
          <span className={s.tileLabel}>Quizzes passed</span>
          <span className={s.tileValue}>{t.testsPassed} <small className={s.tileSub}>{t.testsFailed} not yet · avg best {percentText(t.avgBestScore)}</small></span>
        </div>
      </section>

      <section className={s.card} aria-labelledby="who-h">
        <h2 id="who-h" className={s.cardTitle}>Learner</h2>
        <ul className={s.statRow}>
          <li><span className={s.statLabel}>Account</span><span className={`${s.statValue} ${s[`status_${l.accountStatus}`] || ''}`}>{ACCOUNT_STATUS[l.accountStatus] || l.accountStatus}</span></li>
          <li><span className={s.statLabel}>Organization</span><span className={s.statValue}>{l.organization || '—'}</span></li>
          {!course && <li><span className={s.statLabel}>Last activity</span><span className={s.statValue}>{l.lastActivity ? dateLabel(l.lastActivity) : 'Never'}</span></li>}
          <li><span className={s.statLabel}>Last sign-in</span><span className={s.statValue}>{l.lastLoginAt ? dateLabel(l.lastLoginAt) : 'Not recorded'}</span></li>
          <li><span className={s.statLabel}>Joined</span><span className={s.statValue}>{dateLabel(l.joinedAt)}</span></li>
          {!course && <li><span className={s.statLabel}>Certificates</span><span className={s.statValue}>{t.certificates}</span></li>}
        </ul>
        {!course && (
          <p className={s.note}>
            Courses: {t.completed} completed · {t.inProgress} in progress · {t.notStarted} not started · {t.dropout} dropout
            (no learning activity for {report.dropoutDays}+ days).
          </p>
        )}
      </section>

      {course && <CourseCard course={course} row={courseRow} />}

      {!course && <ReportTable id="crs-h" title="Enrolled courses" rows={report.courses} rowKey={c => c.courseId}
        empty="Not enrolled in any course."
        columns={[
          { label: 'Course', className: s.nameCell, render: c => <>{c.course}{c.currentChapter && <span className={s.subText}>Now on: {c.currentChapter.title}</span>}</> },
          { label: 'Enrolled on', className: s.nowrap, render: c => dateLabel(c.enrolledAt) },
          { label: 'Progress', render: c => <ShareCell share={c.progress} /> },
          { label: 'Status', className: s.nowrap, render: c => <StatusText status={c.status} /> },
          { label: 'Chapters', align: 'right', render: c => `${c.chaptersDone}/${c.chapters}` },
          { label: 'Quizzes passed', align: 'right', render: c => (c.quizzes ? `${c.quizPassed}/${c.quizzes}${c.quizFailed ? ` · ${c.quizFailed} failed` : ''}` : '—') },
          { label: 'Avg best score', align: 'right', render: c => percentText(c.avgBestScore) },
          { label: 'Aptitude', className: s.nowrap, render: c => (c.aptitude ? `${LEVEL[c.aptitude.level] || 'Taken'}${c.aptitude.score !== null ? ` · ${c.aptitude.score}%` : ''}` : '—') },
          { label: 'Completed on', className: s.nowrap, render: c => (c.completedAt ? <>{dateLabel(c.completedAt)}{c.certificate && <span className={s.subText}>Certificate</span>}</> : '—') },
          { label: 'Last activity', className: s.nowrap, render: c => (c.lastActivity ? dateLabel(c.lastActivity) : 'Never') },
        ]} />}

      {/* Earlier runs of courses whose access ended (kept when bought and assigned again) */}
      <ExpiredCoursesTable userId={learnerId} courseId={course?.courseId || ''} flush />

      <ReportTable id="chp-h" title="Chapter-wise progress" rows={report.chapters} rowKey={c => `${c.courseId}-${c.chapterId}`} pageSize={25}
        empty="No chapters in the enrolled courses."
        columns={[
          ...(manyCourses ? [{ label: 'Course', render: c => c.course }] : []),
          { label: 'Chapter', className: s.nameCell, render: c => c.chapter },
          { label: 'Lessons', align: 'right', render: c => (c.lessons ? `${c.lessonsDone}/${c.lessons}` : '—') },
          { label: 'Time on lessons', align: 'right', className: s.nowrap, render: c => durationText(c.watchSec) },
          { label: 'Time on quiz', align: 'right', className: s.nowrap, render: c => durationText(c.quizSec) },
          { label: 'Quiz', render: c => <QuizResult result={c.result} /> },
          { label: 'Best score', align: 'right', render: c => (c.bestScore === null ? '—' : `${c.bestScore}%`) },
          { label: 'Attempts', align: 'right', render: c => (c.quizzes ? c.attempts : '—') },
          { label: 'Progress', render: c => <ShareCell share={c.progress} /> },
          { label: 'Status', className: s.nowrap, render: c => <StatusText status={c.status} /> },
        ]}
        footer={<p className={s.note}>A chapter is completed when every lesson video is watched and every chapter quiz is passed. Best score = the highest quiz score in the chapter. Time on lessons = lesson video time actually watched; time on quiz = total time taken across the quiz attempts in the chapter that recorded it.</p>} />

      <ReportTable id="qz-h" title="Quiz results" rows={report.tests} rowKey={q => q.topicId} pageSize={25}
        empty="No quiz attempts yet."
        columns={[
          { label: 'Quiz', className: s.nameCell, render: q => (quizResultPath && learnerId
            ? <Link className={s.rowLink} href={`${quizResultPath}?learnerId=${encodeURIComponent(learnerId)}&courseId=${encodeURIComponent(q.courseId)}`} title="Open this learner's quiz results for the course">{q.quiz}</Link>
            : q.quiz) },
          { label: 'Chapter', render: q => <>{q.chapter}{manyCourses && <span className={s.subText}>{q.course}</span>}</> },
          { label: 'Attempts', align: 'right', render: q => q.attempts },
          { label: 'Time taken (last)', align: 'right', className: s.nowrap, render: q => durationText(q.lastSec) },
          { label: 'Avg time', align: 'right', className: s.nowrap, render: q => durationText(q.avgSec) },
          { label: 'Total time', align: 'right', className: s.nowrap, render: q => durationText(q.totalSec) },
          { label: 'Best', align: 'right', render: q => `${q.bestScore}%` },
          { label: 'Last', align: 'right', render: q => `${q.lastScore}%` },
          { label: 'Pass mark', align: 'right', render: q => percentText(q.passMark) },
          { label: 'Result', render: q => <QuizResult result={q.passed ? 'passed' : 'failed'} /> },
          { label: 'Last attempt', className: s.nowrap, render: q => dateLabel(q.lastAt) },
        ]}
        footer={<p className={s.note}>One row per quiz taken. Passed shows once any attempt reached the pass mark. Times come from the attempts that recorded them (older attempts have none).</p>} />

      {course && (
        <ReportTable id="asg-h" title="Assignments" rows={assignments} rowKey={a => a.topicId} pageSize={25}
          empty="This course has no homework assignments."
          columns={[
            { label: 'Assignment', className: s.nameCell, render: a => a.title },
            { label: 'Chapter', render: a => a.chapter },
            { label: 'Videos', align: 'right', render: a => a.videos || '—' },
            { label: 'Video decisions', className: s.nowrap, render: a => (a.videos ? `${a.videosApproved} approved · ${a.videosRejected} rejected` : '—') },
            { label: 'Result', render: a => <AssignmentStatus status={a.status} /> },
            { label: 'Reviewed by', render: a => (a.reviewerName ? <>{a.reviewerName}{a.reviewedAt && <span className={s.subText}>{dateLabel(a.reviewedAt)}</span>}</> : '—') },
            { label: 'Last upload', className: s.nowrap, render: a => (a.lastUploadAt ? dateLabel(a.lastUploadAt) : '—') },
          ]}
          footer={<p className={s.note}>Result is the final review of the assignment. Video decisions are the Approve / Reject given on each uploaded video.</p>} />
      )}
    </div>
  );
}
