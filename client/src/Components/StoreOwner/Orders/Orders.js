'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import apiServiceHandler from '../../../service/apiService';
import { kit as k, PageHeader, Card, Pill, Pager, SkeletonRows, KitIcon } from '../PageKit/PageKit';
import KpiRow from '../../SuperAdmin/AdminKit/KpiRow';
import ListFilterBar, { EMPTY_LIST_FILTERS, isDateRangeInvalid, listFilterParams } from '../../SuperAdmin/ListFilterBar';
import { isCourseOrder, orderItemLabel, orderItemDetail, orderNumber } from '../../../lib/orderDisplay';
import { usePaymentMethods } from '../../../lib/paymentMethods';
import { paymentMethodLabel } from './orderViewUtils';
import { tileHint } from '../../SuperAdmin/AdminKit/orderTiles';
import { formatDate } from '../../../lib/dateFormat';

const LIMIT = 10;

const STATUS_CFG = {
  success:  { label: 'Success',  cls: 'badgeSuccess' },
  pending:  { label: 'Pending',  cls: 'badgePending' },
  failed:   { label: 'Failed',   cls: 'badgeFailed' },
  canceled: { label: 'Canceled', cls: 'badgeCanceled' },
  refunded: { label: 'Refunded', cls: 'badgeRefunded' },
};
const STATUS_TONE = {"success":"good","pending":"warn","failed":"bad","canceled":"neutral","refunded":"info"};
const STATUSES = Object.entries(STATUS_CFG).map(([value, { label }]) => ({ value, label }));

