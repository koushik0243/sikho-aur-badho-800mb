'use client';

import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useRouter } from 'next/navigation';
import {
  forgotPassword,
  setAuthView,
  selectAuthLoading,
  selectAuthError,
  clearError,
} from '../../redux/slices/authSlice';
import styles from './Auth.module.css';

// An email address, or a phone number (7-15 digits, optional + / spaces / dashes), checked
// before anything is sent (QA F6). The server checks the same (user.controller.js).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?\d{7,15}$/;
export function identifierProblem(value) {
  const v = String(value ?? '').trim();
  if (!v) return 'Enter your email or phone number.';
  if (v.includes('@')) return EMAIL_RE.test(v) ? '' : 'Enter a valid email address, e.g. name@example.com.';
  return PHONE_RE.test(v.replace(/[\s\-()]/g, '')) ? '' : 'Enter a valid email address or phone number.';
}

export default function ForgotPasswordForm() {
  const dispatch = useDispatch();
  const router = useRouter();
  const loading = useSelector(selectAuthLoading);
  const error = useSelector(selectAuthError);

  const [identifier, setIdentifier] = useState('');
  const [problem, setProblem] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    if (loading) return;
    const bad = identifierProblem(identifier);
    if (bad) { setProblem(bad); return; }
    dispatch(clearError());
    dispatch(forgotPassword({ identifier: identifier.trim() }));
  }

  return (
    <div className={styles.formBox}>
      {/* Brand Logo */}
      <img src="/logo.png" alt="SikhoAurBadho" className={styles.logoImg} />
      <h2 className={styles.formTitle}>Forgot password?</h2>
      <p className={styles.formSubtitle}>
        Enter the email address or phone number of your account. We email a password reset link to the
        email address on that account. No SMS or OTP is sent, even if you enter a phone number.
      </p>

      {error && <div className={styles.errorBanner}>{error}</div>}

      <form onSubmit={handleSubmit} style={{ width: '100%' }}>
        <div className={styles.fieldGroup}>
          <label className={styles.label} htmlFor="fp-identifier">
            Email or Phone Number
          </label>
          <input
            id="fp-identifier"
            type="text"
            className={`${styles.input} ${error || problem ? styles.inputError : ''}`}
            value={identifier}
            aria-invalid={problem ? 'true' : undefined}
            aria-describedby={problem ? 'fp-identifier-error' : undefined}
            onChange={(e) => { setIdentifier(e.target.value); setProblem(''); dispatch(clearError()); }}
            placeholder="name@example.com"
            autoComplete="username"
            required
          />
          {problem && <span id="fp-identifier-error" role="alert" style={{ color: '#b42318', fontSize: 13 }}>{problem}</span>}
        </div>

        <div className={styles.infoBox}>
          <span>ℹ️</span>
          <span>
            <strong>Note:</strong> The reset link is sent to the email address registered on your
            account, whether you entered your email or your phone number. It is valid for 15 minutes.
          </span>
        </div>

        <button
          type="submit"
          className={`${styles.btn} ${styles.btnPrimary}`}
          disabled={loading || !identifier.trim()}
        >
          {loading ? 'Sending…' : 'Send Reset Link'}
        </button>
      </form>

      <button
        type="button"
        className={styles.backLink}
        onClick={() => { dispatch(setAuthView('login')); router.push('/login'); }}
      >
        ← Back to login
      </button>
    </div>
  );
}
