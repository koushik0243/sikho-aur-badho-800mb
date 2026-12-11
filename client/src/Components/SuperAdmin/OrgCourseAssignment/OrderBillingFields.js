'use client';

import { INDIAN_STATES } from '../../../lib/orderBilling';
import p from './OrgCoursePayment.module.css';

/*
 * Payment page of Organizations → Assign Course: the organization's billing details for the
 * order and its invoice (BillingFields) and the discount / promo code (DiscountFields).
 * The parent keeps the values; these only draw the fields.
 */

function Field({ id, label, required = false, error, hint, wide = false, children }) {
  return (
    <div className={`${p.field} ${wide ? p.fieldWide : ''}`}>
      <label className={p.label} htmlFor={id}>
        {label}{required && <span className={p.req} aria-hidden="true"> *</span>}
      </label>
      {children}
      {error ? <p className={p.error} id={`${id}-error`}>{error}</p> : hint ? <p className={p.hint}>{hint}</p> : null}
    </div>
  );
}

/**
 * @param {{ value: object, onChange: (key: string, value: string) => void, errors: object,
 *   disabled?: boolean, saveToOrg: boolean, onSaveToOrgChange: (v: boolean) => void }} props
 */
export function BillingFields({ value: b, onChange, errors, disabled = false, saveToOrg, onSaveToOrgChange }) {
  const input = (key, props = {}) => (
    <input id={`bill-${key}`} className={p.input} value={b[key]} disabled={disabled}
      aria-invalid={Boolean(errors[key]) || undefined}
      aria-describedby={errors[key] ? `bill-${key}-error` : undefined}
      onChange={e => onChange(key, e.target.value)} {...props} />
  );
  return (
    <>
      <div className={p.billingGrid}>
        <Field id="bill-name" label="Billing name (as on GST registration)" required error={errors.name} wide>
          {input('name', { autoComplete: 'organization', placeholder: 'e.g. Acme Industries Pvt Ltd' })}
        </Field>
        <Field id="bill-email" label="Billing email" required error={errors.email}>
          {input('email', { type: 'email', autoComplete: 'email', placeholder: 'accounts@company.com' })}
        </Field>
        <Field id="bill-phone" label="Phone number" required error={errors.phone}>
          {input('phone', { type: 'tel', autoComplete: 'tel', placeholder: 'e.g. +91 98765 43210' })}
        </Field>
        <Field id="bill-gst_no" label="GSTIN" error={errors.gst_no}
          hint="Leave empty if the organization is not GST registered.">
          {input('gst_no', { placeholder: 'e.g. 09ABCDE1234F1Z5', maxLength: 15, className: `${p.input} ${p.upper}`, autoComplete: 'off', spellCheck: false })}
        </Field>
        <Field id="bill-address1" label="Address line 1" required error={errors.address1} wide>
          {input('address1', { autoComplete: 'address-line1', placeholder: 'Building, street' })}
        </Field>
        <Field id="bill-address2" label="Address line 2" wide>
          {input('address2', { autoComplete: 'address-line2', placeholder: 'Area, landmark (optional)' })}
        </Field>
        <Field id="bill-city" label="City" required error={errors.city}>
          {input('city', { autoComplete: 'address-level2' })}
        </Field>
        <Field id="bill-state" label="State" required error={errors.state}
          hint="Place of supply: decides CGST + SGST or IGST.">
          {input('state', { list: 'bill-state-list', autoComplete: 'address-level1', placeholder: 'Start typing…' })}
          <datalist id="bill-state-list">{INDIAN_STATES.map(st => <option key={st} value={st} />)}</datalist>
        </Field>
        <Field id="bill-pincode" label="Pincode" required error={errors.pincode}>
          {input('pincode', { inputMode: 'numeric', autoComplete: 'postal-code', maxLength: 10 })}
        </Field>
        <Field id="bill-country" label="Country" required>
          {input('country', { autoComplete: 'country-name' })}
        </Field>
        <Field id="bill-po_number" label="PO / reference no." hint="The organization's purchase order no., if any.">
          {input('po_number', { placeholder: 'e.g. PO-2026-0142', maxLength: 50, autoComplete: 'off' })}
        </Field>
      </div>
      <label className={p.checkRow}>
        <input type="checkbox" checked={saveToOrg} disabled={disabled} onChange={e => onSaveToOrgChange(e.target.checked)} />
        <span>
          Also save these details (contact, address, GSTIN) to the organization, so its next orders start from them.
          <span className={p.checkHint}> The organization’s name is not changed.</span>
        </span>
      </label>
    </>
  );
}

export const DISCOUNT_OPTIONS = [
  { value: 'none',    label: 'No discount' },
  { value: 'amount',  label: 'Fixed amount (₹)' },
  { value: 'percent', label: 'Percentage (%)' },
];

/**
 * @param {{ value: { type: string, value: string, promoCode: string }, onChange: (key: string, value: string) => void,
 *   errors: object, disabled?: boolean, amountText?: string }} props
 *   amountText — "₹ 300.00 off" for the value entered
 */
export function DiscountFields({ value: d, onChange, errors, disabled = false, amountText }) {
  return (
    <div className={p.discountGrid}>
      <Field id="disc-type" label="Discount">
        <select id="disc-type" className={p.select} value={d.type} disabled={disabled}
          onChange={e => onChange('type', e.target.value)}>
          {DISCOUNT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      <Field id="disc-value" label={d.type === 'percent' ? 'Discount (%)' : 'Discount amount (₹)'}
        required={d.type !== 'none'} error={errors.value} hint={d.type !== 'none' && amountText ? amountText : 'Taken off the course amount before GST.'}>
        <input id="disc-value" className={p.input} type="number" min="0" step="0.01"
          max={d.type === 'percent' ? 100 : undefined} inputMode="decimal"
          value={d.type === 'none' ? '' : d.value} disabled={disabled || d.type === 'none'}
          placeholder={d.type === 'none' ? '—' : d.type === 'percent' ? 'e.g. 10' : 'e.g. 500'}
          aria-invalid={Boolean(errors.value) || undefined}
          onChange={e => onChange('value', e.target.value)} />
      </Field>
      <Field id="disc-promo" label="Promo code" error={errors.promoCode}
        hint="Optional. Recorded on the order and invoice.">
        <input id="disc-promo" className={`${p.input} ${p.upper}`} value={d.promoCode} disabled={disabled}
          maxLength={30} placeholder="e.g. DIWALI25" autoComplete="off" spellCheck={false}
          aria-invalid={Boolean(errors.promoCode) || undefined}
          onChange={e => onChange('promoCode', e.target.value)} />
      </Field>
    </div>
  );
}
