'use client';

import { useState, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import apiServiceHandler from '../../../service/apiService';
import { PdfActions } from './ReportPdf';
import LearnerReportBody, { useLearnerReport, buildLearnerPdf } from './LearnerReportView';
import s from './Report.module.css';
import { currentAccountId } from '../../../utils/authSession';

const nameOf = (l) => l?.name || `${l?.firstName || ''} ${l?.lastName || ''}`.trim() || l?.email || 'Learner';

/** A store owner's own learner profile: "(You)" for that owner, "(store owner)" for anyone else. */
const selfTag = (l, viewerId) => {
  if (!l?.selfOf) return '';
  return String(l.selfOf) === String(viewerId) ? ' (You)' : ' (store owner)';
};

/** The organization's learners, sorted by name; loading is derived (no reset inside an effect). */
function useOrgLearners(orgId) {
  const [data, setData] = useState({ orgId: '', list: [] });

  useEffect(() => {
    if (!orgId) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `user/admin/list?orgId=${orgId}&user_type=employee&orgRole=employee`)
      .then(res => (Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []))
      .catch(() => [])
      .then(rows => {
        const viewerId = currentAccountId();
        const list = rows.map(r => ({ id: String(r._id), name: nameOf(r) + selfTag(r, viewerId) })).sort((a, b) => a.name.localeCompare(b.name));
        if (!cancelled) setData({ orgId, list });
      });
    return () => { cancelled = true; };
  }, [orgId]);

  const current = data.orgId === orgId;
  return { loading: Boolean(orgId) && !current, learners: orgId && current ? data.list : [] };
}

/** The learner's courses (current assignments), sorted by title; loading is derived. */
function useLearnerCourses(learnerId) {
  const [data, setData] = useState({ learnerId: '', list: [] });

  useEffect(() => {
    if (!learnerId) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `course-assignment/list?userId=${learnerId}&t=${Date.now()}`)
      .then(res => (Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []))
      .catch(() => [])
      .then(rows => {
        const seen = new Map();
        rows.forEach(a => {
          const c = a.courseId;
          const id = String(c?._id || c || '');
          if (id && !seen.has(id)) seen.set(id, { id, title: c?.title || 'Untitled course' });
        });
        if (!cancelled) setData({ learnerId, list: [...seen.values()].sort((a, b) => a.title.localeCompare(b.title)) });
      });
    return () => { cancelled = true; };
  }, [learnerId]);

  const current = data.learnerId === learnerId;
  return { loading: Boolean(learnerId) && !current, courses: learnerId && current ? data.list : [] };
}

/**
 * Report → Learners: pick a learner — and optionally one of their courses — and see the full
 * report (courses, expired courses, chapters, quiz results; for one course also its access
 * dates and homework) with View PDF / Export PDF. The picks live in `?learnerId=&courseId=`
 * so a refresh or a shared link opens the same report. Needs a <Suspense> boundary.
 *
 * @param {{
 *   orgId: string,                       the organization whose learners are listed ('' = none yet)
 *   orgName?: string,
 *   orgLoading?: boolean,                the organization itself is still being worked out
 *   orgSelect?: { options: { _id: string, org_name: string }[], value: string, loading: boolean, onChange: (id: string) => void } | null,
 *   reportUrl: (learnerId: string) => string,   API path of one learner's report
 *   quizResultPath?: string,             the Quiz Result page; each quiz row links to it for that learner and course
 * }} props
 */
