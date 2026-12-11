import mongoose from "mongoose";
import { nextOrderNumbers } from "./order_number.js";
const Schema = mongoose.Schema;

// One purchased course in a course order: a snapshot of the title and price at checkout,
// so the order keeps showing what was paid even if the course changes later.
const OrderItemSchema = new Schema({
  courseId:   { type: Schema.Types.ObjectId, ref: 'Course', required: true },
  title:      { type: String, required: true },
  unit_price: { type: Number, required: true, min: 0 },   // price per learner (Rs.)
  learners:   { type: Number, required: true, min: 1 },
  line_total: { type: Number, required: true, min: 0 },   // unit_price × learners
  // The course's expiration days at checkout (null = these learners never expire), and when
  // they expire: the purchase time + that many days, to the second (set when the order is
  // carried out). After it, the learners not yet used can't be assigned.
  expiration_days: { type: Number, default: null, min: 1 },
  expires_at:      { type: Date, default: null },
}, { _id: false });

// Who the order (and its invoice) is billed to (order.billing.js): entered by the super admin
// when placing the order for an organization, or by the store owner at their cart before
// paying. Older cart orders have none: their invoice is billed to the organization's saved
// details. `shipping` (same fields, no po_number) is the shipping address; cart orders have it.
const BillingSchema = new Schema({
  name:      { type: String, default: null },
  gst_no:    { type: String, default: null },   // GSTIN; empty for an unregistered buyer
  email:     { type: String, default: null },
  phone:     { type: String, default: null },
  address1:  { type: String, default: null },
  address2:  { type: String, default: null },
  city:      { type: String, default: null },
  state:     { type: String, default: null },   // place of supply: decides CGST + SGST or IGST
  country:   { type: String, default: null },
  pincode:   { type: String, default: null },
  po_number: { type: String, default: null },   // the buyer's purchase order / reference no.
}, { _id: false });

// Who placed the order (_helpers/createdBy.js): a snapshot, so it still reads right later.
const CreatedBySchema = new Schema({
  user_id:   { type: Schema.Types.ObjectId, ref: 'User', default: null },
  name:      { type: String, default: null },
  email:     { type: String, default: null },
  user_type: { type: String, default: null },
  role:      { type: String, default: null },   // "Super admin", "Store owner"
  via_name:  { type: String, default: null },   // the super admin, when working inside a store owner's account
}, { _id: false });

