'use client';

import { useEffect, useState } from 'react';
import { Modal, Button } from 'react-bootstrap';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import d from './DeleteCourseDialog.module.css';

// Deleting a course (QA B4 / A8). It first shows what the course has — organizations that
// bought it, learners, certificates (GET course/delete-impact/:id). When it has any, the
// course title must be typed to confirm. Deleting archives it: it disappears from the
// catalogue and from learners, its files are kept, and Course Builder → Archived restores it
// (server/courses/course_archive.js).

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const sameText = (a, b) => String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function impactLines(impact) {
  if (!impact) return [];
  return [
    impact.organizations ? `${plural(impact.organizations, 'organization has', 'organizations have')} bought it` : null,
    impact.learners ? `${plural(impact.learners, 'learner is', 'learners are')} assigned to it` : null,
    impact.certificates ? `${plural(impact.certificates, 'certificate was', 'certificates were')} issued for it` : null,
    impact.paidOrders ? `${plural(impact.paidOrders, 'paid order includes', 'paid orders include')} it` : null,
  ].filter(Boolean);
}

/**
 * @param {{ course: { _id: string, title: string } | null, onClose: () => void, onDeleted: () => void }} props
 */
export default function DeleteCourseDialog({ course, onClose, onDeleted }) {
  const [impact, setImpact] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

  const courseId = course?._id;
  useEffect(() => {
    if (!courseId) return undefined;
    let cancelled = false;
    setImpact(null); setLoadError(''); setTyped('');
    apiServiceHandler('GET', `course/delete-impact/${courseId}?t=${Date.now()}`)
      .then(res => { if (!cancelled) setImpact(res?.data || {}); })
      .catch(err => { if (!cancelled) setLoadError(err?.message || 'Could not check what this course has.'); });
    return () => { cancelled = true; };
  }, [courseId]);

  if (!course) return null;
  const lines = impactLines(impact);
  const needsTyping = lines.length > 0;
  const canDelete = Boolean(impact) && !busy && (!needsTyping || sameText(typed, course.title));

  async function confirmDelete() {
    setBusy(true);
    try {
      await apiServiceHandler('GET', `course/delete/${course._id}`);
      toast.success(`"${course.title}" deleted. You can restore it from Archived.`);
      onDeleted();
    } catch (err) {
      toast.warning(err?.message || 'Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal show onHide={() => !busy && onClose()}>
      <Modal.Header closeButton>
        <Modal.Title className={d.title}>Delete &ldquo;{course.title}&rdquo;</Modal.Title>
      </Modal.Header>
      <Modal.Body className={d.body}>
        {!impact && !loadError && <p className={d.muted}>Checking what this course has…</p>}
        {loadError && <p className={d.error} role="alert">{loadError}</p>}
        {impact && (
          <>
            {needsTyping ? (
              <div className={d.warn} role="alert">
                <strong>This course is in use:</strong>
                <ul>{lines.map(line => <li key={line}>{line}</li>)}</ul>
                Store owners and learners will see it as no longer available. Their records,
                results and certificates are kept.
              </div>
            ) : (
              <p>No organization has bought it and no learner is assigned to it.</p>
            )}
            <p className={d.muted}>
              It is archived, not erased: its lessons and files are kept, and you can restore it
              from Course Builder → Archived.
            </p>
            {needsTyping && (
              <>
                <label className={d.label} htmlFor="delete-course-title">Type the course title to confirm</label>
                <input id="delete-course-title" className={d.input} value={typed} autoComplete="off"
                  placeholder={course.title} onChange={e => setTyped(e.target.value)} disabled={busy} />
              </>
            )}
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="danger" size="sm" onClick={confirmDelete} disabled={!canDelete}>
          {busy ? 'Deleting…' : 'Delete course'}
        </Button>
        <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
      </Modal.Footer>
    </Modal>
  );
}
