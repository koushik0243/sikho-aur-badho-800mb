'use client';

import Link from 'next/link';
import s from './DashboardReport.module.css';
import { timeLeftText } from '../../../lib/accessExpiry';
import { formatDate } from '../../../lib/dateFormat';

// Super admin dashboard → "Business Report": orders, revenue, courses sold, learners who
// are unassigned / not linked to an organization, course completions, course validity /
// expiry, cancelled orders and the latest audit log entries. Data: GET
// /admin-dashboard/summary → report (server/admin_dashboard/admin_report.service.js).

export const AUDIT_LOG_PATH = '/superadmin/audit-log';
const ORDERS_PATH = '/superadmin/payments/orders';
const UNASSIGNED_PATH = '/superadmin/employees';
const DAY_MS = 24 * 60 * 60 * 1000;
const ACCOUNT_LABEL = { superadmin: 'Super admin', organization: 'Store owner', employee: 'Learner' };

// Money is shown the same way everywhere (Orders, Invoices, Dashboard): rupees with paise.
const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const count = (n) => (Number(n) || 0).toLocaleString('en-IN');
const plural = (n, word) => `${count(n)} ${word}${Number(n) === 1 ? '' : 's'}`;

function fmtDate(value) { return formatDate(value, '—'); }
function fmtDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${fmtDate(d)} ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
}
/** Days left as a number for colouring, and how to show it: hours today, "Tomorrow", else days (QA G9/E1). */
function timeLeft(value) {
  const ms = new Date(value).getTime() - Date.now();
  return { days: Number.isFinite(ms) ? Math.max(0, ms / DAY_MS) : null, text: timeLeftText(value) || '—' };
}

const Icon = {
  orders: <path d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />,
  revenue: <path d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />,
  courses: <path d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />,
  completed: <path d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z" />,
  unassigned: <path d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6" />,
  cancelled: <path d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />,
};

function Tile({ icon, tone, label, value, sub, loading }) {
  return (
    <div className={`${s.tile} ${s[`tone_${tone}`]}`}>
      <span className={s.tileIcon} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">{icon}</svg>
      </span>
      <span className={s.tileLabel}>{label}</span>
      <span className={s.tileValue}>{loading ? <span className={s.skel} /> : value}</span>
      <span className={s.tileSub}>{loading ? ' ' : sub}</span>
    </div>
  );
}

// fixed: the panel is PANEL_HEIGHT tall (DashboardReport.module.css --panel-h); its title
// stays in place and only the content below it scrolls once it overflows.
function Panel({ title, meta, action, className = '', fixed = false, children }) {
  return (
    <section className={`${s.panel} ${fixed ? s.fixed : ''} ${className}`}>
      <header className={s.panelHead}>
        <div>
          <h2 className={s.panelTitle}>{title}</h2>
          {meta && <p className={s.panelMeta}>{meta}</p>}
        </div>
        {action}
      </header>
      {fixed ? <div className={s.panelBody} tabIndex={0} role="region" aria-label={title}>{children}</div> : children}
    </section>
  );
}

function Empty({ children }) {
  return <p className={s.empty}>{children}</p>;
}

