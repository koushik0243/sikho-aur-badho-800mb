'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { addOwnerLearner, getOwnerLearner, learnerNameProblem, LEARNER_NAME_MAX } from './ownerLearner';
import s from './OwnerLearner.module.css';

const looksLikeEmail = v => /@/.test(String(v || ''));

/**
 * View Organization → Owner Account: the owner's own learner profile. Shows it when there is
 * one; otherwise "Add owner as learner" asks for the name printed on certificates. An
 * inactive profile can be reactivated the same way. Saving is its own action (it never submits a
 * surrounding form), so it also sits inside Edit Organization's form.
 * @param {{ owner: { _id: string, name?: string, email?: string } | null, inForm?: boolean }} props
 *   inForm: shown inside another form (Edit Organization) — says it saves straight away
 */
export default function OwnerLearnerPanel({ owner, inForm = false }) {
  const ownerId = owner?._id ? String(owner._id) : '';
  const [learner, setLearner] = useState(undefined); // undefined = loading
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);
  const openerRef = useRef(null);

  useEffect(() => {
    if (!ownerId) return;
    let live = true;
    getOwnerLearner(ownerId)
      .then(l => { if (live) setLearner(l); })
      .catch(err => { if (live) { setLearner(null); setLoadError(err?.message || 'Could not load the owner\'s learner profile.'); } });
    return () => { live = false; };
  }, [ownerId]);

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  if (!ownerId) return null;

  const active = learner && (learner.status || 'active') === 'active';

  function startAdd() {
    setName(learner?.name || (looksLikeEmail(owner?.name) ? '' : (owner?.name || '')));
    setError('');
    setOpen(true);
  }

  function cancel() {
    setOpen(false);
    openerRef.current?.focus();
  }

  async function save() {
    if (saving) return;
    const problem = learnerNameProblem(name);
    if (problem) { setError(problem); inputRef.current?.focus(); return; }
    setSaving(true);
    try {
      const added = await addOwnerLearner(ownerId, name);
      toast.success(learner ? 'The owner\'s learner profile is active again.' : 'The owner is now a learner too. Assign them courses like any learner.');
      setLearner(added);
      setOpen(false);
    } catch (err) {
      setError(err?.message || 'Could not add the owner as a learner. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={`${s.box} ${active ? s.on : ''}`} aria-live="polite">
      <div className={s.panel}>
        <div className={s.panelText}>
          <span className={s.panelTitle}>
            Owner as learner
            {learner === undefined ? null : learner
              ? <span className={`${s.status} ${active ? s.statusOn : s.statusOff}`}>{active ? 'Active' : 'Inactive'}</span>
              : <span className={`${s.status} ${s.statusOff}`}>Not added</span>}
          </span>
          <span className={s.checkHint}>
            {learner === undefined
              ? 'Loading…'
              : loadError
                ? loadError
                : learner
                  ? <>Learner name: <strong>{learner.name}</strong>. Same login and WhatsApp No as the owner — they switch views from the menu under their initials. Each course assigned uses one learner seat.</>
                  : 'Let the owner take courses with their own login and WhatsApp No — no second number needed. Each course assigned to them uses one learner seat.'}
          </span>
        </div>
        {learner !== undefined && !loadError && !active && !open && (
          <button ref={openerRef} type="button" className={s.btn} onClick={startAdd}>
            {learner ? 'Reactivate' : 'Add owner as learner'}
          </button>
        )}
      </div>

      {open && (
        <div className={s.form} role="group" aria-label={learner ? 'Reactivate the owner as a learner' : 'Add the owner as a learner'}>
          <div className={s.field}>
            <label className={s.label} htmlFor="owner-learner-name">Owner&apos;s name</label>
            <input ref={inputRef} id="owner-learner-name" className={s.input} type="text" autoComplete="off"
              maxLength={LEARNER_NAME_MAX} value={name} disabled={saving} placeholder="e.g. Rahul Sharma"
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? 'owner-learner-name-error' : 'owner-learner-name-hint'}
              onChange={e => { setName(e.target.value); if (error) setError(''); }}
              onKeyDown={e => {
                if (e.key === 'Enter') { e.preventDefault(); save(); } // never submits a surrounding form
                else if (e.key === 'Escape' && !saving) { e.preventDefault(); cancel(); }
              }} />
            {error
              ? <span id="owner-learner-name-error" className={s.error} role="alert">{error}</span>
              : <span id="owner-learner-name-hint" className={s.hint}>
                  Printed on the owner&apos;s certificates.{inForm ? ' Saved straight away — separate from Save Organization.' : ''}
                </span>}
          </div>
          <div className={s.formActions}>
            <button type="button" className={s.btn} onClick={save} disabled={saving}>{saving ? 'Saving…' : learner ? 'Reactivate' : 'Add as learner'}</button>
            <button type="button" className={`${s.btn} ${s.btnGhost}`} onClick={cancel} disabled={saving}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}
