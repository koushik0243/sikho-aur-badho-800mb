'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import s from './RemoveCourseDialog.module.css';

/**
 * "Remove this course from your cart?" confirmation.
 * Focus starts on Cancel (the safe choice), Tab stays inside the dialog, Esc or a click
 * outside cancels, and focus returns to the button that opened it.
 * @param {{ course: { title: string, learners: number, amount: string } | null,
 *           onConfirm: () => void, onCancel: () => void }} props  course null = closed
 */
export default function RemoveCourseDialog({ course, onConfirm, onCancel }) {
  const dialogRef = useRef(null);
  const cancelRef = useRef(null);
  const open = Boolean(course);

  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    cancelRef.current?.focus();
    return () => { if (opener && typeof opener.focus === 'function' && opener.isConnected) opener.focus(); };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  function onKeyDown(e) {
    if (e.key === 'Escape') { e.stopPropagation(); onCancel(); return; }
    if (e.key !== 'Tab') return;
    const buttons = dialogRef.current?.querySelectorAll('button');
    if (!buttons?.length) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  return createPortal(
    <div className={s.overlay} onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={dialogRef} className={s.dialog} role="alertdialog" aria-modal="true"
        aria-labelledby="remove-course-title" aria-describedby="remove-course-text" onKeyDown={onKeyDown}>
        <span className={s.icon} aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
          </svg>
        </span>
        <div className={s.body}>
          <h2 id="remove-course-title" className={s.title}>Remove course from cart?</h2>
          <p id="remove-course-text" className={s.text}>
            <strong className={s.course}>{course.title}</strong>
            {course.learners > 0 && (
              <span className={s.meta}>
                {course.learners} learner{course.learners !== 1 ? 's' : ''}{course.amount ? ` · ${course.amount}` : ''}
              </span>
            )}
            You can add it again from All Courses.
          </p>
        </div>
        <div className={s.actions}>
          <button ref={cancelRef} type="button" className={s.cancel} onClick={onCancel}>Cancel</button>
          <button type="button" className={s.remove} onClick={onConfirm}>Remove</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
