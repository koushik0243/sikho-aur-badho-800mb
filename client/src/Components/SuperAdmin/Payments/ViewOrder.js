'use client';

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import vpPage from "./ViewOrder.module.css";
import { withAdminKit } from '../AdminKit/AdminKit';
import { isCourseOrder, orderCourseItems, orderLearnerCount, orderNumber } from '../../../lib/orderDisplay';
import { orderDiscount } from '../../../lib/orderDiscount';
import { addressRows, orderAddress, sameAsBilling } from '../../../lib/addressDisplay';
import PurchasedCoursesBlock from './PurchasedCoursesBlock';

// Page styles + the shared super admin look.
const vp = withAdminKit(vpPage);

const BackArrow = (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

function fmtDate(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** "06 Feb 2027, 10:15 am", or '' when there is no date. */
function fmtDateTime(val) {
  const d = val ? new Date(val) : null;
  if (!d || isNaN(d)) return '';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function fmtAmount(val) {
  if (val === null || val === undefined) return '—';
  return `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Status badge class and wording (same labels as the Orders list).
const STATUS_BADGE = {
  active:   { cls: 'badgeActive',   label: 'Active' },
  success:  { cls: 'badgeSuccess',  label: 'Success' },
  paid:     { cls: 'badgePaid',     label: 'Paid' },
  pending:  { cls: 'badgePending',  label: 'Pending' },
  failed:   { cls: 'badgeFailed',   label: 'Failed' },
  canceled: { cls: 'badgeCanceled', label: 'Canceled' },
  refunded: { cls: 'badgeRefunded', label: 'Refunded' },
};

function StatusBadge({ status }) {
  const st = STATUS_BADGE[String(status || '').toLowerCase()];
  if (st) return <span className={vp[st.cls]}>{st.label}</span>;
  return <span className={vp.badgeNeutral} style={{ textTransform: 'capitalize' }}>{status || '—'}</span>;
}

/** One label / value row; left out when the value is empty. */
function Row({ label, children, variant = 'sectionValue', style }) {
  if (children === null || children === undefined || children === '' || children === false) return null;
  return (
    <div className={vp.sectionRow}>
      <span className={vp.sectionLabel}>{label}</span>
      <span className={vp[variant]} style={style}>{children}</span>
    </div>
  );
}

/** "Asha Rao (Super admin)" — who the order was recorded as placed by. */
function creatorText(order) {
  const c = order?.created_by;
  if (!c?.name) return '';
  return c.role ? `${c.name} (${c.role})` : c.name;
}

/** "10% of the course amount (− ₹500.00)" / "₹500.00 off", or '' without a discount. */
function discountText(order) {
  const amount = orderDiscount(order);
  if (!(amount > 0)) return '';
  if (order.discount_type === 'percent' && order.discount_value > 0) {
    return `${order.discount_value}% of the course amount (− ${fmtAmount(amount)})`;
  }
  if (order.coupon_type === 'percentage' && order.coupon_value > 0) {
    return `${order.coupon_value}% coupon (− ${fmtAmount(amount)})`;
  }
  return `${fmtAmount(amount)} off`;
}

/** Labelled billing / shipping rows; shipping falls back to "Same as billing details". */
function AddressBlock({ title, address, sameAs }) {
  const rows = addressRows(address);
  return (
    <div className={vp.sectionBlock}>
      <div className={vp.sectionTitle}>{title}</div>
      <div className={vp.sectionRows}>
        {sameAs ? (
          <Row label="Address">Same as billing details</Row>
        ) : rows.length === 0 ? (
          <Row label="Details">—</Row>
        ) : rows.map(([label, value]) => <Row key={label} label={label}>{value}</Row>)}
      </div>
    </div>
  );
}

export default function ViewOrder() {
  const router = useRouter();
  const { id } = useParams();
  const [order, setOrder]     = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    apiServiceHandler('GET', `order/edit/${id}`)
      .then(res => setOrder(res?.data ?? null))
      .catch(() => setOrder(null))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <SuperAdminShell activeSection="orders"><p className={vp.loadingText}>Loading…</p></SuperAdminShell>;
  if (!order)  return (
    <SuperAdminShell activeSection="orders">
      <button className={vp.backBtn} onClick={() => router.push('/superadmin/payments/orders')}>
        {BackArrow} Back to Orders
      </button>
      <p className={vp.loadingText}>Order not found.</p>
    </SuperAdminShell>
  );

  const shortId     = orderNumber(order);
  const courseOrder = isCourseOrder(order);
  const billing     = orderAddress(order.billing);
  const shipping    = orderAddress(order.shipping);
  const via         = order.created_by?.via_name;

  return (
    <SuperAdminShell activeSection="orders">
      <button className={vp.backBtn} onClick={() => router.push('/superadmin/payments/orders')}>
        {BackArrow} Back to Orders
      </button>
      <nav className={vp.breadcrumb}>
        <button className={vp.breadcrumbLink} onClick={() => router.push('/superadmin/payments/orders')}>Orders</button>
        <span className={vp.breadcrumbSep}>›</span>
        <span className={vp.breadcrumbCurr}>{shortId}</span>
      </nav>

      <div className={vp.detailCardWide}>
        <div className={vp.detailHead}>
          <div className={vp.detailHeadLeft}>
            <div className={vp.detailAvatarAmber}>#</div>
            <div>
              <h1 className={vp.detailTitle}>{shortId}</h1>
              <div className={vp.detailBadges}>
                <StatusBadge status={order.status} />
              </div>
            </div>
          </div>
        </div>

        <div className={vp.detailSections}>
          <div className={vp.sectionBlock}>
            <div className={vp.sectionTitle}>{courseOrder ? 'Organization & Courses' : 'Organization & Credit'}</div>
            <div className={vp.sectionRows}>
              <Row label="Organization">{order.organizer_id?.org_name || '—'}</Row>
              <Row label="Org Email">{order.organizer_id?.org_email || '—'}</Row>
              <Row label="Org Phone">{order.organizer_id?.org_phone || '—'}</Row>
              {courseOrder ? (
                <>
                  <Row label="Order Type">Course purchase</Row>
                  <Row label="Courses / Learners">{orderCourseItems(order).length} / {orderLearnerCount(order)}</Row>
                </>
              ) : (
                <Row label="Credit Package">{order.credit_id?.title || '—'}</Row>
              )}
            </div>
          </div>

          {/* The order's number, its invoice's (matching) number and who placed it. */}
          <div className={vp.sectionBlock}>
            <div className={vp.sectionTitle}>Order &amp; Invoice</div>
            <div className={vp.sectionRows}>
              <Row label="Order No" variant="sectionValueMono">{orderNumber(order)}</Row>
              <Row label="Invoice No" variant="sectionValueMono">
                {order.invoice_id
                  ? <Link href={`/superadmin/payments/invoices/view/${order.invoice_id}`} className={vp.breadcrumbLink}>{order.invoice_no || 'View invoice'}</Link>
                  : order.invoice_no ? `${order.invoice_no} (not issued yet)` : '—'}
              </Row>
              <Row label="Invoice Date">{fmtDate(order.invoice_date)}</Row>
              <Row label="Financial Year">{order.financial_year}</Row>
              <Row label="Created By">{creatorText(order) || '—'}</Row>
              <Row label="Creator Email">{order.created_by?.email}</Row>
              {/* A super admin working inside the store owner's account. */}
              {via && <Row label="On Behalf Of">{`${order.created_by?.name || 'Store owner'}, placed by super admin ${via}`}</Row>}
            </div>
          </div>

          <div className={vp.sectionBlock}>
            <div className={vp.sectionTitle}>Payment</div>
            <div className={vp.sectionRows}>
              <Row label="Status"><StatusBadge status={order.status} /></Row>
              <Row label="Amount" variant="sectionValueEmph">{fmtAmount(order.credit_amount)}</Row>
              <Row label="Discount">{discountText(order)}</Row>
              <Row label="Payment Mode" style={{ textTransform: 'capitalize' }}>{order.payment_mode}</Row>
              <Row label="Payment Gateway" style={{ textTransform: 'capitalize' }}>{order.payment_gateway || (order.payment_mode ? '' : '—')}</Row>
              <Row label="Payment Details" style={{ whiteSpace: 'pre-wrap' }}>{order.payment_mode ? (order.payment_details || '—') : order.payment_details}</Row>
              <Row label="Razorpay Order ID" variant="sectionValueMono">{order.razorpay_order_id}</Row>
              <Row label="Razorpay Payment ID" variant="sectionValueMono">{order.razorpay_payment_id}</Row>
              <Row label="Purchase Date">{fmtDate(order.purchase_date)}</Row>
              <Row label="Paid / Fulfilled At">{fmtDateTime(order.fulfilled_at)}</Row>
              <Row label="Created">{fmtDate(order.createdAt)}</Row>
              <Row label="Updated">{fmtDate(order.updatedAt)}</Row>
            </div>
          </div>

          {billing && <AddressBlock title="Billing Details" address={billing} />}
          {(billing || shipping) && (
            <AddressBlock title="Shipping Details" address={shipping} sameAs={Boolean(billing) && sameAsBilling(billing, shipping)} />
          )}

          {courseOrder && <PurchasedCoursesBlock order={order} styles={vp} showExpiry />}
        </div>
      </div>
    </SuperAdminShell>
  );
}
