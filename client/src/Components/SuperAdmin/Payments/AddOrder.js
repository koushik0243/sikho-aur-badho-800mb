'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { learnersCount, settledLearners } from '../OrgCourseAssignment/CourseLearnersTable';
import { coursePrice } from '../../StoreOwner/Cart/cartFormat';
import {
  EMPTY_BILLING, PROMO_CODE_RE, billingErrors, billingFromOrg, previewOrder, orgContactEmail, orgContactPhone,
} from '../../../lib/orderBilling';
import { paymentDetailsPlaceholder, usePaymentMethods } from '../../../lib/paymentMethods';
import {
  Field, Icon, OrderHeader, OrderStepper, ReadField, StepCard, revealStep, fmtAmount, fmtDate, styles as s,
} from './OrderPage/OrderParts';
import OrderCoursesTable from './OrderPage/OrderCoursesTable';
import OrderBillingFields from './OrderPage/OrderBillingFields';
import AddOrderSummary from './OrderPage/AddOrderSummary';

const LIST_PATH = '/superadmin/payments/orders';
const MAX_DETAILS = 2000;
const MAX_BENEFITS = 500;
const STEP = { org: 'order-step-1', courses: 'order-step-2', billing: 'order-step-3', payment: 'order-step-4' };

/** Rates from setting/gst, or null when they can't be used. */
function gstRatesFrom(data) {
  const cgst = Number(data?.cgst_percent);
  const sgst = Number(data?.sgst_percent);
  const igst = Number(data?.igst_percent ?? cgst + sgst);
  if (![cgst, sgst, igst].every(n => Number.isFinite(n) && n >= 0)) return null;
  const applies = data?.applies || {};
  return { cgst, sgst, igst, companyState: applies.company_state || '', companyStateCode: applies.company_state_code || '' };
}

/** The organization's contact line in step 1 ("No email on file" when missing). */
function Fact({ icon, value, empty }) {
  return (
    <span className={`${s.fact} ${value ? '' : s.factEmpty}`}>{icon}<span title={value || undefined}>{value || empty}</span></span>
  );
}

