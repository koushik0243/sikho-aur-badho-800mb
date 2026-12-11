import mongoose from "mongoose";
const Schema = mongoose.Schema;

const InvoiceSchema = new Schema({
  org_id:          { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  order_id:        { type: Schema.Types.ObjectId, ref: 'Order', required: true },
  // Same number as its order's (orders/order_number.js): INV-2627-00042 ↔ ORD-2627-00042.
  // Set when the invoice is saved the first time (from its order), never from the request.
  invoice_no:      { type: String, unique: true, sparse: true },
  order_no:        { type: String, default: null },
  // The number it had before order-matched numbering (scripts/backfill-order-numbers.mjs --renumber-invoices).
  previous_invoice_no: { type: String, default: null },
  // Copied from the order: anything given besides the discount.
  benefits_note:   { type: String, default: null },

  currency:        { type: String, default: 'INR' },
  sub_total:       { type: Number, default: 0 },
  discount:        { type: Number, default: 0 },
  // Older invoices only: the coupon that gave `discount` (coupons have been removed).
  coupon_code:     { type: String, default: null },
  // The promo code recorded with a discount the super admin gave (shown next to Discount).
  promo_code:      { type: String, default: null },
  // The buyer's purchase order / reference no. ("Buyer's Order No." on the invoice).
  po_number:       { type: String, default: null },
  tax:             { type: Number, default: 0 },
  // tax's two parts: CGST and SGST (rates as percents, e.g. 9; amounts in Rs.). Invoices
  // from before the split have none — they are shown as half CGST, half SGST.
  cgst_percent:    { type: Number, default: null, min: 0 },
  cgst_amount:     { type: Number, default: null, min: 0 },
  sgst_percent:    { type: Number, default: null, min: 0 },
  sgst_amount:     { type: Number, default: null, min: 0 },
  // IGST instead of CGST + SGST (inter-state): percent and amount.
  igst_percent:    { type: Number, default: null, min: 0 },
  igst_amount:     { type: Number, default: null, min: 0 },
  total_amount:    { type: Number, default: 0 },

  payment_status:  { type: String, enum: ['pending', 'paid', 'failed', 'refunded'], default: 'pending' },
  payment_method:  { type: String, default: null },
  // Free-text payment details entered by the super admin for a course purchase.
  payment_details: { type: String, default: null },
  transaction_id:  { type: String, default: null },
  payment_date:    { type: Date, default: null },

  bill_name:       { type: String, default: null },
  bill_email:      { type: String, default: null },
  bill_phone:      { type: String, default: null },
  bill_addr:       { type: String, default: null },
  bill_city:       { type: String, default: null },
  bill_state:      { type: String, default: null },
  bill_country:    { type: String, default: null },
  bill_pincode:    { type: String, default: null },
  bill_gst_no:     { type: String, default: null },

  ship_name:       { type: String, default: null },
  ship_email:      { type: String, default: null },
  ship_phone:      { type: String, default: null },
  ship_addr:       { type: String, default: null },
  ship_city:       { type: String, default: null },
  ship_state:      { type: String, default: null },
  ship_country:    { type: String, default: null },
  ship_pincode:    { type: String, default: null },
  ship_gst_no:     { type: String, default: null },

  deletedAt:       { type: Date, default: null },
  status:          { type: String, enum: ['active', 'inactive'], default: 'active' },
  createdAt:       { type: Date, default: Date.now },
  updatedAt:       { type: Date, default: Date.now },
});

// listInvoice always filters by deletedAt and sorts by createdAt desc (listInvoicePagination
// sorts by the clicked column, see orders/order.list_sort.js),
// and buildQuery optionally filters by org_id / order_id (foreign keys with no prior index).
InvoiceSchema.index({ deletedAt: 1, createdAt: -1 });
InvoiceSchema.index({ org_id: 1, deletedAt: 1 });
InvoiceSchema.index({ order_id: 1, deletedAt: 1 });

const conflict = (message) => Object.assign(new Error(message), { statusCode: 409 });

// A new invoice takes its order's number (one invoice per order) and records the order number;
// once saved, the order records the invoice. An order from before numbering gets its number now.
InvoiceSchema.pre('validate', async function () {
  if (!this.isNew) return;
  const Order = mongoose.model('Order');
  const Invoice = mongoose.model('Invoice');
  let order = this.order_id ? await Order.findById(this.order_id).select('order_no invoice_no benefits_note purchase_date').lean() : null;
  if (!order) throw Object.assign(new Error('The order for this invoice was not found.'), { statusCode: 400 });
  const existing = await Invoice.findOne({ order_id: order._id, deletedAt: null }).select('invoice_no').lean();
  if (existing) throw conflict(`Order ${order.order_no || ''} already has invoice ${existing.invoice_no || ''}.`.replace(/\s+/g, ' '));
  if (!order.order_no) {
    const { nextOrderNumbers } = await import('../orders/order_number.js');
    const n = await nextOrderNumbers(order.purchase_date || new Date());
    await Order.updateOne({ _id: order._id }, { $set: { order_no: n.order_no, invoice_no: n.invoice_no, order_seq: n.order_seq, financial_year: n.financial_year } });
    order = { ...order, ...n };
  }
  // A deleted invoice keeps its number: a new one for the same order gets -R2, -R3, …
  const base = order.invoice_no || String(order.order_no).replace(/^ORD-/, 'INV-');
  let candidate = base;
  for (let r = 2; await Invoice.exists({ invoice_no: candidate }); r += 1) candidate = `${base}-R${r}`;
  this.invoice_no = candidate;
  this.order_no = order.order_no;
  if (this.benefits_note == null && order.benefits_note) this.benefits_note = order.benefits_note;
});

InvoiceSchema.post('save', async function (doc) {
  if (!doc.order_id || doc.deletedAt) return;
  await mongoose.model('Order').updateOne(
    { _id: doc.order_id },
    { $set: { invoice_id: doc._id, invoice_no: doc.invoice_no, invoice_date: doc.createdAt || new Date() } },
  );
});

const InvoiceModel = mongoose.model("Invoice", InvoiceSchema);

// Drop the stale invoiceNumber_1 index left over from the previous schema.
// Runs once after the MongoDB connection is ready; silently ignored if already gone.
mongoose.connection.once('open', () => {
    InvoiceModel.collection.dropIndex('invoiceNumber_1').catch(() => {});
});

export default InvoiceModel;
