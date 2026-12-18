import mongoose from "mongoose";
import { orderInvoiceBlocker } from "./invoice_number.js";
const Schema = mongoose.Schema;

const InvoiceSchema = new Schema({
  org_id:          { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  order_id:        { type: Schema.Types.ObjectId, ref: 'Order', required: true },
  // The invoice's own number from the gap-free GST series (invoice_number.js): INV-2627-00042.
  // Given only when the invoice is issued (paid), never from the request; an unpaid invoice
  // has none (the field is left out, not null, so the sparse unique index skips it).
  invoice_no:      { type: String, unique: true, sparse: true },
  // When it was issued (got its number): the invoice date.
  issued_at:       { type: Date, default: null },
  order_no:        { type: String, default: null },
  // The common reference of the invoice and its order (orders/order_reference.js).
  reference_no:    { type: String, default: null },
  // The number it had before (older numbering; scripts/fix-invoice-numbering.mjs --renumber-legacy).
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

  // Canceled with a credit note (invoice_number.js issueCreditNote): its own number from the
  // credit note series (CN-2627-00001; left out until given, like invoice_no), when, and why.
  // The invoice stays on record (status 'cancelled').
  credit_note_no:     { type: String, unique: true, sparse: true },
  credit_note_date:   { type: Date, default: null },
  credit_note_reason: { type: String, default: null, maxlength: 500 },

  deletedAt:       { type: Date, default: null },
  status:          { type: String, enum: ['active', 'inactive', 'cancelled'], default: 'active' },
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

// A new invoice belongs to one order (one live invoice per order) and records the order
// number; once saved, the order records the invoice. It is saved WITHOUT a number: the number
// is given by issueInvoiceNumber (invoice_number.js) once it is paid, so a paid invoice can't
// be made for an order that was never paid for. An order from before numbering gets its order
// number now.
InvoiceSchema.pre('validate', async function () {
  if (!this.isNew) return;
  this.invoice_no = undefined;
  this.issued_at = null;
  const Order = mongoose.model('Order');
  const Invoice = mongoose.model('Invoice');
  let order = this.order_id ? await Order.findById(this.order_id).select('order_no reference_no benefits_note purchase_date status deletedAt').lean() : null;
  if (!order) throw Object.assign(new Error('The order for this invoice was not found.'), { statusCode: 400 });
  const existing = await Invoice.findOne({ order_id: order._id, deletedAt: null }).select('invoice_no').lean();
  if (existing) {
    throw conflict(`Order ${order.order_no || ''} already has ${existing.invoice_no ? `invoice ${existing.invoice_no}` : 'an invoice (not paid yet)'}.`.replace(/\s+/g, ' '));
  }
  if (this.payment_status === 'paid') {
    const blocker = orderInvoiceBlocker(order);
    if (blocker) throw conflict(blocker);
  }
  if (!order.order_no) {
    const { nextOrderNumbers } = await import('../orders/order_number.js');
    const n = await nextOrderNumbers(order.purchase_date || new Date());
    await Order.updateOne({ _id: order._id }, { $set: { order_no: n.order_no, order_seq: n.order_seq, financial_year: n.financial_year } });
    order = { ...order, ...n };
  }
  this.order_no = order.order_no;
  if (!order.reference_no) {
    const { newReferenceNo } = await import('../orders/order_reference.js');
    order = { ...order, reference_no: newReferenceNo() };
    await Order.updateOne({ _id: order._id, reference_no: null }, { $set: { reference_no: order.reference_no } });
  }
  this.reference_no = order.reference_no;
  if (this.benefits_note == null && order.benefits_note) this.benefits_note = order.benefits_note;
});

// The order records its invoice; its invoice number and date only once the invoice is issued.
InvoiceSchema.post('save', async function (doc) {
  if (!doc.order_id || doc.deletedAt) return;
  const set = { invoice_id: doc._id };
  if (doc.invoice_no) Object.assign(set, { invoice_no: doc.invoice_no, invoice_date: doc.issued_at || doc.createdAt || new Date() });
  await mongoose.model('Order').updateOne({ _id: doc.order_id }, { $set: set });
});

const InvoiceModel = mongoose.model("Invoice", InvoiceSchema);

// Drop the stale invoiceNumber_1 index left over from the previous schema.
// Runs once after the MongoDB connection is ready; silently ignored if already gone.
mongoose.connection.once('open', () => {
    InvoiceModel.collection.dropIndex('invoiceNumber_1').catch(() => {});
});

export default InvoiceModel;
