'use client';

import { itemExpiry, daysAfterPurchase } from '../../../OrderCourseItems/OrderCourseItems';
import { fmtAmount, seatsText, styles as s } from './OrderParts';

/** "Expires 6 Feb 2027, 10:15 am" / "Never expires" / "Expires 30 days after purchase", or ''. */
function expiryText(item, order) {
  const expiry = itemExpiry(item, order);
  if (!expiry) return '';
  if (expiry.kind === 'date') return `Expires ${expiry.text}`;
  if (expiry.kind === 'never') return 'Never expires';
  return `Expires ${daysAfterPurchase(expiry.days)}`;
}

/** View order, step 2: the bought courses in the same table as Add order (read-only). */
export default function ViewOrderCourses({ order, items, seats }) {
  return (
    <>
      <div className={s.tableTools}>
        <span />
        <span className={s.pill}>{items.length} course{items.length === 1 ? '' : 's'} bought</span>
      </div>
      <div className={s.tableScroll}>
        {items.length === 0 ? <p className={s.tableMsg}>No courses recorded on this order.</p> : (
          <table className={s.table}>
            <thead>
              <tr>
                <th className={s.th}><span className={s.srOnly}>Row</span></th>
                <th className={s.th}>Course name</th>
                <th className={`${s.th} ${s.num} ${s.priceCol}`}>Price / seat</th>
                <th className={`${s.th} ${s.center}`}>Seats</th>
                <th className={`${s.th} ${s.num}`}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => {
                const expiry = expiryText(item, order);
                return (
                  <tr key={`${item.courseId}-${i}`} className={s.rowOn}>
                    <td className={`${s.td} ${s.footHint}`}>{i + 1}</td>
                    <td className={s.td}>
                      <span className={s.courseName}>{item.title || `Course ${i + 1}`}</span>
                      {expiry && <span className={s.courseNote}>{expiry}</span>}
                    </td>
                    <td className={`${s.td} ${s.num} ${s.priceCol}`}>{fmtAmount(item.unit_price)}</td>
                    <td className={`${s.td} ${s.center} ${s.seatsRead}`} aria-label={seatsText(item.learners)}>{item.learners}</td>
                    <td className={`${s.td} ${s.num} ${s.amount}`}>{fmtAmount(item.line_total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className={s.tableFoot}>
        <span className={s.footHint}>Seats are added to the organization when the order is paid.</span>
        <span className={s.footTotal}>{seats} learner seat{seats === 1 ? '' : 's'} in total</span>
      </div>
    </>
  );
}
