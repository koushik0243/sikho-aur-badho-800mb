'use client';

import { useEffect, useState } from 'react';
import apiServiceHandler from '../../service/apiService';
import s from './ExpiredCoursesTable.module.css';

const DATE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const dateText = (v) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? DATE.format(d) : '—';
};

const REASON = {
  reassigned: 'Bought again — assigned again',
  removed: 'Removed after it ended',
};

/** One expired course (GET /course-assignment/expired) → the row shown. */
function toRow(run) {
  const snap = run.snapshot || {};
  const chapters = snap.chapters ? `${snap.chaptersDone ?? 0}/${snap.chapters}` : '—';
  const quizzes = snap.quizzes ? `${snap.quizPassed ?? 0}/${snap.quizzes}` : '—';
  return {
    id: String(run._id),
    courseId: String(run.courseId?._id || run.courseId || ''),
    title: run.courseId?.title || run.courseTitle || 'Course',
    assigned: dateText(run.assignedAt),
    ended: dateText(run.expiresAt || run.endedAt),
    progress: Math.max(0, Math.min(100, Number(snap.progress) || 0)),
    chapters,
    quizzes,
    certificate: run.certificateAt ? `Earned ${dateText(run.certificateAt)}` : '—',
    reason: REASON[run.reason] || '—',
  };
}

/**
 * A learner's expired courses: earlier runs kept when a course's access ended and it was
 * assigned again (or removed). Shows what each run achieved when it ended. Renders nothing
 * while loading or when the learner has none.
 * @param {{ userId: string, courseId?: string, className?: string, flush?: boolean }} props
 *   courseId: only that course's runs; flush: no top margin (inside a gap layout)
 */
export default function ExpiredCoursesTable({ userId, courseId = '', className = '', flush = false }) {
  const [all, setAll] = useState([]);
  const rows = courseId ? all.filter(r => r.courseId === courseId) : all;

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `course-assignment/expired?userId=${userId}&t=${Date.now()}`)
      .then(res => { if (!cancelled) setAll((Array.isArray(res?.data) ? res.data : []).map(toRow)); })
      .catch(() => { if (!cancelled) setAll([]); });
    return () => { cancelled = true; };
  }, [userId]);

  if (rows.length === 0) return null;
  return (
    <section className={`${s.card} ${flush ? s.flush : ''} ${className}`} aria-labelledby={`expired-${userId}`}>
      <div className={s.head}>
        <h2 id={`expired-${userId}`} className={s.title}>
          Expired Courses <span className={s.count}>{rows.length}</span>
        </h2>
        <p className={s.sub}>Earlier runs of courses whose access ended. Progress is as it was when the access ended.</p>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Course</th>
              <th>Assigned</th>
              <th>Access ended</th>
              <th>Progress</th>
              <th>Chapters</th>
              <th>Quizzes passed</th>
              <th>Certificate</th>
              <th>What happened</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <td>
                  <div className={s.course}>{r.title}</div>
                  <span className={s.tag}>Expired Course</span>
                </td>
                <td className={s.nowrap}>{r.assigned}</td>
                <td className={s.nowrap}>{r.ended}</td>
                <td>
                  <div className={s.progress}>
                    <span className={s.bar} role="progressbar" aria-valuenow={r.progress} aria-valuemin={0} aria-valuemax={100} aria-label={`${r.title} progress when it ended`}>
                      <span style={{ width: `${r.progress}%` }} />
                    </span>
                    <strong>{r.progress}%</strong>
                  </div>
                </td>
                <td>{r.chapters}</td>
                <td>{r.quizzes}</td>
                <td className={s.nowrap}>{r.certificate}</td>
                <td>{r.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
