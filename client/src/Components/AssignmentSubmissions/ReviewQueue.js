'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import apiServiceHandler from '../../service/apiService';
import s from './ReviewQueue.module.css';

// "Waiting for review" (QA D6): every assignment whose videos wait for a decision, oldest
// first, with the count — so a reviewer doesn't have to pick each learner / course / chapter
// to find them. A super admin sees every organization; a store owner their own learners.

const SHOWN = 8;

function fmtWhen(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—'
    : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** @param {{ showOrg?: boolean }} props showOrg: an Organization column (super admin) */
export default function ReviewQueue({ showOrg = false }) {
  const [queue, setQueue] = useState(null); // null = loading
  const [error, setError] = useState('');
  const [all, setAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', `topic-activity/review-queue?t=${Date.now()}`)
      .then(res => { if (!cancelled) setQueue(res?.data || { count: 0, items: [] }); })
      .catch(() => { if (!cancelled) { setQueue({ count: 0, items: [] }); setError('Could not load the review queue.'); } });
    return () => { cancelled = true; };
  }, []);

  const count = queue?.count ?? 0;
  const items = queue?.items || [];
  const shown = all ? items : items.slice(0, SHOWN);

  return (
    <section className={s.queue} aria-labelledby="review-queue-title">
      <div className={s.head}>
        <h2 id="review-queue-title" className={s.title}>
          Waiting for review
          <span className={`${s.count} ${count ? s.countDue : ''}`} aria-label={`${count} waiting`}>{queue ? count : '…'}</span>
        </h2>
        <p className={s.sub}>Assignment videos learners uploaded that need a decision — oldest first.</p>
      </div>

      {queue === null ? (
        <p className={s.empty}>Loading…</p>
      ) : error ? (
        <p className={s.empty} role="alert">{error}</p>
      ) : count === 0 ? (
        <p className={s.empty}>Nothing is waiting for review.</p>
      ) : (
        <>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th>Learner</th>
                  {showOrg && <th>Organization</th>}
                  <th>Assignment</th>
                  <th className={s.num}>Videos</th>
                  <th>Uploaded</th>
                  <th aria-label="Action" />
                </tr>
              </thead>
              <tbody>
                {shown.map(it => (
                  <tr key={String(it.recordId)}>
                    <td className={s.strong}>{it.learnerName}</td>
                    {showOrg && <td>{it.orgName || '—'}</td>}
                    <td>
                      <span className={s.strong}>{it.topicTitle}</span>
                      <span className={s.meta}>{it.courseTitle} · {it.chapterTitle}{it.attempt > 1 ? ` · attempt ${it.attempt}` : ''}</span>
                    </td>
                    <td className={s.num}>{it.videos}</td>
                    <td>{fmtWhen(it.lastUploadAt)}</td>
                    <td className={s.actionCell}>
                      <Link href={it.link} className={s.reviewBtn}>Review</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {items.length > SHOWN && (
            <button type="button" className={s.more} onClick={() => setAll(v => !v)} aria-expanded={all}>
              {all ? 'Show fewer' : `Show all ${items.length}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
