'use client';

import { orderCourseItems } from '../../lib/orderDisplay';
import { orderGstLines, gstLineLabel } from '../../lib/gstLines';
import { orderDiscount, orderCourseAmount } from '../../lib/orderDiscount';
import { formatPrice } from '../StoreOwner/Cart/cartFormat';
import s from './OrderCourseItems.module.css';

const EXPIRY_FORMAT = { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' };

// A course order is fulfilled once its payment went through (seats and expiry dates are set then).
const isFulfilled = (order) => Boolean(order?.fulfilled_at) || String(order?.status || '').toLowerCase() === 'success';

/**
 * When a course item's access ends:
 *   { kind: 'date', text: '6 Feb 2027, 10:15 am' }  — fulfilled order, the course expires
 *   { kind: 'never' }                               — fulfilled order, the course never expires
 *   { kind: 'after', days: 30 }                     — not paid yet, expires N days after purchase
 *   null                                            — not known
 * Shared with the store owner order page (StoreOwner/Orders/OrderItemsCard).
 */
export function itemExpiry(item, order) {
  if (item?.expires_at) {
    const d = new Date(item.expires_at);
    if (!Number.isNaN(d.getTime())) return { kind: 'date', text: d.toLocaleString('en-IN', EXPIRY_FORMAT) };
  }
  const days = Number(item?.expiration_days);
  if (item?.expiration_days != null && days > 0) return { kind: 'after', days };
  if (item?.expiration_days === null && isFulfilled(order)) return { kind: 'never' };
  return null;
}

/** "30 days after purchase" / "1 day after purchase". */
export const daysAfterPurchase = (days) => `${days} day${days === 1 ? '' : 's'} after purchase`;

function expiryCell(item, order) {
  const expiry = itemExpiry(item, order);
  if (!expiry) return '—';
  if (expiry.kind === 'date') return expiry.text;
  if (expiry.kind === 'never') return 'Never';
  return daysAfterPurchase(expiry.days);
}

/** The courses in a course purchase order (order / invoice pages, and the payment summary). */
export default function OrderCourseItems({ order, title = 'Purchased Courses' }) {
  const items = orderCourseItems(order);
  // credit_amount = course amount − discount (older orders only) + GST (when the order has them).
  const gstLines = orderGstLines(order);
  const discount = orderDiscount(order);
  const courseAmount = orderCourseAmount(order);
  // No Expires column when no item's expiry is known (pre-purchase summaries, older orders).
  const showExpiry = items.some((item) => itemExpiry(item, order));
  const labelSpan = showExpiry ? 5 : 4;
  return (
    <section className={s.wrap} aria-labelledby="order-courses-title">
      <h2 id="order-courses-title" className={s.title}>{title}</h2>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>#</th>
              <th>Course</th>
              <th className={s.num}>Price per learner</th>
              <th className={s.num}>Learners</th>
              {showExpiry && <th>Expires</th>}
              <th className={s.num}>Row total</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={`${item.courseId}-${i}`}>
                <td className={s.idx}>{i + 1}</td>
                <td className={s.course}>{item.title || '—'}</td>
                <td className={s.num}>{formatPrice(item.unit_price)}</td>
                <td className={s.num}>{item.learners}</td>
                {showExpiry && <td>{expiryCell(item, order)}</td>}
                <td className={`${s.num} ${s.strong}`}>{formatPrice(item.line_total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {(gstLines.length > 0 || discount > 0) && (
              <>
                <tr>
                  <td colSpan={labelSpan} className={s.totalLabel}>Course amount</td>
                  <td className={s.num}>{formatPrice(courseAmount)}</td>
                </tr>
                {discount > 0 && (
                  <tr>
                    <td colSpan={labelSpan} className={s.totalLabel}>Discount{order?.promo_code ? ` (promo code ${order.promo_code})` : ''}</td>
                    <td className={s.num}>− {formatPrice(discount)}</td>
                  </tr>
                )}
                {gstLines.map((line) => (
                  <tr key={line.key}>
                    <td colSpan={labelSpan} className={s.totalLabel}>{gstLineLabel(line)}</td>
                    <td className={s.num}>{formatPrice(line.amount)}</td>
                  </tr>
                ))}
              </>
            )}
            <tr>
              <td colSpan={labelSpan} className={s.totalLabel}>Total</td>
              <td className={`${s.num} ${s.total}`}>{formatPrice(order?.credit_amount)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
