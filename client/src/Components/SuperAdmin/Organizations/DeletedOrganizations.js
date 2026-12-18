'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import ConfirmModal from '../ConfirmModal';
import { withAdminKit } from '../AdminKit/AdminKit';
import { EmptyState, PageGap, ResultCount, SkeletonRows, pageItems } from '../AdminKit/ListParts';
import sPage from './DeletedOrganizations.module.css';
import { formatDate } from '../../../lib/dateFormat';

// Super admin → Organizations → Deleted organizations (QA B1): each deleted organization
// with the store owner and learners that were switched off when it was deleted. Restore
// brings the organization back with exactly those accounts; Delete accounts removes their
// logins for good. Server: organizations/deleted_organizations.js.

const s = withAdminKit(sPage);
const LIMIT = 20;
const COLUMNS = 5;
const NO_ACTION = Object.freeze({ kind: null, org: null });

const BackArrow = (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

function fmtDate(val) { return formatDate(val, '—'); }

const accountRole = (a) => {
  if (a.user_type === 'organization') return 'Store owner';
  return a.selfOf ? 'Store owner (as learner)' : 'Learner';
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function AccountList({ accounts }) {
  if (!accounts.length) return <span className={s.muted}>None left to restore</span>;
  return (
    <ul className={s.accountList}>
      {accounts.map(a => (
        <li key={a._id}>
          <span className={s.accountName}>{a.name || a.email}</span>
          <span className={s.accountMeta}>{accountRole(a)} · {a.email}</span>
          <span className={s.badgeOrgDeleted}>Organization deleted</span>
        </li>
      ))}
    </ul>
  );
}

export default function DeletedOrganizations() {
  const router = useRouter();
  const [rows, setRows]             = useState([]);
  const [loading, setLoading]       = useState(true);
  const [search, setSearch]         = useState('');
  const [debounced, setDebounced]   = useState('');
  const [page, setPage]             = useState(1);
  const [total, setTotal]           = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [action, setAction]         = useState(NO_ACTION);
  const [busy, setBusy]             = useState(false);

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({ page, limit: LIMIT });
    if (debounced) params.set('search', debounced);
    apiServiceHandler('GET', `organization/deleted?${params}`)
      .then(res => {
        setRows(Array.isArray(res?.data) ? res.data : []);
        setTotal(res?.total ?? 0);
        setTotalPages(res?.totalPages ?? 1);
      })
      .catch(err => { setRows([]); toast.warning(err?.message || 'Could not load deleted organizations.'); })
      .finally(() => setLoading(false));
  }, [page, debounced]);

  useEffect(() => { load(); }, [load]);

  async function runAction() {
    const { kind, org } = action;
    if (!org) return;
    setBusy(true);
    try {
      const path = kind === 'restore' ? 'restore' : 'delete-accounts';
      const res = await apiServiceHandler('POST', `organization/deleted/${org._id}/${path}`, {});
      toast.success(res?.message || 'Done.');
      setAction(NO_ACTION);
      load();
    } catch (err) {
      toast.warning(err?.message || 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const count = action.org?.accounts?.length ?? 0;
  const confirmText = action.kind === 'restore'
    ? `Bring back "${action.org?.org_name}"? ${count ? `${plural(count, 'account', 'accounts')} switched off with it will be able to sign in again.` : 'No accounts were switched off with it.'}`
    : `Delete the ${plural(count, 'account', 'accounts')} of "${action.org?.org_name}" for good? They can never sign in again, and the organization can then only come back without them.`;

  const from = total === 0 ? 0 : (page - 1) * LIMIT + 1;
  const to = Math.min(page * LIMIT, total);

  return (
    <SuperAdminShell activeSection="organizations">
      <ConfirmModal
        show={Boolean(action.org)}
        title={action.kind === 'restore' ? 'Restore organization' : 'Delete accounts'}
        message={confirmText}
        confirmLabel={busy ? 'Working…' : (action.kind === 'restore' ? 'Restore' : 'Delete accounts')}
        confirmVariant={action.kind === 'restore' ? 'primary' : 'danger'}
        confirmDisabled={busy}
        onConfirm={runAction}
        onCancel={() => !busy && setAction(NO_ACTION)}
      />

      <button className={s.backBtn} onClick={() => router.push('/superadmin/organizations')}>
        {BackArrow} Back to Organizations
      </button>
      <div className={s.pageHeader}>
        <div>
          <h1 className={s.pageTitle}>Deleted organizations</h1>
          <p className={s.pageSubtitle}>Their store owners and learners can&apos;t sign in. Restore an organization to let them back in, or delete their accounts for good.</p>
        </div>
      </div>

      <div className={s.card}>
        <div className={s.searchWrap}>
          <input
            className={s.searchInput}
            type="search"
            aria-label="Search deleted organizations"
            placeholder="Search by organization name…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Organization</th>
                <th>Deleted on</th>
                <th>Switched-off accounts</th>
                <th className={s.numCol}>Accounts</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <SkeletonRows columns={COLUMNS} />
              ) : rows.length === 0 ? (
                <tr className={s.emptyRow}><td colSpan={COLUMNS}><EmptyState>No deleted organizations.</EmptyState></td></tr>
              ) : rows.map(org => (
                <tr key={org._id}>
                  <td className={s.orgName}>{org.org_name || '—'}</td>
                  <td>{fmtDate(org.deletedAt)}</td>
                  <td><AccountList accounts={org.accounts || []} /></td>
                  <td className={s.numCol}>{org.accounts?.length ?? 0}</td>
                  <td>
                    <div className={s.rowActions}>
                      <button type="button" className={s.btnRestore} onClick={() => setAction({ kind: 'restore', org })}>
                        Restore
                      </button>
                      <button type="button" className={s.btnRemove} disabled={!org.accounts?.length}
                        title={org.accounts?.length ? 'Delete these accounts for good' : 'No accounts to delete'}
                        onClick={() => setAction({ kind: 'delete', org })}>
                        Delete accounts
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={s.pagination}>
          <div className={s.footerLeft}>
            <ResultCount from={from} to={to} total={total} singular="organization" plural="organizations" />
          </div>
          <div className={s.paginationBtns}>
            <button className={s.pageBtn} disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
            {pageItems(page, totalPages).map(p => typeof p !== 'number' ? <PageGap key={p} /> : (
              <button key={p} className={`${s.pageBtn}${page === p ? ` ${s.pageBtnActive}` : ''}`} onClick={() => setPage(p)}>{p}</button>
            ))}
            <button className={s.pageBtn} disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
