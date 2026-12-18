import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkoutOutcome, methodSlugForRazorpay, paymentErrorFrom, paymentErrorText, reportedFailure,
} from '../orders/checkout_outcome.js';
import { creditNoteSeq, formatCreditNoteNo } from '../invoices/invoice_number.js';
import { modeForMethod } from '../payment_methods/payment_mode.js';
import { invoicePaymentMethod } from '../orders/order.course_purchase.js';
import { purchaseCounts, summarizeSeat } from '../course_seats/course_seat.service.js';

// ── C22 / G1: a failed gateway payment is 'failed', an abandoned checkout 'canceled' ────────
const failedNetbanking = {
  id: 'pay_F1', status: 'failed', method: 'netbanking',
  error_code: 'BAD_REQUEST_ERROR', error_description: 'Payment failed at the bank',
  error_reason: 'payment_failed', error_source: 'bank', error_step: 'payment_authorization',
};

test('a failed attempt makes the checkout failed, with Razorpay\'s error code', () => {
  const { outcome, error } = checkoutOutcome([failedNetbanking]);
  assert.equal(outcome, 'failed');
  assert.equal(error.code, 'BAD_REQUEST_ERROR');
  assert.equal(error.reason, 'payment_failed');
  assert.equal(error.payment_id, 'pay_F1');
  assert.equal(error.reported_by, 'razorpay');
});

test('no payment attempt at all is an abandoned (canceled) checkout', () => {
  assert.deepEqual(checkoutOutcome([]), { outcome: 'canceled', error: null });
});

test('a payment that went through wins over an earlier failed attempt', () => {
  const { outcome } = checkoutOutcome([{ id: 'pay_OK', status: 'captured' }, failedNetbanking]);
  assert.equal(outcome, 'paid');
  assert.equal(checkoutOutcome([{ status: 'authorized' }]).outcome, 'paid');
});

test('when Razorpay cannot be asked, the browser\'s report decides; nothing reported = canceled', () => {
  const reported = reportedFailure({ code: 'BAD_REQUEST_ERROR', description: 'Declined', metadata: { payment_id: 'pay_X' } });
  const got = checkoutOutcome(null, reported);
  assert.equal(got.outcome, 'failed');
  assert.equal(got.error.payment_id, 'pay_X');
  assert.equal(got.error.reported_by, 'browser');
  assert.equal(checkoutOutcome(null, null).outcome, 'canceled');
});

test('a browser report is cleaned: control characters removed, long text cut, junk ignored', () => {
  const got = reportedFailure({ code: 'X\u0000Y', description: 'a'.repeat(1000) });
  assert.equal(got.code, 'X Y');
  assert.equal(got.description.length, 300);
  assert.equal(reportedFailure('nope'), null);
  assert.equal(reportedFailure({ unrelated: 1 }), null);
});

test('the failure text names the reason and the code', () => {
  assert.equal(paymentErrorText(paymentErrorFrom(failedNetbanking)), 'Payment failed at the bank (BAD_REQUEST_ERROR)');
  assert.equal(paymentErrorText({ reason: 'payment_cancelled' }), 'payment cancelled');
  assert.equal(paymentErrorText(null), '');
});

// ── C4 / A3: credit notes have their own series ────────────────────────────────────────────
test('credit note numbers: CN-<year>-<5 digits>, and read back', () => {
  assert.equal(formatCreditNoteNo('2627', 7), 'CN-2627-00007');
  assert.equal(creditNoteSeq('CN-2627-00007', '2627'), 7);
  assert.equal(creditNoteSeq('CN-2627-00007', '2526'), null);
  assert.equal(creditNoteSeq('INV-2627-00007'), null);
});

// ── C9: each order's row adds up ───────────────────────────────────────────────────────────
test('one purchase: bought = assigned + available + revoked', () => {
  const [batch] = summarizeSeat({ batches: [{ orderId: 'o1', learners: 10, remaining: 4, revoked: 0, purchasedAt: new Date() }] }).batches;
  const counts = purchaseCounts(batch);
  assert.deepEqual([counts.bought, counts.assigned, counts.available, counts.revoked], [10, 6, 4, 0]);
  const [revoked] = summarizeSeat({ batches: [{ orderId: 'o2', learners: 10, remaining: 0, revoked: 7, purchasedAt: new Date() }] }).batches;
  assert.equal(purchaseCounts(revoked).assigned, 3);
});

// ── A5–A7: one payment method list ─────────────────────────────────────────────────────────
test('Razorpay methods map to the master list; others are recorded as Razorpay', () => {
  assert.equal(methodSlugForRazorpay('netbanking'), 'netbanking');
  assert.equal(methodSlugForRazorpay('UPI'), 'upi');
  assert.equal(methodSlugForRazorpay('emi'), 'card');
  assert.equal(methodSlugForRazorpay('paylater'), 'razorpay');
  assert.equal(methodSlugForRazorpay(undefined), 'razorpay');
});

test('a master-list method decides online / offline', () => {
  assert.equal(modeForMethod('upi'), 'online');
  assert.equal(modeForMethod('cheque'), 'offline');
  assert.equal(modeForMethod('some_new_method'), 'offline');
});

test('the invoice records the order\'s method, falling back for older orders', () => {
  assert.equal(invoicePaymentMethod({ payment_method: 'upi', payment_mode: 'online' }), 'upi');
  assert.equal(invoicePaymentMethod({ razorpay_payment_id: 'pay_1' }), 'razorpay');
  assert.equal(invoicePaymentMethod({ payment_mode: 'offline' }), 'offline');
  assert.equal(invoicePaymentMethod({}), 'none');
});
