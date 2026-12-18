'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import ConfirmModal from '../ConfirmModal';
import sPage from "./OrdersList.module.css";
import ListFilterBar, { EMPTY_LIST_FILTERS, isDateRangeInvalid, listFilterParams } from '../ListFilterBar';
import { withAdminKit } from '../AdminKit/AdminKit';
import { EmptyState, PageGap, PlusIcon, ResultCount, SkeletonRows, SortArrow, pageItems } from '../AdminKit/ListParts';
import KpiRow from '../AdminKit/KpiRow';
import { isCourseOrder, orderItemLabel, orderItemDetail, orderNumber } from '../../../lib/orderDisplay';
import { ISSUED_DELETE_HINT } from '../../../lib/invoiceStatus';
import { usePaymentMethods } from '../../../lib/paymentMethods';
import { paymentMethodLabel } from '../../StoreOwner/Orders/orderViewUtils';
import { tileHint } from '../AdminKit/orderTiles';
import { formatDate } from '../../../lib/dateFormat';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

const EyeIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
    <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
  </svg>
);
const TrashIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
  </svg>
);

function fmtDate(val) { return formatDate(val, '—'); }

function fmtAmount(val) {
  if (val === null || val === undefined) return '—';
  return `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const LIMIT = 50;

const STATUSES = [
  { value: 'success',  label: 'Success',  cls: 'badgeSuccess' },
  { value: 'pending',  label: 'Pending',  cls: 'badgePending' },
  { value: 'failed',   label: 'Failed',   cls: 'badgeFailed' },
  { value: 'canceled', label: 'Canceled', cls: 'badgeCanceled' },
  { value: 'refunded', label: 'Refunded', cls: 'badgeRefunded' },
];
const STATUS_BY_VALUE = Object.fromEntries(STATUSES.map(st => [st.value, st]));

/**
 * order/list-pagination query for one page: the filters plus page / limit / sort / dir.
 * The server sorts (by the clicked column, otherwise most recent purchase first) and pages.
 */
function orderPageParams(filters, { page, sortKey, sortDir }) {
  const params = new URLSearchParams(listFilterParams(filters, { orgParam: 'organizer_id', statusParam: 'status' }));
  params.set('page', String(page));
  params.set('limit', String(LIMIT));
  if (sortKey) {
    params.set('sort', sortKey);
    params.set('dir', sortDir);
  }
  return params.toString();
}

const EMPTY_PAGE = { rows: [], total: 0, page: 1 };

// Summary tiles above the table: Total clears the status filter, the others set it.
const SUMMARY_TILES = [
  { key: 'total',    label: 'Total orders', status: '',         tone: '' },
  { key: 'success',  label: 'Paid',         status: 'success',  tone: 'good' },
  { key: 'pending',  label: 'Pending',      status: 'pending',  tone: 'warn' },
  { key: 'failed',   label: 'Failed',       status: 'failed',   tone: 'bad' },
  { key: 'canceled', label: 'Canceled',     status: 'canceled', tone: '' },
];

const TileIcon = {
  total:    <svg viewBox="0 0 20 20" fill="currentColor"><path d="M3 1a1 1 0 000 2h1.22l.305 1.222a.997.997 0 00.01.042l1.358 5.43-.893.892C3.74 11.846 4.632 14 6.414 14H15a1 1 0 000-2H6.414l1-1H14a1 1 0 00.894-.553l3-6A1 1 0 0017 3H6.28l-.31-1.243A1 1 0 005 1H3zM16 16.5a1.5 1.5 0 11-3 0 1.5 1.5 0 013 0zM6.5 18a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" /></svg>,
  success:  <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" /></svg>,
  pending:  <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd" /></svg>,
  failed:   <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" /></svg>,
  canceled: <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M13.477 14.89A6 6 0 015.11 6.524l8.367 8.368zm1.414-1.414L6.524 5.11a6 6 0 018.367 8.367zM18 10a8 8 0 11-16 0 8 8 0 0116 0z" clipRule="evenodd" /></svg>,
};

/** order/status-summary query: the list's filters without the status (tiles show every status). */
const summaryParams = (filters) => listFilterParams({ ...filters, status: '' }, { orgParam: 'organizer_id', statusParam: 'status' });

function StatusBadge({ status }) {
  const st = STATUS_BY_VALUE[status];
  return st
    ? <span className={s[st.cls]}>{st.label}</span>
    : <span className={s.badgePending} style={{ textTransform: 'capitalize' }}>{status || 'Pending'}</span>;
}

export default function OrdersList() {
  const router = useRouter();
  const [loaded, setLoaded]         = useState({ key: null, ...EMPTY_PAGE });   // one page of orders for one query
  const [reloadToken, setReloadToken] = useState(0);
  const [orgs, setOrgs]             = useState([]);
  const [filters, setFilters]       = useState(EMPTY_LIST_FILTERS);
  const [page, setPage]             = useState(1);
  const [confirm, setConfirm]       = useState({ show: false, id: null });
  const [selected, setSelected]     = useState([]);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [sortKey, setSortKey]       = useState('');
  const [sortDir, setSortDir]       = useState('asc');
  const { methods } = usePaymentMethods();

  const dateRangeInvalid = isDateRangeInvalid(filters);

  // Only the visible page is downloaded: the server filters, sorts and pages.
  const queryKey = `${orderPageParams(filters, { page, sortKey, sortDir })}#${reloadToken}`;
  const loading = !dateRangeInvalid && loaded.key !== queryKey;

  useEffect(() => {
    if (dateRangeInvalid) return undefined;
    let cancelled = false;
    const [query] = queryKey.split('#');
    apiServiceHandler('GET', `order/list-pagination?${query}&t=${Date.now()}`)
      .then(res => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        const total = Number(res?.total) || 0;
        // Past the last page (e.g. its rows were just deleted): show the last page instead.
        const lastPage = Math.max(1, Math.ceil(total / LIMIT));
        if (rows.length === 0 && page > lastPage) { setPage(lastPage); return; }
        setLoaded({ key: queryKey, rows, total, page });
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded({ key: queryKey, ...EMPTY_PAGE, page });
        toast.warning('Failed to load orders.');
      });
    return () => { cancelled = true; };
  }, [queryKey, dateRangeInvalid, page]);

  // Count + amount per status for the same organization / dates (not the status filter).
  const summaryKey = `${summaryParams(filters)}#${reloadToken}`;
  const [summary, setSummary] = useState({ key: null, data: null });
  const summaryLoading = !dateRangeInvalid && summary.key !== summaryKey;

  useEffect(() => {
    if (dateRangeInvalid) return undefined;
    let cancelled = false;
    const [query] = summaryKey.split('#');
    apiServiceHandler('GET', `order/status-summary?${query}&t=${Date.now()}`)
      .then(res => { if (!cancelled) setSummary({ key: summaryKey, data: res?.data ?? null }); })
      .catch(() => { if (!cancelled) setSummary({ key: summaryKey, data: null }); });
    return () => { cancelled = true; };
  }, [summaryKey, dateRangeInvalid]);

  const fetchOrders = () => setReloadToken(n => n + 1);

  useEffect(() => {
    apiServiceHandler('GET', 'organization/options')
      .then(res => setOrgs(Array.isArray(res?.data) ? res.data : []))
      .catch(() => setOrgs([]));
  }, []);

  function setFilter(key, value) {
    setFilters(prev => ({ ...prev, [key]: value }));
    setPage(1);
    setSelected([]);
  }
  function resetFilters() {
    setFilters(EMPTY_LIST_FILTERS);
    setPage(1);
    setSelected([]);
  }
  const hasFilters = Object.values(filters).some(Boolean);

  // Selection only ever covers the visible page, so a new page / sort clears it.
  function goToPage(p) {
    setPage(p);
    setSelected([]);
  }
  function toggleSort(key) {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
    goToPage(1);
  }
  function sortArrow(key) {
    return <SortArrow active={sortKey === key} dir={sortDir} />;
  }

  // Counts and row numbers follow the page that is shown, not the one being fetched.
  const { rows: pageRows, total, page: shownPage } = loaded;
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));
  const from = total === 0 ? 0 : (shownPage - 1) * LIMIT + 1;
  const to   = Math.min(shownPage * LIMIT, total);

  function doDelete() {
    const { id } = confirm;
    setConfirm({ show: false, id: null });
    apiServiceHandler('GET', `order/delete/${id}`)
      .then(() => { toast.success('Order deleted.'); fetchOrders(); })
      .catch(err => toast.warning(err?.message || 'Delete failed.'));
  }

  // An order with an issued invoice (invoice_generated, from the server) can't be deleted,
  // so it can't be selected either.
  const pageIds = pageRows.filter(o => !o.invoice_generated).map(o => o._id);
  const allSelected = pageIds.length > 0 && pageIds.every(id => selected.includes(id));
  const toggleAll = () => setSelected(allSelected ? [] : pageIds);
  const toggleOne = id => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  function doBulkDelete() {
    setBulkConfirm(false);
    const ids = [...selected];
    setSelected([]);
    Promise.allSettled(ids.map(id => apiServiceHandler('GET', `order/delete/${id}`)))
      .then(results => {
        const failed = results.filter(r => r.status === 'rejected');
        const done = ids.length - failed.length;
        if (done) toast.success(`${done} order${done !== 1 ? 's' : ''} deleted.`);
        if (failed.length) toast.warning(failed[0].reason?.message || `${failed.length} order${failed.length !== 1 ? 's' : ''} could not be deleted.`);
        fetchOrders();
      });
  }

  const sortable = { cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' };

  return (
    <SuperAdminShell activeSection="orders">
      <ConfirmModal
        show={confirm.show}
        title="Delete Order"
        message="Are you sure you want to delete this order?"
        confirmLabel="Delete"
        onConfirm={doDelete}
        onCancel={() => setConfirm({ show: false, id: null })}
      />
      <ConfirmModal
        show={bulkConfirm}
        title="Delete Selected Orders"
        message={`Delete ${selected.length} selected order${selected.length !== 1 ? 's' : ''}? This action cannot be undone.`}
        confirmLabel="Delete All"
        onConfirm={doBulkDelete}
        onCancel={() => setBulkConfirm(false)}
      />

      <div className={s.pageHeader} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '12px' }}>
        <div>
          <h1 className={s.pageTitle}>Orders</h1>
          <p className={s.pageSubtitle}>Credit package and course purchase orders</p>
        </div>
        {/* Add Order: a course purchase for an organization (courses, learners, billing, discount,
            payment), laid out like View Order. It creates the invoice too. */}
        <button className={s.btnAdd} onClick={() => router.push('/superadmin/payments/orders/add')}>
          <PlusIcon />
          Add Order
        </button>
      </div>

      <KpiRow
        dense
        label="Orders by status"
        items={SUMMARY_TILES.map(t => {
          const tile = summary.data?.[t.key];
          const shown = !summaryLoading && tile;
          const active = filters.status === t.status;
          return {
            key: t.key,
            label: t.label,
            value: shown ? tile.count.toLocaleString('en-IN') : '—',
            hint: shown ? tileHint(t.key, summary.data, fmtAmount) : '',
            tone: t.tone,
            icon: TileIcon[t.key],
            active,
            // Clicking the selected status tile again shows every status.
            onClick: () => setFilter('status', active ? '' : t.status),
          };
        })}
      />

      <div className={s.card}>
        <ListFilterBar
          label="Filter orders"
          orgs={orgs}
          statuses={STATUSES}
          filters={filters}
          onFilter={setFilter}
          onClear={resetFilters}
          canClear={hasFilters}
        />

        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th className={s.checkTh}><input type="checkbox" aria-label="Select all orders on this page" checked={allSelected} onChange={toggleAll} /></th>
                <th>#</th>
                <th>Order / Invoice No</th>
                <th style={sortable} onClick={() => toggleSort('org_name')}>Organization{sortArrow('org_name')}</th>
                <th style={sortable} onClick={() => toggleSort('credit_title')}>Purchased Item{sortArrow('credit_title')}</th>
                <th style={sortable} onClick={() => toggleSort('credit_amount')}>Amount{sortArrow('credit_amount')}</th>
                <th style={sortable} onClick={() => toggleSort('purchase_date')}>Purchase Date{sortArrow('purchase_date')}</th>
                <th style={sortable} onClick={() => toggleSort('payment_gateway')}>Payment{sortArrow('payment_gateway')}</th>
                <th>Invoice Generated</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <SkeletonRows columns={11} />
              ) : pageRows.length === 0 ? (
                <tr className={s.emptyRow}><td colSpan={11}><EmptyState>{hasFilters ? 'No orders match these filters.' : 'No orders found.'}</EmptyState></td></tr>
              ) : pageRows.map((o, idx) => (
                <tr key={o._id}>
                  <td className={s.checkTd}>
                    <input type="checkbox" aria-label={`Select order ${orderItemLabel(o)} for ${o.organizer_id?.org_name || ''}`}
                      disabled={Boolean(o.invoice_generated)} title={o.invoice_generated ? ISSUED_DELETE_HINT : undefined}
                      checked={selected.includes(o._id)} onChange={() => toggleOne(o._id)} />
                  </td>
                  <td className={s.colMuted}>{(shownPage - 1) * LIMIT + idx + 1}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12, whiteSpace: 'nowrap' }}>
                    <strong>{orderNumber(o)}</strong>
                    {/* An invoice number only once the order's invoice is issued (paid). */}
                    <div style={{ color: '#6b7280' }}>{(o.invoice_generated && o.invoice_no) || '—'}</div>
                    {o.reference_no && <div style={{ color: '#0b7b7b' }} title="Common reference of this order and its invoice">{o.reference_no}</div>}
                    {o.invoice_credit_note && <div style={{ color: '#b91c1c', fontFamily: 'inherit' }}>Cancelled · {o.invoice_credit_note}</div>}
                  </td>
                  <td>{o.organizer_id?.org_name || '—'}</td>
                  <td>
                    {isCourseOrder(o) && <span className={s.orderTypeTag}>Courses</span>}
                    {orderItemLabel(o)}
                    {isCourseOrder(o) && <span className={s.orderItemDetail}>{orderItemDetail(o)}</span>}
                  </td>
                  <td className={s.colAmount}>{fmtAmount(o.credit_amount)}</td>
                  <td className={s.colMuted}>{fmtDate(o.purchase_date)}</td>
                  <td><span className={s.colGateway}>{paymentMethodLabel(o, methods)}</span></td>
                  {/* Yes once the order's invoice is issued (invoice_generated, from the server) */}
                  <td>{o.invoice_generated ? <span className={s.badgeSuccess}>Yes</span> : <span className={s.badgeCanceled}>No</span>}</td>
                  <td><StatusBadge status={o.status} /></td>
                  <td>
                    <div className={s.actions}>
                      <button data-action="view" className={s.btnView} title="View" aria-label="View order" onClick={() => router.push(`/superadmin/payments/orders/view/${o._id}`)}>
                        <EyeIcon />
                      </button>
                      {!o.invoice_generated && (
                        <button data-action="delete" className={s.btnDelete} title="Delete" aria-label="Delete order" onClick={() => setConfirm({ show: true, id: o._id })}>
                          <TrashIcon />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={s.pagination}>
          <div className={s.footerLeft}>
            {selected.length > 0 && (
              <button type="button" data-bulk-action="delete" className={s.btnBulkDelete} onClick={() => setBulkConfirm(true)}>
                <TrashIcon />
                Delete Selected ({selected.length})
              </button>
            )}
            <span>
              <ResultCount from={from} to={to} total={total} singular="order" plural="orders" />
            </span>
          </div>
          <div className={s.paginationBtns}>
            <button className={s.pageBtn} disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</button>
            {pageItems(page, totalPages).map(p => typeof p !== 'number' ? <PageGap key={p} /> : (
              <button
                key={p}
                className={`${s.pageBtn} ${p === page ? s.pageBtnActive : ''}`}
                onClick={() => goToPage(p)}
              >
                {p}
              </button>
            ))}
            <button className={s.pageBtn} disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>Next</button>
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
