'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import AppDatePicker from '../AppDatePicker';
import { usePaymentMethods } from '../../../lib/paymentMethods';
import { withAdminKit } from '../AdminKit/AdminKit';
import { gstSplitOn } from '../../../lib/gstLines';
import { isCourseOrder, orderItemLabel, orderNumber } from '../../../lib/orderDisplay';
import { orderDiscount, orderCourseAmount } from '../../../lib/orderDiscount';
import { INDIAN_STATES, orgContactEmail, orgContactPhone } from '../../../lib/orderBilling';
import PurchasedCoursesBlock, { fmtAmount } from './PurchasedCoursesBlock';
import fPage from './PaymentForm.module.css';

// Page styles + the shared super admin look.
const f = withAdminKit(fPage);

const LIST_PATH = '/superadmin/payments/invoices';

const BackArrow = () => (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

const AMOUNT_KEYS = ['sub_total', 'discount', 'cgst_percent', 'sgst_percent', 'igst_percent', 'gst_type'];
const num = (v) => parseFloat(v) || 0;
const GST_TYPES = [
  { value: 'intra', label: 'CGST + SGST (same state)' },
  { value: 'inter', label: 'IGST (other state)' },
];
const PAYMENT_STATUSES = [
  { value: 'pending',  label: 'Pending' },
  { value: 'paid',     label: 'Paid' },
  { value: 'failed',   label: 'Failed' },
  { value: 'refunded', label: 'Refunded' },
];
const ADDRESS_KEYS = ['name', 'email', 'phone', 'gst_no', 'addr', 'city', 'state', 'country', 'pincode'];

/**
 * GST, tax and total for the amounts entered (same rounding as checkout): CGST + SGST, or
 * IGST when gst_type is 'inter'.
 */
function withTotals(form) {
  const taxable = num(form.sub_total) - num(form.discount);
  const base = Math.max(0, taxable);
  if (form.gst_type === 'inter') {
    const igst = Math.round(base * (num(form.igst_percent) / 100) * 100) / 100;
    return { ...form, cgst_amount: '0.00', sgst_amount: '0.00', igst_amount: igst.toFixed(2), tax: igst.toFixed(2), total_amount: (taxable + igst).toFixed(2) };
  }
  const { cgstAmount, sgstAmount, gstAmount } = gstSplitOn(base, form.cgst_percent, form.sgst_percent);
  return {
    ...form,
    cgst_amount: cgstAmount.toFixed(2),
    sgst_amount: sgstAmount.toFixed(2),
    igst_amount: '0.00',
    tax: gstAmount.toFixed(2),
    total_amount: (taxable + gstAmount).toFixed(2),
  };
}

const EMPTY = {
  org_id: '', order_id: '',
  currency: 'INR', sub_total: '', discount: '0', promo_code: '', total_amount: '',
  // GST on (sub total − discount): CGST + SGST, or IGST for another state; the amounts and
  // tax are worked out.
  gst_type: 'intra',
  cgst_percent: '', sgst_percent: '', igst_percent: '', cgst_amount: '0.00', sgst_amount: '0.00', igst_amount: '0.00', tax: '0.00',
  payment_status: 'pending', payment_method: '', transaction_id: '', payment_details: '',
  payment_date: '',
  bill_name: '', bill_email: '', bill_phone: '', bill_addr: '',
  bill_city: '', bill_state: '', bill_country: '', bill_pincode: '', bill_gst_no: '', po_number: '',
  ship_name: '', ship_email: '', ship_phone: '', ship_addr: '',
  ship_city: '', ship_state: '', ship_country: '', ship_pincode: '', ship_gst_no: '',
  status: 'active',
};

const pct = (rate) => (rate == null ? '' : String(Math.round(rate * 10000) / 100)); // 0.09 → "9"
const shortDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
/** The organization id of an order (organizer_id comes populated from order/list). */
const orderOrgId = (o) => String(o?.organizer_id?._id ?? o?.organizer_id ?? '');
const ORDER_STATUS_LABELS = { pending: 'Pending', failed: 'Failed', canceled: 'Canceled', refunded: 'Refunded' };

/** An order's address (billing / shipping) as the form's bill_ / ship_ fields. */
function addressFields(prefix, a) {
  return {
    [`${prefix}_name`]: a.name || '', [`${prefix}_email`]: a.email || '', [`${prefix}_phone`]: a.phone || '',
    [`${prefix}_gst_no`]: a.gst_no || '',
    [`${prefix}_addr`]: [a.address1, a.address2].filter(Boolean).join(', '),
    [`${prefix}_city`]: a.city || '', [`${prefix}_state`]: a.state || '',
    [`${prefix}_country`]: a.country || '', [`${prefix}_pincode`]: a.pincode || '',
  };
}

/** One label / control row of a box (same layout as View Invoice). */
function Row({ label, htmlFor, required = false, error, hint, top = false, children }) {
  return (
    <div className={`${f.sectionRow} ${top ? f.rowTop : ''}`}>
      <label className={f.sectionLabel} htmlFor={htmlFor}>{label}{required && <span className={f.req} aria-hidden="true">*</span>}</label>
      <div className={f.control}>
        {children}
        {error ? <p className={f.err}>{error}</p> : hint ? <p className={f.hint}>{hint}</p> : null}
      </div>
    </div>
  );
}

function Show({ label, children }) {
  return (
    <div className={f.sectionRow}>
      <span className={f.sectionLabel}>{label}</span>
      <span className={f.sectionValue}>{children}</span>
    </div>
  );
}

// Super admin → Payments → Invoices → Add Invoice, laid out like View Invoice: Organization &
// Order, Amounts, Payment Info, Billing Details, Shipping Details and (course orders) the
// Purchased Courses. Picking an order fills the amounts, GST, discount, payment and billing
// from it; everything can still be changed.
export default function AddInvoice() {
  const router = useRouter();
  const [form, setForm]             = useState(EMPTY);
  // Options from SuperAdmin → Payments → Manage Payment Method.
  const { options: paymentMethodOptions, loading: paymentMethodsLoading } = usePaymentMethods(form.payment_method);
  const [orgs, setOrgs]             = useState([]);
  const [org, setOrg]               = useState(null);   // the chosen organization's record
  // Every order, as listed in Payments → Orders; narrowed to the chosen organization's.
  const [allOrders, setAllOrders]   = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  // "Same as billing address": the shipping fields show (and save) the billing fields.
  const [sameShip, setSameShip]     = useState(false);
  const [errors, setErrors]         = useState({});
  const [submitting, setSubmitting] = useState(false);
  // Increments on every organization pick, so a slow response for an earlier pick is ignored.
  const orgRequest = useRef(0);

  // The orders of Payments → Orders (all organizations, newest first).
  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'order/list')
      .then(res => { if (!cancelled) setAllOrders(Array.isArray(res?.data) ? res.data : []); })
      .catch(() => { if (!cancelled) toast.warning('Failed to load the orders.'); })
      .finally(() => { if (!cancelled) setOrdersLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Only id + name for the dropdown; the chosen organization's details are fetched on pick.
  useEffect(() => {
    apiServiceHandler('GET', 'organization/options')
      .then(res => setOrgs(Array.isArray(res?.data) ? res.data : []))
      .catch(() => {
        setOrgs([]);
        toast.warning('Failed to load organizations.');
      });
  }, []);

  // The GST rates start at the platform rates (super admin → Setting); they can be changed here.
  useEffect(() => {
    apiServiceHandler('GET', 'setting/gst')
      .then(res => {
        const cgst = Number(res?.data?.cgst_percent);
        const sgst = Number(res?.data?.sgst_percent);
        const igst = Number(res?.data?.igst_percent ?? cgst + sgst);
        if (![cgst, sgst, igst].every(Number.isFinite)) return;
        setForm(prev => (prev.cgst_percent === '' && prev.sgst_percent === '' && prev.igst_percent === ''
          ? withTotals({ ...prev, cgst_percent: String(cgst), sgst_percent: String(sgst), igst_percent: String(igst) })
          : prev));
      })
      .catch(() => toast.warning('Could not load the GST rates. Please enter them.'));
  }, []);

  function setField(key, val) {
    setForm(prev => {
      const next = { ...prev, [key]: val };
      // Auto-calc CGST, SGST and the total
      return AMOUNT_KEYS.includes(key) ? withTotals(next) : next;
    });
    setErrors(prev => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }
  const bind = (key) => {
    // While "Same as billing address" is ticked, a shipping field shows its billing field.
    const shown = sameShip && key.startsWith('ship_') ? `bill_${key.slice(5)}` : key;
    return { id: `inv-${key}`, value: form[shown], onChange: e => setField(key, e.target.value) };
  };

  /**
   * Picks an organization: pre-fills billing from its details (and the GST type from its
   * state). `keepOrderId` keeps that order picked (an order picked first sets its organization).
   * @returns {Promise<boolean>} false when another organization was picked meanwhile
   */
  async function handleOrgChange(orgId, keepOrderId = '') {
    const request = ++orgRequest.current;
    setForm(prev => ({ ...prev, org_id: orgId, order_id: keepOrderId }));
    setErrors(prev => ({ ...prev, org_id: undefined }));
    setOrg(null);
    if (!orgId) return true;

    const id = encodeURIComponent(orgId);
    const [orgRes, gstRes] = await Promise.all([
      apiServiceHandler('GET', `organization/edit/${id}`).catch(() => null),
      apiServiceHandler('GET', `setting/gst?orgId=${id}`).catch(() => null),
    ]);
    if (request !== orgRequest.current) return false;   // another organization was picked meanwhile

    // CGST + SGST or IGST, from the organization's state (it can still be changed by hand).
    const gstType = gstRes?.data?.applies?.type;
    if (gstType === 'intra' || gstType === 'inter') setForm(prev => withTotals({ ...prev, gst_type: gstType }));

    const orgRecord = orgRes?.data;
    if (!orgRecord) { toast.warning("Failed to load the organization's billing details."); return true; }
    setOrg(orgRecord);
    // The organization's saved details (contact, address, GSTIN); each can still be edited.
    setForm(prev => ({
      ...prev,
      bill_name:    orgRecord.org_name  || '',
      bill_email:   orgContactEmail(orgRecord),
      bill_phone:   orgContactPhone(orgRecord),
      bill_gst_no:  orgRecord.org_gst_no || '',
      bill_addr:    [orgRecord.org_address1, orgRecord.org_address2].filter(Boolean).join(', '),
      bill_city:    orgRecord.org_city || '',
      bill_state:   orgRecord.org_state || '',
      bill_country: orgRecord.org_country || '',
      bill_pincode: orgRecord.org_zipcode || '',
    }));
    return true;
  }

  /**
   * Picks an order: its organization is picked too (when it isn't already), then the order's
   * amounts, GST, discount, payment, billing and shipping fill the form.
   */
  async function handleOrderChange(orderId) {
    const order = allOrders.find(o => String(o._id) === orderId);
    setErrors(prev => ({ ...prev, order_id: undefined }));
    const orgId = order ? orderOrgId(order) : '';
    if (orgId && orgId !== form.org_id) {
      const current = await handleOrgChange(orgId, orderId);
      if (!current) return;   // another organization was picked meanwhile
    }
    if (order?.shipping) {
      // The order's own shipping address; "Same as billing" only when it is the billing one.
      const ship = addressFields('ship', order.shipping);
      const bill = order.billing ? addressFields('bill', order.billing) : null;
      setSameShip(Boolean(bill) && ADDRESS_KEYS.every(k => ship[`ship_${k}`] === bill[`bill_${k}`]));
    }
    setForm(prev => {
      let next = { ...prev, order_id: orderId };
      if (!order) return next;
      const course = isCourseOrder(order);
      next.sub_total = String(course ? orderCourseAmount(order) : Number(order.credit_amount) || 0);
      next.discount = String(course ? orderDiscount(order) : 0);
      next.promo_code = order.promo_code || '';
      if (order.igst_amount != null) next = { ...next, gst_type: 'inter', igst_percent: pct(order.igst_rate) };
      else if (order.cgst_amount != null) next = { ...next, gst_type: 'intra', cgst_percent: pct(order.cgst_rate), sgst_percent: pct(order.sgst_rate) };
      if (order.payment_details) next.payment_details = order.payment_details;
      if (order.purchase_date) next.payment_date = String(order.purchase_date).slice(0, 10);
      if (order.status === 'success') next.payment_status = 'paid';
      const b = order.billing;
      if (b) {
        next = {
          ...next,
          bill_name: b.name || next.bill_name, bill_email: b.email || next.bill_email, bill_phone: b.phone || next.bill_phone,
          bill_gst_no: b.gst_no || '', po_number: b.po_number || '',
          bill_addr: [b.address1, b.address2].filter(Boolean).join(', ') || next.bill_addr,
          bill_city: b.city || next.bill_city, bill_state: b.state || next.bill_state,
          bill_country: b.country || next.bill_country, bill_pincode: b.pincode || next.bill_pincode,
        };
      }
      if (order.shipping) next = { ...next, ...addressFields('ship', order.shipping) };
      return withTotals(next);
    });
  }

  /** The shipping fields set to the billing fields. */
  const withShipFromBill = (prev) => ({ ...prev, ...Object.fromEntries(ADDRESS_KEYS.map(k => [`ship_${k}`, prev[`bill_${k}`]])) });

  /**
   * "Same as billing address": ticking copies the billing fields into the shipping fields and
   * keeps them in step (read-only); unticking leaves the copied values to edit.
   */
  function changeSameShip(same) {
    setForm(withShipFromBill);
    setSameShip(same);
    if (same) setErrors(prev => ({ ...prev, ship_email: undefined }));
  }

  function validate() {
    const e = {};
    if (!form.org_id)   e.org_id   = 'Organization is required.';
    if (!form.order_id) e.order_id = 'Order is required.';
    if (!form.sub_total || isNaN(form.sub_total)) e.sub_total = 'Sub total is required.';
    if (num(form.discount) < 0 || num(form.discount) > num(form.sub_total)) e.discount = 'The discount must be between 0 and the sub total.';
    const badRate = (v) => String(v).trim() === '' || isNaN(v) || Number(v) < 0 || Number(v) > 100;
    if (form.gst_type === 'inter') {
      if (badRate(form.igst_percent)) e.igst_percent = 'Enter an IGST rate from 0 to 100.';
    } else {
      if (badRate(form.cgst_percent)) e.cgst_percent = 'Enter a CGST rate from 0 to 100.';
      if (badRate(form.sgst_percent)) e.sgst_percent = 'Enter an SGST rate from 0 to 100.';
    }
    if (form.bill_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.bill_email.trim())) e.bill_email = 'Enter a valid email address.';
    if (!sameShip && form.ship_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.ship_email.trim())) e.ship_email = 'Enter a valid email address.';
    return e;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length) {
      setErrors(errs);
      document.getElementById(`inv-${Object.keys(errs)[0]}`)?.focus();
      toast.warning('Please check the highlighted fields.');
      return;
    }
    setErrors({});
    setSubmitting(true);
    try {
      const inter = form.gst_type === 'inter';
      // "Same as billing address": the shipping fields are the billing fields as they are now.
      const saved = sameShip ? withShipFromBill(form) : form;
      const { gst_type: _gstType, ...fields } = saved; // gst_type only drives the form
      await apiServiceHandler('POST', 'invoice/create', {
        ...fields,
        sub_total:    Number(form.sub_total),
        discount:     Number(form.discount || 0),
        tax:          Number(form.tax || 0),
        // Only the type that applies is saved; the other stays empty.
        cgst_percent: inter ? null : Number(form.cgst_percent),
        sgst_percent: inter ? null : Number(form.sgst_percent),
        cgst_amount:  inter ? null : Number(form.cgst_amount),
        sgst_amount:  inter ? null : Number(form.sgst_amount),
        igst_percent: inter ? Number(form.igst_percent) : null,
        igst_amount:  inter ? Number(form.igst_amount) : null,
        total_amount: Number(form.total_amount),
        payment_date: form.payment_date || null,
        bill_gst_no:  form.bill_gst_no.trim().toUpperCase() || null,
        ship_gst_no:  saved.ship_gst_no.trim().toUpperCase() || null,
      });
      toast.success('Invoice created successfully.');
      router.push(LIST_PATH);
    } catch (err) {
      toast.warning(err?.message || 'Failed to create invoice.');
    } finally {
      setSubmitting(false);
    }
  }

  const selectedOrder = allOrders.find(o => String(o._id) === form.order_id) || null;
  // The orders to pick from: the chosen organization's, or every order before one is chosen.
  const orderOptions = form.org_id ? allOrders.filter(o => orderOrgId(o) === form.org_id) : allOrders;
  const orderHint = ordersLoading ? null
    : allOrders.length === 0 ? 'There are no orders yet (Payments → Orders).'
    : form.org_id && orderOptions.length === 0 ? 'This organization has no orders yet.'
    : 'From Payments → Orders; picking one also picks its organization. The invoice gets the order’s matching number (ORD-… → INV-…). Orders that already have one can’t be picked.';
  const cur = form.currency || 'INR';
  const money = (v) => (cur === 'INR' ? fmtAmount(v) : `${cur} ${num(v).toFixed(2)}`);

  /** A text input row for one address field (bill_ / ship_). */
  const addrRow = (prefix, key, label, props = {}) => (
    <Row label={label} htmlFor={`inv-${prefix}_${key}`} error={errors[`${prefix}_${key}`]}>
      <input className={`${f.field} ${key === 'gst_no' ? f.upper : ''}`} autoComplete="off" {...bind(`${prefix}_${key}`)} {...props} />
    </Row>
  );

  return (
    <SuperAdminShell activeSection="invoices">
      <div className={f.page}>
        <button className={f.backBtn} onClick={() => router.push(LIST_PATH)}>
          <BackArrow /> Back to Invoices
        </button>
        <h1 className={f.pageTitle}>Add Invoice</h1>
        <p className={f.pageSubtitle}>An invoice for one of an organization’s orders. Picking the order fills in its amounts, payment and billing.</p>

        <form className={f.card} onSubmit={handleSubmit} autoComplete="off" noValidate>
          <div className={f.grid}>
            {/* ── Organization & Order ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>Organization &amp; Order</div>
              <div className={f.sectionRows}>
                <Row label="Organization" htmlFor="inv-org_id" required error={errors.org_id}>
                  <select id="inv-org_id" className={f.field} value={form.org_id} aria-invalid={Boolean(errors.org_id) || undefined}
                    onChange={e => handleOrgChange(e.target.value)}>
                    <option value="">— Select organization —</option>
                    {orgs.map(o => <option key={o._id} value={String(o._id)}>{o.org_name}</option>)}
                  </select>
                </Row>
                {/* The owner account's email and WhatsApp No (Organizations → Add / Edit) */}
                <Show label="Org Email">{orgContactEmail(org) || <span className={f.muted}>—</span>}</Show>
                <Show label="Org Phone">{orgContactPhone(org) || <span className={f.muted}>—</span>}</Show>
                <Row label="Order" htmlFor="inv-order_id" required error={errors.order_id} hint={orderHint}>
                  <select id="inv-order_id" className={f.field} value={form.order_id} disabled={ordersLoading}
                    aria-invalid={Boolean(errors.order_id) || undefined} onChange={e => handleOrderChange(e.target.value)}>
                    <option value="">{ordersLoading ? 'Loading orders…' : '— Select order —'}</option>
                    {orderOptions.map(o => (
                      <option key={o._id} value={String(o._id)} disabled={Boolean(o.invoice_id)}>
                        {orderNumber(o)}{form.org_id ? '' : ` · ${o.organizer_id?.org_name || 'Unknown organization'}`} · {orderItemLabel(o)} · ₹{Number(o.credit_amount || 0).toFixed(2)}{o.purchase_date ? ` · ${shortDate(o.purchase_date)}` : ''}{ORDER_STATUS_LABELS[o.status] ? ` · ${ORDER_STATUS_LABELS[o.status]}` : ''}{o.invoice_id ? ` · has invoice ${o.invoice_no}` : ''}
                      </option>
                    ))}
                  </select>
                </Row>
                <Show label={selectedOrder && !isCourseOrder(selectedOrder) ? 'Credit Package' : 'Purchased'}>
                  {selectedOrder ? orderItemLabel(selectedOrder) : <span className={f.muted}>—</span>}
                </Show>
                <Row label="Currency" htmlFor="inv-currency">
                  <input className={`${f.field} ${f.narrow} ${f.upper}`} maxLength={3} placeholder="INR" {...bind('currency')} />
                </Row>
              </div>
            </div>

            {/* ── Amounts ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>Amounts</div>
              <div className={f.sectionRows}>
                <Row label="Sub Total" htmlFor="inv-sub_total" required error={errors.sub_total}>
                  <input className={f.field} type="number" min="0" step="0.01" placeholder="0.00" aria-invalid={Boolean(errors.sub_total) || undefined} {...bind('sub_total')} />
                </Row>
                <Row label="Discount" htmlFor="inv-discount" error={errors.discount}>
                  <input className={f.field} type="number" min="0" step="0.01" placeholder="0.00" aria-invalid={Boolean(errors.discount) || undefined} {...bind('discount')} />
                </Row>
                <Row label="Promo Code" htmlFor="inv-promo_code">
                  <input className={`${f.field} ${f.upper}`} maxLength={30} placeholder="Optional" {...bind('promo_code')} />
                </Row>
                <Row label="GST Type" htmlFor="inv-gst_type">
                  <select className={f.field} {...bind('gst_type')}>
                    {GST_TYPES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Row>
                {form.gst_type === 'inter' ? (
                  <Row label="IGST" htmlFor="inv-igst_percent" required error={errors.igst_percent}>
                    <div className={f.inline}>
                      <input className={`${f.field} ${f.narrow}`} type="number" min="0" max="100" step="0.01" placeholder="18 %" aria-label="IGST percent" {...bind('igst_percent')} />
                      <span className={f.sectionValue}>{money(form.igst_amount)}</span>
                    </div>
                  </Row>
                ) : (
                  <>
                    <Row label="CGST" htmlFor="inv-cgst_percent" required error={errors.cgst_percent}>
                      <div className={f.inline}>
                        <input className={`${f.field} ${f.narrow}`} type="number" min="0" max="100" step="0.01" placeholder="9 %" aria-label="CGST percent" {...bind('cgst_percent')} />
                        <span className={f.sectionValue}>{money(form.cgst_amount)}</span>
                      </div>
                    </Row>
                    <Row label="SGST" htmlFor="inv-sgst_percent" required error={errors.sgst_percent}>
                      <div className={f.inline}>
                        <input className={`${f.field} ${f.narrow}`} type="number" min="0" max="100" step="0.01" placeholder="9 %" aria-label="SGST percent" {...bind('sgst_percent')} />
                        <span className={f.sectionValue}>{money(form.sgst_amount)}</span>
                      </div>
                    </Row>
                  </>
                )}
                <Show label="Total Amount"><span className={f.sectionValueEmph}>{form.total_amount === '' ? '—' : money(form.total_amount)}</span></Show>
              </div>
            </div>

            {/* ── Payment Info ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>Payment Info</div>
              <div className={f.sectionRows}>
                <Row label="Payment Status" htmlFor="inv-payment_status">
                  <select className={f.field} {...bind('payment_status')}>
                    {PAYMENT_STATUSES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Row>
                <Row label="Payment Method" htmlFor="inv-payment_method">
                  <select className={f.field} {...bind('payment_method')}>
                    <option value="">{paymentMethodsLoading ? 'Loading payment methods…' : 'Select payment method'}</option>
                    {paymentMethodOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Row>
                <Row label="Transaction ID" htmlFor="inv-transaction_id">
                  <input className={f.field} placeholder="TXN-XXXXXXXXXX" {...bind('transaction_id')} />
                </Row>
                <Row label="Payment Details" htmlFor="inv-payment_details" top>
                  <textarea className={f.field} rows={3} maxLength={2000} placeholder="e.g. Cheque no., bank, UPI reference" {...bind('payment_details')} />
                </Row>
                <Row label="Payment Date" htmlFor="inv-payment_date">
                  <AppDatePicker className={f.field} value={form.payment_date} onChange={val => setField('payment_date', val)}
                    placeholder="Select date" maxDate={new Date()} />
                </Row>
              </div>
            </div>

            {/* ── Billing Details ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>Billing Details</div>
              <div className={f.sectionRows}>
                {addrRow('bill', 'name', 'Name', { placeholder: 'Billing name' })}
                {addrRow('bill', 'email', 'Email', { type: 'email', placeholder: 'billing@example.com' })}
                {addrRow('bill', 'phone', 'Phone', { placeholder: '+91 XXXXXXXXXX' })}
                {addrRow('bill', 'gst_no', 'GST No', { maxLength: 15, placeholder: 'e.g. 09ABCDE1234F1Z5' })}
                <Row label="PO / Reference No" htmlFor="inv-po_number">
                  <input className={f.field} maxLength={50} placeholder="Optional" {...bind('po_number')} />
                </Row>
                {addrRow('bill', 'addr', 'Address', { placeholder: 'Street address' })}
                <Row label="City / State" htmlFor="inv-bill_city">
                  <div className={f.inline}>
                    <input className={f.field} placeholder="City" {...bind('bill_city')} />
                    <input className={f.field} placeholder="State" list="inv-state-list" aria-label="Billing state" {...bind('bill_state')} />
                  </div>
                </Row>
                {addrRow('bill', 'country', 'Country', { placeholder: 'Country' })}
                {addrRow('bill', 'pincode', 'Pincode', { placeholder: 'Pincode', className: `${f.field} ${f.narrow}` })}
              </div>
            </div>

            {/* ── Shipping Details ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>
                <span>Shipping Details</span>
                <label className={f.sameCheck}>
                  <input type="checkbox" checked={sameShip} onChange={e => changeSameShip(e.target.checked)} />
                  <span>Same as billing address</span>
                </label>
              </div>
              <div className={f.sectionRows}>
                {addrRow('ship', 'name', 'Name', { placeholder: 'Shipping name', disabled: sameShip })}
                {addrRow('ship', 'email', 'Email', { type: 'email', placeholder: 'shipping@example.com', disabled: sameShip })}
                {addrRow('ship', 'phone', 'Phone', { placeholder: '+91 XXXXXXXXXX', disabled: sameShip })}
                {addrRow('ship', 'gst_no', 'GST No', { maxLength: 15, placeholder: 'GST number', disabled: sameShip })}
                {addrRow('ship', 'addr', 'Address', { placeholder: 'Street address', disabled: sameShip })}
                <Row label="City / State" htmlFor="inv-ship_city">
                  <div className={f.inline}>
                    <input className={f.field} placeholder="City" disabled={sameShip} {...bind('ship_city')} />
                    <input className={f.field} placeholder="State" list="inv-state-list" aria-label="Shipping state" disabled={sameShip} {...bind('ship_state')} />
                  </div>
                </Row>
                {addrRow('ship', 'country', 'Country', { placeholder: 'Country', disabled: sameShip })}
                {addrRow('ship', 'pincode', 'Pincode', { placeholder: 'Pincode', className: `${f.field} ${f.narrow}`, disabled: sameShip })}
              </div>
            </div>

            {/* ── Purchased Courses (the chosen course order, as bought) ── */}
            {selectedOrder && isCourseOrder(selectedOrder) && (
              <PurchasedCoursesBlock order={selectedOrder} styles={f} />
            )}
          </div>
          <datalist id="inv-state-list">{INDIAN_STATES.map(st => <option key={st} value={st} />)}</datalist>

          <div className={f.footer}>
            <div className={f.total}>
              <span className={f.totalLabel}>Total amount</span>
              <span className={f.totalValue}>{form.total_amount === '' ? '—' : money(form.total_amount)}</span>
            </div>
            <button type="button" className={f.btnCancel} onClick={() => router.push(LIST_PATH)}>Cancel</button>
            <button type="submit" className={f.btnPublish} disabled={submitting}>
              {submitting ? 'Creating…' : 'Create Invoice'}
            </button>
          </div>
        </form>
      </div>
    </SuperAdminShell>
  );
}
