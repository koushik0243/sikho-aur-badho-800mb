'use client';

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import LearnerFields, {
  EMPTY_LEARNER, learnerFromUser, learnerPayload, validateLearner, findDuplicateLearnerFields,
} from './LearnerFields';
import sPage from "./EditEmployee.module.css";
import { withAdminKit } from '../AdminKit/AdminKit';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

// A store owner's own learner profile keeps the owner's email and WhatsApp No and has
// no password of its own; the server ignores these fields for it.
const OWNER_LEARNER_LOCKED = ['email', 'whatsapp_no', 'password'];
const withoutLocked = payload => Object.fromEntries(
  Object.entries(payload).filter(([key]) => !OWNER_LEARNER_LOCKED.includes(key)),
);

const BackArrow = () => (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

/**
 * Edit a learner's details. Used by Users → Edit (the defaults) and by
 * User Assignments → "Edit" next to a learner (its own menu item and Back target).
 */
export default function EditEmployee({
  activeSection = 'employees',
  backHref = '/superadmin/employees',
  backLabel = 'Back to Users',
}) {
  const router = useRouter();
  const { id } = useParams();

  const [form, setForm]         = useState(EMPTY_LEARNER);
  const [loading, setLoading]   = useState(true);
  const [errors, setErrors]     = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [pwReadOnly, setPwReadOnly] = useState(true);
  const [ownersLearner, setOwnersLearner] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiServiceHandler('GET', `user/admin/edit/${id}?t=${Date.now()}`)
      .then(res => {
        const u = res?.data ?? res;
        if (!u) return;
        setForm(learnerFromUser(u));
        setOwnersLearner(Boolean(u.selfOf));
      })
      .catch(() => toast.warning('Failed to load user.'))
      .finally(() => setLoading(false));
  }, [id]);

  function setField(key, val) { setForm(prev => ({ ...prev, [key]: val })); }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    const errs = ownersLearner
      ? (form.name.trim() ? {} : { name: 'Name is required.' })
      : validateLearner(form, { passwordRequired: false });
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setErrors({});
    setSubmitting(true);
    try {
      if (!ownersLearner) {
        const dupErrors = await findDuplicateLearnerFields(form, id);
        if (Object.keys(dupErrors).length) { setErrors(dupErrors); return; }
      }

      const payload = learnerPayload(form);
      await apiServiceHandler('PUT', `user/admin/update/${id}`, ownersLearner ? withoutLocked(payload) : payload);
      toast.success('User updated successfully.');
      router.push(backHref);
    } catch (err) {
      toast.warning(err?.message || 'Failed to update user. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SuperAdminShell activeSection={activeSection}>
      <button className={s.backBtn} onClick={() => router.push(backHref)}>
        <BackArrow /> {backLabel}
      </button>

      <h1 className={s.pageTitle}>Edit User</h1>
      <p className={s.pageSubtitle}>Update employee account details</p>

      <div className={s.formCard}>
        {loading ? (
          <p style={{ fontSize: 13, color: '#6b7280' }}>Loading…</p>
        ) : (
          <form onSubmit={handleSubmit} autoComplete="off">
            {ownersLearner && (
              <p className={s.ownerNote}>
                This is the store owner&apos;s own learner profile. It opens from the store owner&apos;s
                account (Switch to Learner view), so it has no separate login.
              </p>
            )}
            <LearnerFields form={form} setField={setField} errors={errors} s={s} isEdit ownersLearner={ownersLearner}
              pwReadOnly={pwReadOnly} onPasswordFocus={() => setPwReadOnly(false)} />

            <div className={s.formActions}>
              <button type="submit" className={s.btnSave} disabled={submitting}>
                {submitting ? 'Saving…' : 'Save Changes'}
              </button>
              <button type="button" className={s.btnCancel} onClick={() => router.push(backHref)}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </SuperAdminShell>
  );
}
