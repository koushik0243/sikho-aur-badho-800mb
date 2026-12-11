'use client';

import { INDIAN_STATES } from '../../../lib/orderBilling';
import { withFormKit } from '../PageKit/PageKit';
import aPage from './CheckoutAddresses.module.css';

const a = withFormKit(aPage);

/*
 * Cart → the billing and shipping addresses for the order and its invoice, entered before
 * paying. The parent keeps the values; this only draws the fields. "Same as billing address"
 * copies the billing details into the shipping fields (kept in step while ticked).
 */

function Field({ id, label, required = false, error, hint, wide = false, children }) {
  return (
    <div className={`${a.field} ${wide ? a.fieldWide : ''}`}>
      <label className={a.label} htmlFor={id}>
        {label}{required && <span className={a.req} aria-hidden="true"> *</span>}
      </label>
      {children}
      {error ? <p className={a.error} id={`${id}-error`}>{error}</p> : hint ? <p className={a.fieldHint}>{hint}</p> : null}
    </div>
  );
}

/**
 * One address's fields.
 * @param {{ prefix: 'bill'|'ship', value: object, onChange: (key: string, value: string) => void,
 *   errors: object, disabled?: boolean, withPo?: boolean }} props
 */
function AddressFields({ prefix, value: v, onChange, errors, disabled = false, withPo = false }) {
  const id = (key) => `co-${prefix}-${key}`;
  const input = (key, props = {}) => (
    <input id={id(key)} className={a.input} value={v[key] ?? ''} disabled={disabled}
      aria-invalid={Boolean(errors[key]) || undefined}
      aria-describedby={errors[key] ? `${id(key)}-error` : undefined}
      onChange={e => onChange(key, e.target.value)} {...props} />
  );
  const section = prefix === 'bill' ? 'billing' : 'shipping';
  const ac = (token) => `section-${section} ${token}`;
  return (
    <div className={a.grid}>
      <Field id={id('name')} label={prefix === 'bill' ? 'Billing name (as on GST registration)' : 'Name'} required error={errors.name} wide>
        {input('name', { autoComplete: ac('organization'), placeholder: 'e.g. Acme Industries Pvt Ltd' })}
      </Field>
      <Field id={id('email')} label="Email" required error={errors.email}>
        {input('email', { type: 'email', autoComplete: ac('email'), placeholder: 'accounts@company.com' })}
      </Field>
      <Field id={id('phone')} label="Phone number" required error={errors.phone}>
        {input('phone', { type: 'tel', autoComplete: ac('tel'), placeholder: 'e.g. +91 98765 43210' })}
      </Field>
      <Field id={id('gst_no')} label="GSTIN" error={errors.gst_no}
        hint={prefix === 'bill' ? 'Leave empty if you are not GST registered.' : undefined}>
        {input('gst_no', { placeholder: 'e.g. 09ABCDE1234F1Z5', maxLength: 15, className: `${a.input} ${a.upper}`, autoComplete: 'off', spellCheck: false })}
      </Field>
      {withPo ? (
        <Field id={id('po_number')} label="PO / reference no." hint="Your purchase order no., if any.">
          {input('po_number', { placeholder: 'e.g. PO-2026-0142', maxLength: 50, autoComplete: 'off' })}
        </Field>
      ) : <div className={a.spacer} aria-hidden="true" />}
      <Field id={id('address1')} label="Address line 1" required error={errors.address1} wide>
        {input('address1', { autoComplete: ac('address-line1'), placeholder: 'Building, street' })}
      </Field>
      <Field id={id('address2')} label="Address line 2" wide>
        {input('address2', { autoComplete: ac('address-line2'), placeholder: 'Area, landmark (optional)' })}
      </Field>
      <Field id={id('city')} label="City" required error={errors.city}>
        {input('city', { autoComplete: ac('address-level2') })}
      </Field>
      <Field id={id('state')} label="State" required error={errors.state}
        hint={prefix === 'bill' ? 'Place of supply: decides CGST + SGST or IGST.' : undefined}>
        {input('state', { list: 'co-state-list', autoComplete: ac('address-level1'), placeholder: 'Start typing…' })}
      </Field>
      <Field id={id('pincode')} label="Pincode" required error={errors.pincode}>
        {input('pincode', { inputMode: 'numeric', autoComplete: ac('postal-code'), maxLength: 10 })}
      </Field>
      <Field id={id('country')} label="Country" required>
        {input('country', { autoComplete: ac('country-name') })}
      </Field>
    </div>
  );
}

/**
 * @param {{ billing: object, shipping: object, sameAsBilling: boolean,
 *   onBillingChange: (key: string, value: string) => void, onShippingChange: (key: string, value: string) => void,
 *   onSameAsBillingChange: (same: boolean) => void, errors: { billing: object, shipping: object },
 *   disabled?: boolean }} props
 *   shipping — the shipping values to show (the billing values while sameAsBilling)
 */
export default function CheckoutAddresses({
  billing, shipping, sameAsBilling, onBillingChange, onShippingChange, onSameAsBillingChange, errors, disabled = false,
}) {
  return (
    <div className={a.wrap} id="checkout-addresses">
      <section aria-labelledby="co-bill-title">
        <h3 id="co-bill-title" className={a.subTitle}>Billing address</h3>
        <AddressFields prefix="bill" value={billing} onChange={onBillingChange} errors={errors.billing} disabled={disabled} withPo />
      </section>

      <section aria-labelledby="co-ship-title" className={a.shipSection}>
        <div className={a.shipHead}>
          <h3 id="co-ship-title" className={a.subTitle}>Shipping address</h3>
          <label className={a.checkRow}>
            <input type="checkbox" checked={sameAsBilling} disabled={disabled}
              onChange={e => onSameAsBillingChange(e.target.checked)} />
            <span>Same as billing address</span>
          </label>
        </div>
        {sameAsBilling && <p className={a.sameNote}>Copied from the billing address. Untick to enter a different shipping address.</p>}
        <AddressFields prefix="ship" value={shipping} onChange={onShippingChange}
          errors={sameAsBilling ? {} : errors.shipping} disabled={disabled || sameAsBilling} />
      </section>
      <datalist id="co-state-list">{INDIAN_STATES.map(st => <option key={st} value={st} />)}</datalist>
    </div>
  );
}
