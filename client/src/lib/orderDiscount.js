// Discounts on course orders and invoices: one a super admin gave when placing an order for
// an organization (with an optional promo code), or an older order's coupon. Either way the
// amounts add up as
//   credit_amount = course amount − discount + GST.

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** The discount on a course order (0 when none). */
export const orderDiscount = (order) => Math.max(0, num(order?.discount_amount));

/**
 * A course order's course amount: the items' total before any discount and GST.
 * credit_amount = course amount − discount + GST.
 */
export function orderCourseAmount(order) {
  return round2(num(order?.credit_amount) - num(order?.gst_amount) + orderDiscount(order));
}
