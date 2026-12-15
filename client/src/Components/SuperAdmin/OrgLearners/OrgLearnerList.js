'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { withAdminKit } from '../AdminKit/AdminKit';
import { EmptyState, PageGap, ResultCount, SkeletonRows, pageItems } from '../AdminKit/ListParts';
import sPage from './OrgLearnerList.module.css';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

const LIST_PATH = '/superadmin/organization-learners';
const LIMIT = 25;          // learners per page
const SEARCH_DELAY_MS = 350;
const COLUMNS = 9;

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
  </svg>
);
const EyeIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
    <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
  </svg>
);
const LoginIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M3 3a1 1 0 011 1v12a1 1 0 11-2 0V4a1 1 0 011-1zm10.293 9.293a1 1 0 001.414 1.414l3-3a1 1 0 000-1.414l-3-3a1 1 0 10-1.414 1.414L14.586 9H7a1 1 0 100 2h7.586l-1.293 1.293z" clipRule="evenodd" />
  </svg>
);
const OrgIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M4 4a2 2 0 012-2h8a2 2 0 012 2v12a1 1 0 110 2h-3a1 1 0 01-1-1v-2a1 1 0 00-1-1H9a1 1 0 00-1 1v2a1 1 0 01-1 1H4a1 1 0 110-2V4zm3 1h2v2H7V5zm2 4H7v2h2V9zm2-4h2v2h-2V5zm2 4h-2v2h2V9z" clipRule="evenodd" />
  </svg>
);

/** dd-mm-yyyy, or — when missing. */
function fmtDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

const STATUS_LABELS = { active: 'Active', inactive: 'Inactive', deactivated: 'Deactivated', suspended: 'Suspended' };
const isActive = (u) => !u.status || u.status === 'active';

