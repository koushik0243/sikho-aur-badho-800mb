// GST invoice numbering, as the pages show it (server: invoices/invoice_number.js). An invoice
// gets its number only when it is issued — when it is paid — from one unbroken series per
// financial year (INV-2627-00001, …). An unpaid order or invoice has no number, and an issued
// invoice can never be deleted (nor its order).

const ISSUED_PAYMENT_STATUSES = ['paid', 'refunded'];

/** True once an invoice has been issued: it has a number, or it was paid (or later refunded). */
export const isInvoiceIssued = (invoice) =>
  Boolean(invoice?.invoice_no) || ISSUED_PAYMENT_STATUSES.includes(String(invoice?.payment_status || '').toLowerCase());

/** The invoice number to show: the number, or "Not issued yet" for an unpaid invoice. */
export const invoiceNoText = (invoice) => invoice?.invoice_no || (isInvoiceIssued(invoice) ? '—' : 'Not issued yet');

/** Why the Delete action isn't offered for an issued invoice / an order with one. */
export const ISSUED_DELETE_HINT = "Issued invoices can't be deleted: GST rules require them to stay on record. Cancel one with a credit note instead.";

// An issued invoice is canceled with a credit note (its own series CN-2627-00001, …); it stays
// on record, marked cancelled.

/** True when the invoice was canceled with a credit note. */
export const isCreditNoted = (invoice) => Boolean(invoice?.credit_note_no);

/** True when an invoice can still be canceled with a credit note: issued, and not canceled yet. */
export const canIssueCreditNote = (invoice) => isInvoiceIssued(invoice) && !isCreditNoted(invoice);

// Numbers from the current series: INV-2627-00042. Anything else (INV-1795096570681-2487…)
// was given by the older numbering and is kept as it was printed — shown as "Legacy".
const SERIES_NO = /^INV-\d{4}-\d{5}$/;

/** True for an invoice number from the older numbering (not the INV-YYYY-NNNNN series). */
export const isLegacyInvoiceNo = (invoiceNo) => Boolean(invoiceNo) && !SERIES_NO.test(String(invoiceNo));

export const LEGACY_NO_HINT = 'Numbered by the older system, before the INV-YYYY-NNNNN series. Kept as issued.';