// Super admin → Payments → Orders → Add order ("Create manual order"): a course purchase
// for an organization, recorded as paid. Placed through the same checkout as Organizations →
// Assign Course (POST order/purchase-courses, server orders/order.course_purchase.js), which
// adds the courses and learner seats and creates the invoice.
export default function AddOrder() {
  const router = useRouter();
  const [orgs, setOrgs]             = useState([]);
  const [orgId, setOrgId]           = useState('');
  const [org, setOrg]               = useState(null);   // the chosen organization's record
  const [courses, setCourses]       = useState(null);   // published courses (null while loading)
  const [seatsById, setSeatsById]   = useState({});     // ticked course → seats as typed
  const [gstRates, setGstRates]     = useState(null);
  const [billing, setBilling]       = useState(EMPTY_BILLING);
  const [saveToOrg, setSaveToOrg]   = useState(true);
  const [discount, setDiscount]     = useState({ type: 'none', value: '' });
  const [promoCode, setPromoCode]   = useState('');
  const [method, setMethod]         = useState('');   // a master-list payment method's slug
  const { options: methodOptions, loading: methodsLoading } = usePaymentMethods();
  const [details, setDetails]       = useState('');
  const [benefits, setBenefits]     = useState(''); // anything given besides the discount
  const [errors, setErrors]         = useState({});
  const [showErrors, setShowErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const orgRequest = useRef(0);
  const [orderDate] = useState(() => fmtDate(new Date()));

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
    clearError('orgId');
    if (!id) return;
    const enc = encodeURIComponent(id);
    const [orgRes, gstRes] = await Promise.all([
      apiServiceHandler('GET', `organization/edit/${enc}`).catch(() => null),
      apiServiceHandler('GET', `setting/gst?orgId=${enc}`).catch(() => null),
    ]);
    if (request !== orgRequest.current) return; // another organization was picked meanwhile
    if (orgRes?.data) { setOrg(orgRes.data); setBilling(billingFromOrg(orgRes.data)); }
    else toast.warning("Could not load the organization's details. Please enter the billing details.");
    const rates = gstRatesFrom(gstRes?.data);
    if (rates) setGstRates(rates);
    else toast.warning('Could not load the GST rates. Please refresh the page.');
  }

  const courseById = useMemo(() => new Map((courses || []).map(c => [String(c._id), c])), [courses]);
  const selectedIds = Object.keys(seatsById);
  const lines = selectedIds.map(cid => {
    const c = courseById.get(cid);
    return { courseId: cid, title: c?.title || 'Course', unitPrice: coursePrice(c), learners: learnersCount(seatsById[cid]) || 1 };
  });
  const preview = previewOrder({ lines, gstRates, billingState: billing.state, discount, promoCode });
  const billErrs = billingErrors(billing);
  const promo = promoCode.trim().toUpperCase();
  const promoError = promo && !PROMO_CODE_RE.test(promo) ? 'Letters, numbers, - and _ only (up to 30).' : '';
  const shownBilling = showErrors ? billErrs : {};
  // Shown as soon as a value is typed, not only after Submit (QA B12).
  const discountError = errors.discount || ((showErrors || String(discount.value ?? '').trim() !== '') ? preview.discountError : '');

  const steps = [
    { id: STEP.org, label: 'Organization', done: Boolean(orgId) },
    { id: STEP.courses, label: 'Courses & learners', done: selectedIds.length > 0 },
    { id: STEP.billing, label: 'Billing details', done: Boolean(orgId) && Object.keys(billErrs).length === 0 },
    { id: STEP.payment, label: 'Payment', done: Boolean(method) && Boolean(details.trim()) },
  ];

  function clearError(key) { setErrors(prev => (prev[key] ? { ...prev, [key]: undefined } : prev)); }

  function toggleCourse(cid) {
    setSeatsById(prev => {
      const next = { ...prev };
      if (cid in next) delete next[cid]; else next[cid] = '1';
      return next;
    });
    clearError('courses');
  }
  function toggleMany(ids, on) {
    setSeatsById(prev => {
      const next = { ...prev };
      ids.forEach(cid => { if (on && !(cid in next)) next[cid] = '1'; if (!on) delete next[cid]; });
      return next;
    });
    clearError('courses');
  }

  function validate() {
    const e = {};
    if (!orgId) e.orgId = 'Please select an organization.';
    if (!selectedIds.length) e.courses = 'Tick at least one course and enter its number of seats.';
    if (Object.keys(billErrs).length) e.billing = true;
    if (preview.discountError) e.discount = preview.discountError;
    if (promoError) e.promo = promoError;
    if (!method) e.mode = 'Please select a payment method.';
    if (!details.trim()) e.details = 'Please enter the payment reference or details.';
    return e;
  }

  /** Moves to the first problem: its field, or its card when it has no single field. */
  function showFirstProblem(errs) {
    const field = errs.orgId ? 'order-org' : errs.courses ? null : errs.billing ? `bill-${Object.keys(billErrs)[0]}`
      : errs.discount ? 'disc-value' : errs.promo ? 'disc-promo' : errs.mode ? 'pay-mode' : errs.details ? 'pay-details' : null;
    const target = field || STEP.courses;
    revealStep(target); // a collapsed card opens first
    setTimeout(() => {
      const el = document.getElementById(target);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (field) el?.focus({ preventScroll: true });
    }, 0);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    const errs = validate();
    setErrors(errs);
    setShowErrors(true);
    if (Object.keys(errs).length) {
      showFirstProblem(errs);
      toast.warning('Please check the highlighted fields.');
      return;
    }
    if (!gstRates) { toast.warning('The GST rates are still loading. Please try again in a moment.'); return; }
    setSubmitting(true);
    try {
      const res = await apiServiceHandler('POST', 'order/purchase-courses', {
        orgId,
        items: lines.map(l => ({ courseId: l.courseId, learners: l.learners })),
        paymentMethod: method,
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

  const backToList = () => router.push(LIST_PATH);

  return (
    <SuperAdminShell activeSection="orders">
      <form className={s.page} onSubmit={handleSubmit} noValidate>
        <OrderHeader onBack={backToList} title="Create manual order"
          subtitle="Purchase courses for an organization and record payment in one place." date={orderDate} />
        <OrderStepper steps={steps} />

        <div className={s.layout}>
          <div className={s.main}>
            <StepCard id={STEP.org} n={1} title="Organization" subtitle="Select the organization receiving the courses." aside="Course purchase">
              <Field label="Organization" htmlFor="order-org" required error={errors.orgId}>
                <div className={s.orgRow}>
                  <div className={s.orgSelect}>
                    <select id="order-org" className={s.control} value={orgId} disabled={submitting}
                      aria-invalid={Boolean(errors.orgId) || undefined} onChange={e => pickOrg(e.target.value)}>
                      <option value="">Select an organization</option>
                      {orgs.map(o => <option key={o._id} value={o._id}>{o.org_name}</option>)}
                    </select>
                  </div>
                  {/* The owner account's email and WhatsApp No (Organizations → Add / Edit) */}
                  <div className={s.orgFacts}>
                    <Fact icon={Icon.mail} value={orgContactEmail(org)} empty={orgId ? 'No email on file' : 'Email shows here'} />
                    <Fact icon={Icon.phone} value={orgContactPhone(org)} empty={orgId ? 'No phone on file' : 'Phone shows here'} />
                  </div>
                </div>
              </Field>
            </StepCard>

            <StepCard id={STEP.courses} n={2} title="Courses & learners" subtitle="Select courses and set the number of learner seats for each." flush>
              <OrderCoursesTable
                courses={courses}
                seats={seatsById}
                disabled={submitting}
                error={errors.courses}
                onToggle={toggleCourse}
                onToggleMany={toggleMany}
                onSeatsChange={(cid, text) => setSeatsById(prev => ({ ...prev, [cid]: text }))}
                onSeatsBlur={cid => setSeatsById(prev => (cid in prev ? { ...prev, [cid]: settledLearners(prev[cid], false) } : prev))}
              />
            </StepCard>

            <StepCard id={STEP.billing} n={3} title="Billing details" subtitle="Information to be printed on the invoice." aside="* Required fields">
              {!orgId && <p className={s.note} style={{ marginBottom: 14 }}>{Icon.info} Select an organization first: its saved details fill these fields.</p>}
              <OrderBillingFields
                billing={billing}
                onChange={(key, value) => setBilling(prev => ({ ...prev, [key]: value }))}
                errors={shownBilling}
                disabled={submitting || !orgId}
                saveToOrg={saveToOrg}
                onSaveToOrgChange={setSaveToOrg}
              />
            </StepCard>

            <StepCard id={STEP.payment} n={4} title="Payment details" subtitle="Record the payment already received for this order.">
              <div className={s.grid2}>
                <Field label="Payment method" htmlFor="pay-mode" required error={errors.mode}>
                  <select id="pay-mode" className={s.control} value={method} disabled={submitting}
                    aria-invalid={Boolean(errors.mode) || undefined}
                    onChange={e => { setMethod(e.target.value); clearError('mode'); }}>
                    <option value="">{methodsLoading ? 'Loading methods…' : 'Select payment method'}</option>
                    {methodOptions.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                  </select>
                </Field>
                <ReadField label="Amount to record" value={fmtAmount(preview.credit_amount)} amount />
                <Field label="Payment reference / details" htmlFor="pay-details" required error={errors.details}
                  hint={`${details.length} / ${MAX_DETAILS}`} className={s.span2}>
                  <textarea id="pay-details" className={s.control} rows={3} maxLength={MAX_DETAILS} disabled={submitting}
                    placeholder={paymentDetailsPlaceholder(method)}
                    aria-invalid={Boolean(errors.details) || undefined} value={details}
                    onChange={e => { setDetails(e.target.value); clearError('details'); }} />
                </Field>
                <Field label="Other benefits" htmlFor="pay-benefits" optional className={s.span2}
                  hint="Anything given besides the discount, e.g. 2 extra seats free. Shown on the order and invoice.">
                  <textarea id="pay-benefits" className={s.control} rows={2} maxLength={MAX_BENEFITS} disabled={submitting}
                    placeholder="Any additional benefits provided" value={benefits} onChange={e => setBenefits(e.target.value)} />
                </Field>
                <p className={`${s.note} ${s.span2}`}>
                  {Icon.info}
                  <span>This manual order is recorded as paid (status Success) on {orderDate}. The organization gets the courses and seats straight away.</span>
                </p>
              </div>
            </StepCard>
          </div>

          <AddOrderSummary
            preview={preview}
            gstReady={Boolean(gstRates)}
            discount={discount}
            onDiscountChange={next => { setDiscount(next); clearError('discount'); }}
            discountError={discountError}
            promoCode={promoCode}
            onPromoChange={code => { setPromoCode(code); clearError('promo'); }}
            promoError={promoError}
            submitting={submitting}
            onCancel={backToList}
          />
        </div>
      </form>
    </SuperAdminShell>
  );
}