export default function LearnersReport({ orgId, orgName = '', orgLoading = false, orgSelect = null, reportUrl, quizResultPath = '' }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const learnerId = searchParams.get('learnerId') || '';
  const courseId = learnerId ? searchParams.get('courseId') || '' : '';

  const { loading: loadingLearners, learners } = useOrgLearners(orgId);
  const { loading: loadingCourses, courses } = useLearnerCourses(learnerId);
  const { loading, report, error } = useLearnerReport(learnerId, reportUrl, courseId);
  const l = report?.learner;
  const courseTitle = report?.course?.title || courses.find(c => c.id === courseId)?.title || '';

  function setQuery(changes) {
    const q = new URLSearchParams(searchParams.toString());
    Object.entries(changes).forEach(([k, v]) => (v ? q.set(k, v) : q.delete(k)));
    const qs = q.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }
  // A new learner starts on "All courses" (their courses differ).
  const chooseLearner = (id) => setQuery({ learnerId: id, courseId: '' });
  const chooseCourse = (id) => setQuery({ courseId: id });

  const needsOrg = Boolean(orgSelect) && !orgId;
  let learnerPlaceholder = '— Select a learner —';
  if (needsOrg) learnerPlaceholder = '— Select an organization first —';
  else if (orgLoading || loadingLearners) learnerPlaceholder = 'Loading learners…';
  else if (!learners.length) learnerPlaceholder = 'No learners yet';

  let coursePlaceholder = 'All courses';
  if (!learnerId) coursePlaceholder = '— Select a learner first —';
  else if (loadingCourses) coursePlaceholder = 'Loading courses…';

  const subtitle = l
    ? [courseTitle && `Course: ${courseTitle}`, l.email, l.empId && `Employee ID ${l.empId}`, l.organization || 'No organization'].filter(Boolean).join(' · ')
    : `One learner's courses, chapters and quiz results${orgName ? ` · ${orgName}` : ''}`;
  const pdfTitle = l ? `Learner: ${l.name}${courseTitle ? ` · ${courseTitle}` : ''}` : 'Learner';

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>{l ? `Learners · ${l.name}` : 'Learners'}</h1>
          <p className={s.subtitle}>{subtitle}</p>
        </div>
        <PdfActions title={pdfTitle} build={(output) => buildLearnerPdf(report, output, 'Learner')} disabled={!report || loading} />
      </header>

      <div className={s.filters} role="group" aria-label="Report filters">
        {orgSelect && (
          <label className={s.field}>
            <span>Organization</span>
            <select value={orgSelect.value} onChange={e => orgSelect.onChange(e.target.value)} disabled={orgSelect.loading}>
              <option value="">{orgSelect.loading ? 'Loading organizations…' : '— Select an organization —'}</option>
              {orgSelect.options.map(o => <option key={o._id} value={String(o._id)}>{o.org_name}</option>)}
            </select>
          </label>
        )}
        <label className={s.field}>
          <span>Learner</span>
          <select value={learnerId} onChange={e => chooseLearner(e.target.value)}
            disabled={needsOrg || orgLoading || loadingLearners || !learners.length}>
            <option value="">{learnerPlaceholder}</option>
            {/* A learner opened from a link but not in the list (yet) still shows by name. */}
            {learnerId && l && !learners.some(x => x.id === learnerId) && <option value={learnerId}>{l.name}</option>}
            {learners.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className={s.field}>
          <span>Course</span>
          <select value={courseId} onChange={e => chooseCourse(e.target.value)} disabled={!learnerId || loadingCourses}>
            <option value="">{coursePlaceholder}</option>
            {/* A course opened from a link but no longer assigned still shows by name. */}
            {courseId && !courses.some(c => c.id === courseId) && <option value={courseId}>{courseTitle || 'Selected course'}</option>}
            {courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
      </div>

      {error && <p className={s.errorText}>{error}</p>}
      {!learnerId && (
        <p className={s.empty}>{needsOrg ? 'Select an organization, then a learner, to see their report.' : 'Select a learner to see their report.'}</p>
      )}
      {learnerId && loading && <p className={s.empty}>{courseId ? 'Loading course report…' : 'Loading learner…'}</p>}
      {learnerId && !loading && report && <LearnerReportBody report={report} learnerId={learnerId} quizResultPath={quizResultPath} />}
    </div>
  );
}
