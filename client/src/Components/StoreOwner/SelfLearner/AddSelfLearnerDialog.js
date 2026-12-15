'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { addSelfLearner } from './useSelfLearner';
import s from './SelfLearner.module.css';

const NAME_MIN = 2;
const NAME_MAX = 80;
const looksLikeEmail = v => /@/.test(String(v || ''));

/**
 * "Add yourself as a learner": asks only for the name printed on certificates. Focus starts
 * in the name box, Tab stays inside, Esc or a click outside cancels, and focus returns to
 * the button that opened it.
 * @param {{ open: boolean, owner: { _id: string, name?: string, email?: string },
 *           currentName?: string, onClose: () => void, onAdded?: () => void }} props
 */
export default function AddSelfLearnerDialog({ open, owner, currentName = '', onClose, onAdded }) {
  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <DialogBody owner={owner} currentName={currentName} onClose={onClose} onAdded={onAdded} />,
    document.body,
  );
}

function DialogBody({ owner, currentName, onClose, onAdded }) {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const reactivate = Boolean(currentName);
  const [name, setName] = useState(() => currentName || (looksLikeEmail(owner?.name) ? '' : (owner?.name || '')));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const opener = document.activeElement;
    inputRef.current?.focus();
    return () => { if (opener && typeof opener.focus === 'function' && opener.isConnected) opener.focus(); };
  }, []);

  function onKeyDown(e) {
    if (e.key === 'Escape' && !saving) { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    const items = dialogRef.current?.querySelectorAll('input, button:not([disabled])');
    if (!items?.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  async function submit(e) {
    e.preventDefault();
    const clean = name.trim().replace(/\s+/g, ' ');
    if (clean.length < NAME_MIN || clean.length > NAME_MAX) { setError(`Enter your name (${NAME_MIN}–${NAME_MAX} characters).`); return; }
    setSaving(true);
    try {
      await addSelfLearner(owner._id, clean);
      toast.success(reactivate ? 'Your learner profile is active again.' : 'You are now a learner too. Assign yourself courses from Assign Courses.');
      onAdded?.();
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not add your learner profile. Please try again.');
      setSaving(false);
    }
  }

  return (
    <div className={s.overlay} onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <form ref={dialogRef} className={s.dialog} role="dialog" aria-modal="true" aria-labelledby="self-learner-title"
        aria-describedby="self-learner-text" onKeyDown={onKeyDown} onSubmit={submit} noValidate>
        <h2 id="self-learner-title" className={s.dialogTitle}>
          {reactivate ? 'Reactivate your learner profile' : 'Add yourself as a learner'}
        </h2>
        <p id="self-learner-text" className={s.dialogText}>
          Take courses with your current login. Switch between your store and your learner view from the menu
          under your initials.
        </p>
        <label className={s.fieldLabel} htmlFor="self-learner-name">Your name</label>
        <input ref={inputRef} id="self-learner-name" className={s.field} type="text" autoComplete="name"
          maxLength={NAME_MAX} value={name} aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'self-learner-error' : 'self-learner-hint'}
          onChange={e => { setName(e.target.value); if (error) setError(''); }} />
        {error
          ? <span id="self-learner-error" className={s.fieldError} role="alert">{error}</span>
          : <span id="self-learner-hint" className={s.fieldHint}>Printed on your certificates.</span>}
        <ul className={s.facts}>
          <li>Learner emails come to <strong>{owner?.email || 'your email'}</strong>.</li>
          <li>It uses your WhatsApp number — no second number needed.</li>
          <li>Courses are assigned to you like any learner, from Assign Courses.</li>
        </ul>
        <div className={s.actions}>
          <button type="button" className={s.btnGhost} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={s.btnPrimary} disabled={saving}>
            {saving ? 'Saving…' : reactivate ? 'Reactivate' : 'Add me as a learner'}
          </button>
        </div>
      </form>
    </div>
  );
}
