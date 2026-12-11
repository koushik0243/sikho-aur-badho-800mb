'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { withAdminKit } from '../AdminKit/AdminKit';
import CourseLearnersTable, { learnersCount, settledLearners, LEARNERS_LIMIT_HINT } from '../OrgCourseAssignment/CourseLearnersTable';
import { coursePrice } from '../../StoreOwner/Cart/cartFormat';
import {
  EMPTY_BILLING, INDIAN_STATES, PROMO_CODE_RE, billingErrors, billingFromOrg, previewOrder,
} from '../../../lib/orderBilling';
import PurchasedCoursesBlock, { fmtAmount } from './PurchasedCoursesBlock';
import fPage from './PaymentForm.module.css';

// Page styles + the shared super admin look.
const f = withAdminKit(fPage);

const LIST_PATH = '/superadmin/payments/orders';
const MAX_DETAILS = 2000;
const PAYMENT_MODES = [
  { value: 'online',  label: 'Online' },
  { value: 'offline', label: 'Offline' },
];
const DISCOUNT_TYPES = [
  { value: 'none',    label: 'No discount' },
  { value: 'amount',  label: 'Amount (₹)' },
  { value: 'percent', label: 'Percent (%)' },
];

const BackArrow = () => (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

/** One label / value row of a box, with a control as the value. */
function Row({ label, htmlFor, required = false, error, hint, top = false, children }) {
  return (
    <div className={`${f.sectionRow} ${top ? f.rowTop : ''}`}>
      <label className={f.sectionLabel} htmlFor={htmlFor}>{label}{required && <span className={f.req} aria-hidden="true">*</span>}</label>
      <div className={f.control}>
        {children}
        {error ? <p className={f.err} id={htmlFor ? `${htmlFor}-error` : undefined}>{error}</p> : hint ? <p className={f.hint}>{hint}</p> : null}
      </div>
    </div>
  );
}

/** A read-only row, as on View Order. */
function Show({ label, children }) {
  return (
    <div className={f.sectionRow}>
      <span className={f.sectionLabel}>{label}</span>
      <span className={f.sectionValue}>{children}</span>
    </div>
  );
}

const today = () => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

// Super admin → Payments → Orders → Add Order: a course order for an organization, laid out
// like View Order (Organization & Courses, Payment, Billing Details, Purchased Courses). It is
// placed as the organization's own paid purchase — courses and learners added, invoice
// created — through the same checkout as Organizations → Assign Course
// (POST order/purchase-courses, server orders/order.course_purchase.js).
export default function AddOrder() {
  const router = useRouter();
  const [orgs, setOrgs]             = useState([]);
  const [orgId, setOrgId]           = useState('');
  const [org, setOrg]               = useState(null);   // the chosen organization's record
  const [courses, setCourses]       = useState(null);   // published courses (null while loading)
  const [learnersById, setLearnersById] = useState({}); // ticked course → learners as typed
  const [gstRates, setGstRates]     = useState(null);
  const [billing, setBilling]       = useState(EMPTY_BILLING);
  const [saveToOrg, setSaveToOrg]   = useState(true);
  const [discount, setDiscount]     = useState({ type: 'none', value: '' });
  const [promoCode, setPromoCode]   = useState('');
  const [mode, setMode]             = useState('');
  const [details, setDetails]       = useState('');
  const [benefits, setBenefits]     = useState(''); // anything given besides the discount
  const [errors, setErrors]         = useState({});
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const orgRequest = useRef(0);

  useEffect(() => {
    apiServiceHandler('GET', 'organization/options')
      .then(res => setOrgs(Array.isArray(res?.data) ? res.data : []))
      .catch(() => toast.warning('Failed to load organizations.'));
    apiServiceHandler('GET', 'course/list?status=published')
      .then(res => setCourses(Array.isArray(res?.data) ? res.data : []))
      .catch(() => { setCourses([]); toast.warning('Failed to load courses.'); });
  }, []);

  /** Picks an organization: its details (and billing pre-fill) and the GST that applies. */
  async function pickOrg(id) {
    const request = ++orgRequest.current;
    setOrgId(id);
    setOrg(null);
    setGstRates(null);
    setBilling(EMPTY_BILLING);
    setErrors(prev => ({ ...prev, orgId: undefined }));
    if (!id) return;
    const enc = encodeURIComponent(id);
    const [orgRes, gstRes] = await Promise.all([
      apiServiceHandler('GET', `organization/edit/${enc}`).catch(() => null),
      apiServiceHandler('GET', `setting/gst?orgId=${enc}`).catch(() => null),
    ]);
    if (request !== orgRequest.current) return; // another organization was picked meanwhile
    if (orgRes?.data) { setOrg(orgRes.data); setBilling(billingFromOrg(orgRes.data)); }
    else toast.warning("Could not load the organization's details. Please enter the billing details.");
    const cgst = Number(gstRes?.data?.cgst_percent);
    const sgst = Number(gstRes?.data?.sgst_percent);
    const igst = Number(gstRes?.data?.igst_percent ?? cgst + sgst);
    const applies = gstRes?.data?.applies || {};
    if ([cgst, sgst, igst].every(n => Number.isFinite(n) && n >= 0)) {
      setGstRates({ cgst, sgst, igst, companyState: applies.company_state || '', companyStateCode: applies.company_state_code || '' });
    } else toast.warning('Could not load the GST rates. Please refresh the page.');
  }

  const courseById = useMemo(() => new Map((courses || []).map(c => [String(c._id), c])), [courses]);
  const selectedIds = Object.keys(learnersById);
  const lines = selectedIds.map(cid => {
    const c = courseById.get(cid);
    return { courseId: cid, title: c?.title || 'Course', unitPrice: coursePrice(c), learners: learnersCount(learnersById[cid]) || 1 };
  });
  const preview = previewOrder({ lines, gstRates, billingState: billing.state, discount, promoCode });
  const billErrs = billingErrors(billing);
  const promo = promoCode.trim().toUpperCase();
  const promoError = promo && !PROMO_CODE_RE.test(promo) ? 'Letters, numbers, - and _ only (up to 30).' : '';
  const shown = (key) => (showErrors ? billErrs[key] : undefined);

  function toggleCourse(cid) {
    setLearnersById(prev => {
      const next = { ...prev };
      if (cid in next) delete next[cid]; else next[cid] = '1';
      return next;
    });
    setErrors(prev => ({ ...prev, courses: undefined }));
  }
  const setBill = (key) => (e) => setBilling(prev => ({ ...prev, [key]: e.target.value }));

  function validate() {
    const e = {};
    if (!orgId) e.orgId = 'Please select an organization.';
    if (!selectedIds.length) e.courses = 'Tick at least one course and enter its number of learners.';
    if (Object.keys(billErrs).length) e.billing = true;
    if (preview.discountError) e.discount = preview.discountError;
    if (promoError) e.promo = promoError;
    if (!mode) e.mode = 'Please select a payment mode.';
    if (!details.trim()) e.details = 'Please enter the payment details.';
    return e;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    const errs = validate();
    setErrors(errs);
    setShowErrors(true);
    if (Object.keys(errs).length) {
      const first = errs.orgId ? 'order-org' : errs.billing ? `bill-${Object.keys(billErrs)[0]}` : errs.discount ? 'disc-value'
        : errs.promo ? 'disc-promo' : errs.mode ? 'pay-mode' : errs.details ? 'pay-details' : null;
      if (first) document.getElementById(first)?.focus();
      toast.warning('Please check the highlighted fields.');
      return;
    }
    if (!gstRates) { toast.warning('The GST rates are still loading. Please try again in a moment.'); return; }
    setSubmitting(true);
    try {
      const res = await apiServiceHandler('POST', 'order/purchase-courses', {
        orgId,
        items: lines.map(l => ({ courseId: l.courseId, learners: l.learners })),
        paymentMode: mode,
        paymentDetails: details.trim(),
        billing: { ...billing, gst_no: billing.gst_no.replace(/\s/g, '').toUpperCase() },
        discount: { type: discount.type, value: Number(discount.value) || 0, promoCode: promo },
        saveToOrganization: saveToOrg,
        benefitsNote: benefits.trim(),
      });
      toast.success('Order created and paid: the courses are assigned and the invoice is created.');
      const id = res?.data?._id;
      router.push(id ? `${LIST_PATH}/view/${id}` : LIST_PATH);
    } catch (err) {
      toast.warning(err?.message || 'Failed to create the order.');
      setSubmitting(false);
    }
  }

  const input = (key, props = {}) => (
    <input id={`bill-${key}`} className={f.field} value={billing[key]} onChange={setBill(key)} disabled={submitting || !orgId}
      aria-invalid={Boolean(shown(key)) || undefined} {...props} />
  );

  return (
    <SuperAdminShell activeSection="orders">
      <div className={f.page}>
        <button className={f.backBtn} onClick={() => router.push(LIST_PATH)}>
          <BackArrow /> Back to Orders
        </button>
        <h1 className={f.pageTitle}>Add Order</h1>
        <p className={f.pageSubtitle}>A course purchase for an organization, recorded as paid. Its courses, learners and invoice are created with it.</p>

        <form className={f.card} onSubmit={handleSubmit} noValidate>
          <div className={f.grid}>
            {/* ── Organization & Courses ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>Organization &amp; Courses</div>
              <div className={f.sectionRows}>
                <Row label="Organization" htmlFor="order-org" required error={errors.orgId}>
                  <select id="order-org" className={f.field} value={orgId} disabled={submitting}
                    aria-invalid={Boolean(errors.orgId) || undefined} onChange={e => pickOrg(e.target.value)}>
                    <option value="">— Select organization —</option>
                    {orgs.map(o => <option key={o._id} value={o._id}>{o.org_name}</option>)}
                  </select>
                </Row>
                <Show label="Org Email">{org?.org_email || <span className={f.muted}>—</span>}</Show>
                <Show label="Org Phone">{org?.org_phone || <span className={f.muted}>—</span>}</Show>
                <Show label="Order Type">Course purchase</Show>
                <Show label="Courses / Learners">{preview.items.length} / {preview.learners}</Show>
              </div>
            </div>

            {/* ── Payment ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>Payment</div>
              <div className={f.sectionRows}>
                <Show label="Amount"><span className={f.sectionValueEmph}>{fmtAmount(preview.credit_amount)}</span></Show>
                <Row label="Payment Mode" htmlFor="pay-mode" required error={errors.mode}>
                  <select id="pay-mode" className={f.field} value={mode} disabled={submitting}
                    aria-invalid={Boolean(errors.mode) || undefined}
                    onChange={e => { setMode(e.target.value); setErrors(prev => ({ ...prev, mode: undefined })); }}>
                    <option value="">— Select payment mode —</option>
                    {PAYMENT_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </Row>
                <Row label="Payment Details" htmlFor="pay-details" required top error={errors.details}
                  hint={`${details.length} / ${MAX_DETAILS}`}>
                  <textarea id="pay-details" className={f.field} rows={3} maxLength={MAX_DETAILS} disabled={submitting}
                    placeholder={mode === 'offline' ? 'e.g. Cheque no., bank, date received' : 'e.g. Transaction / UPI reference no., date'}
                    aria-invalid={Boolean(errors.details) || undefined} value={details}
                    onChange={e => { setDetails(e.target.value); setErrors(prev => ({ ...prev, details: undefined })); }} />
                </Row>
                <Row label="Other Benefits" htmlFor="pay-benefits" top hint="Optional: anything given besides the discount, e.g. 2 extra learners free. Shown on the order and invoice.">
                  <textarea id="pay-benefits" className={f.field} rows={2} maxLength={500} disabled={submitting}
                    value={benefits} onChange={e => setBenefits(e.target.value)} />
                </Row>
                <Show label="Purchase Date">{today()} <span className={f.muted}>(when the order is created)</span></Show>
                <Show label="Status">Success <span className={f.muted}>(recorded as paid)</span></Show>
              </div>
            </div>

            {/* ── Courses and their learners ── */}
            <div className={`${f.sectionBlock} ${f.wide}`}>
              <div className={f.sectionTitle}>
                <span>Courses &amp; Number of Learners <span className={f.req} aria-hidden="true">*</span></span>
                <span>{LEARNERS_LIMIT_HINT}</span>
              </div>
              <div className={f.tableWrap}>
                {courses === null ? (
                  <p className={`${f.hint} ${f.sectionRows}`}>Loading courses…</p>
                ) : courses.length === 0 ? (
                  <p className={`${f.hint} ${f.sectionRows}`}>No published courses available.</p>
                ) : (
                  <CourseLearnersTable
                    courses={courses}
                    checked={new Set(selectedIds)}
                    learners={learnersById}
                    onToggle={toggleCourse}
                    onLearnersChange={(cid, text) => setLearnersById(prev => ({ ...prev, [cid]: text }))}
                    onLearnersBlur={cid => setLearnersById(prev => (cid in prev ? { ...prev, [cid]: settledLearners(prev[cid], false) } : prev))}
                  />
                )}
                {errors.courses && <p className={`${f.err} ${f.sectionRows}`}>{errors.courses}</p>}
              </div>
            </div>

            {/* ── Billing Details ── */}
            <div className={f.sectionBlock}>
              <div className={f.sectionTitle}>Billing Details</div>
              <div className={f.sectionRows}>
                <Row label="Name" htmlFor="bill-name" required error={shown('name')}>
                  {input('name', { placeholder: 'As on GST registration', autoComplete: 'organization' })}
                </Row>
                <Row label="Email" htmlFor="bill-email" required error={shown('email')}>
                  {input('email', { type: 'email', autoComplete: 'email', placeholder: 'accounts@company.com' })}
                </Row>
                <Row label="Phone" htmlFor="bill-phone" required error={shown('phone')}>
                  {input('phone', { type: 'tel', autoComplete: 'tel', placeholder: '+91 98765 43210' })}
                </Row>
                <Row label="GST No" htmlFor="bill-gst_no" error={shown('gst_no')} hint="Empty if not GST registered.">
                  {input('gst_no', { className: `${f.field} ${f.upper}`, maxLength: 15, placeholder: 'e.g. 09ABCDE1234F1Z5', spellCheck: false })}
                </Row>
                <Row label="PO / Reference No" htmlFor="bill-po_number">
                  {input('po_number', { maxLength: 50, placeholder: 'Optional' })}
                </Row>
                <Row label="Address" htmlFor="bill-address1" required top error={shown('address1')}>
                  {input('address1', { autoComplete: 'address-line1', placeholder: 'Building, street' })}
                  {input('address2', { id: 'bill-address2', autoComplete: 'address-line2', placeholder: 'Area, landmark (optional)' })}
                </Row>
                <Row label="City / State" htmlFor="bill-city" required error={shown('city') || shown('state')}
                  hint="The state is the place of supply (CGST + SGST or IGST).">
                  <div className={f.inline}>
                    {input('city', { placeholder: 'City', autoComplete: 'address-level2' })}
                    {input('state', { placeholder: 'State', list: 'order-state-list', autoComplete: 'address-level1', 'aria-label': 'State' })}
                  </div>
                  <datalist id="order-state-list">{INDIAN_STATES.map(st => <option key={st} value={st} />)}</datalist>
                </Row>
                <Row label="Country" htmlFor="bill-country" required>
                  {input('country', { autoComplete: 'country-name' })}
                </Row>
                <Row label="Pincode" htmlFor="bill-pincode" required error={shown('pincode')}>
                  {input('pincode', { inputMode: 'numeric', maxLength: 10, autoComplete: 'postal-code', className: `${f.field} ${f.narrow}` })}
                </Row>
                <div className={f.sectionRow}>
                  <label className={f.check}>
                    <input type="checkbox" checked={saveToOrg} disabled={submitting} onChange={e => setSaveToOrg(e.target.checked)} />
                    Also save these details to the organization (its name is not changed)
                  </label>
                </div>
              </div>
            </div>

            {/* ── Purchased Courses (live) ── */}
            <PurchasedCoursesBlock
              order={preview}
              styles={f}
              emptyText="Tick the courses above"
              discountControl={(
                <div className={f.control}>
                  <div className={f.inline}>
                    <select id="disc-type" className={f.field} value={discount.type} disabled={submitting} aria-label="Discount type"
                      onChange={e => { setDiscount(d => ({ ...d, type: e.target.value })); setErrors(prev => ({ ...prev, discount: undefined })); }}>
                      {DISCOUNT_TYPES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                    <input id="disc-value" className={`${f.field} ${f.narrow}`} type="number" min="0" step="0.01" inputMode="decimal"
                      aria-label={discount.type === 'percent' ? 'Discount percent' : 'Discount amount'}
                      disabled={submitting || discount.type === 'none'} placeholder={discount.type === 'percent' ? '%' : '₹'}
                      aria-invalid={Boolean(errors.discount || (showErrors && preview.discountError)) || undefined}
                      value={discount.type === 'none' ? '' : discount.value}
                      onChange={e => { setDiscount(d => ({ ...d, value: e.target.value })); setErrors(prev => ({ ...prev, discount: undefined })); }} />
                  </div>
                  {errors.discount ? <p className={f.err}>{errors.discount}</p>
                    : preview.discount_amount > 0 ? <p className={f.hint}>− {fmtAmount(preview.discount_amount)}, before GST</p> : null}
                </div>
              )}
              promoControl={(
                <div className={f.control}>
                  <input id="disc-promo" className={`${f.field} ${f.upper}`} maxLength={30} placeholder="Optional, e.g. DIWALI25"
                    disabled={submitting} spellCheck={false} autoComplete="off"
                    aria-invalid={Boolean(promoError) || undefined} value={promoCode} onChange={e => setPromoCode(e.target.value)} />
                  {promoError && <p className={f.err}>{promoError}</p>}
                </div>
              )}
            />
          </div>

          <div className={f.footer}>
            <div className={f.total}>
              <span className={f.totalLabel}>Total payable</span>
              <span className={f.totalValue}>{fmtAmount(preview.credit_amount)}</span>
            </div>
            <button type="button" className={f.btnCancel} onClick={() => router.push(LIST_PATH)} disabled={submitting}>Cancel</button>
            <button type="submit" className={f.btnPublish} disabled={submitting}>
              {submitting ? 'Creating…' : 'Create Order'}
            </button>
          </div>
        </form>
      </div>
    </SuperAdminShell>
  );
}