// Summary tiles (as on the super admin Orders page): Total clears the status filter, the others set it.
const SUMMARY_TILES = [
  { key: 'total',    label: 'Total orders', status: '',         tone: '',     icon: KitIcon.cart },
  { key: 'success',  label: 'Paid',         status: 'success',  tone: 'good', icon: KitIcon.check },
  { key: 'pending',  label: 'Pending',      status: 'pending',  tone: 'warn', icon: KitIcon.clock },
  { key: 'failed',   label: 'Failed',       status: 'failed',   tone: 'bad',  icon: KitIcon.x },
  { key: 'canceled', label: 'Canceled',     status: 'canceled', tone: '',
    icon: <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M13.477 14.89A6 6 0 015.11 6.524l8.367 8.368zm1.414-1.414L6.524 5.11a6 6 0 018.367 8.367zM18 10a8 8 0 11-16 0 8 8 0 0116 0z" clipRule="evenodd" /></svg> },
];

// The server keeps a store owner to their own organization, so no organization is sent.
const FILTER_NAMES = { orgParam: 'organizer_id', statusParam: 'status' };
const listParams = (filters, page) => `${listFilterParams(filters, FILTER_NAMES)}&page=${page}&limit=${LIMIT}`;
const summaryParams = (filters) => listFilterParams({ ...filters, status: '' }, FILTER_NAMES); // tiles show every status

function fmtDate(val) { return formatDate(val, '—'); }

function fmtAmount(val) {
  const n = val != null ? parseFloat(val) : null;
  // Always two decimals (₹32,531.20), as on the super admin Orders page.
  return n != null && !isNaN(n) ? `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—';
}

/** GET a query and remember which query the answer is for, so "loading" is derived (no reset in an effect). */
function useQuery(url, skip) {
  const [result, setResult] = useState({ url: null, res: null, failed: false });
  useEffect(() => {
    if (skip) return undefined;
    let cancelled = false;
    // Timestamp defeats apiServiceHandler's GET cache so a just-paid order shows.
    apiServiceHandler('GET', `${url}&t=${Date.now()}`)
      .then(res => { if (!cancelled) setResult({ url, res, failed: false }); })
      .catch(() => { if (!cancelled) setResult({ url, res: null, failed: true }); });
    return () => { cancelled = true; };
  }, [url, skip]);
  const current = result.url === url;
  return { loading: !skip && !current, res: current ? result.res : null, failed: current && result.failed };
}

export default function OrdersPage() {
  const { methods } = usePaymentMethods();
  const router = useRouter();
  const [filters, setFilters] = useState(EMPTY_LIST_FILTERS);
  const [page, setPage]       = useState(1);
  const dateRangeInvalid = isDateRangeInvalid(filters);

  const list = useQuery(`order/list-pagination?${listParams(filters, page)}`, dateRangeInvalid);
  const summary = useQuery(`order/status-summary?${summaryParams(filters)}`, dateRangeInvalid);

  const loading = list.loading;
  const orders = Array.isArray(list.res?.data) ? list.res.data : [];
  const total = Number(list.res?.total) || 0;
  const hasFilters = Object.values(filters).some(Boolean);

  function setFilter(key, value) {
    setFilters(prev => ({ ...prev, [key]: value }));
    setPage(1);
  }
  function clearFilters() {
    setFilters(EMPTY_LIST_FILTERS);
    setPage(1);
  }

  return (
    <div className={k.page}>
      <PageHeader title="Orders" sub="Every purchase your organization has made, newest first." />

      <KpiRow
        dense
        label="Orders by status"
        items={SUMMARY_TILES.map(t => {
          const tile = summary.res?.data?.[t.key];
          const shown = !summary.loading && tile;
          const active = filters.status === t.status;
          return {
            key: t.key,
            label: t.label,
            value: shown ? tile.count.toLocaleString('en-IN') : '—',
            hint: shown ? tileHint(t.key, summary.res?.data, fmtAmount) : '',
            tone: t.tone,
            icon: t.icon,
            active,
            // Clicking the selected status tile again shows every status.
            onClick: () => setFilter('status', active ? '' : t.status),
          };
        })}
      />

      <Card title="All orders" meta={!loading && <Pill tone="neutral">{total} order{total !== 1 ? 's' : ''}</Pill>} flush>
        <ListFilterBar
          label="Filter orders"
          statuses={STATUSES}
          filters={filters}
          onFilter={setFilter}
          onClear={clearFilters}
          canClear={hasFilters}
        />
        <div className={k.tableWrap}>
          <table className={k.table}>
            <thead>
              <tr>
                <th>#</th>
                <th>Order / Invoice no</th>
                <th>Date</th>
                <th>Purchased</th>
                <th>Details</th>
                <th className={k.num}>Amount</th>
                <th>Payment</th>
                <th>Invoice Generated</th>
                <th>Status</th>
                <th className={k.num}><span className={k.srOnly}>Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {loading ? <SkeletonRows cols={10} /> : orders.length === 0 ? (
                <tr><td colSpan={10} className={k.empty}>
                  {list.failed ? 'Could not load orders. Please try again.' : dateRangeInvalid ? 'Fix the dates to see orders.' : hasFilters ? 'No orders match these filters.' : 'No orders yet.'}
                </td></tr>
              ) : orders.map((o, i) => {
                const statusKey = (o.status || 'pending').toLowerCase();
                const sc = STATUS_CFG[statusKey] ?? { label: o.status || '—' };
                const credit = o.credit_id ?? {};
                const creditRange = credit.limit_from != null && credit.limit_to != null
                  ? `${credit.limit_from}–${credit.limit_to}`
                  : credit.limit_to != null ? String(credit.limit_to)
                  : credit.limit_from != null ? `${credit.limit_from}+` : '—';
                return (
                  <tr key={o._id ?? i}>
                    <td className={k.idx}>{(page - 1) * LIMIT + i + 1}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span className={`${k.mono} ${k.strong}`}>{orderNumber(o)}</span>
                      {/* An invoice number only once the order's invoice is issued (paid). */}
                      {o.invoice_generated && o.invoice_no && <div className={`${k.mono} ${k.muted}`}>{o.invoice_no}</div>}
                      {o.invoice_credit_note && <div className={k.muted}>Cancelled · {o.invoice_credit_note}</div>}
                    </td>
                    <td className={k.nowrap}>{fmtDate(o.purchase_date || o.createdAt)}</td>
                    <td className={k.strong}>{orderItemLabel(o)}</td>
                    <td className={`${k.muted} ${k.nowrap}`}>{isCourseOrder(o) ? orderItemDetail(o) : `${creditRange} credits`}</td>
                    <td className={`${k.num} ${k.strong}`}>{fmtAmount(o.credit_amount)}</td>
                    <td>{paymentMethodLabel(o, methods)}</td>
                    {/* Yes once the order's invoice is issued (invoice_generated, from the server) */}
                    <td><Pill tone={o.invoice_generated ? 'good' : 'neutral'}>{o.invoice_generated ? 'Yes' : 'No'}</Pill></td>
                    <td><Pill tone={STATUS_TONE[statusKey] || 'neutral'}>{sc.label}</Pill></td>
                    <td>
                      <div className={k.actions}>
                        <button data-action="view" className={k.iconBtn} title="View order" aria-label="View order"
                          onClick={() => router.push(`/storeowner/orders/${o._id}`)}>
                          {KitIcon.eye}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!loading && <Pager page={page} pageSize={LIMIT} total={total} onPage={setPage} />}
      </Card>
    </div>
  );
}
