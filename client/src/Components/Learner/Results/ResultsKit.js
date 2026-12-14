'use client';

/**
 * Shared pieces of the learner results pages (Aptitude / Quiz / Assignment Results):
 * the course and chapter pickers, empty states and icons. Pages pass their own styles
 * (built on AptitudeResults.module.css) so everything keeps one look.
 */
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { selectUser, selectAuthReady } from '../../../redux/slices/authSlice';
import apiServiceHandler, { clearGetCache } from '../../../service/apiService';

export function toArr(res) {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  if (Array.isArray(res?.data?.data)) return res.data.data;
  return [];
}

/** GET a list; an error gives an empty list (the page then shows its empty state). */
export const getList = (url) => apiServiceHandler('GET', url).then(toArr).catch(() => []);

export const BackArrow = (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

const ChevronIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
    <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
  </svg>
);

export const LIST_ICON = (
  <>
    <rect x="6" y="8" width="36" height="32" rx="4" stroke="#0b7b7b" strokeWidth="2.5" />
    <path d="M14 18h20M14 24h14M14 30h10" stroke="#0b7b7b" strokeWidth="2.5" strokeLinecap="round" />
  </>
);
export const ALERT_ICON = (
  <>
    <circle cx="24" cy="24" r="18" stroke="#0b7b7b" strokeWidth="2.5" />
    <path d="M24 16v8M24 30v2" stroke="#0b7b7b" strokeWidth="2.5" strokeLinecap="round" />
  </>
);

/** A labelled dropdown in the filter card. */
export function FilterSelect({ styles: s, label, value, onChange, disabled, placeholder, options }) {
  return (
    <div className={s.filterGroup}>
      <label className={s.filterLabel}>{label}</label>
      <div className={s.selectWrap}>
        <select className={s.select} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}>
          <option value="">{placeholder}</option>
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span className={s.selectArrow}>{ChevronIcon}</span>
      </div>
    </div>
  );
}

export function EmptyState({ styles: s, title, sub, icon }) {
  return (
    <div className={s.emptyWrap}>
      <svg viewBox="0 0 48 48" fill="none" width="52" height="52" style={{ opacity: 0.25 }}>{icon}</svg>
      <p className={s.emptyTitle}>{title}</p>
      <span className={s.emptySub}>{sub}</span>
    </div>
  );
}

/**
 * The courses assigned to the signed-in learner, and the chosen one.
 * @param {(progressReport: object) => Set<string>} [courseIdsWithResults] — when given, the
 *   page opens on the first course in that set (else the first course). Define it outside the
 *   component so it stays the same function.
 * @returns {{ courses: object[] | null, selectedCourse: string, setSelectedCourse: (id: string) => void }}
 *   `courses` is null while loading.
 */
export function useLearnerCourses(courseIdsWithResults) {
  const user = useSelector(selectUser);
  const authReady = useSelector(selectAuthReady);
  const userId = user ? String(user._id || user.id || '') : '';
  const [courses, setCourses] = useState(null);
  const [selectedCourse, setSelectedCourse] = useState('');

  useEffect(() => {
    if (!authReady || !userId) return undefined;
    clearGetCache(); // results just made must show
    let cancelled = false;
    (async () => {
      const [assigned, all] = await Promise.all([getList(`course-assignment/list?userId=${userId}`), getList('course/list')]);
      if (cancelled) return;
      const list = assigned.length > 0
        ? assigned.map(a => all.find(c => String(c._id) === String(a.courseId?._id || a.courseId || '')) || a.courseId || a).filter(c => c && c._id)
        : all;
      setCourses(list);
      let withResults = new Set();
      if (courseIdsWithResults) {
        const prog = await apiServiceHandler('GET', `my-report/progress?t=${Date.now()}`).catch(() => null);
        if (cancelled) return;
        withResults = courseIdsWithResults(prog?.data || {});
      }
      const pick = list.find(c => withResults.has(String(c._id))) || list[0];
      if (pick?._id) setSelectedCourse(prev => prev || String(pick._id));
    })();
    return () => { cancelled = true; };
  }, [userId, authReady, courseIdsWithResults]);

  return { courses, selectedCourse, setSelectedCourse };
}

/** The chosen course's chapters. `chapters` is empty and `loading` true until they arrive. */
export function useCourseChapters(courseId) {
  const [data, setData] = useState({ courseId: '', list: [] });
  useEffect(() => {
    if (!courseId) return undefined;
    let cancelled = false;
    getList(`chapter/list?courseId=${courseId}`).then(list => { if (!cancelled) setData({ courseId, list }); });
    return () => { cancelled = true; };
  }, [courseId]);
  const loading = Boolean(courseId) && data.courseId !== courseId;
  return { chapters: loading ? [] : data.list, loading };
}

/** Options for the Chapter dropdown: "Ch 1 – Title". */
export const chapterOptions = (chapters) =>
  chapters.map((ch, i) => ({ value: String(ch._id), label: `Ch ${i + 1} – ${ch.title || `Chapter ${i + 1}`}` }));
