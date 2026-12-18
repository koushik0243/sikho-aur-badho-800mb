'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import sPage from './AddOrgCourseAssignment.module.css';
import { withAdminKit } from '../AdminKit/AdminKit';
import { FormCard, OrgField, OrgName, SectionHead, TableMessage } from './CourseLearnersTable';
import OrderCourseItems from '../../OrderCourseItems/OrderCourseItems';
import { formatPrice } from '../../StoreOwner/Cart/cartFormat';
import { readPurchaseDraft, clearPurchaseDraft } from './purchaseDraft';
import { gstLineLabel } from '../../../lib/gstLines';
import { gstStateCode } from '../../../lib/invoiceWords';
import {
  EMPTY_BILLING, billingFromOrg, billingErrors, previewOrder, PROMO_CODE_RE,
} from '../../../lib/orderBilling';
import { BillingFields, DiscountFields } from './OrderBillingFields';
import { paymentDetailsPlaceholder, usePaymentMethods } from '../../../lib/paymentMethods';
import p from './OrgCoursePayment.module.css';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

const LIST_PATH = '/superadmin/organization-course-assignment';
const MAX_DETAILS = 2000;
const NO_DISCOUNT = { type: 'none', value: '', promoCode: '' };

const BackIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 12H5M12 5l-7 7 7 7" />
  </svg>
);

// The draft is read from sessionStorage in the browser only (null while server-rendering).
const noSubscribe = () => () => {};
const draftSnapshot = () => JSON.stringify(readPurchaseDraft());

const stateWithCode = (state, code) => [state, code && `(${code})`].filter(Boolean).join(' ');

