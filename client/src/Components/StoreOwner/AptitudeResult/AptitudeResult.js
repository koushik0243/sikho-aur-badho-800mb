'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSelector } from 'react-redux';
import { selectUser } from '../../../redux/slices/authSlice';
import apiServiceHandler from '../../../service/apiService';
import s from '../QuizResult/QuizResult.module.css';
import QuizResultReport from '../QuizResult/QuizResultReport';
import OrgFilterField from '../../OrgFilterField/OrgFilterField';

const BackArrow = (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

const ChevronIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
    <path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd" />
  </svg>
);

// The aptitude test places a learner at a level instead of pass / fail.
const LEVEL = {
  beginner: { label: 'Beginner', tone: 'warn' },
  intermediate: { label: 'Intermediate', tone: 'info' },
  expert: { label: 'Expert', tone: 'pass' },
};

function toArr(res) {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.data)) return res.data;
  return [];
}

const getList = (url) => apiServiceHandler('GET', url).then(toArr).catch(() => []);

function fmtDateTime(d) {
  if (!d) return '';
  const date = new Date(d);
  return `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}, ${date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
}

const nameOf = (l) => l?.name || l?.fullName || `${l?.firstName || ''} ${l?.lastName || ''}`.trim() || 'Learner';

/** A labelled dropdown in the filter row. */
function Field({ label, value, onChange, disabled, placeholder, options }) {
  return (
    <div className={s.filterGroup}>
      <label className={s.filterLabel}>{label}</label>
      <div className={s.selectWrap}>
        <select className={s.select} value={value} onChange={e => onChange(e.target.value)} disabled={disabled}>
          {placeholder !== null && <option value="">{placeholder}</option>}
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span className={s.selectArrow}>{ChevronIcon}</span>
      </div>
    </div>
  );
}

function Empty({ title, sub, alert = false }) {
  return (
    <div className={s.emptyWrap}>
      <svg viewBox="0 0 48 48" fill="none" width="52" height="52" style={{ opacity: 0.25 }}>
        {alert ? (
          <><circle cx="24" cy="24" r="18" stroke="#0b7b7b" strokeWidth="2.5" /><path d="M24 16v8M24 30v2" stroke="#0b7b7b" strokeWidth="2.5" strokeLinecap="round" /></>
        ) : (
          <><rect x="6" y="8" width="36" height="32" rx="4" stroke="#0b7b7b" strokeWidth="2.5" /><path d="M14 18h20M14 24h14M14 30h10" stroke="#0b7b7b" strokeWidth="2.5" strokeLinecap="round" /></>
        )}
      </svg>
      <p className={s.emptyTitle}>{title}</p>
      <span className={s.emptySub}>{sub}</span>
    </div>
  );
}

/**
 * Aptitude test review: pick a learner, one of their courses and an attempt.
 * Store owner: their own organization. Super admin passes `orgId`, or `orgSelect`
 * (from useOrgSelect) to pick an organization on the page.
 * @param {{ orgId?: string, orgName?: string, orgSelect?: { options: object[], value: string, loading: boolean, onChange: (id: string) => void } | null }} props
 */
export default function AptitudeResult({ orgId: orgIdProp = '', orgName = '', orgSelect = null } = {}) {
  const router = useRouter();
  const user = useSelector(selectUser);
  const userId = String(user?._id || user?.id || '');
  // The page offers an organization picker and nothing is picked yet: load no learners.
  const needsOrg = Boolean(orgSelect) && !orgIdProp;

  const [selectedLearner, setSelectedLearner] = useState('');
  const [selectedCourse, setSelectedCourse] = useState('');
  const [selectedAttemptId, setSelectedAttemptId] = useState('');
  // Each load remembers what it was for, so "loading" is simply "not loaded for this pick yet".
  const [learnerData, setLearnerData] = useState({ key: '', list: [] });
  const [courseData, setCourseData] = useState({ userId: '', list: [] });
  const [attemptData, setAttemptData] = useState({ key: '', list: [] });

  // ── Learners of the organization ──
  const learnerKey = `${orgIdProp}|${userId}`;
  useEffect(() => {
    if (!userId || needsOrg) return undefined;
    let cancelled = false;
    (async () => {
      let orgId = orgIdProp || (user?.orgId ? String(user.orgId) : '');
      if (!orgId) {
        const r = await apiServiceHandler('GET', `user/admin/edit/${userId}`).catch(() => null);
        orgId = (r?.data ?? r)?.orgId ? String((r?.data ?? r).orgId) : '';
      }
      const list = orgId ? await getList(`user/admin/list?orgId=${orgId}&user_type=employee&orgRole=employee`) : [];
      if (!cancelled) setLearnerData({ key: `${orgIdProp}|${userId}`, list });
    })();
    return () => { cancelled = true; };
  }, [userId, orgIdProp, needsOrg, user?.orgId]);

  // ── The chosen learner's courses ──
  useEffect(() => {
    if (!selectedLearner) return undefined;
    let cancelled = false;
    getList(`course-assignment/list?userId=${selectedLearner}&t=${Date.now()}`).then(rows => {
      const byId = new Map();
      rows.forEach(a => { const c = a.courseId; if (c?._id) byId.set(String(c._id), { _id: String(c._id), title: c.title || 'Untitled' }); });
      if (!cancelled) setCourseData({ userId: selectedLearner, list: [...byId.values()].sort((x, y) => x.title.localeCompare(y.title)) });
    });
    return () => { cancelled = true; };
  }, [selectedLearner]);

  // ── The learner's aptitude attempts on the course, newest first ──
  const attemptKey = `${selectedLearner}|${selectedCourse}`;
  useEffect(() => {
    if (!selectedLearner || !selectedCourse) return undefined;
    let cancelled = false;
    // Timestamp defeats apiServiceHandler's GET cache so a new attempt shows up.
    getList(`aptitude-attempt/learner?userId=${selectedLearner}&courseId=${selectedCourse}&t=${Date.now()}`).then(list => {
      if (!cancelled) setAttemptData({ key: `${selectedLearner}|${selectedCourse}`, list });
    });
    return () => { cancelled = true; };
  }, [selectedLearner, selectedCourse]);

  const loadingLearners = !needsOrg && learnerData.key !== learnerKey;
  const learners = needsOrg || loadingLearners ? [] : learnerData.list;
  const loadingCourses = Boolean(selectedLearner) && courseData.userId !== selectedLearner;
  const courses = loadingCourses ? [] : courseData.list;
  const ready = Boolean(selectedLearner && selectedCourse);
  const loadingAttempts = ready && attemptData.key !== attemptKey;
  const attempts = (loadingAttempts ? [] : attemptData.list).map((a, i, all) => ({ ...a, attemptNo: all.length - i }));
  const attempt = attempts.find(a => String(a._id) === selectedAttemptId) || attempts[0] || null;

  function chooseLearner(id) { setSelectedLearner(id); setSelectedCourse(''); setSelectedAttemptId(''); }
  function chooseCourse(id) { setSelectedCourse(id); setSelectedAttemptId(''); }

  const learnerName = nameOf(learners.find(l => String(l._id) === selectedLearner));
  const courseTitle = courses.find(c => c._id === selectedCourse)?.title || attempt?.courseId?.title || '';
  // Aptitude attempts carry their own reference answers.
  const questionMap = {};
  (attempt?.answers || []).forEach(a => { questionMap[String(a.questionId)] = { question: a.questionText, answer: a.originalAnswer }; });

  return (
    <div className={s.page}>
      <button className={s.backBtn} onClick={() => router.back()}>
        {BackArrow} Back
      </button>

      {/* ── Filter bar ── */}
      <div className={s.filterCard}>
        <p className={s.filterMeta}>Aptitude Review</p>
        <h2 className={s.filterTitle}>Aptitude Result{orgName ? ` — ${orgName}` : ''}</h2>
        {orgSelect && <OrgFilterField styles={s} chevron={ChevronIcon} {...orgSelect} />}
        <div className={s.filterRow}>
          <Field
            label="Learner"
            value={selectedLearner}
            onChange={chooseLearner}
            disabled={needsOrg || loadingLearners}
            placeholder={needsOrg ? '— Select an organization first —' : loadingLearners ? 'Loading learners…' : '— Select a learner —'}
            options={learners.map(l => ({ value: String(l._id), label: nameOf(l) }))}
          />
          <Field
            label="Course"
            value={selectedCourse}
            onChange={chooseCourse}
            disabled={!selectedLearner || loadingCourses}
            placeholder={!selectedLearner ? '— Select a learner first —' : loadingCourses ? 'Loading courses…' : courses.length ? '— Select a course —' : 'No courses assigned'}
            options={courses.map(c => ({ value: c._id, label: c.title }))}
          />
          <Field
            label="Attempt"
            value={attempt ? String(attempt._id) : ''}
            onChange={setSelectedAttemptId}
            disabled={!ready || loadingAttempts || attempts.length === 0}
            placeholder={attempts.length ? null : loadingAttempts ? 'Loading attempts…' : ready ? 'No attempts' : '— Select an attempt —'}
            options={attempts.map(a => ({ value: String(a._id), label: `Attempt ${a.attemptNo} – ${fmtDateTime(a.createdAt)} · ${LEVEL[a.level]?.label || 'Beginner'}` }))}
          />
        </div>
      </div>

      {!ready && (
        <Empty title="Select a learner and a course to view the aptitude result" sub="Choose a learner and one of their courses from the filters above." />
      )}

      {loadingAttempts && <div className={s.loadingWrap}><div className={s.spinner} /></div>}

      {ready && !loadingAttempts && !attempt && (
        <Empty alert title="No aptitude test taken yet" sub={`${learnerName} has not taken the aptitude test for this course yet.`} />
      )}

      {ready && !loadingAttempts && attempt && (
        <QuizResultReport
          attempt={attempt}
          answers={Array.isArray(attempt.answers) ? attempt.answers : []}
          questionMap={questionMap}
          learnerName={learnerName}
          quizLabel={courseTitle ? `${courseTitle} — Aptitude test` : 'Aptitude test'}
          attemptNo={attempt.attemptNo}
          attemptsForTopic={attempts.length}
          verdict={LEVEL[attempt.level] || LEVEL.beginner}
        />
      )}
    </div>
  );
}
