'use client';

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { isCourseOrder, orderCourseItems, orderLearnerCount, orderNumber } from '../../../lib/orderDisplay';
import { orderAddress, sameAsBilling } from '../../../lib/addressDisplay';
import { Icon, OrderHeader, OrderStepper, ReadField, StepCard, fmtAmount, fmtDate, styles as s } from './OrderPage/OrderParts';
import ViewOrderSummary from './OrderPage/ViewOrderSummary';
import ViewOrderCourses from './OrderPage/ViewOrderCourses';

const LIST_PATH = '/superadmin/payments/orders';
const STEP = { org: 'order-step-1', items: 'order-step-2', billing: 'order-step-3', payment: 'order-step-4' };

const BADGE = {
  success: s.badgeGood, paid: s.badgeGood, active: s.badgeGood,
  pending: s.badgeWait,
  failed: s.badgeBad, canceled: s.badgeBad, cancelled: s.badgeBad, refunded: s.badgeBad,
};

function StatusBadge({ status }) {
  const key = String(status || '').toLowerCase();
  return <span className={`${s.badge} ${BADGE[key] || s.badgeNeutral}`}>{status || 'Unknown'}</span>;
}

const capitalize = (v) => (v ? String(v).charAt(0).toUpperCase() + String(v).slice(1) : '');

/** "06 Feb 2027, 10:15 am", or '' when there is no date. */
function fmtDateTime(val) {
  const d = val ? new Date(val) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Billing (or shipping) details, as saved on the order, in the same fields as Add order's step 3. */
function AddressFields({ address = {}, prefix }) {
  const text = (v) => (v == null ? '' : String(v).trim());
  return (
    <div className={s.grid2}>
      <ReadField label={`${prefix} name`} value={address?.name} className={s.span2} />
      <ReadField label="Email address" value={address?.email} />
      <ReadField label="Phone number" value={address?.phone} />
      <ReadField label="GSTIN" value={address?.gst_no} mono />
      <ReadField label="PO / reference no." value={address?.po_number} />
      <ReadField label={`${prefix} address`} value={[text(address.address1), text(address.address2)].filter(Boolean).join('\n')} multiline className={s.span2} />
      <div className={`${s.grid3} ${s.span2}`}>
        <ReadField label="City" value={address?.city} />
        <ReadField label="State" value={address?.state} />
        <ReadField label="PIN code" value={address?.pincode} />
      </div>
      <ReadField label="Country" value={address?.country} className={s.span2} />
    </div>
  );
}

// Super admin → Payments → Orders → View: the order in the same layout as Add order
// ("Create manual order"), read-only, with its summary, invoice and who placed it.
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

  const backToList = () => router.push(LIST_PATH);

  if (loading || !order) {
    return (
      <SuperAdminShell activeSection="orders">
        <div className={s.page}>
          <button type="button" className={s.back} onClick={backToList}>{Icon.back} Back to orders</button>
          <p className={s.loading}>{loading ? 'Loading order…' : 'Order not found.'}</p>
        </div>
      </SuperAdminShell>
    );
  }

  const courseOrder = isCourseOrder(order);
  const billing     = orderAddress(order.billing);
  const shipping    = orderAddress(order.shipping);
  const orgName     = order.organizer_id?.org_name || 'Organization';
  const items       = orderCourseItems(order);
  const steps = [
    { id: STEP.org, label: 'Organization', done: true },
    { id: STEP.items, label: courseOrder ? 'Courses & learners' : 'Credit package', done: true },
    { id: STEP.billing, label: 'Billing details', done: true },
    { id: STEP.payment, label: 'Payment', done: true },
  ];

  return (
    <SuperAdminShell activeSection="orders">
      <div className={s.page}>
        <OrderHeader onBack={backToList} title={`Order ${orderNumber(order)}`} badge={<StatusBadge status={order.status} />}
          subtitle={`${courseOrder ? 'Course purchase' : 'Credit package purchase'} for ${orgName}.`}
          date={fmtDate(order.purchase_date || order.createdAt)} />
        <OrderStepper steps={steps} />

        <div className={s.layout}>
          <div className={s.main}>
            <StepCard id={STEP.org} n={1} title="Organization" subtitle="The organization that received the order."
              aside={courseOrder ? 'Course purchase' : 'Credit package'}>
              <div className={s.field}>
                <span className={s.label}>Organization</span>
                <div className={s.orgRow}>
                  <div className={`${s.orgSelect} ${s.readValue}`}>{orgName}</div>
                  <div className={s.orgFacts}>
                    <span className={`${s.fact} ${order.organizer_id?.org_email ? '' : s.factEmpty}`}>{Icon.mail}<span>{order.organizer_id?.org_email || 'No email on file'}</span></span>
                    <span className={`${s.fact} ${order.organizer_id?.org_phone ? '' : s.factEmpty}`}>{Icon.phone}<span>{order.organizer_id?.org_phone || 'No phone on file'}</span></span>
                  </div>
                </div>
              </div>
            </StepCard>

            {courseOrder ? (
              <StepCard id={STEP.items} n={2} title="Courses & learners" subtitle="Courses bought and the learner seats for each." flush>
                <ViewOrderCourses order={order} items={items} seats={orderLearnerCount(order)} />
              </StepCard>
            ) : (
              <StepCard id={STEP.items} n={2} title="Credit package" subtitle="The credit package bought.">
                <div className={s.grid2}>
                  <ReadField label="Package" value={order.credit_id?.title} />
                  <ReadField label="Amount" value={fmtAmount(order.credit_amount)} amount />
                </div>
              </StepCard>
            )}

            <StepCard id={STEP.billing} n={3} title="Billing details" subtitle="Information printed on the invoice.">
              {billing ? <AddressFields address={order.billing} prefix="Billing" />
                : <p className={s.note}>{Icon.info} No billing details were recorded for this order.</p>}
              {billing && (sameAsBilling(billing, shipping)
                ? <p className={s.note} style={{ marginTop: 14 }}>{Icon.info} Shipping details: same as the billing details.</p>
                : (
                  <div className={s.stackSm} style={{ marginTop: 18 }}>
                    <h3 className={s.subhead}>Shipping details</h3>
                    <AddressFields address={order.shipping || {}} prefix="Shipping" />
                  </div>
                ))}
            </StepCard>

            <StepCard id={STEP.payment} n={4} title="Payment details" subtitle="The payment recorded for this order.">
              <div className={s.grid2}>
                <ReadField label="Payment mode" value={capitalize(order.payment_mode)} />
                <ReadField label="Amount recorded" value={fmtAmount(order.credit_amount)} amount />
                <ReadField label="Payment reference / details" value={order.payment_details} multiline className={s.span2} />
                {order.benefits_note && <ReadField label="Other benefits" value={order.benefits_note} multiline className={s.span2} />}
                {order.payment_gateway && <ReadField label="Payment gateway" value={capitalize(order.payment_gateway)} />}
                {order.razorpay_order_id && <ReadField label="Razorpay order ID" value={order.razorpay_order_id} mono />}
                {order.razorpay_payment_id && <ReadField label="Razorpay payment ID" value={order.razorpay_payment_id} mono />}
                <ReadField label="Purchase date" value={fmtDate(order.purchase_date)} />
                <ReadField label="Paid / fulfilled at" value={fmtDateTime(order.fulfilled_at)} />
              </div>
            </StepCard>
          </div>

          <ViewOrderSummary order={order} items={items} courseOrder={courseOrder} onBack={backToList} />
        </div>
      </div>
    </SuperAdminShell>
  );
}
