'use client';

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { generateInvoicePDF } from '../../../lib/generateInvoicePDF';
import vpPage from "./ViewInvoice.module.css";
import { usePaymentMethods } from '../../../lib/paymentMethods';
import { withAdminKit } from '../AdminKit/AdminKit';
import { isCourseOrder, orderItemLabel, orderNumber, createdByText } from '../../../lib/orderDisplay';
import { invoiceGstLines, gstLineLabel } from '../../../lib/gstLines';
import PurchasedCoursesBlock from './PurchasedCoursesBlock';
import {
  LEGACY_NO_HINT, invoiceNoText, isCreditNoted, isInvoiceIssued, isLegacyInvoiceNo,
} from '../../../lib/invoiceStatus';
import { formatDate } from '../../../lib/dateFormat';

// Page styles + the shared super admin look.
const vp = withAdminKit(vpPage);

const BackArrow = (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);
const PdfIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M6 2a2 2 0 00-2 2v12a2 2 0 002 2h8a2 2 0 002-2V7.414A2 2 0 0015.414 6L12 2.586A2 2 0 0010.586 2H6zm5 6a1 1 0 10-2 0v3.586l-1.293-1.293a1 1 0 10-1.414 1.414l3 3a1 1 0 001.414 0l3-3a1 1 0 00-1.414-1.414L11 11.586V8z" clipRule="evenodd" />
  </svg>
);

const PAYMENT_STATUS_BADGE = {
  paid:     vp => vp.badgePaid,
  pending:  vp => vp.badgePending,
  failed:   vp => vp.badgeFailed,
  refunded: vp => vp.badgeRefunded,
};

// The linked order's status (same labels as the Orders list).
const ORDER_STATUS_BADGE = {
  success:  { cls: 'badgeSuccess',  label: 'Success' },
  pending:  { cls: 'badgePending',  label: 'Pending' },
  failed:   { cls: 'badgeFailed',   label: 'Failed' },
  canceled: { cls: 'badgeCanceled', label: 'Canceled' },
  refunded: { cls: 'badgeRefunded', label: 'Refunded' },
};

function OrderStatusBadge({ status }) {
  const st = ORDER_STATUS_BADGE[String(status || '').toLowerCase()];
  if (st) return <span className={vp[st.cls]}>{st.label}</span>;
  return <span className={vp.badgeNeutral} style={{ textTransform: 'capitalize' }}>{status || '—'}</span>;
}

function fmtDate(val) { return formatDate(val, '—'); }

