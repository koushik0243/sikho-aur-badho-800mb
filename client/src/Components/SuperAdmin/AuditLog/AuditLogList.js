'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { withAdminKit } from '../AdminKit/AdminKit';
import { EmptyState, PageGap, ResultCount, SkeletonRows, pageItems } from '../AdminKit/ListParts';
import sPage from './AuditLog.module.css';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

// Super admin → Audit Log: every change and sign-in in the app, newest first, with
// filters (server/audit_log). Read-only.
const LIMIT = 50;
const SEARCH_DELAY_MS = 350;
const COLUMNS = 7;
const ACCOUNT_TYPES = [
  { value: '', label: 'All accounts' },
  { value: 'superadmin', label: 'Super admin' },
  { value: 'organization', label: 'Store owner' },
  { value: 'employee', label: 'Learner' },
];
const ACCOUNT_LABEL = Object.fromEntries(ACCOUNT_TYPES.filter(t => t.value).map(t => [t.value, t.label]));
const OUTCOMES = [
  { value: '', label: 'All results' },
  { value: 'ok', label: 'Done' },
  { value: 'failed', label: 'Failed' },
];
const EMPTY_FILTERS = { userType: '', area: '', outcome: '', from: '', to: '' };

function fmtDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const date = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
  return { date, time: d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) };
}

const SearchIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" />
  </svg>
);

const MAX_CHANGE_LINES = 5;
const MODEL_LABEL = {
  User: 'User', Organization: 'Organization', Course: 'Course', Topic: 'Lesson', Chapter: 'Chapter',
  Invoice: 'Invoice', Order: 'Order', TopicActivity: 'Assignment',
};
const OP_LABEL = { created: 'Created', deleted: 'Deleted' };