/** The organization's learner totals (from the server, over all its learners). */
function LearnerStats({ stats }) {
  const tiles = [
    { key: 'total', label: 'Learners', value: stats.total, tone: s.statTotal },
    { key: 'active', label: 'Active', value: stats.active, tone: s.statGood },
    { key: 'inactive', label: 'Inactive', value: stats.inactive + stats.deactivated, tone: s.statBad },
    { key: 'new', label: 'New this month', value: stats.newThisMonth, tone: s.statInfo },
  ];
  return (
    <dl className={s.stats}>
      {tiles.map(t => (
        <div key={t.key} className={`${s.stat} ${t.tone}`}>
          <dt className={s.statLabel}>{t.label}</dt>
          <dd className={s.statValue}>{t.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// Super admin → Organizations → Organization Learner Lists: pick a store owner's
// organization, then its learners are listed (searchable, a page at a time). The chosen
// organization is kept in the URL (?orgId=) so the list can be refreshed or shared.
export default function OrgLearnerList() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [orgs, setOrgs] = useState(null);            // null while loading
  const [orgId, setOrgId] = useState(() => searchParams.get('orgId') || '');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  // The last answer, tagged with the request it answers (loading = it doesn't match yet).
  const [result, setResult] = useState({ key: '', rows: [], total: 0, stats: null, failed: false });

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'organization/options')
      .then(res => { if (!cancelled) setOrgs(Array.isArray(res?.data) ? res.data : []); })
      .catch(() => {
        if (cancelled) return;
        setOrgs([]);
        toast.warning('Failed to load the organizations.');
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [search]);

  const requestKey = orgId ? `${orgId}|${debouncedSearch}|${page}` : '';
  useEffect(() => {
    if (!requestKey) return undefined;
    let cancelled = false;
    const params = new URLSearchParams({ orgId, page: String(page), limit: String(LIMIT) });
    if (debouncedSearch) params.set('search', debouncedSearch);
    apiServiceHandler('GET', `user/admin/org-learners/page?${params}`)
      .then(res => {
        if (cancelled) return;
        setResult({
          key: requestKey,
          rows: Array.isArray(res?.data) ? res.data : [],
          total: Number(res?.total) || 0,
          stats: res?.stats || null,
          failed: false,
        });
      })
      .catch(err => {
        if (cancelled) return;
        setResult({ key: requestKey, rows: [], total: 0, stats: null, failed: true });
        toast.warning(err?.message || "Failed to load the organization's learners.");
      });
    return () => { cancelled = true; };
  }, [requestKey]); // eslint-disable-line react-hooks/exhaustive-deps -- the key holds orgId, search and page

  function changeOrg(id) {
    setOrgId(id);
    setSearch('');
    setDebouncedSearch('');
    setPage(1);
    router.replace(id ? `${LIST_PATH}?orgId=${encodeURIComponent(id)}` : LIST_PATH, { scroll: false });
  }

  function changeSearch(value) {
    setSearch(value);
    setPage(1);
  }

  const loading = Boolean(requestKey) && result.key !== requestKey;
  const shown = result.key === requestKey ? result : null;
  const rows = shown?.rows || [];
  const total = shown?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
  const from = total === 0 ? 0 : (page - 1) * LIMIT + 1;
  const to = Math.min(page * LIMIT, total);
  const orgName = orgs?.find(o => String(o._id) === orgId)?.org_name || '';
  // The organization in the URL may no longer exist (deleted) once the list has loaded.
  const unknownOrg = Boolean(orgId) && orgs !== null && !orgName;

  function emptyMessage() {
    if (!orgId) return 'Select a store owner / organization above to list its learners.';
    if (shown?.failed) return "The learners couldn't be loaded. Please pick the organization again.";
    if (debouncedSearch) return `No learners match “${debouncedSearch}”.`;
    return 'This organization has no learners yet.';
  }

  return (
    <SuperAdminShell activeSection="organization-learners">
      <div className={s.pageHeader}>
        <div>
          <h1 className={s.pageTitle}>Organization Learner Lists</h1>
          <p className={s.pageSubtitle}>Pick a store owner / organization to see all of its learners.</p>
        </div>
      </div>

      <div className={s.card}>
        <div className={s.picker}>
          <label className={s.pickerLabel} htmlFor="org-learners-org">
            <OrgIcon />
            Store owner / Organization
          </label>
          <select id="org-learners-org" className={`${s.orgSelect} ${s.pickerSelect}`} value={orgId}
            disabled={orgs === null} onChange={e => changeOrg(e.target.value)}>
            <option value="">{orgs === null ? 'Loading organizations…' : '— Select organization —'}</option>
            {unknownOrg && <option value={orgId}>Organization not found</option>}
            {(orgs || []).map(o => <option key={o._id} value={String(o._id)}>{o.org_name || '—'}</option>)}
          </select>
          {orgId && shown?.stats && <LearnerStats stats={shown.stats} />}
        </div>

        {orgId && (
          <div className={s.filterBar}>
            <h2 className={s.listTitle}>
              Learners{orgName ? <> of <span className={s.listOrg}>{orgName}</span></> : null}
            </h2>
            <div className={s.searchWrap}>
              <SearchIcon />
              <input className={s.searchInput} type="search" aria-label="Search learners"
                placeholder="Search by name, email or WhatsApp no.…" value={search}
                onChange={e => changeSearch(e.target.value)} />
            </div>
          </div>
        )}

        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th>Email</th>
                <th>WhatsApp No.</th>
                <th className={s.num}>Courses</th>
                <th>Status</th>
                <th>Joined</th>
                <th>Last Login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <SkeletonRows columns={COLUMNS} />
              ) : rows.length === 0 ? (
                <tr className={s.emptyRow}><td colSpan={COLUMNS}><EmptyState>{emptyMessage()}</EmptyState></td></tr>
              ) : rows.map((u, idx) => {
                const name = u.name?.trim() || u.email || '—';
                return (
                  <tr key={u._id}>
                    <td>{(page - 1) * LIMIT + idx + 1}</td>
                    <td className={s.nameCell}>{name}{u.selfOf && <span className={sPage.selfTag} title="The store owner's own learner profile">Self (owner)</span>}</td>
                    <td>{u.email || '—'}</td>
                    <td>{u.whatsapp_no || '—'}</td>
                    <td className={s.num}>{u.courseCount ?? 0}</td>
                    <td>
                      {isActive(u)
                        ? <span className={s.badgeActive}>Active</span>
                        : <span className={s.badgeInactive}>{STATUS_LABELS[u.status] || u.status}</span>}
                    </td>
                    <td>{fmtDate(u.createdAt)}</td>
                    <td>{fmtDate(u.lastLoginAt)}</td>
                    <td>
                      <div className={s.actions}>
                        <button type="button" data-action="view" className={s.btnView} title="View"
                          aria-label={`View ${name}`}
                          onClick={() => router.push(`/superadmin/organization-user-assignment/${u._id}`)}>
                          <EyeIcon />
                        </button>
                        {/* Log in as this learner — a new tab (this tab stays super admin). */}
                        <button type="button" data-action="login" className={s.btnView}
                          title={isActive(u) ? 'Log in' : 'Log in (account not active)'}
                          aria-label={`Log in as ${name} (opens a new tab)`}
                          disabled={!isActive(u)}
                          onClick={() => window.open(`/impersonate?userId=${u._id}`, '_blank', 'noopener')}>
                          <LoginIcon />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {orgId && total > 0 && (
          <div className={s.paginationWrap}>
            <div className={s.footerLeft}>
              <span><ResultCount from={from} to={to} total={total} singular="learner" plural="learners" /></span>
            </div>
            {totalPages > 1 && (
              <div className={s.paginationBtns}>
                <button type="button" className={s.pageBtn} disabled={page <= 1 || loading} onClick={() => setPage(p => p - 1)}>Previous</button>
                {pageItems(page, totalPages).map(p => typeof p !== 'number' ? <PageGap key={p} /> : (
                  <button type="button" key={p} className={`${s.pageBtn}${page === p ? ` ${s.pageBtnActive}` : ''}`}
                    aria-current={page === p ? 'page' : undefined} onClick={() => setPage(p)}>
                    {p}
                  </button>
                ))}
                <button type="button" className={s.pageBtn} disabled={page >= totalPages || loading} onClick={() => setPage(p => p + 1)}>Next</button>
              </div>
            )}
          </div>
        )}
      </div>
    </SuperAdminShell>
  );
}
