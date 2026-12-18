// What happened when a store owner's Razorpay Checkout closed without the browser seeing a
// successful payment. Razorpay's own record of the attempts decides (it can't be faked by the
// browser): a payment that went through → 'paid' (left for the webhook / confirm to complete),
// an attempt that failed → 'failed' (with Razorpay's error code), no attempt → 'canceled'.
// Only when Razorpay can't be asked is the browser's own report of a failure used.

const TEXT_MAX = 300;
const ERROR_FIELDS = ['code', 'description', 'reason', 'source', 'step', 'payment_id'];

const clean = (value) => {
    const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    return text ? text.slice(0, TEXT_MAX) : null;
};

/** True when a Razorpay payment status means the money was (or is being) taken. */
const isPaidStatus = (status) => ['authorized', 'captured'].includes(String(status || '').toLowerCase());

/**
 * The error of a failed Razorpay payment (an item from the payments list or a webhook's
 * payment entity), as stored on the order: { code, description, reason, source, step,
 * payment_id, reported_by: 'razorpay' }.
 */
export function paymentErrorFrom(payment) {
    if (!payment) return null;
    return {
        code: clean(payment.error_code),
        description: clean(payment.error_description),
        reason: clean(payment.error_reason),
        source: clean(payment.error_source),
        step: clean(payment.error_step),
        payment_id: clean(payment.id),
        reported_by: 'razorpay',
    };
}

/**
 * A failure as Checkout reported it to the browser (Razorpay's `payment.failed` event:
 * { code, description, reason, source, step, metadata: { payment_id } }), cleaned; null when
 * nothing usable was sent. Only used when Razorpay itself can't be asked.
 */
export function reportedFailure(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const out = { reported_by: 'browser' };
    for (const key of ERROR_FIELDS) out[key] = clean(key === 'payment_id' ? (raw.payment_id ?? raw.metadata?.payment_id) : raw[key]);
    return ERROR_FIELDS.some(k => out[k]) ? out : null;
}

/**
 * Decides a closed checkout.
 * @param {object[]|null} payments Razorpay's payment attempts for the order (null: couldn't ask)
 * @param {object|null} reported the browser's report of a failure (reportedFailure)
 * @returns {{ outcome: 'paid'|'failed'|'canceled', error: object|null }}
 */
export function checkoutOutcome(payments, reported = null) {
    if (Array.isArray(payments)) {
        if (payments.some(p => isPaidStatus(p?.status))) return { outcome: 'paid', error: null };
        const failed = payments.find(p => String(p?.status || '').toLowerCase() === 'failed');
        if (failed) return { outcome: 'failed', error: paymentErrorFrom(failed) };
        return { outcome: 'canceled', error: null };
    }
    return reported ? { outcome: 'failed', error: reported } : { outcome: 'canceled', error: null };
}

// Razorpay's payment methods → the payment methods master list (Payments → Manage Payment
// Method). Anything without its own entry there is recorded as 'razorpay'.
const RAZORPAY_METHODS = { card: 'card', emi: 'card', upi: 'upi', netbanking: 'netbanking', wallet: 'wallet' };

/** The master-list slug for the method a Razorpay payment was made with. */
export const methodSlugForRazorpay = (method) => RAZORPAY_METHODS[String(method || '').toLowerCase()] || 'razorpay';

/** A short sentence for people: "Payment declined by the bank (BAD_REQUEST_ERROR)". */
export function paymentErrorText(error) {
    if (!error) return '';
    const text = error.description || error.reason?.replace(/_/g, ' ') || 'The payment failed.';
    return error.code ? `${text} (${error.code})` : text;
}