/** "orgRole" / "access_start" / "address.city" → "Org role" / "Access start" / "Address city" */
function fieldLabel(field) {
  const words = String(field).replace(/[._]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A stored value as people read it: dates as dates, nothing as "—". */
function shownValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  return String(value);
}

/** The record acted on: its name and kind (QA S5), else its id. */
function RecordCell({ row }) {
  const target = row.target;
  if (target?.name) {
    return (
      <>
        <span className={s.primary}>{target.name}</span>
        {target.model && <span className={s.secondary}>{MODEL_LABEL[target.model] || target.model}</span>}
      </>
    );
  }
  const id = target?.id || row.recordId;
  return id ? <code className={s.code} title={id}>…{id.slice(-8)}</code> : '—';
}

/** What changed: "Status: active → suspended", records created or deleted alongside. */
function ChangeList({ row }) {
  const records = Array.isArray(row.records) ? row.records : [];
  const lines = [];
  const several = records.length > 1;
  for (const [i, rec] of records.entries()) {
    const label = rec.name || MODEL_LABEL[rec.model] || rec.model || 'Record';
    if (rec.op !== 'updated') {
      lines.push(<li key={`${i}-op`} className={s.change}><span className={s.changeField}>{OP_LABEL[rec.op] || rec.op}:</span> {label}{rec.more ? ` and ${rec.more} more` : ''}</li>);
      continue;
    }
    for (const [j, c] of (rec.changes || []).entries()) {
      lines.push(
        <li key={`${i}-${j}`} className={s.change}>
          <span className={s.changeField}>{several ? `${label} · ` : ''}{fieldLabel(c.field)}:</span>{' '}
          <span className={s.changeFrom}>{shownValue(c.from)}</span>
          <span className={s.changeArrow} aria-label="changed to">→</span>
          <span className={s.changeTo}>{shownValue(c.to)}</span>
        </li>,
      );
    }
    if (rec.more) lines.push(<li key={`${i}-more`} className={s.changeMore}>…and {rec.more} more {rec.more === 1 ? 'record' : 'records'}</li>);
  }
  if (!lines.length) return null;
  const hidden = lines.length - MAX_CHANGE_LINES;
  return (
    <ul className={s.changes} aria-label="What changed">
      {lines.slice(0, MAX_CHANGE_LINES)}
      {hidden > 0 && <li className={s.changeMore}>+{hidden} more {hidden === 1 ? 'change' : 'changes'}</li>}
      {row.moreWrites && hidden <= 0 && <li className={s.changeMore}>More changes were made than are listed</li>}
    </ul>
  );
}

const EMPTY_PAGE = { rows: [], total: 0, page: 1 };

export default function AuditLogList() {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [areas, setAreas] = useState([]);
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState({ key: null, ...EMPTY_PAGE });

  useEffect(() => {
    const t = setTimeout(() => { setQuery(search.trim()); setPage(1); }, SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    apiServiceHandler('GET', 'audit-log/areas')
      .then(res => setAreas(Array.isArray(res?.data) ? res.data : []))
      .catch(() => setAreas([]));
  }, []);

  const badRange = Boolean(filters.from && filters.to && filters.from > filters.to);
  const params = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
  if (query) params.set('q', query);
  Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
  const queryKey = params.toString();
  const loading = !badRange && loaded.key !== queryKey;

  useEffect(() => {
    if (badRange) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `audit-log/list?${queryKey}&t=${Date.now()}`)
      .then(res => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        const total = Number(res?.total) || 0;
        const lastPage = Math.max(1, Math.ceil(total / LIMIT));
        if (rows.length === 0 && page > lastPage) { setPage(lastPage); return; }
        setLoaded({ key: queryKey, rows, total, page });
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded({ key: queryKey, ...EMPTY_PAGE, page });
        toast.warning('Could not load the audit log. Please try again.');
      });
    return () => { cancelled = true; };
  }, [queryKey, page, badRange]);

  function setFilter(key, value) {
    setFilters(prev => ({ ...prev, [key]: value }));
    setPage(1);
  }
  function clearAll() {
    setSearch('');
    setQuery('');
    setFilters(EMPTY_FILTERS);
    setPage(1);
  }

  const { rows, total, page: shownPage } = loaded;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
  const from = total === 0 ? 0 : (shownPage - 1) * LIMIT + 1;
  const to = Math.min(shownPage * LIMIT, total);
  const hasFilters = Boolean(query || Object.values(filters).some(Boolean));

  return (
    <SuperAdminShell activeSection="audit-log">
      <div className={s.listHead}>
        <div>
          <h1 className={s.pageTitle}>Audit Log</h1>
          <p className={s.pageSubtitle}>Every change and sign-in by super admins, store owners and learners — who did what, and when</p>
        </div>
      </div>

      <div className={s.card}>
        <div className={s.toolbar}>
          <label className={s.search}>
            {SearchIcon}
            <input type="search" className={s.searchBox} placeholder="Search person, email, action or record name"
              aria-label="Search the audit log" value={search} onChange={e => setSearch(e.target.value)} />
          </label>
          <select className={s.filter} aria-label="Account" value={filters.userType} onChange={e => setFilter('userType', e.target.value)}>
            {ACCOUNT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <select className={s.filter} aria-label="Area" value={filters.area} onChange={e => setFilter('area', e.target.value)}>
            <option value="">All areas</option>
            {areas.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
          <select className={s.filter} aria-label="Result" value={filters.outcome} onChange={e => setFilter('outcome', e.target.value)}>
            {OUTCOMES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <label className={s.dateField}>
            <span>From</span>
            <input type="date" className={s.filter} value={filters.from} max={filters.to || undefined} onChange={e => setFilter('from', e.target.value)} />
          </label>
          <label className={s.dateField}>
            <span>To</span>
            <input type="date" className={s.filter} value={filters.to} min={filters.from || undefined} onChange={e => setFilter('to', e.target.value)} />
          </label>
          {hasFilters && <button type="button" className={s.clearBtn} onClick={clearAll}>Clear</button>}
        </div>
        {badRange && <p className={s.rangeError} role="alert">The “From” date is after the “To” date.</p>}

        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Account</th>
                <th>Action</th>
                <th>Record</th>
                <th>Result</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <SkeletonRows columns={COLUMNS} />
              ) : rows.length === 0 ? (
                <tr className={s.emptyRow}>
                  <td colSpan={COLUMNS}>
                    <EmptyState>{hasFilters ? 'No entries match these filters.' : 'Nothing recorded yet.'}</EmptyState>
                  </td>
                </tr>
              ) : rows.map(row => {
                const when = fmtDateTime(row.at);
                return (
                  <tr key={row._id}>
                    <td className={s.nowrap}>
                      <span className={s.primary}>{when.date}</span>
                      <span className={s.secondary}>{when.time}</span>
                    </td>
                    <td className={s.whoCell}>
                      <span className={s.primary}>{row.userName || row.userEmail || 'Not signed in'}</span>
                      {row.userName && row.userEmail && <span className={s.secondary}>{row.userEmail}</span>}
                    </td>
                    <td className={s.nowrap}>{ACCOUNT_LABEL[row.userType] || 'Not signed in'}</td>
                    <td>
                      <span className={s.primary}>{row.action}</span>
                      <span className={s.route}>{row.method} {row.path}</span>
                      <ChangeList row={row} />
                    </td>
                    <td className={s.recordCell}><RecordCell row={row} /></td>
                    <td>
                      <span className={`${s.result} ${row.ok ? s.resultOk : s.resultBad}`}>
                        {row.ok ? 'Done' : `Failed (${row.status})`}
                      </span>
                    </td>
                    <td className={s.nowrap}><span className={s.secondary}>{row.ip || '—'}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className={s.pagination}>
          <div className={s.footerLeft}>
            <ResultCount from={from} to={to} total={total} singular="entry" plural="entries" />
          </div>
          <div className={s.paginationBtns}>
            <button type="button" className={s.pageBtn} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            {pageItems(page, totalPages).map(p => (typeof p !== 'number' ? <PageGap key={p} /> : (
              <button key={p} type="button" aria-current={p === page ? 'page' : undefined}
                className={`${s.pageBtn} ${p === page ? s.pageBtnActive : ''}`} onClick={() => setPage(p)}>{p}</button>
            )))}
            <button type="button" className={s.pageBtn} disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
