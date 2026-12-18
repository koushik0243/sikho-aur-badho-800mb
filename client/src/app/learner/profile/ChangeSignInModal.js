'use client';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import s from './Profile.module.css';

/*
 * Learner Profile → change the email or mobile number used to sign in
 * (server/users/account_identity.js).
 *   Email:  new address + current password → a 6-digit code is emailed to the new address
 *           → the learner types it → the email is changed.
 *   Mobile: new number + current password → changed.
 * The account stays the same, so courses, progress and certificates stay with it.
 * onChanged({ user, token }) gets the updated details and the fresh sign-in token.
 */

const RESEND_SECONDS = 60;

/**
 * @param {{ mode: 'email'|'phone', currentValue: string, onClose: () => void,
 *   onChanged: (change: { user: object, session: object }) => void, fromEmailLink?: boolean }} props
 *   fromEmailLink — opened by the link in the code email: says so when no change is waiting
 */
export default function ChangeSignInModal({ mode, currentValue, onClose, onChanged, fromEmailLink = false }) {
  const isEmail = mode === 'email';
  const [step, setStep] = useState('form');        // 'form' | 'code'
  const [value, setValue] = useState('');           // new email / mobile number
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The email link was opened but no change is waiting (expired, or already confirmed).
  const [linkExpired, setLinkExpired] = useState(false);

  // An email change already waiting for its code continues where it stopped.
  useEffect(() => {
    if (!isEmail) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `user/me/email/pending?t=${Date.now()}`)
      .then(res => {
        const waiting = res?.data?.pendingEmail;
        if (cancelled) return;
        if (waiting) { setPendingEmail(waiting); setStep('code'); }
        else if (fromEmailLink) setLinkExpired(true);
      })
      .catch(() => { /* start from the form */ });
    return () => { cancelled = true; };
  }, [isEmail, fromEmailLink]);

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const t = setTimeout(() => setResendIn(n => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function run(action) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (err) { setError(err?.message || 'Something went wrong. Please try again.'); }
    finally { setBusy(false); }
  }

  const sendCode = () => run(async () => {
    const res = await apiServiceHandler('POST', 'user/me/email/request', { newEmail: value.trim(), password });
    setPendingEmail(res?.data?.pendingEmail || value.trim());
    setCode('');
    setResendIn(res?.data?.resendAfterSeconds || RESEND_SECONDS);
    setStep('code');
    toast.success(res?.message || 'Code sent.');
  });

  const confirmCode = () => run(async () => {
    const res = await apiServiceHandler('POST', 'user/me/email/verify', { code: code.replace(/\s/g, '') });
    onChanged({ user: res?.data?.user, session: res?.data?.session });
    toast.success('Your email address has been changed. Use it the next time you sign in.');
    onClose();
  });

  const savePhone = () => run(async () => {
    const res = await apiServiceHandler('PUT', 'user/me/phone', { newPhone: value.trim(), password });
    onChanged({ user: res?.data?.user, session: res?.data?.session });
    toast.success('Your mobile number has been changed. You can sign in with it now.');
    onClose();
  });

  function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!isEmail) savePhone();
    else if (step === 'form') sendCode();
    else confirmCode();
  }

  // "Resend" needs the password again only if this page didn't send the first code.
  const canResend = step === 'code' && resendIn <= 0 && value.trim() && password;
  const title = isEmail ? 'Change sign-in email' : 'Change sign-in mobile number';

  return (
    <div className={s.modalOverlay} onClick={() => !busy && onClose()}>
      <div className={`${s.modalBox} ${s.signInModal}`} onClick={e => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-labelledby="signin-modal-title">
        <h3 id="signin-modal-title" className={s.modalTitle}>{title}</h3>
        <p className={s.signInNote}>
          You stay the same learner: your courses, progress and certificates stay with your account.
        </p>

        <form onSubmit={submit} className={s.signInForm} noValidate>
          {step === 'form' ? (
            <>
              {linkExpired && (
                <p className={s.signInError} role="status">
                  That code is no longer waiting: it expired or the change was already confirmed.
                  Enter the new email again to get a fresh code.
                </p>
              )}
              <div className={s.signInCurrent}>
                <span className={s.detailLabel}>Current {isEmail ? 'email' : 'mobile number'}</span>
                <span className={s.detailVal}>{currentValue || '—'}</span>
              </div>
              <div className={s.formGroup}>
                <label className={s.formLabel} htmlFor="signin-new">New {isEmail ? 'email address' : 'mobile number'}</label>
                <input id="signin-new" className={s.formInput} autoFocus required
                  type={isEmail ? 'email' : 'tel'} inputMode={isEmail ? 'email' : 'tel'}
                  autoComplete={isEmail ? 'email' : 'tel'}
                  placeholder={isEmail ? 'name@example.com' : 'e.g. 98765 43210'}
                  value={value} onChange={e => { setValue(e.target.value); setError(''); }} />
              </div>
              <div className={s.formGroup}>
                <label className={s.formLabel} htmlFor="signin-password">Current password</label>
                <input id="signin-password" className={s.formInput} type="password" required
                  autoComplete="current-password" value={password}
                  onChange={e => { setPassword(e.target.value); setError(''); }} />
                <span className={s.signInHint}>To confirm it is you.</span>
              </div>
            </>
          ) : (
            <div className={s.formGroup}>
              <label className={s.formLabel} htmlFor="signin-code">
                Enter the 6-digit code we sent to <strong>{pendingEmail}</strong>
              </label>
              <input id="signin-code" className={`${s.formInput} ${s.signInCode}`} autoFocus required
                inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="••••••"
                value={code} onChange={e => { setCode(e.target.value.replace(/[^\d ]/g, '')); setError(''); }} />
              <span className={s.signInHint}>
                The code works for 10 minutes. Check your spam folder if it hasn’t arrived.
              </span>
              <div className={s.signInLinks}>
                <button type="button" className={s.signInLink} disabled={busy}
                  onClick={() => { setStep('form'); setCode(''); setError(''); }}>
                  Use a different email
                </button>
                {value.trim() && password && (
                  <button type="button" className={s.signInLink} disabled={busy || !canResend} onClick={sendCode}>
                    {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                  </button>
                )}
              </div>
            </div>
          )}

          {error && <p className={s.signInError} role="alert">{error}</p>}

          <div className={s.modalActions}>
            <button type="button" className={s.modalBtnCancel} onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className={s.modalBtnSave}
              disabled={busy || (step === 'code' ? code.replace(/\s/g, '').length !== 6 : !value.trim() || !password)}>
              {busy ? 'Please wait…' : !isEmail ? 'Save mobile number' : step === 'form' ? 'Send code' : 'Confirm'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
