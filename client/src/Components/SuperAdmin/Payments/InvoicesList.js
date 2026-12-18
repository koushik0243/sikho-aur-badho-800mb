'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import ConfirmModal from '../ConfirmModal';
import sPage from "./InvoicesList.module.css";
import ListFilterBar, { EMPTY_LIST_FILTERS, isDateRangeInvalid, listFilterParams } from '../ListFilterBar';
import { usePaymentMethods } from '../../../lib/paymentMethods';
import { withAdminKit } from '../AdminKit/AdminKit';
import { EmptyState, PageGap, PlusIcon, ResultCount, SkeletonRows, SortArrow, pageItems } from '../AdminKit/ListParts';
import { orderItemLabel } from '../../../lib/orderDisplay';
import {
  ISSUED_DELETE_HINT, LEGACY_NO_HINT, invoiceNoText, isCreditNoted, isInvoiceIssued, isLegacyInvoiceNo,
} from '../../../lib/invoiceStatus';
import { formatDate } from '../../../lib/dateFormat';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

// What the invoice's order bought: the credit package, the course, or "N courses".
const purchasedLabel = inv => (inv.order_id ? orderItemLabel(inv.order_id) : '—');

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

function fmtAmount(val, currency = 'INR') {
  if (val === null || val === undefined) return '—';
  const symbol = currency === 'INR' ? '₹' : currency + ' ';
  return `${symbol}${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const LIMIT = 50;

// Invoice payment statuses (the "Status" filter).
const PAYMENT_STATUSES = [
  { value: 'paid',     label: 'Paid' },
  { value: 'pending',  label: 'Pending' },
  { value: 'failed',   label: 'Failed' },
  { value: 'refunded', label: 'Refunded' },
];

// The "Series" filter: invoices numbered in the current series (INV-<FY>-NNNNN) or kept with
// an older number (shown with the Legacy tag).
const SERIES_FILTER = {
  key: 'series', label: 'Series', allLabel: 'All Series',
  options: [
    { value: 'current', label: 'Current (INV-FY-NNNNN)' },
    { value: 'legacy',  label: 'Legacy numbers' },
  ],
};

/**
 * invoice/list-pagination query for one page: the filters plus page / limit / sort / dir.
 * The server sorts (by the clicked column, otherwise most recent payment first) and pages.
 */
function invoicePageParams(filters, { page, sortKey, sortDir }) {
  const params = new URLSearchParams(listFilterParams(filters, { orgParam: 'org_id', statusParam: 'payment_status' }));
  if (filters.series) params.set('series', filters.series);
  params.set('page', String(page));
  params.set('limit', String(LIMIT));
  if (sortKey) {
    params.set('sort', sortKey);
    params.set('dir', sortDir);
  }
  return params.toString();
}

const EMPTY_PAGE = { rows: [], total: 0, page: 1 };

export default function InvoicesList() {
  const { labelOf: paymentMethodLabel } = usePaymentMethods();
  const router = useRouter();
  const [loaded, setLoaded]         = useState({ key: null, ...EMPTY_PAGE });   // one page of invoices for one query
  const [reloadToken, setReloadToken] = useState(0);
  const [orgs, setOrgs]             = useState([]);
  const [filters, setFilters]       = useState(EMPTY_LIST_FILTERS);
  const [page, setPage]             = useState(1);
  const [confirm, setConfirm]       = useState({ show: false, id: null });
  const [selected, setSelected]     = useState([]);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [sortKey, setSortKey]       = useState('');
  const [sortDir, setSortDir]       = useState('asc');

  const dateRangeInvalid = isDateRangeInvalid(filters);

  // Only the visible page is downloaded: the server filters, sorts and pages.
  const queryKey = `${invoicePageParams(filters, { page, sortKey, sortDir })}#${reloadToken}`;
  const loading = !dateRangeInvalid && loaded.key !== queryKey;

  useEffect(() => {
    if (dateRangeInvalid) return undefined;
    let cancelled = false;
    const [query] = queryKey.split('#');
    apiServiceHandler('GET', `invoice/list-pagination?${query}&t=${Date.now()}`)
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
        toast.warning('Failed to load invoices.');
      });
    return () => { cancelled = true; };
  }, [queryKey, dateRangeInvalid, page]);

  const fetchInvoices = () => setReloadToken(n => n + 1);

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
    apiServiceHandler('GET', `invoice/delete/${id}`)
      .then(() => { toast.success('Invoice deleted.'); fetchInvoices(); })
      .catch(err => toast.warning(err?.message || 'Delete failed.'));
  }

  // Issued (paid / numbered) invoices can't be deleted, so they can't be selected either.
  const pageIds = pageRows.filter(inv => !isInvoiceIssued(inv)).map(inv => inv._id);
  const allSelected = pageIds.length > 0 && pageIds.every(id => selected.includes(id));
  const toggleAll = () => setSelected(allSelected ? [] : pageIds);
  const toggleOne = id => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  function doBulkDelete() {
    setBulkConfirm(false);
    const ids = [...selected];
    setSelected([]);
    Promise.allSettled(ids.map(id => apiServiceHandler('GET', `invoice/delete/${id}`)))
      .then(results => {
        const failed = results.filter(r => r.status === 'rejected');
        const done = ids.length - failed.length;
        if (done) toast.success(`${done} invoice${done !== 1 ? 's' : ''} deleted.`);
        if (failed.length) toast.warning(failed[0].reason?.message || `${failed.length} invoice${failed.length !== 1 ? 's' : ''} could not be deleted.`);
        fetchInvoices();
      });
  }

  const sortable = { cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' };

  return (
    <SuperAdminShell activeSection="invoices">
      <ConfirmModal
        show={confirm.show}
        title="Delete Invoice"
        message="Are you sure you want to delete this invoice?"
        confirmLabel="Delete"
        onConfirm={doDelete}
        onCancel={() => setConfirm({ show: false, id: null })}
      />
      <ConfirmModal
        show={bulkConfirm}
        title="Delete Selected Invoices"
        message={`Delete ${selected.length} selected invoice${selected.length !== 1 ? 's' : ''}? This action cannot be undone.`}
        confirmLabel="Delete All"
        onConfirm={doBulkDelete}
        onCancel={() => setBulkConfirm(false)}
      />

      <div className={s.pageHeader} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '12px' }}>
        <div>
          <h1 className={s.pageTitle}>Invoices</h1>
          <p className={s.pageSubtitle}>Invoices for course and credit purchases. A canceled sale keeps its invoice, marked with its credit note.</p>
        </div>
        <button className={s.btnAdd} onClick={() => router.push('/superadmin/payments/invoices/add')}>
          <PlusIcon />
          Add Invoice
        </button>
      </div>

      <div className={s.card}>
        <ListFilterBar
          label="Filter invoices"
          orgs={orgs}
          statuses={PAYMENT_STATUSES}
          filters={filters}
          onFilter={setFilter}
          extraSelects={[SERIES_FILTER]}
          onClear={resetFilters}
          canClear={hasFilters}
        />

        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th className={s.checkTh}><input type="checkbox" aria-label="Select all invoices on this page" checked={allSelected} onChange={toggleAll} /></th>
                <th>#</th>
                <th style={sortable} onClick={() => toggleSort('invoice_no')}>Invoice / Order No / Ref{sortArrow('invoice_no')}</th>
                <th style={sortable} onClick={() => toggleSort('org_name')}>Organization{sortArrow('org_name')}</th>
                <th style={sortable} onClick={() => toggleSort('credit_title')}>Purchased Item{sortArrow('credit_title')}</th>
                <th style={sortable} onClick={() => toggleSort('total_amount')}>Total{sortArrow('total_amount')}</th>
                <th style={sortable} onClick={() => toggleSort('payment_status')}>Payment{sortArrow('payment_status')}</th>
                <th style={sortable} onClick={() => toggleSort('payment_method')}>Method{sortArrow('payment_method')}</th>
                <th style={sortable} onClick={() => toggleSort('payment_date')}>Payment Date{sortArrow('payment_date')}</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <SkeletonRows columns={10} />
              ) : pageRows.length === 0 ? (
                <tr className={s.emptyRow}><td colSpan={10}><EmptyState>{hasFilters ? 'No invoices match these filters.' : 'No invoices found.'}</EmptyState></td></tr>
              ) : pageRows.map((inv, idx) => (
                <tr key={inv._id}>
                  <td className={s.checkTd}>
                    <input type="checkbox" aria-label={`Select invoice ${inv.invoice_no || ''}`}
                      disabled={isInvoiceIssued(inv)} title={isInvoiceIssued(inv) ? ISSUED_DELETE_HINT : undefined}
                      checked={selected.includes(inv._id)} onChange={() => toggleOne(inv._id)} />
                  </td>
                  <td>{(shownPage - 1) * LIMIT + idx + 1}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12, whiteSpace: 'nowrap' }}>
                    {inv.invoice_no ? <strong>{inv.invoice_no}</strong> : <span style={{ color: '#6b7280' }}>{invoiceNoText(inv)}</span>}
                    {isLegacyInvoiceNo(inv.invoice_no) && <span className={s.tagLegacy} title={LEGACY_NO_HINT}>Legacy</span>}
                    <div style={{ color: '#6b7280' }}>{inv.order_no || inv.order_id?.order_no || '—'}</div>
                    {inv.reference_no && <div style={{ color: '#0b7b7b' }} title="Common reference of this invoice and its order">{inv.reference_no}</div>}
                  </td>
                  <td>{inv.org_id?.org_name || '—'}</td>
                  <td>{purchasedLabel(inv)}</td>
                  <td>{fmtAmount(inv.total_amount, inv.currency)}</td>
                  <td>
                    <span style={{ textTransform: 'capitalize' }}>{inv.payment_status || '—'}</span>
                    {isCreditNoted(inv) && (
                      <div className={s.tagCancelled} title={inv.credit_note_reason || undefined}>Cancelled · {inv.credit_note_no}</div>
                    )}
                  </td>
                  <td>{paymentMethodLabel(inv.payment_method)}</td>
                  <td>{fmtDate(inv.payment_date)}</td>
                  <td>
                    <div className={s.actions}>
                      <button data-action="view" className={s.btnView} title="View" aria-label="View invoice" onClick={() => router.push(`/superadmin/payments/invoices/view/${inv._id}`)}>
                        <EyeIcon />
                      </button>
                      {/* Only an invoice that was never issued (unpaid, no number) can be deleted. */}
                      {!isInvoiceIssued(inv) && (
                        <button data-action="delete" className={s.btnDelete} title="Delete" aria-label="Delete invoice" onClick={() => setConfirm({ show: true, id: inv._id })}>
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
              <ResultCount from={from} to={to} total={total} singular="invoice" plural="invoices" />
            </span>
          </div>
          <div className={s.paginationBtns}>
            <button className={s.pageBtn} disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</button>
            {pageItems(page, totalPages).map(p => typeof p !== 'number' ? <PageGap key={p} /> : (
              <button key={p} className={`${s.pageBtn} ${p === page ? s.pageBtnActive : ''}`} onClick={() => goToPage(p)}>{p}</button>
            ))}
            <button className={s.pageBtn} disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>Next</button>
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
