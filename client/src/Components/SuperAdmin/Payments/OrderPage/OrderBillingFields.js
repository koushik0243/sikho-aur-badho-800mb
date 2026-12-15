'use client';

import { INDIAN_STATES } from '../../../../lib/orderBilling';
import { Field, styles as s } from './OrderParts';

const isIndia = (country) => /^\s*india\s*$/i.test(country || 'India');

/**
 * Billing details for a manual order (Add order, step 3).
 * @param {{
 *   billing: Record<string, string>,
 *   onChange: (key: string, value: string) => void,
 *   errors: Record<string, string | undefined>,     // shown errors only
 *   disabled: boolean,
 *   saveToOrg: boolean,
 *   onSaveToOrgChange: (on: boolean) => void,
 * }} props
 */
export default function OrderBillingFields({ billing, onChange, errors, disabled, saveToOrg, onSaveToOrgChange }) {
  const input = (key, props = {}) => (
    <input id={`bill-${key}`} className={s.control} value={billing[key] ?? ''} disabled={disabled}
      onChange={e => onChange(key, e.target.value)}
      aria-invalid={Boolean(errors[key]) || undefined}
      aria-describedby={errors[key] ? `bill-${key}-error` : undefined} {...props} />
  );
  const india = isIndia(billing.country);
  // A saved state spelled differently from the list stays selectable.
  const stateOptions = billing.state && !INDIAN_STATES.includes(billing.state) ? [billing.state, ...INDIAN_STATES] : INDIAN_STATES;

  return (
    <div className={s.grid2}>
      <Field label="Billing name" htmlFor="bill-name" required error={errors.name} className={s.span2}>
        {input('name', { placeholder: 'As on GST registration', autoComplete: 'organization' })}
      </Field>
      <Field label="Email address" htmlFor="bill-email" required error={errors.email}>
        {input('email', { type: 'email', autoComplete: 'email', placeholder: 'accounts@company.com' })}
      </Field>
      <Field label="Phone number" htmlFor="bill-phone" required error={errors.phone}>
        {input('phone', { type: 'tel', autoComplete: 'tel', placeholder: '+91 98765 43210' })}
      </Field>
      <Field label="GSTIN" htmlFor="bill-gst_no" optional error={errors.gst_no}>
        {input('gst_no', { className: `${s.control} ${s.upper}`, maxLength: 15, placeholder: '15-character GSTIN', spellCheck: false })}
      </Field>
      <Field label="PO / reference no." htmlFor="bill-po_number" optional>
        {input('po_number', { maxLength: 50, placeholder: 'Purchase order reference' })}
      </Field>
      <Field label="Billing address" htmlFor="bill-address1" required error={errors.address1} className={s.span2}>
        <div className={s.stackSm}>
          {input('address1', { autoComplete: 'address-line1', placeholder: 'Building, street' })}
          <input id="bill-address2" className={s.control} value={billing.address2 ?? ''} disabled={disabled}
            aria-label="Billing address line 2" autoComplete="address-line2" placeholder="Area, landmark (optional)"
            onChange={e => onChange('address2', e.target.value)} />
        </div>
      </Field>
      <div className={`${s.grid3} ${s.span2}`}>
        <Field label="City" htmlFor="bill-city" required error={errors.city}>
          {input('city', { autoComplete: 'address-level2', placeholder: 'City' })}
        </Field>
        <Field label="State" htmlFor="bill-state" required error={errors.state}
          hint={errors.state ? undefined : 'Place of supply for GST.'}>
          {india ? (
            <select id="bill-state" className={s.control} value={billing.state} disabled={disabled}
              aria-invalid={Boolean(errors.state) || undefined} onChange={e => onChange('state', e.target.value)}>
              <option value="">Select state</option>
              {stateOptions.map(st => <option key={st} value={st}>{st}</option>)}
            </select>
          ) : input('state', { autoComplete: 'address-level1', placeholder: 'State / province' })}
        </Field>
        <Field label={india ? 'PIN code' : 'Postal code'} htmlFor="bill-pincode" required error={errors.pincode}>
          {input('pincode', { inputMode: india ? 'numeric' : 'text', maxLength: 10, autoComplete: 'postal-code', placeholder: india ? '6 digits' : '' })}
        </Field>
      </div>
      <Field label="Country" htmlFor="bill-country" required className={s.span2}>
        {input('country', { autoComplete: 'country-name' })}
      </Field>
      <label className={`${s.checkRow} ${s.span2}`}>
        <input type="checkbox" className={s.tick} checked={saveToOrg} disabled={disabled} onChange={e => onSaveToOrgChange(e.target.checked)} />
        <span className={s.checkText}>
          Save these billing details to the organization
          <small>The organization name will not be changed.</small>
        </span>
      </label>
    </div>
  );
}
