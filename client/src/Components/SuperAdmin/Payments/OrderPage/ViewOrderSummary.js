'use client';

import Link from 'next/link';
import { orderGstLines, gstLineLabel } from '../../../../lib/gstLines';
import { orderDiscount, orderCourseAmount } from '../../../../lib/orderDiscount';
import { createdByText, orderLearnerCount, orderNumber } from '../../../../lib/orderDisplay';
import { Icon, SummaryHead, SummaryItems, SumRow, TotalBlock, fmtAmount, fmtDate, styles as s } from './OrderParts';

const PAID = new Set(['success', 'paid', 'active']);
const round2 = (n) => Math.round(n * 100) / 100;

/** "Percentage (20%)" / "Amount" / "Coupon (10%)", or '' without a discount. */
function discountLabel(order) {
  if (order.discount_type === 'percent' && order.discount_value > 0) return `Discount (${order.discount_value}%)`;
  if (order.coupon_type === 'percentage' && order.coupon_value > 0) return `Coupon (${order.coupon_value}%)`;
  return 'Discount applied';
}

function Fact({ label, children, mono = false }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <div className={s.factRow}>
      <dt>{label}</dt>
      <dd className={mono ? s.mono : undefined}>{children}</dd>
    </div>
  );
}

/** View order's sticky summary: the same totals as Add order, then the order and invoice facts. */
export default function ViewOrderSummary({ order, items, courseOrder, onBack }) {
  const discount = orderDiscount(order);
  const subtotal = orderCourseAmount(order);
  const gstLines = orderGstLines(order);
  const promo = order.promo_code || order.coupon_code || '';
  const paid = PAID.has(String(order.status || '').toLowerCase());

  return (
    <aside className={s.aside} aria-label="Order summary">
      <div className={s.summary}>
        <SummaryHead courses={courseOrder ? items.length : null} seats={orderLearnerCount(order)} />
        <div className={s.sumBody}>
          {courseOrder ? <SummaryItems items={items} emptyText="No courses recorded." /> : (
            <ul className={s.items}>
              <li className={s.item}>
                <span className={s.itemText}>
                  <span className={s.itemName}>{order.credit_id?.title || 'Credit package'}</span>
                  <span className={s.itemMeta}>Credit package</span>
                </span>
                <span className={s.itemAmount}>{fmtAmount(subtotal)}</span>
              </li>
            </ul>
          )}
          <hr className={s.rule} />
          <SumRow label={courseOrder ? 'Course subtotal' : 'Subtotal'} value={fmtAmount(subtotal)} />
          {discount > 0 && <SumRow label={discountLabel(order)} value={`−${fmtAmount(discount)}`} off />}
          {promo && <SumRow label="Promo code" value={promo} />}
          <hr className={s.rule} />
          <SumRow label="Taxable amount" value={fmtAmount(round2(subtotal - discount))} />
          {gstLines.length > 0
            ? gstLines.map(line => <SumRow key={line.key} label={gstLineLabel(line)} value={fmtAmount(line.amount)} />)
            : <SumRow label="GST" value={fmtAmount(0)} />}
          {gstLines.length > 0 && discount > 0 && <p className={s.sumTiny}>GST calculated after discount.</p>}
        </div>

        <TotalBlock label={paid ? 'Total paid' : 'Total payable'} amount={order.credit_amount} />
        <div className={s.actions}>
          {order.invoice_id && (
            <Link href={`/superadmin/payments/invoices/view/${order.invoice_id}`} className={s.primary}>
              {Icon.file} View invoice
            </Link>
          )}
          <button type="button" className={s.ghost} onClick={onBack}>Back to orders</button>
        </div>
      </div>

      <div className={s.summary}>
        <div className={s.sumHead}><h2 className={s.sumTitle}>Order &amp; invoice</h2></div>
        <div className={s.sumBody}>
          <dl className={s.facts}>
            <Fact label="Order no" mono>{orderNumber(order)}</Fact>
            <Fact label="Reference" mono>{order.reference_no || '—'}</Fact>
            {/* An invoice number exists only once the invoice is issued (paid); never reserved. */}
            <Fact label="Invoice no" mono>
              {order.invoice_id && order.invoice_no
                ? <Link href={`/superadmin/payments/invoices/view/${order.invoice_id}`} className={`${s.factLink} ${s.mono}`}>{order.invoice_no}</Link>
                : order.invoice_id ? 'Not issued yet (unpaid)' : paid ? '—' : 'Given once paid'}
            </Fact>
            <Fact label="Invoice date">{fmtDate(order.invoice_date)}</Fact>
            <Fact label="Financial year">{order.financial_year}</Fact>
            <Fact label="Created by">{createdByText(order) || '—'}</Fact>
            <Fact label="Creator email">{order.created_by?.email}</Fact>
            <Fact label="Created">{fmtDate(order.createdAt)}</Fact>
            <Fact label="Updated">{fmtDate(order.updatedAt)}</Fact>
          </dl>
        </div>
      </div>
    </aside>
  );
}
