'use client';

import { useEffect, useRef, useState } from 'react';
import s from './OrderPage.module.css';
import { formatDate } from '../../../../lib/dateFormat';

/*
 * Pieces shared by Add order ("Create manual order") and View order: the page header, the
 * step bar, the numbered step cards, labelled fields and the summary's rows. Both pages
 * use the same layout (OrderPage.module.css).
 */

export const styles = s;

export function fmtAmount(val) {
  if (val === null || val === undefined || val === '' || !Number.isFinite(Number(val))) return '—';
  return `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "14 Dec 2026", or '' when there is no date. */
export function fmtDate(val) { return formatDate(val, ''); }

export const seatsText = (n) => `${n} seat${Number(n) === 1 ? '' : 's'}`;

const svg = (path, props = {}) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{path}</svg>
);
export const Icon = {
  back: svg(<><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></>),
  calendar: svg(<><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>),
  check: svg(<path d="M20 6 9 17l-5-5" />, { strokeWidth: 2.6 }),
  mail: svg(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>),
  phone: svg(<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />),
  search: svg(<><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>),
  users: svg(<><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" /></>),
  receipt: svg(<><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-1 .7-3-2-3 2-3-2-3 2-3-2z" /><path d="M8 8h8M8 12h8M8 16h5" /></>),
  plus: svg(<path d="M12 5v14M5 12h14" />),
  close: svg(<path d="M18 6 6 18M6 6l12 12" />),
  info: svg(<><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></>),
  file: svg(<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" /></>),
};

/** Back link, title (with an optional badge), subtitle and the order date. */
export function OrderHeader({ onBack, title, badge = null, subtitle, dateLabel = 'Order date', date }) {
  return (
    <>
      <button type="button" className={s.back} onClick={onBack}>{Icon.back} Back to orders</button>
      <div className={s.head}>
        <div className={s.headText}>
          <div className={s.titleRow}>
            <h1 className={s.title}>{title}</h1>
            {badge}
          </div>
          {subtitle && <p className={s.subtitle}>{subtitle}</p>}
        </div>
        {date && <span className={s.date}>{Icon.calendar} {dateLabel}: <strong>{date}</strong></span>}
      </div>
    </>
  );
}

/**
 * The step bar: each step links to its card. Done steps get a tick; the first one not done
 * is the current step.
 * @param {{ steps: { id: string, label: string, done: boolean }[] }} props
 */
export function OrderStepper({ steps }) {
  const current = steps.findIndex(st => !st.done);
  return (
    <ol className={s.stepper} aria-label="Order steps">
      {steps.map((st, i) => {
        const state = st.done ? s.stepDone : i === current ? s.stepCurrent : '';
        return (
          <li key={st.id} className={`${s.step} ${state}`}>
            <a href={`#${st.id}`} className={s.stepLink} aria-current={i === current ? 'step' : undefined}>
              <span className={s.stepNum}>{st.done ? Icon.check : i + 1}</span>
              <span className={s.stepLabel}>{st.label}</span>
              {st.done && <span className={s.srOnly}> (done)</span>}
            </a>
            {i < steps.length - 1 && <span className={s.stepLine} aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

/** Opens the step card that holds the element `elementId` (e.g. before focusing a field with an error). */
export const revealStep = (elementId) => window.dispatchEvent(new CustomEvent('order-step-reveal', { detail: elementId }));

/**
 * A numbered card: "1  Organization / Select the organization…", with its body. The header
 * collapses / expands the body (kept mounted, so nothing typed is lost).
 */
export function StepCard({ id, n, title, subtitle, aside = null, flush = false, children }) {
  const [open, setOpen] = useState(true);
  const ref = useRef(null);
  useEffect(() => {
    const reveal = (e) => { if (ref.current?.contains(document.getElementById(e.detail))) setOpen(true); };
    const hash = () => { if (window.location.hash === `#${id}`) setOpen(true); };
    window.addEventListener('order-step-reveal', reveal);
    window.addEventListener('hashchange', hash);
    return () => { window.removeEventListener('order-step-reveal', reveal); window.removeEventListener('hashchange', hash); };
  }, [id]);
  return (
    <section id={id} ref={ref} className={`${s.card} ${open ? '' : s.cardCollapsed}`} aria-labelledby={`${id}-title`}>
      <div className={`${s.cardHead} ${s.cardHeadToggle}`} onClick={() => setOpen(o => !o)}>
        <div className={s.cardHeadLeft}>
          <span className={s.cardNum} aria-hidden="true">{n}</span>
          <div>
            <h2 id={`${id}-title`} className={s.cardTitle}>{title}</h2>
            {subtitle && <p className={s.cardSub}>{subtitle}</p>}
          </div>
        </div>
        {aside && <span className={s.cardAside}>{aside}</span>}
        <button type="button" className={s.cardChevronBtn} aria-expanded={open} aria-controls={`${id}-body`}
          aria-label={`${open ? 'Hide' : 'Show'} ${title}`} onClick={e => { e.stopPropagation(); setOpen(o => !o); }}>
          <svg className={s.cardChevron} viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 8 5 5 5-5" /></svg>
        </button>
      </div>
      <div id={`${id}-body`} hidden={!open} className={flush ? s.cardBodyFlush : s.cardBody}>{children}</div>
    </section>
  );
}

/** A labelled control with its error (or hint) underneath. */
export function Field({ label, htmlFor, required = false, optional = false, error, hint, className = '', children }) {
  return (
    <div className={`${s.field} ${className}`}>
      <label className={s.label} htmlFor={htmlFor}>
        {label}
        {required && <span className={s.req} aria-hidden="true">*</span>}
        {optional && <span className={s.optional}>Optional</span>}
      </label>
      {children}
      {error ? <p className={s.error} id={htmlFor ? `${htmlFor}-error` : undefined} role="alert">{error}</p>
        : hint ? <p className={s.hint}>{hint}</p> : null}
    </div>
  );
}

/** A saved value shown in the shape of a field (View order). Empty values show "—". */
export function ReadField({ label, value, multiline = false, mono = false, amount = false, className = '' }) {
  const empty = value === null || value === undefined || value === '';
  const cls = [s.readValue, multiline && s.readMulti, mono && s.readMono, amount && s.readAmount, empty && s.readMuted].filter(Boolean).join(' ');
  return (
    <div className={`${s.field} ${className}`}>
      <span className={s.label}>{label}</span>
      <div className={cls}>{empty ? '—' : value}</div>
    </div>
  );
}

/** "Order summary" card head and the "N courses · N learner seats" chip. */
export function SummaryHead({ courses, seats }) {
  return (
    <>
      <div className={s.sumHead}>
        <h2 className={s.sumTitle}>Order summary</h2>
        {Icon.receipt}
      </div>
      {courses != null && (
        <div className={s.sumBody}>
          <div className={s.chip}>{Icon.users} {courses} course{courses === 1 ? '' : 's'} · {seats} learner seat{seats === 1 ? '' : 's'}</div>
        </div>
      )}
    </>
  );
}

/** The bought courses: name, "₹599.00 × 1 seat" and the line amount. */
export function SummaryItems({ items, emptyText }) {
  if (!items.length) return <p className={s.itemsEmpty}>{emptyText}</p>;
  return (
    <ul className={s.items} aria-label="Courses in this order">
      {items.map((it, i) => (
        <li key={`${it.courseId || it.title}-${i}`} className={s.item}>
          <span className={s.itemText}>
            <span className={s.itemName}>{it.title || `Course ${i + 1}`}</span>
            <span className={s.itemMeta}>{fmtAmount(it.unit_price)} × {seatsText(it.learners)}</span>
          </span>
          <span className={s.itemAmount}>{fmtAmount(it.line_total)}</span>
        </li>
      ))}
    </ul>
  );
}

/** One label / amount line of the summary. */
export function SumRow({ label, value, strong = false, off = false }) {
  return (
    <div className={s.sumRow}>
      <span className={`${s.sumLabel} ${strong ? s.sumStrong : ''}`}>{label}</span>
      <span className={`${s.sumValue} ${off ? s.sumOff : ''}`}>{value}</span>
    </div>
  );
}

/** The highlighted total. */
export function TotalBlock({ label = 'Total payable', amount, note = 'Inclusive of GST' }) {
  return (
    <div className={s.total}>
      <div className={s.totalRow}>
        <span className={s.totalLabel}>{label}</span>
        <span className={s.totalValue} aria-live="polite">{fmtAmount(amount)}</span>
      </div>
      {note && <p className={s.totalNote}>{note}</p>}
    </div>
  );
}