// Payment step of Add / Edit Organization Course: what is being bought (courses and their
// learners), who it is billed to (GSTIN, contact, address, PO no.), any discount / promo code,
// the GST that applies (by the billing state), and how it was paid. Submitting places the
// order — the courses are added to the organization with their learners, and the order and
// invoice are created with these details (server: orders/order.course_purchase.js).
export default function OrgCoursePayment() {
  const router = useRouter();
  const draftJson = useSyncExternalStore(noSubscribe, draftSnapshot, () => null);
  const draft = useMemo(() => (draftJson ? JSON.parse(draftJson) : null), [draftJson]);

  const [method, setMethod]       = useState('');   // a master-list payment method's slug
  const [details, setDetails]     = useState('');
  const { options: methodOptions, loading: methodsLoading } = usePaymentMethods();
  const [billing, setBilling]     = useState(EMPTY_BILLING);
  const [billingLoaded, setBillingLoaded] = useState(false);
  const [saveToOrg, setSaveToOrg] = useState(true);
  const [discount, setDiscount]   = useState(NO_DISCOUNT);
  const [benefits, setBenefits]   = useState(''); // anything given besides the discount
  const [errors, setErrors]       = useState({});
  const [showBillingErrors, setShowBillingErrors] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // GST rates and the company's state from Setting (null while loading).
  const [gstRates, setGstRates]   = useState(null);
  const [gstFailed, setGstFailed] = useState(false);

  const draftOrgId = draft?.orgId || '';
  useEffect(() => {
    if (!draftOrgId) return undefined;
    let cancelled = false;
    apiServiceHandler('GET', `setting/gst?orgId=${encodeURIComponent(draftOrgId)}`)
      .then(res => {
        const cgst = Number(res?.data?.cgst_percent);
        const sgst = Number(res?.data?.sgst_percent);
        const igst = Number(res?.data?.igst_percent ?? cgst + sgst);
        const applies = res?.data?.applies || {};
        if (cancelled) return;
        if ([cgst, sgst, igst].every(n => Number.isFinite(n) && n >= 0)) {
          setGstRates({ cgst, sgst, igst, companyState: applies.company_state || '', companyStateCode: applies.company_state_code || '' });
        } else setGstFailed(true);
      })
      .catch(() => { if (!cancelled) setGstFailed(true); });
    // The organization's saved details start the billing form.
    apiServiceHandler('GET', `organization/edit/${encodeURIComponent(draftOrgId)}`)
      .then(res => { if (!cancelled && res?.data) setBilling(billingFromOrg(res.data)); })
      .catch(() => { if (!cancelled) toast.warning("Could not load the organization's details. Please enter the billing details."); })
      .finally(() => { if (!cancelled) setBillingLoaded(true); });
    return () => { cancelled = true; };
  }, [draftOrgId]);

  const billErrs = useMemo(() => billingErrors(billing), [billing]);
  const promo = discount.promoCode.trim().toUpperCase();
  const promoError = promo && !PROMO_CODE_RE.test(promo) ? 'Letters, numbers, - and _ only (up to 30).' : '';
  // What the order will cost, as the server will price it (lib/orderBilling.js previewOrder):
  // courses × learners, less the discount, plus GST by the billing state (place of supply).
  const summary = useMemo(() => (draft ? previewOrder({
    lines: draft.items.map(i => ({ courseId: i.courseId, title: i.title, unitPrice: i.unitPrice, learners: i.learners })),
    gstRates, billingState: billing.state, discount, promoCode: promo,
  }) : null), [draft, gstRates, billing.state, discount, promo]);
  const courseAmount = summary?.courseAmount || 0;
  const off = { amount: summary?.discount_amount || 0, error: summary?.discountError || '' };
  // Shown live once a value is typed (QA B12).
  const discountShownError = errors.discount || (String(discount.value ?? '').trim() !== '' ? off.error : '');
  const supplyType = summary?.supplyType || 'intra';

  const goBack = () => router.push(draft?.returnPath || LIST_PATH);

  function setBillingField(key, value) {
    setBilling(prev => ({ ...prev, [key]: value }));
  }
  function setDiscountField(key, value) {
    setDiscount(prev => ({ ...prev, [key]: value }));
    setErrors(prev => ({ ...prev, discount: undefined }));
  }

  function validate() {
    const e = {};
    if (Object.keys(billErrs).length) e.billing = true;
    if (off.error) e.discount = off.error;
    if (promoError) e.promo = promoError;
    if (!method) e.mode = 'Please select a payment method.';
    if (!details.trim()) e.details = 'Please enter the payment details.';
    else if (details.trim().length > MAX_DETAILS) e.details = `Payment details can be at most ${MAX_DETAILS} characters.`;
    return e;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!draft || submitting || !gstRates) return;
    const errs = validate();
    setErrors(errs);
    setShowBillingErrors(true);
    if (Object.keys(errs).length) {
      const first = errs.billing ? `bill-${Object.keys(billErrs)[0]}` : errs.discount ? 'disc-value' : errs.promo ? 'disc-promo' : errs.mode ? 'payment-mode' : 'payment-details';
      document.getElementById(first)?.focus();
      toast.warning('Please check the highlighted fields.');
      return;
    }

    setSubmitting(true);
    try {
      await apiServiceHandler('POST', 'order/purchase-courses', {
        orgId: draft.orgId,
        items: draft.items.map(i => ({ courseId: i.courseId, learners: i.learners })),
        paymentMethod: method,
        paymentDetails: details.trim(),
        billing: { ...billing, gst_no: billing.gst_no.replace(/\s/g, '').toUpperCase() },
        discount: { type: discount.type, value: Number(discount.value) || 0, promoCode: promo },
        saveToOrganization: saveToOrg,
        benefitsNote: benefits.trim(),
      });
    } catch (err) {
      toast.warning(err?.message || 'Could not assign the courses. Please try again.');
      setSubmitting(false);
      return;
    }

    // Paid and assigned. Edit page changes: the courses it unticked are removed now.
    const removeIds = draft.removeIds || [];
    const removed = await Promise.allSettled(removeIds.map(id => apiServiceHandler('GET', `organization-course/delete/${id}`)));
    const failed = removed.filter(r => r.status === 'rejected').length;
    clearPurchaseDraft();
    const n = draft.items.length;
    toast.success(`${n} course${n !== 1 ? 's' : ''} assigned to ${draft.orgName || 'the organization'}. The order and invoice are created.`);
    if (failed) toast.warning(`${failed} course${failed !== 1 ? 's' : ''} could not be removed. Please try again from Edit.`);
    router.push(draft.donePath || LIST_PATH);
    router.refresh();
  }

  const shownBillErrs = showBillingErrors ? billErrs : {};
  const gstin = billing.gst_no.replace(/\s/g, '').toUpperCase();
  const billCode = gstStateCode(billing.state);
  const companyCode = gstRates?.companyStateCode || gstStateCode(gstRates?.companyState);

  return (
    <SuperAdminShell activeSection="assign-course">
      <button className={s.backBtn} onClick={goBack} disabled={submitting}>
        <BackIcon /> Back
      </button>
      <h1 className={s.pageTitle}>Payment &amp; Billing</h1>
      <p className={s.pageSubtitle}>Who the order is billed to, any discount, and how the organization paid. Then assign the courses.</p>

      {draftJson === null ? (
        <FormCard><div className={p.emptyBody}><TableMessage>Loading…</TableMessage></div></FormCard>
      ) : !draft ? (
        <FormCard>
          <div className={p.emptyBody}>
            <TableMessage>Nothing to pay for. Select the courses on Add Organization Course first.</TableMessage>
          </div>
          <div className={p.emptyActions}>
            <button type="button" className={s.btnPublish} onClick={() => router.push(`${LIST_PATH}/add`)}>
              Add Organization Course
            </button>
          </div>
        </FormCard>
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          <FormCard>
            <OrgField>
              <OrgName>{draft.orgName || '—'}</OrgName>
            </OrgField>

            {/* 1. What is bought: courses × learners, discount, GST, total */}
            <SectionHead
              title="Order summary"
              meta={`${summary.items.length} course${summary.items.length !== 1 ? 's' : ''} · ${summary.learners} learner${summary.learners !== 1 ? 's' : ''}`}
              hint="Number of learners per course comes from the previous step. Go Back to change it."
            />
            <div className={p.summary}>
              <OrderCourseItems order={summary} title="Courses to assign" />
              {gstFailed && (
                <p className={p.removeNote} role="alert">
                  Could not load the GST rates. Please refresh the page before submitting.
                </p>
              )}
              {draft.removeIds?.length > 0 && (
                <p className={p.removeNote}>
                  After payment, {draft.removeIds.length} unticked course{draft.removeIds.length !== 1 ? 's' : ''} will also be removed from the organization.
                </p>
              )}
            </div>

            {/* 2. Billed to */}
            <SectionHead title="Organization & billing details" meta={billingLoaded ? 'From the organization’s profile — edit for this order' : 'Loading…'} />
            <div className={p.block}>
              <BillingFields
                value={billing}
                onChange={setBillingField}
                errors={shownBillErrs}
                disabled={submitting || !billingLoaded}
                saveToOrg={saveToOrg}
                onSaveToOrgChange={setSaveToOrg}
              />
            </div>

            {/* 3. Discount */}
            <SectionHead title="Discount & promo code" />
            <div className={p.block}>
              <DiscountFields
                value={discount}
                onChange={setDiscountField}
                errors={{ value: discountShownError, promoCode: errors.promo || promoError }}
                disabled={submitting}
                amountText={off.amount > 0 ? `${formatPrice(off.amount)} off the course amount of ${formatPrice(courseAmount)}.` : ''}
              />
              <div className={`${p.field} ${p.benefitsField}`}>
                <label className={p.label} htmlFor="order-benefits">Other benefits</label>
                <textarea id="order-benefits" className={p.textarea} rows={2} maxLength={500} disabled={submitting}
                  placeholder="Optional: anything given besides the discount, e.g. 2 extra learners free"
                  value={benefits} onChange={e => setBenefits(e.target.value)} />
                <p className={p.hint}>Recorded on the order and its invoice.</p>
              </div>
            </div>

            {/* 4. Tax */}
            <SectionHead title="Tax details" />
            <div className={p.block}>
              <dl className={p.taxGrid}>
                <div><dt>Place of supply</dt><dd>{billing.state ? stateWithCode(billing.state, billCode) : 'Enter the billing state'}</dd></div>
                <div><dt>Your company’s state</dt><dd>{gstRates ? (stateWithCode(gstRates.companyState, companyCode) || 'Not set (Settings → Invoice Details)') : '…'}</dd></div>
                <div>
                  <dt>GST that applies</dt>
                  <dd>{!gstRates ? '…' : supplyType === 'inter'
                    ? `IGST ${gstRates.igst}% (other state)`
                    : `CGST ${gstRates.cgst}% + SGST ${gstRates.sgst}% (same state)`}</dd>
                </div>
                <div><dt>Buyer</dt><dd>{gstin ? `GST registered · ${gstin}` : 'Unregistered (no GSTIN)'}</dd></div>
                <div><dt>Taxable amount</dt><dd>{formatPrice(summary.taxable)}{off.amount > 0 ? ` (after ${formatPrice(off.amount)} discount)` : ''}</dd></div>
                <div>
                  <dt>Tax</dt>
                  <dd>{summary.lines.length ? summary.lines.map(l => `${gstLineLabel(l)} ${formatPrice(l.amount)}`).join(' · ') : formatPrice(0)}</dd>
                </div>
              </dl>
            </div>

            {/* 5. Payment */}
            <SectionHead title="Payment" />
            <div className={p.fields}>
              <div className={p.field}>
                <label className={p.label} htmlFor="payment-mode">
                  Payment Method <span className={p.req} aria-hidden="true">*</span>
                </label>
                <select id="payment-mode" className={p.select} value={method} required aria-required="true"
                  aria-invalid={Boolean(errors.mode) || undefined}
                  onChange={e => { setMethod(e.target.value); setErrors(prev => ({ ...prev, mode: undefined })); }}
                  disabled={submitting}>
                  <option value="">{methodsLoading ? 'Loading methods…' : '— Select payment method —'}</option>
                  {methodOptions.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
                {errors.mode && <p className={p.error}>{errors.mode}</p>}
              </div>

              <div className={`${p.field} ${p.fieldWide}`}>
                <label className={p.label} htmlFor="payment-details">
                  Payment Details <span className={p.req} aria-hidden="true">*</span>
                </label>
                <textarea id="payment-details" className={p.textarea} rows={4} required aria-required="true"
                  aria-invalid={Boolean(errors.details) || undefined}
                  placeholder={paymentDetailsPlaceholder(method)}
                  maxLength={MAX_DETAILS}
                  value={details}
                  onChange={e => { setDetails(e.target.value); setErrors(prev => ({ ...prev, details: undefined })); }}
                  disabled={submitting} />
                <div className={p.fieldFoot}>
                  {errors.details ? <p className={p.error}>{errors.details}</p> : <span />}
                  <span className={p.count}>{details.length} / {MAX_DETAILS}</span>
                </div>
              </div>
            </div>

            <div className={p.footer}>
              <div className={p.payable}>
                <span className={p.payableLabel}>Total payable</span>
                <span className={p.payableValue}>{gstRates ? formatPrice(summary.credit_amount) : '…'}</span>
              </div>
              <button type="button" className={s.btnCancel} onClick={goBack} disabled={submitting}>Back</button>
              <button type="submit" className={s.btnPublish} disabled={submitting || !gstRates}>
                {submitting ? 'Assigning…' : 'Submit & Assign Courses'}
              </button>
            </div>
          </FormCard>
        </form>
      )}
    </SuperAdminShell>
  );
}