function ValidityPanel({ v }) {
  const stats = [
    ['Active purchases', v.active, 'neutral'],
    [`Expiring in ${v.soonDays} days`, v.expiringSoon, v.expiringSoon ? 'warn' : 'neutral'],
    ['Expired', v.expired, v.expired ? 'bad' : 'neutral'],
    ['Unused seats expired', v.unusedExpiredSeats, v.unusedExpiredSeats ? 'bad' : 'neutral'],
    ['No expiry', v.noExpiry, 'neutral'],
  ];
  return (
    <Panel title="Course Validity / Expiry" className={s.spanAll}
      meta="Learner seats bought per course; each purchase expires on its own date.">
      <div className={s.miniStats}>
        {stats.map(([label, value, tone]) => (
          <div key={label} className={`${s.miniStat} ${s[`mini_${tone}`]}`}>
            <span className={s.miniValue}>{count(value)}</span>
            <span className={s.miniLabel}>{label}</span>
          </div>
        ))}
      </div>
      {v.upcoming?.length ? (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr><th>Organization</th><th>Course</th><th className={s.num}>Seats left</th><th>Expires on</th><th className={s.num}>Time left</th></tr>
            </thead>
            <tbody>
              {v.upcoming.map((row, i) => {
                const left = timeLeft(row.expiresAt);
                return (
                  <tr key={`${row._id}-${i}`}>
                    <td>{row.orgName || '—'}</td>
                    <td>{row.course || '—'}</td>
                    <td className={s.num}>{count(row.remaining)} / {count(row.learners)}</td>
                    <td>{fmtDateTime(row.expiresAt)}</td>
                    <td className={s.num}><span className={`${s.pill} ${left.days !== null && left.days <= v.soonDays ? s.pillWarn : s.pillOk}`}>{left.text}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No purchased seats have an expiry date yet. Set “Course Expiration” on a course to see its purchases here.</Empty>
      )}
    </Panel>
  );
}

function CompletionsPanel({ c }) {
  return (
    <Panel title="Learners Who Completed" fixed meta={`${plural(c.learners, 'learner')} · ${plural(c.completions, 'course completion')}`}>
      {c.recent?.length ? (
        <ul className={s.list}>
          {c.recent.map(row => (
            <li key={row._id} className={s.listRow}>
              <div className={s.listMain}>
                <span className={s.listTitle}>{row.learnerName || row.learnerEmail || 'Learner'}</span>
                <span className={s.listSub}>{row.course || 'Course'}</span>
              </div>
              <span className={s.listSide}>{fmtDate(row.completedAt)}</span>
            </li>
          ))}
        </ul>
      ) : <Empty>No learner has completed a course yet.</Empty>}
    </Panel>
  );
}

function UnassignedPanel({ l }) {
  return (
    <Panel title="Unassigned Learners" fixed
      meta={`${plural(l.unassigned, 'learner')} without a course · ${count(l.unlinked)} of them with no organization`}
      action={<Link className={s.viewAll} href={UNASSIGNED_PATH}>View</Link>}>
      {l.unassignedRecent?.length ? (
        <ul className={s.list}>
          {l.unassignedRecent.map(row => (
            <li key={row._id} className={s.listRow}>
              <div className={s.listMain}>
                <span className={s.listTitle}>{row.name || row.email || 'Learner'}</span>
                <span className={s.listSub}>{row.orgName || 'No organization'}</span>
              </div>
              <span className={s.listSide}>Joined {fmtDate(row.createdAt)}</span>
            </li>
          ))}
        </ul>
      ) : <Empty>Every learner has at least one course assigned.</Empty>}
    </Panel>
  );
}

function CancelledPanel({ c }) {
  return (
    <Panel title="Cancelled Orders" fixed meta={`${plural(c.count, 'order')} · ${inr(c.amount)} not collected`}
      action={<Link className={s.viewAll} href={ORDERS_PATH}>View orders</Link>}>
      {c.recent?.length ? (
        <ul className={s.list}>
          {c.recent.map(row => (
            <li key={row._id} className={s.listRow}>
              <div className={s.listMain}>
                <span className={s.listTitle}>{row.orgName || 'Organization'}</span>
                <span className={s.listSub}>{row.what} · #{String(row._id).slice(-8).toUpperCase()}</span>
              </div>
              <div className={s.listRight}>
                <span className={s.amount}>{inr(row.amount)}</span>
                <span className={s.listSide}>{fmtDate(row.at)}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : <Empty>No cancelled orders.</Empty>}
    </Panel>
  );
}

function AuditPanel({ rows }) {
  return (
    <Panel title="Audit Log" className={s.spanAll} fixed meta="Every change and sign-in, newest first."
      action={<Link className={s.viewAll} href={AUDIT_LOG_PATH}>View full audit log</Link>}>
      {rows?.length ? (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row._id}>
                  <td className={s.nowrap}>{fmtDateTime(row.at)}</td>
                  <td>
                    <span className={s.who}>{row.userName || row.userEmail || 'Not signed in'}</span>
                    <span className={s.whoType}>{ACCOUNT_LABEL[row.userType] || 'Not signed in'}</span>
                  </td>
                  <td>{row.action}{row.target?.name ? ` · ${row.target.name}` : ''}</td>
                  <td><span className={`${s.pill} ${row.ok ? s.pillOk : s.pillBad}`}>{row.ok ? 'Done' : `Failed (${row.status})`}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <Empty>Nothing recorded yet. Actions are recorded from now on.</Empty>}
    </Panel>
  );
}

/** The dashboard's reporting section. report: summary.report, or null while loading. */
export default function DashboardReport({ report, loading }) {
  const r = report || {};
  const orders = r.orders || { total: 0, byStatus: {} };
  const st = orders.byStatus || {};
  const ready = !loading && !!report;
  return (
    <div className={s.wrap}>
      <div className={s.head}>
        <h2 className={s.title}>Business Report</h2>
        <p className={s.sub}>Live totals across every organization</p>
      </div>

      <div className={s.tiles}>
        <Tile icon={Icon.orders} tone="indigo" label="Total Orders" loading={!ready} value={count(orders.total)}
          sub={`${count(st.success?.count)} paid · ${count((st.pending?.count || 0) + (st.failed?.count || 0))} pending / failed`} />
        <Tile icon={Icon.revenue} tone="amber" label="Total Revenue" loading={!ready} value={inr(r.revenue?.paid)}
          sub={`Paid orders · incl. ${inr(r.revenue?.gst)} GST`} />
        <Tile icon={Icon.courses} tone="blue" label="Courses Sold" loading={!ready} value={count(r.coursesSold?.purchases)}
          sub={`${plural(r.coursesSold?.learnerSeats, 'learner seat')} · ${plural(r.coursesSold?.distinctCourses, 'course')}${r.coursesSold?.archivedCourses ? ` (+${count(r.coursesSold.archivedCourses)} archived)` : ''}`} />
        <Tile icon={Icon.completed} tone="green" label="Learners Completed" loading={!ready} value={count(r.completions?.learners)}
          sub={plural(r.completions?.completions, 'course completion')} />
        <Tile icon={Icon.unassigned} tone="slate" label="Unassigned Learners" loading={!ready} value={count(r.learners?.unassigned)}
          sub={`Without a course · ${count(r.learners?.unlinked)} with no organization`} />
        <Tile icon={Icon.cancelled} tone="red" label="Cancelled Orders" loading={!ready} value={count(r.cancelled?.count)}
          sub={`${inr(r.cancelled?.amount)} not collected`} />
      </div>

      {ready && (
        <div className={s.grid}>
          <ValidityPanel v={r.validity || {}} />
          <CompletionsPanel c={r.completions || {}} />
          <CancelledPanel c={r.cancelled || {}} />
          <UnassignedPanel l={r.learners || {}} />
          <AuditPanel rows={r.audit} />
        </div>
      )}
    </div>
  );
}
