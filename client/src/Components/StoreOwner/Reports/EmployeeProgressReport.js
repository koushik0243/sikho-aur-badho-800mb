'use client';

import { useState } from 'react';
import { LearnerName, useReport, ReportTable, ShareCell, Badge } from '../../SuperAdmin/Reports/ReportParts';
import { PdfActions } from '../../SuperAdmin/Reports/ReportPdf';
import { dateLabel } from '../../SuperAdmin/Reports/reportFormat';
import { percentText } from '../../SuperAdmin/Reports/traineeData';
import { PHASE_SHORT, QUIZ_RESULT, quizSummary, RULES_TEXT } from './employeeProgressData';
import { PhaseCell, StatusText } from './ProgressCells';
import { PagedTable, useTablePages, fetchFullReport, learnerHref } from './PagedTable';
import s from '../../SuperAdmin/Reports/Report.module.css';

const Person = ({ r }) => (
  <><LearnerName name={r.name} href={learnerHref(r.learnerId)} />{r.email && <span className={s.subText}>{r.email}</span>}</>
);

export default function EmployeeProgressReport() {
  const [learnerId, setLearnerId] = useState('');
  const [courseId, setCourseId] = useState('');
  const { pageParams, setPage, resetPages } = useTablePages();
  const state = useReport('progress', { learnerId, courseId, ...pageParams }, 'all', 'org-report');
  const { report, loading, error, startLoading } = state;
  const goToPage = (table) => (page) => { startLoading(); setPage(table, page); };
  // A new filter starts every table at page 1.
  const changeFilter = (set) => (e) => { startLoading(); resetPages(); set(e.target.value); };

  const employeeName = learnerId ? (report?.options.employees.find(e => e.id === learnerId)?.name || 'Selected employee') : 'All employees';
  const courseName = courseId ? (report?.options.courses.find(c => c.id === courseId)?.title || 'Selected course') : 'All courses';

  // View PDF / Export PDF build the same file (output 'blob' for the preview, 'save' to download).
  async function buildPdf(output) {
    const { generateEmployeeProgressPDF } = await import('../../../lib/generateEmployeeProgressPDF');
    // The page holds one page of each table; the PDF lists every row.
    const full = await fetchFullReport('progress', { learnerId, courseId });
    return generateEmployeeProgressPDF(full, { employee: employeeName, course: courseName, output });
  }

  const t = report?.totals;
  const oneEmployee = Boolean(learnerId), oneCourse = Boolean(courseId);
  const who = oneEmployee ? [] : [{ label: 'Employee', render: r => <Person r={r} /> }];
  const which = oneCourse ? [] : [{ label: 'Course', className: s.minName, render: r => r.course }];

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>Employee Progress</h1>
          <p className={s.subtitle}>Chapter-wise and phase-wise progress · {employeeName} · {courseName}</p>
        </div>
        <PdfActions title="Employee Progress" build={buildPdf} disabled={!report || loading} />
      </header>

      <div className={s.filters} role="group" aria-label="Report filters">
        <label className={s.field}>
          <span>Employee</span>
          <select value={learnerId} onChange={changeFilter(setLearnerId)}>
            <option value="">All employees</option>
            {(report?.options.employees || []).map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <label className={s.field}>
          <span>Course</span>
          <select value={courseId} onChange={changeFilter(setCourseId)}>
            <option value="">All courses</option>
            {(report?.options.courses || []).map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
      </div>
      {error && <p className={s.errorText}>{error}</p>}

      {loading && !report ? <p className={s.empty}>Loading progress…</p> : report && (
        <div className={`${s.sections} ${loading ? s.refreshing : ''}`}>
          <div>
            <section className={s.tiles} aria-label="Summary">
              <div className={`${s.tile} ${s.tileHero}`}>
                <span className={s.tileLabel}>Average progress</span>
                <span className={s.heroValue}>{t.avgProgress === null ? '—' : `${t.avgProgress}%`} <small className={s.tileSub}>{t.enrollments} course{t.enrollments === 1 ? '' : 's'} · {t.employees} employee{t.employees === 1 ? '' : 's'}</small></span>
              </div>
              <div className={s.tile}><span className={s.tileLabel}>Chapters completed</span><span className={s.tileValue}>{t.chaptersDone} <small className={s.tileSub}>of {t.chapters}</small></span></div>
              <div className={s.tile}><span className={s.tileLabel}>Quiz results</span><span className={s.tileValue}>{t.quizPassed} <small className={s.tileSub}>passed · {t.quizFailed} failed</small></span></div>
              <div className={s.tile}><span className={s.tileLabel}>Courses completed</span><span className={s.tileValue}>{t.completed} <small className={s.tileSub}>{t.certificates} certificate{t.certificates === 1 ? '' : 's'}</small></span></div>
            </section>
            <p className={s.statusLine}>Progress is current (as of now). Pick an employee and / or a course above to focus the report.</p>
          </div>

          <ReportTable id="ph-h" title="Phase-wise progress" rows={report.phaseSummary} rowKey={p => p.key}
            empty="No enrolled courses."
            columns={[
              { label: 'Phase', className: s.nameCell, render: (p, i) => `${i + 1}. ${p.label}` },
              { label: 'Courses', align: 'right', render: p => p.applicable },
              { label: 'Finished', align: 'right', render: p => p.finished },
              { label: 'In progress', align: 'right', render: p => p.inProgress },
              { label: 'Not started', align: 'right', render: p => p.notStarted },
              { label: 'Items done', align: 'right', render: p => (p.total ? `${p.done} / ${p.total}` : '—') },
              { label: 'Progress', render: p => (p.rate === null ? '—' : <ShareCell share={p.rate} />) },
            ]}
            footer={<p className={s.note}>Courses = enrolled courses where the phase applies (e.g. only courses with an aptitude test count for phase 1). Items: tests taken, lessons watched, quizzes passed, homework and Zoom done, courses completed, certificates issued.</p>} />

          <PagedTable id="pe-h" title="Progress per employee" list={report.enrollments} onPage={goToPage('enrollments')} rowKey={r => `${r.learnerId}-${r.courseId}`}
            empty="No enrolled courses for this selection."
            columns={[
              ...who, ...which,
              ...report.phases.map((p, i) => ({ label: `${i + 1}. ${PHASE_SHORT[p.key]}`, render: r => <PhaseCell phaseKey={p.key} p={r.phases[p.key]} /> })),
              { label: 'Chapters', align: 'right', render: r => `${r.chaptersDone}/${r.chapters}` },
              { label: 'Progress', render: r => <ShareCell share={r.progress} /> },
              { label: 'Result', render: r => <><StatusText status={r.status} /><span className={s.subText}>{quizSummary(r)}{r.avgBestScore !== null ? ` · avg best ${r.avgBestScore}%` : ''}</span></> },
            ]}
            footer={<p className={s.note}>Phases: 1 aptitude test, 2 lessons, 3 chapter quizzes, 4 homework, 5 Zoom, 6 completion, 7 certificate. ✓ done · ◐ in progress · ○ not started · — not in this course.</p>} />

          <PagedTable id="ch-h" title="Chapter-wise progress" list={report.chapterRows} onPage={goToPage('chapterRows')} rowKey={r => `${r.learnerId}-${r.chapterId}`}
            empty="No chapters for this selection."
            columns={[
              ...who, ...which,
              { label: 'Chapter', className: `${s.nameCell} ${s.nowrap}`, render: r => r.chapter },
              { label: 'Lessons', align: 'right', render: r => (r.lessons ? `${r.lessonsDone}/${r.lessons}` : '—') },
              { label: 'Quiz', render: r => (QUIZ_RESULT[r.result].tone ? <Badge tone={QUIZ_RESULT[r.result].tone} label={QUIZ_RESULT[r.result].label} /> : <span className={s.subText}>{QUIZ_RESULT[r.result].label}</span>) },
              { label: 'Best score', align: 'right', render: r => (r.bestScore === null ? '—' : `${r.bestScore}%`) },
              { label: 'Attempts', align: 'right', render: r => (r.quizzes ? r.attempts : '—') },
              { label: 'Homework', align: 'right', render: r => (r.homework ? `${r.homeworkDone}/${r.homework}` : '—') },
              { label: 'Zoom', align: 'right', render: r => (r.zoom ? `${r.zoomDone}/${r.zoom}` : '—') },
              { label: 'Progress', render: r => <ShareCell share={r.progress} /> },
              { label: 'Status', className: s.nowrap, render: r => <StatusText status={r.status} /> },
            ]} />

          {oneEmployee && (
            <p className={s.note}>Showing {employeeName}{oneCourse ? ` in ${courseName}` : ''}. Enrolled courses: {report.enrollments.rows.map(e => `${e.course} (${dateLabel(e.enrolledAt)}, ${percentText(e.progress)})`).join('; ') || 'none'}
              {report.enrollments.total > report.enrollments.rows.length && ` and ${report.enrollments.total - report.enrollments.rows.length} more`}.</p>
          )}

          <section className={s.card} aria-labelledby="pr-h">
            <h2 id="pr-h" className={s.cardTitle}>How progress and results are decided</h2>
            <ul className={s.rulesList}>{RULES_TEXT.map(x => <li key={x}>{x}</li>)}</ul>
          </section>
        </div>
      )}
    </div>
  );
}
