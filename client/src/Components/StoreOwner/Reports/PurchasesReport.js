'use client';

import Link from 'next/link';
import { useReport, PeriodFields, ReportTable, Badge } from '../../SuperAdmin/Reports/ReportParts';
import { PdfActions } from '../../SuperAdmin/Reports/ReportPdf';
import { money, monthLabel, dateLabel, periodText } from '../../SuperAdmin/Reports/reportFormat';
import { ORDER_STATUS, PAYMENT_STATUS, STATUS_TONE, methodLabel } from './purchasesData';
import s from '../../SuperAdmin/Reports/Report.module.css';

const PAGE_SIZE = 20;

export default function PurchasesReport() {
  const state = useReport('purchases', {}, 'all', 'org-report');
  const { range, customInvalid, report, loading, error } = state;
  const periodDesc = periodText(range.from, range.to);

  // View PDF / Export PDF build the same file (output 'blob' for the preview, 'save' to download).
  async function buildPdf(output) {
    const { generatePurchasesPDF } = await import('../../../lib/generatePurchasesPDF');
    return generatePurchasesPDF(report, { periodText: periodDesc, output });
  }

  const t = report?.totals;
  const missing = report ? report.orders.filter(o => o.status === 'success' && !o.invoiceNo) : [];

  return (
    <div className={s.page}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>Purchases</h1>
          <p className={s.subtitle}>{report?.organization || 'My organization'} · orders and invoices · {periodDesc}</p>
        </div>
        <PdfActions title="Purchases" build={buildPdf} disabled={!report || loading} />
      </header>

      <div className={s.filters} role="group" aria-label="Report filters">
        <PeriodFields state={state} />
      </div>
      {customInvalid && <p className={s.errorText}>The start date must be on or before the end date.</p>}
      {error && <p className={s.errorText}>{error}</p>}

      {loading && !report ? <p className={s.empty}>Loading purchases…</p> : report && (
        <div className={`${s.sections} ${loading ? s.refreshing : ''}`}>
          <div>
            <section className={s.tiles} aria-label="Summary">
              <div className={`${s.tile} ${s.tileHero}`}>
                <span className={s.tileLabel}>Amount paid</span>
                <span className={s.heroValue}>{money(t.amountPaid)} <small className={s.tileSub}>{t.paidOrders} paid order{t.paidOrders === 1 ? '' : 's'}</small></span>
              </div>
              <div className={s.tile}><span className={s.tileLabel}>Orders</span><span className={s.tileValue}>{t.orders}</span></div>
              <div className={s.tile}><span className={s.tileLabel}>Invoices</span><span className={s.tileValue}>{t.invoices} <small className={s.tileSub}>{money(t.invoiced)} invoiced</small></span></div>
            </section>
            <p className={s.statusLine}>Orders, invoices and amounts below are for {periodDesc.toLowerCase() === 'all time' ? 'all time' : periodDesc}. Amount paid counts successful orders only.</p>
          </div>

          <section className={s.card} aria-labelledby="mo-h">
            <h2 id="mo-h" className={s.cardTitle}>By month</h2>
            {report.monthly.length === 0 ? <p className={s.empty}>No orders in this period.</p> : (
              <div className={s.tableWrap}>
                <table className={s.table}>
                  <thead><tr><th>Month</th><th className={s.num}>Orders</th><th className={s.num}>Paid</th></tr></thead>
                  <tbody>{report.monthly.map(m => <tr key={m.month}><td>{monthLabel(m.month)}</td><td className={s.num}>{m.orders}</td><td className={s.num}>{money(m.spent)}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </section>

          <ReportTable id="or-h" title="Orders" rows={report.orders} rowKey={r => r.id} pageSize={PAGE_SIZE}
            empty="No orders in this period."
            columns={[
              { label: 'Order', className: s.nowrap, render: r => r.orderNo || '—' },
              { label: 'Date', className: s.nowrap, render: r => dateLabel(r.date) },
              { label: 'Item', className: s.nameCell, render: r => <>{r.item}{r.detail && <span className={s.subText}>{r.detail}</span>}</> },
              { label: 'Price', align: 'right', render: r => <strong>{money(r.amount)}</strong> },
              { label: 'Payment', render: r => methodLabel(r.gateway) },
              { label: 'Status', render: r => <Badge tone={STATUS_TONE[r.status] || 'info'} label={ORDER_STATUS[r.status] || r.status} /> },
              { label: 'Invoice', className: s.nowrap, render: r => r.invoiceNo || <span className={s.subText}>No invoice</span> },
            ]} />

          <ReportTable id="in-h" title="Invoices" rows={report.invoices} rowKey={r => r.id} pageSize={PAGE_SIZE}
            empty="No invoices in this period."
            actions={t.invoices > 0 && <span className={s.cardHint}>{money(t.invoiced)} invoiced</span>}
            columns={[
              { label: 'Invoice', className: s.nowrap, render: r => <Link href={`/storeowner/invoices/${r.id}`} className={s.linkBtn}>{r.invoiceNo}</Link> },
              { label: 'Date', className: s.nowrap, render: r => dateLabel(r.date) },
              { label: 'Item', render: r => r.item },
              { label: 'Subtotal', align: 'right', render: r => money(r.subTotal) },
              { label: 'Discount', align: 'right', render: r => (r.discount ? `− ${money(r.discount)}` : '—') },
              { label: 'Tax', align: 'right', render: r => (r.tax ? money(r.tax) : '—') },
              { label: 'Total', align: 'right', render: r => <strong>{money(r.total)}</strong> },
              { label: 'Method', render: r => methodLabel(r.paymentMethod) },
              { label: 'Status', render: r => <Badge tone={STATUS_TONE[r.paymentStatus] || 'info'} label={PAYMENT_STATUS[r.paymentStatus] || r.paymentStatus} /> },
            ]}
            footer={missing.length > 0 && (
              <p className={s.note}>
                {missing.length} paid order{missing.length === 1 ? ' has' : 's have'} no invoice: {missing.map(o => `${o.item} · ${money(o.amount)} on ${dateLabel(o.date)}`).join('; ')}.
              </p>
            )} />

        </div>
      )}
    </div>
  );
}