function fmtAmount(val, currency = 'INR') {
  if (val === null || val === undefined) return '—';
  const symbol = currency === 'INR' ? '₹' : (currency + ' ');
  return `${symbol}${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ViewInvoice() {
  const { labelOf: paymentMethodLabel } = usePaymentMethods();
  const router  = useRouter();
  const { id }  = useParams();
  const [invoice, setInvoice]       = useState(null);
  const [loading, setLoading]       = useState(true);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!id) return;
    apiServiceHandler('GET', `invoice/edit/${id}`)
      .then(res => setInvoice(res?.data ?? null))
      .catch(() => setInvoice(null))
      .finally(() => setLoading(false));
  }, [id]);

  async function handleGeneratePDF(creditNote = false) {
    if (!invoice) return;
    setGenerating(true);
    try { await generateInvoicePDF(invoice, { paymentMethodLabel, creditNote }); }
    finally { setGenerating(false); }
  }

  // "View Invoice": the PDF opens in a new tab. The tab is opened in the click itself (a tab
  // opened after the PDF is built would be blocked as a pop-up) and filled when the PDF is ready.
  async function handleViewPDF() {
    if (!invoice) return;
    const tab = window.open('', '_blank');
    if (!tab) return handleGeneratePDF(false);   // pop-ups blocked: download instead
    setGenerating(true);
    try { await generateInvoicePDF(invoice, { paymentMethodLabel, viewIn: tab }); }
    catch (err) { tab.close(); throw err; }
    finally { setGenerating(false); }
  }

  if (loading) return <SuperAdminShell activeSection="invoices"><p className={vp.loadingText}>Loading…</p></SuperAdminShell>;
  if (!invoice) return (
    <SuperAdminShell activeSection="invoices">
      <button className={vp.backBtn} onClick={() => router.push('/superadmin/payments/invoices')}>
        {BackArrow} Back to Invoices
      </button>
      <nav className={vp.breadcrumb}>
        <button className={vp.breadcrumbLink} onClick={() => router.push('/superadmin/payments/invoices')}>Invoices</button>
        <span className={vp.breadcrumbSep}>›</span>
        <span className={vp.breadcrumbCurr}>Not Found</span>
      </nav>
      <p className={vp.loadingText}>Invoice not found.</p>
    </SuperAdminShell>
  );

  const cur       = invoice.currency || 'INR';
  const psKey     = (invoice.payment_status || '').toLowerCase();
  const badgeCls  = PAYMENT_STATUS_BADGE[psKey] ? PAYMENT_STATUS_BADGE[psKey](vp) : vp.badgeNeutral;
  const statusText = invoice.payment_status
    ? invoice.payment_status.charAt(0).toUpperCase() + invoice.payment_status.slice(1)
    : '—';
  // An unpaid invoice has no number yet, so there is no GST invoice to download.
  const issued = Boolean(invoice.invoice_no);

  return (
    <SuperAdminShell activeSection="invoices">
      <button className={vp.backBtn} onClick={() => router.push('/superadmin/payments/invoices')}>
        {BackArrow} Back to Invoices
      </button>
      <nav className={vp.breadcrumb}>
        <button className={vp.breadcrumbLink} onClick={() => router.push('/superadmin/payments/invoices')}>Invoices</button>
        <span className={vp.breadcrumbSep}>›</span>
        <span className={vp.breadcrumbCurr}>{invoice.invoice_no || 'Invoice'}</span>
      </nav>

      <div className={vp.detailCardWide}>
        <div className={vp.detailHead}>
          <div className={vp.detailHeadLeft}>
            <div className={vp.detailAvatarAmber}>INV</div>
            <div>
              <h1 className={vp.detailTitle}>{invoice.invoice_no || `Invoice (${invoiceNoText(invoice).toLowerCase()})`}</h1>
              <div className={vp.detailBadges}>
                <span className={badgeCls}>{statusText}</span>
                {isCreditNoted(invoice) && <span className={vp.badgeFailed}>Cancelled</span>}
                {isLegacyInvoiceNo(invoice.invoice_no) && <span className={vp.badgeNeutral} title={LEGACY_NO_HINT}>Legacy number</span>}
              </div>
            </div>
          </div>
          <div className={vp.headActions}>
            {isCreditNoted(invoice) && (
              <button type="button" className={vp.btnPDF} onClick={() => handleGeneratePDF(true)} disabled={generating}>
                <PdfIcon />
                {generating ? 'Generating…' : 'Credit note PDF'}
              </button>
            )}
            <button
              type="button"
              className={vp.btnPDF}
              onClick={handleViewPDF}
              disabled={generating || !issued}
              title={issued ? undefined : 'The invoice PDF is available once the payment is received and the invoice is issued.'}
            >
              <PdfIcon />
              View Invoice
            </button>
            <button
              type="button"
              className={vp.btnPDF}
              onClick={() => handleGeneratePDF(false)}
              disabled={generating || !issued}
              title={issued ? undefined : 'The invoice PDF is available once the payment is received and the invoice is issued.'}
            >
              <PdfIcon />
              {generating ? 'Generating…' : 'Download PDF'}
            </button>
          </div>
        </div>

        {isCreditNoted(invoice) && (
          <div className={vp.creditNoteBanner} role="note">
            <strong>Cancelled with credit note {invoice.credit_note_no}</strong> on {fmtDate(invoice.credit_note_date)}.
            {invoice.credit_note_reason ? <> Reason: {invoice.credit_note_reason}</> : null}
          </div>
        )}

        <div className={vp.detailSectionsGrid}>
          {/* Organization & Order */}
          <div className={vp.sectionBlock}>
            <div className={vp.sectionTitle}>Organization &amp; Order</div>
            <div className={vp.sectionRows}>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Organization</span>
                <span className={vp.sectionValue}>{invoice.org_id?.org_name || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Org Email</span>
                <span className={vp.sectionValue}>{invoice.org_id?.org_email || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Org Phone</span>
                <span className={vp.sectionValue}>{invoice.org_id?.org_phone || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Reference</span>
                <span className={vp.sectionValueMono}>{invoice.reference_no || invoice.order_id?.reference_no || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Order No</span>
                <span className={vp.sectionValueMono}>
                  {invoice.order_id?._id
                    ? <Link href={`/superadmin/payments/orders/view/${invoice.order_id._id}`} className={vp.breadcrumbLink}>{invoice.order_no || orderNumber(invoice.order_id)}</Link>
                    : (invoice.order_no || '—')}
                </span>
              </div>
              {invoice.order_id && (
                <div className={vp.sectionRow}>
                  <span className={vp.sectionLabel}>Order Status</span>
                  <span className={vp.sectionValue}><OrderStatusBadge status={invoice.order_id.status} /></span>
                </div>
              )}
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Order Created By</span>
                <span className={vp.sectionValue}>{createdByText(invoice.order_id) || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>{isCourseOrder(invoice.order_id) ? 'Purchased' : 'Credit Package'}</span>
                <span className={vp.sectionValue}>{invoice.order_id ? orderItemLabel(invoice.order_id) : '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Currency</span>
                <span className={vp.sectionValue}>{cur}</span>
              </div>
            </div>
          </div>

          {/* Amounts */}
          <div className={vp.sectionBlock}>
            <div className={vp.sectionTitle}>Amounts</div>
            <div className={vp.sectionRows}>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Sub Total</span>
                <span className={vp.sectionValue}>{fmtAmount(invoice.sub_total, cur)}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Discount</span>
                <span className={vp.sectionValue}>{fmtAmount(invoice.discount, cur)}</span>
              </div>
              {(invoice.promo_code || invoice.coupon_code) && (
                <div className={vp.sectionRow}>
                  <span className={vp.sectionLabel}>Promo Code</span>
                  <span className={vp.sectionValue}>{invoice.promo_code || invoice.coupon_code}</span>
                </div>
              )}
              {invoiceGstLines(invoice).map((line) => (
                <div className={vp.sectionRow} key={line.key}>
                  <span className={vp.sectionLabel}>{gstLineLabel(line)}</span>
                  <span className={vp.sectionValue}>{fmtAmount(line.amount, cur)}</span>
                </div>
              ))}
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Total Amount</span>
                <span className={vp.sectionValueEmph}>{fmtAmount(invoice.total_amount, cur)}</span>
              </div>
            </div>
          </div>

          {/* Payment Info */}
          <div className={vp.sectionBlock}>
            <div className={vp.sectionTitle}>Payment Info</div>
            <div className={vp.sectionRows}>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Payment Method</span>
                <span className={vp.sectionValue}>{paymentMethodLabel(invoice.payment_method)}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Transaction ID</span>
                <span className={vp.sectionValueMono}>{invoice.transaction_id || '—'}</span>
              </div>
              {invoice.payment_details && (
                <div className={vp.sectionRow}>
                  <span className={vp.sectionLabel}>Payment Details</span>
                  <span className={vp.sectionValue} style={{ whiteSpace: 'pre-wrap' }}>{invoice.payment_details}</span>
                </div>
              )}
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Payment Date</span>
                <span className={vp.sectionValue}>{fmtDate(invoice.payment_date)}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Invoice Date</span>
                <span className={vp.sectionValue}>{isInvoiceIssued(invoice) ? fmtDate(invoice.issued_at || invoice.createdAt) : 'Not issued yet'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Created</span>
                <span className={vp.sectionValue}>{fmtDate(invoice.createdAt)}</span>
              </div>
            </div>
          </div>

          {/* Billing Details */}
          <div className={vp.sectionBlock}>
            <div className={vp.sectionTitle}>Billing Details</div>
            <div className={vp.sectionRows}>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Name</span>
                <span className={vp.sectionValue}>{invoice.bill_name || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Email</span>
                <span className={vp.sectionValue}>{invoice.bill_email || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Phone</span>
                <span className={vp.sectionValue}>{invoice.bill_phone || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>GST No</span>
                <span className={vp.sectionValue}>{invoice.bill_gst_no || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>PO / Reference No</span>
                <span className={vp.sectionValue}>{invoice.po_number || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Address</span>
                <span className={vp.sectionValue}>{invoice.bill_addr || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>City / State</span>
                <span className={vp.sectionValue}>{[invoice.bill_city, invoice.bill_state].filter(Boolean).join(', ') || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Country</span>
                <span className={vp.sectionValue}>{invoice.bill_country || '—'}</span>
              </div>
              <div className={vp.sectionRow}>
                <span className={vp.sectionLabel}>Pincode</span>
                <span className={vp.sectionValue}>{invoice.bill_pincode || '—'}</span>
              </div>
            </div>
          </div>

          {/* Course purchase: the courses as bought (price per learner as paid, never today's price). */}
          {isCourseOrder(invoice.order_id) && <PurchasedCoursesBlock order={invoice.order_id} styles={vp} showExpiry />}
        </div>
      </div>
    </SuperAdminShell>
  );
}
