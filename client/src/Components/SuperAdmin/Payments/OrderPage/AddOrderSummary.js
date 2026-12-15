'use client';

import { useState } from 'react';
import { gstLineLabel } from '../../../../lib/gstLines';
import { Icon, SummaryHead, SummaryItems, SumRow, TotalBlock, fmtAmount, styles as s } from './OrderParts';

export const DISCOUNT_TYPES = [
  { value: 'none',    label: 'No discount' },
  { value: 'percent', label: 'Percentage (%)' },
  { value: 'amount',  label: 'Amount (₹)' },
];

/**
 * The sticky "Order summary" of Add order: the ticked courses, discount and promo code,
 * GST, the total and the submit button (the page wraps it in its <form>).
 * @param {{
 *   preview: ReturnType<typeof import('../../../../lib/orderBilling').previewOrder>,
 *   gstReady: boolean,
 *   discount: { type: string, value: string }, onDiscountChange: (next: { type: string, value: string }) => void,
 *   discountError?: string,
 *   promoCode: string, onPromoChange: (code: string) => void, promoError?: string,
 *   submitting: boolean, onCancel: () => void,
 * }} props
 */
export default function AddOrderSummary({
  preview, gstReady, discount, onDiscountChange, discountError, promoCode, onPromoChange, promoError, submitting, onCancel,
}) {
  const [promoOpen, setPromoOpen] = useState(false);
  const showPromo = promoOpen || Boolean(promoCode);
  const none = discount.type === 'none';

  return (
    <aside className={s.aside} aria-label="Order summary">
      <div className={s.summary}>
        <SummaryHead courses={preview.items.length} seats={preview.learners} />
        <div className={s.sumBody}>
          <SummaryItems items={preview.items} emptyText="Tick courses in step 2 to add them here." />
          <hr className={s.rule} />
          <SumRow label="Course subtotal" value={fmtAmount(preview.courseAmount)} />

          <div className={s.stackSm}>
            <label className={`${s.sumLabel} ${s.sumStrong}`} htmlFor="disc-type">Discount</label>
            <div className={s.discountRow}>
              <select id="disc-type" className={s.control} value={discount.type} disabled={submitting}
                onChange={e => onDiscountChange({ type: e.target.value, value: e.target.value === 'none' ? '' : discount.value })}>
                {DISCOUNT_TYPES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <input id="disc-value" className={s.control} type="number" min="0" step="0.01" inputMode="decimal"
                aria-label={discount.type === 'percent' ? 'Discount percent' : 'Discount amount in rupees'}
                placeholder={none ? '—' : discount.type === 'percent' ? '%' : '₹'} disabled={submitting || none}
                aria-invalid={Boolean(discountError) || undefined} value={none ? '' : discount.value}
                onChange={e => onDiscountChange({ ...discount, value: e.target.value })} />
            </div>
            {discountError && <p className={s.error} role="alert">{discountError}</p>}
          </div>
          {preview.discount_amount > 0 && <SumRow label="Discount applied" value={`−${fmtAmount(preview.discount_amount)}`} off />}

          {showPromo ? (
            <div className={s.stackSm}>
              <label className={`${s.sumLabel} ${s.sumStrong}`} htmlFor="disc-promo">Promo code</label>
              <div className={s.promoRow}>
                <input id="disc-promo" className={`${s.control} ${s.upper}`} maxLength={30} placeholder="e.g. DIWALI25"
                  spellCheck={false} autoComplete="off" disabled={submitting} autoFocus={promoOpen && !promoCode}
                  aria-invalid={Boolean(promoError) || undefined} value={promoCode} onChange={e => onPromoChange(e.target.value)} />
                <button type="button" className={s.iconBtn} aria-label="Remove promo code" disabled={submitting}
                  onClick={() => { onPromoChange(''); setPromoOpen(false); }}>{Icon.close}</button>
              </div>
              {promoError ? <p className={s.error} role="alert">{promoError}</p>
                : <p className={s.hint}>Recorded on the order and invoice.</p>}
            </div>
          ) : (
            <button type="button" className={s.linkBtn} onClick={() => setPromoOpen(true)} disabled={submitting}>
              {Icon.plus} Add promo code
            </button>
          )}

          <hr className={s.rule} />
          <SumRow label="Taxable amount" value={fmtAmount(preview.taxable)} />
          {gstReady && preview.lines.length > 0
            ? preview.lines.map(line => <SumRow key={line.key} label={gstLineLabel(line)} value={fmtAmount(line.amount)} />)
            : <SumRow label="GST" value={gstReady ? fmtAmount(0) : '—'} />}
          <p className={s.sumTiny}>{gstReady ? 'GST calculated after discount.' : 'Select an organization to work out GST.'}</p>
        </div>

        <TotalBlock amount={preview.credit_amount} />
        <div className={s.actions}>
          <button type="submit" className={s.primary} disabled={submitting}>
            {Icon.check} {submitting ? 'Creating order…' : 'Create paid order'}
          </button>
          <button type="button" className={s.ghost} onClick={onCancel} disabled={submitting}>Cancel</button>
        </div>
      </div>
      <p className={s.footnote}>{Icon.info} Creating the order also generates its invoice and learner seats for the selected courses.</p>
    </aside>
  );
}