const OrderSchema = new Schema({
  // Order number and its matching invoice number (order_number.js): ORD-2627-00042 and
  // INV-2627-00042. Given when the order is saved the first time; invoice_no is the number its
  // invoice gets, and invoice_id / invoice_date are set once that invoice exists.
  order_no:        { type: String, default: null },
  order_seq:       { type: Number, default: null },
  financial_year:  { type: String, default: null },
  invoice_no:      { type: String, default: null },
  invoice_id:      { type: Schema.Types.ObjectId, ref: 'Invoice', default: null },
  invoice_date:    { type: Date, default: null },
  created_by:      { type: CreatedBySchema, default: null },
  // Anything else given with the order besides the discount (e.g. "2 extra learners free"),
  // entered by the super admin; shown on the order and its invoice.
  benefits_note:   { type: String, default: null, maxlength: 500 },
  organizer_id:    { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  // 'credit': a credit package (credit_id). 'course': courses bought from the store
  // owner's cart (items). Older orders have no order_type and are credit orders.
  order_type:      { type: String, enum: ['credit', 'course'], default: 'credit' },
  credit_id:       { type: Schema.Types.ObjectId, ref: 'Credit', required: function () { return this.order_type !== 'course'; } },
  items:           { type: [OrderItemSchema], default: undefined },
  // The order's total amount (Rs.) — what was charged. For course orders: the sum of the
  // items' line totals plus GST (gst_amount), if any.
  credit_amount:   { type: Number, required: true, default: 0 },
  // GST on a course order: the rate (0.18 = 18%) and the amount (Rs.) included in
  // credit_amount. 0 for orders without GST (older orders, super admin purchases).
  gst_rate:        { type: Number, default: 0, min: 0 },
  gst_amount:      { type: Number, default: 0, min: 0 },
  // The GST's two parts (rates as fractions, amounts in Rs.); gst_* are their sums. Orders
  // from before the split have none — they are shown as half CGST, half SGST.
  cgst_rate:       { type: Number, default: null, min: 0 },
  cgst_amount:     { type: Number, default: null, min: 0 },
  sgst_rate:       { type: Number, default: null, min: 0 },
  sgst_amount:     { type: Number, default: null, min: 0 },
  // IGST instead of CGST + SGST, for an organization in another state (rate as a fraction).
  igst_rate:       { type: Number, default: null, min: 0 },
  igst_amount:     { type: Number, default: null, min: 0 },
  // Coupons have been removed. These fields only keep what older orders recorded (the
  // coupon used at checkout); discount_amount (Rs.) came off the course amount before GST, so
  // credit_amount = sum of line totals − discount_amount + gst_amount. New orders: none / 0.
  coupon_id:       { type: Schema.Types.ObjectId, default: null },
  coupon_code:     { type: String, default: null },
  coupon_name:     { type: String, default: null },
  coupon_type:     { type: String, enum: ['fixed', 'percentage', null], default: null },
  coupon_value:    { type: Number, default: null, min: 0 },
  discount_amount: { type: Number, default: 0, min: 0 },
  // A discount the super admin gave on an order they placed (order.billing.js parseDiscount):
  // 'amount' (Rs.) or 'percent' of the course amount, taken off before GST into
  // discount_amount; promo_code is only recorded (there is no coupon system any more).
  discount_type:   { type: String, enum: ['amount', 'percent', null], default: null },
  discount_value:  { type: Number, default: null, min: 0 },
  promo_code:      { type: String, default: null },
  billing:         { type: BillingSchema, default: null },
  shipping:        { type: BillingSchema, default: null },
  purchase_date:   { type: Date, default: Date.now },
  payment_gateway: { type: String, default: 'manual' },
  // Super admin "Add Organization Course": how the organization paid, and the details
  // entered (reference no., cheque/UPI details, notes). Not set for other orders.
  payment_mode:    { type: String, enum: ['online', 'offline', null], default: null },
  payment_details: { type: String, default: null, maxlength: 2000 },
  // Razorpay checkout (store owner cart): the Razorpay order created for this order, and the
  // payment that paid it. The order stays 'pending' until the payment is verified.
  razorpay_order_id:   { type: String, default: null },
  razorpay_payment_id: { type: String, default: null },
  // When the purchase was carried out (learners, courses, invoice added) — set exactly once,
  // so a payment confirmed twice (browser + webhook) is never added twice.
  fulfilled_at:    { type: Date, default: null },
  deletedAt:       { type: Date, default: null },
  status:          { type: String, enum: ['success', 'failed', 'pending', 'canceled', 'refunded'], default: 'pending' },
  createdAt:       { type: Date, default: Date.now },
  updatedAt:       { type: Date, default: Date.now },
});

// listOrder always filters by deletedAt and sorts by createdAt desc (listOrderPagination sorts
// by the clicked column, see order.list_sort.js),
// and buildQuery optionally filters by organizer_id / credit_id (foreign keys with no prior index).
// A new order takes the next order number (and so its invoice's number).
OrderSchema.pre('validate', async function () {
  if (!this.isNew || this.order_no) return;
  const n = await nextOrderNumbers(this.purchase_date || new Date());
  this.order_no = n.order_no;
  this.invoice_no = n.invoice_no;
  this.order_seq = n.order_seq;
  this.financial_year = n.financial_year;
});

OrderSchema.index({ deletedAt: 1, createdAt: -1 });
OrderSchema.index({ order_no: 1 }, { unique: true, sparse: true });
OrderSchema.index({ organizer_id: 1, deletedAt: 1 });
OrderSchema.index({ credit_id: 1, deletedAt: 1 });
// Razorpay payment confirmation / webhook finds the order by its Razorpay order id.
OrderSchema.index({ razorpay_order_id: 1 }, { sparse: true });

export default mongoose.model("Order", OrderSchema);
