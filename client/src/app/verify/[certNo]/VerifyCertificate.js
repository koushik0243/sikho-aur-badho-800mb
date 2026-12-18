'use client';

import { useEffect, useState } from 'react';
import { API_URL } from '../../../lib/constant';
import { certificateDate } from '../../../lib/certificateHtml';
import s from './VerifyCertificate.module.css';

const NUMBER_RE = /^CERT-[0-9A-F]{4}-[0-9A-F]{4}$/i;

/** The result of checking one certificate number against the server (GET /certificate-verify/:no). */
export default function VerifyCertificate({ certNo }) {
  const number = String(certNo || '').trim().toUpperCase();
  const wellFormed = NUMBER_RE.test(number);
  const [state, setState] = useState({ loading: wellFormed, cert: null, error: '' });

  useEffect(() => {
    if (!wellFormed) return undefined;
    let cancelled = false;
    fetch(`${API_URL}/certificate-verify/${encodeURIComponent(number)}`, { credentials: 'omit' })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && body?.data?.valid) setState({ loading: false, cert: body.data, error: '' });
        else if (res.status === 404) setState({ loading: false, cert: null, error: 'notFound' });
        else setState({ loading: false, cert: null, error: body?.message || 'The certificate could not be checked right now. Please try again.' });
      })
      .catch(() => { if (!cancelled) setState({ loading: false, cert: null, error: 'The certificate could not be checked right now. Please try again.' }); });
    return () => { cancelled = true; };
  }, [number, wellFormed]);

  const { loading, cert, error } = state;
  const notFound = !wellFormed || error === 'notFound';

  return (
    <main className={s.page}>
      <section className={s.card} aria-live="polite">
        <p className={s.kicker}>SikhoAurBadho · Certificate check</p>
        <h1 className={s.number}>{number || '—'}</h1>

        {loading ? (
          <p className={s.muted}>Checking…</p>
        ) : cert ? (
          <>
            <p className={`${s.verdict} ${s.ok}`}><span aria-hidden="true">✓</span> This certificate is genuine.</p>
            <dl className={s.facts}>
              <div><dt>Awarded to</dt><dd>{cert.learnerName}</dd></div>
              {cert.organization && <div><dt>Organization</dt><dd>{cert.organization}</dd></div>}
              <div><dt>Course</dt><dd>{cert.courseTitle}</dd></div>
              <div><dt>Date of issue</dt><dd>{certificateDate(cert.issuedOn)}</dd></div>
              <div><dt>Score</dt><dd>{cert.score != null ? `${cert.score}%` : '—'}</dd></div>
              {cert.finalAssignment && <div><dt>Final assignment</dt><dd>{cert.finalAssignment}</dd></div>}
            </dl>
          </>
        ) : notFound ? (
          <p className={`${s.verdict} ${s.bad}`}><span aria-hidden="true">✕</span> No certificate has this number. Check that it was typed exactly as printed (CERT-XXXX-XXXX).</p>
        ) : (
          <p className={`${s.verdict} ${s.bad}`} role="alert">{error}</p>
        )}
      </section>
    </main>
  );
}
