'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { ReportTable, ShareCell, Badge } from './ReportParts';
import { PdfActions } from './ReportPdf';
import ExpiredCoursesTable from '../../ExpiredCourses/ExpiredCoursesTable';
import { dateLabel } from './reportFormat';
import { TRAINEE_STATUS, percentText } from './traineeData';
import { CHAPTER_STATUS, QUIZ_RESULT } from '../../StoreOwner/Reports/employeeProgressData';
import s from './Report.module.css';

const OBJECT_ID = /^[a-f\d]{24}$/i;
const LEVEL = { beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' };
const ACCOUNT_STATUS = { active: 'Active', inactive: 'Inactive', suspended: 'Suspended', deleted: 'Deleted' };

const StatusText = ({ status }) => (
  <span className={`${s.status} ${s[`tstatus_${status}`] || ''}`}>{TRAINEE_STATUS[status]?.label || CHAPTER_STATUS[status] || status}</span>
);
const QuizResult = ({ result }) => {
  const r = QUIZ_RESULT[result];
  if (!r) return '—';
  return r.tone ? <Badge tone={r.tone} label={r.label} /> : <span className={s.subText}>{r.label}</span>;
};

/** GET /report/trainees/:learnerId, keyed by id so a new id shows "Loading" without a reset in an effect. */
function useTraineeDetail(learnerId) {
  const [result, setResult] = useState({ id: null, data: null, error: '' });
  const valid = OBJECT_ID.test(learnerId || '');

  useEffect(() => {
    if (!valid) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `report/trainees/${learnerId}?t=${Date.now()}`)
      .then(res => { if (!cancelled) setResult({ id: learnerId, data: res?.data || null, error: res?.data ? '' : 'Learner not found.' }); })
      .catch(err => {
        if (!cancelled) setResult({ id: learnerId, data: null, error: err?.statusCode === 404 ? 'Learner not found.' : (err?.message || 'Failed to load the learner.') });
      });
    return () => { cancelled = true; };
  }, [learnerId, valid]);

  if (!valid) return { loading: false, report: null, error: 'Learner not found.' };
  const current = result.id === learnerId;
  return { loading: !current, report: current ? result.data : null, error: current ? result.error : '' };
}

export default function TraineeDetailReport() {
  const { learnerId } = useParams();
  const { loading, report, error } = useTraineeDetail(learnerId);
  const l = report?.learner;
  const t = report?.totals;
  const manyCourses = (report?.courses.length || 0) > 1;

  async function buildPdf(output) {
    const { generateTraineeDetailPDF } = await import('../../../lib/generateTraineeDetailPDF');
    return generateTraineeDetailPDF(report, { output });
  }

  return (
    <SuperAdminShell activeSection="report-trainees">
      <div className={s.page}>
        <header className={s.header}>
          <div>
            <Link href="/superadmin/reports/trainees" className={s.backLink}>← Trainees</Link>
            <h1 className={s.title}>{l?.name || (loading ? 'Trainee' : 'Learner')}</h1>
            <p className={s.subtitle}>
              {l ? [l.email, l.empId && `Employee ID ${l.empId}`, l.organization || 'No organization'].filter(Boolean).join(' · ') : 'Learner report'}
            </p>
          </div>
          <PdfActions title={l ? `Trainee: ${l.name}` : 'Trainee'} build={buildPdf} disabled={!report || loading} />
        </header>

        {error && <p className={s.errorText}>{error}</p>}
        {loading ? <p className={s.empty}>Loading learner…</p> : report && (
          <div className={s.sections}>
            <section className={s.tiles} aria-label="Summary">
              <div className={`${s.tile} ${s.tileHero}`}>
                <span className={s.tileLabel}>Average progress</span>
                <span className={s.heroValue}>{percentText(t.avgProgress)}</span>
              </div>
              <div className={s.tile}>
                <span className={s.tileLabel}>Courses</span>
                <span className={s.tileValue}>{t.courses} <small className={s.tileSub}>{t.completed} completed</small></span>
              </div>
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
                <li><span className={s.statLabel}>Last activity</span><span className={s.statValue}>{l.lastActivity ? dateLabel(l.lastActivity) : 'Never'}</span></li>
                <li><span className={s.statLabel}>Last sign-in</span><span className={s.statValue}>{l.lastLoginAt ? dateLabel(l.lastLoginAt) : 'Not recorded'}</span></li>
                <li><span className={s.statLabel}>Joined</span><span className={s.statValue}>{dateLabel(l.joinedAt)}</span></li>
                <li><span className={s.statLabel}>Certificates</span><span className={s.statValue}>{t.certificates}</span></li>
              </ul>
              <p className={s.note}>
                Courses: {t.completed} completed · {t.inProgress} in progress · {t.notStarted} not started · {t.dropout} dropout
                (no learning activity for {report.dropoutDays}+ days).
              </p>
            </section>

            <ReportTable id="crs-h" title="Enrolled courses" rows={report.courses} rowKey={c => c.courseId}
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
              ]} />

            {/* Earlier runs of courses whose access ended (kept when bought and assigned again) */}
            <ExpiredCoursesTable userId={learnerId} flush />

            <ReportTable id="chp-h" title="Chapter-wise progress" rows={report.chapters} rowKey={c => `${c.courseId}-${c.chapterId}`} pageSize={25}
              empty="No chapters in the enrolled courses."
              columns={[
                ...(manyCourses ? [{ label: 'Course', render: c => c.course }] : []),
                { label: 'Chapter', className: s.nameCell, render: c => c.chapter },
                { label: 'Lessons', align: 'right', render: c => (c.lessons ? `${c.lessonsDone}/${c.lessons}` : '—') },
                { label: 'Quiz', render: c => <QuizResult result={c.result} /> },
                { label: 'Best score', align: 'right', render: c => (c.bestScore === null ? '—' : `${c.bestScore}%`) },
                { label: 'Attempts', align: 'right', render: c => (c.quizzes ? c.attempts : '—') },
                { label: 'Progress', render: c => <ShareCell share={c.progress} /> },
                { label: 'Status', className: s.nowrap, render: c => <StatusText status={c.status} /> },
              ]}
              footer={<p className={s.note}>A chapter is completed when every lesson video is watched and every chapter quiz is passed. Best score = the highest quiz score in the chapter.</p>} />

            <ReportTable id="qz-h" title="Quiz results" rows={report.tests} rowKey={q => q.topicId} pageSize={25}
              empty="No quiz attempts yet."
              columns={[
                { label: 'Quiz', className: s.nameCell, render: q => q.quiz },
                { label: 'Chapter', render: q => <>{q.chapter}{manyCourses && <span className={s.subText}>{q.course}</span>}</> },
                { label: 'Attempts', align: 'right', render: q => q.attempts },
                { label: 'Best', align: 'right', render: q => `${q.bestScore}%` },
                { label: 'Last', align: 'right', render: q => `${q.lastScore}%` },
                { label: 'Pass mark', align: 'right', render: q => percentText(q.passMark) },
                { label: 'Result', render: q => <QuizResult result={q.passed ? 'passed' : 'failed'} /> },
                { label: 'Last attempt', className: s.nowrap, render: q => dateLabel(q.lastAt) },
              ]}
              footer={<p className={s.note}>One row per quiz taken. Passed shows once any attempt reached the pass mark.</p>} />
          </div>
        )}
      </div>
    </SuperAdminShell>
  );
}
