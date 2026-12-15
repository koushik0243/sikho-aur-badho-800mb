'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import useSelfLearner from './useSelfLearner';
import AddSelfLearnerDialog from './AddSelfLearnerDialog';
import { switchView } from '../../../lib/viewSwitch';
import s from './SelfLearner.module.css';

const LearnIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M10.394 2.08a1 1 0 00-.788 0l-7 3a1 1 0 000 1.84L5.25 8.051a.999.999 0 01.356-.257l4-1.714a1 1 0 11.788 1.838L7.667 9.088l1.94.831a1 1 0 00.787 0l7-3a1 1 0 000-1.838l-7-3zM3.31 9.397L5 10.12v4.102a8.969 8.969 0 00-1.05-.174 1 1 0 01-.89-.89 11.115 11.115 0 01.25-3.762zm5.99 7.176A9.026 9.026 0 007 14.935v-3.957l1.818.78a3 3 0 002.364 0l5.508-2.361a11.026 11.026 0 01.25 3.762 1 1 0 01-.89.89 8.968 8.968 0 00-5.35 2.524 1 1 0 01-1.4 0zM6 18a1 1 0 001-1v-2.065a8.935 8.935 0 00-2-.712V17a1 1 0 001 1z" />
  </svg>
);

/** Starts the switch to learner view; a refusal is shown as a message. */
export async function openLearnerView() {
  try {
    await switchView('learner');
  } catch (err) {
    toast.warning(err?.message || 'Could not open your learner view. Please try again.');
  }
}

/**
 * Dashboard strip for "Learn myself": add yourself as a learner, or open your learner view.
 * Nothing shows until it is known whether the profile exists.
 * @param {{ owner: { _id: string, name?: string, email?: string } }} props
 */
export default function SelfLearnerPanel({ owner }) {
  const { learner } = useSelfLearner(owner?._id);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  if (learner === undefined) return null;

  const active = learner?.status === 'active';
  async function openView() {
    setSwitching(true);
    await openLearnerView();
    setSwitching(false); // only reached when the switch was refused
  }

  return (
    <section className={`${s.panel} ${active ? s.panelActive : ''}`} aria-labelledby="self-learner-panel-title">
      <span className={s.panelIcon}>{LearnIcon}</span>
      <div className={s.panelBody}>
        <h2 id="self-learner-panel-title" className={s.panelTitle}>
          {!learner ? 'Learn alongside your learners' : active ? 'You are a learner too' : 'Your learner profile is inactive'}
        </h2>
        <p className={s.panelText}>
          {!learner && 'Add yourself as a learner to take courses with your current login and number.'}
          {active && <>Assign yourself courses from <Link href="/storeowner/assign-courses" className={s.inlineLink}>Assign Courses</Link>, then study them in your learner view.</>}
          {learner && !active && 'Reactivate it to study your courses again. Your progress is kept.'}
        </p>
      </div>
      <div className={s.panelActions}>
        {active ? (
          <button type="button" className={s.btnPrimary} onClick={openView} disabled={switching}>
            {switching ? 'Opening…' : 'Switch to Learner view'}
          </button>
        ) : (
          <button type="button" className={s.btnPrimary} onClick={() => setDialogOpen(true)}>
            {learner ? 'Reactivate' : 'Add myself as a learner'}
          </button>
        )}
      </div>
      <AddSelfLearnerDialog open={dialogOpen} owner={owner} currentName={learner && !active ? learner.name : ''}
        onClose={() => setDialogOpen(false)} />
    </section>
  );
}
