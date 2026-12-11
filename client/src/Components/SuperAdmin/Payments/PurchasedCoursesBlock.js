'use client';

import { orderCourseItems } from '../../../lib/orderDisplay';
import { orderGstLines, gstLineLabel } from '../../../lib/gstLines';
import { orderDiscount, orderCourseAmount } from '../../../lib/orderDiscount';
import { itemExpiry, daysAfterPurchase } from '../../OrderCourseItems/OrderCourseItems';

/*
 * "Purchased Courses" box of the super admin order / invoice pages, in the same box layout
 * as their other sections: one row per course ("₹price × learners = row total"), then the
 * course amount, discount (with its promo code), CGST + SGST or IGST, and the total.
 * Used by View Order, View Invoice and Add Order / Add Invoice (as a live preview).
 */

export function fmtAmount(val) {
  if (val === null || val === undefined || val === '') return '—';
  return `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const learnersText = (n) => `${n} learner${Number(n) === 1 ? '' : 's'}`;

/** "Expires 6 Feb 2027, 10:15 am" / "Never expires" / "Expires 30 days after purchase", or ''. */
function expiryText(item, order) {
  const expiry = itemExpiry(item, order);
  if (!expiry) return '';
  if (expiry.kind === 'date') return `Expires ${expiry.text}`;
  if (expiry.kind === 'never') return 'Never expires';
  return `Expires ${daysAfterPurchase(expiry.days)}`;
}

/**
 * @param {{ order: object, styles: Record<string, string>, title?: string, className?: string,
 *   discountControl?: import('react').ReactNode, promoControl?: import('react').ReactNode,
 *   emptyText?: string, showExpiry?: boolean }} props
 *   styles — the page's CSS module (sectionBlock, sectionTitle, sectionRows, sectionRow,
 *   sectionLabel, sectionValue, sectionValueEmph); discountControl / promoControl — inputs
 *   shown in the Discount and Promo Code rows (Add Order), instead of the order's values;
 *   showExpiry — a line under each course with when its learners expire (saved orders).
 */
export default function PurchasedCoursesBlock({
  order, styles: vp, title = 'Purchased Courses', className = '', discountControl = null, promoControl = null,
  emptyText = '—', showExpiry = false,
}) {
  const items = orderCourseItems(order);
  const gstLines = orderGstLines(order);
  const discount = orderDiscount(order);
  const courseAmount = orderCourseAmount(order);
  const promo = order?.promo_code || order?.coupon_code || '';
  const editable = Boolean(discountControl || promoControl);
  const row = (label, value, key = label) => (
    <div className={vp.sectionRow} key={key}>
      <span className={vp.sectionLabel}>{label}</span>
      <span className={vp.sectionValue}>{value}</span>
    </div>
  );

  return (
    <div className={`${vp.sectionBlock} ${className}`}>
      <div className={vp.sectionTitle}>{title}</div>
      <div className={vp.sectionRows}>
        {items.length === 0 && row('Courses', emptyText)}
        {items.map((item, i) => row(
          item.title || `Course ${i + 1}`,
          <>
            {fmtAmount(item.unit_price)} × {learnersText(item.learners)} = <strong>{fmtAmount(item.line_total)}</strong>
            {showExpiry && expiryText(item, order) && <span className={vp.itemExpiry}>{expiryText(item, order)}</span>}
          </>,
          `${item.courseId}-${i}`,
        ))}
        {(editable || gstLines.length > 0 || discount > 0) && (
          <>
            {row('Course Amount', fmtAmount(courseAmount))}
            {discountControl
              ? row('Discount', discountControl)
              : discount > 0 && row('Discount', `− ${fmtAmount(discount)}`)}
            {promoControl
              ? row('Promo Code', promoControl)
              : promo && row('Promo Code', promo)}
            {gstLines.map((line) => row(gstLineLabel(line), fmtAmount(line.amount), line.key))}
          </>
        )}
        {order?.benefits_note && row('Other Benefits', order.benefits_note)}
        <div className={vp.sectionRow}>
          <span className={vp.sectionLabel}>Total</span>
          <span className={vp.sectionValueEmph}>{fmtAmount(order?.credit_amount)}</span>
        </div>
      </div>
    </div>
  );
}
