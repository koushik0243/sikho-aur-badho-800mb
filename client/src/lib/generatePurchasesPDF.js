import { money, monthLabel, dateLabel, todayYMD } from '../Components/SuperAdmin/Reports/reportFormat';
import { ORDER_STATUS, PAYMENT_STATUS, methodLabel } from '../Components/StoreOwner/Reports/purchasesData';
import { createReportPdf } from './reportPdf';

const rs = v => money(v, 'Rs.');
const STATUS_RGB = { Paid: [21, 128, 61], Pending: [180, 83, 9], Failed: [185, 28, 28] };
const dash = v => (v === '—' ? '-' : v);

/**
 * Builds the Purchases report (the same data as the page) as an A4 PDF; output 'save' (default) downloads it, 'blob' returns { blob, filename }.
 * @param {object} report response of GET /org-report/purchases
 * @param {{ periodText: string }} opts
 */
export async function generatePurchasesPDF(report, { periodText, output } = {}) {
  const pdf = await createReportPdf({
    title: 'Purchases',
    subtitle: `${report.organization}   |   ${periodText}`,
    rightLines: [`Generated ${dateLabel(report.generatedAt || new Date())}`],
  });
  const t = report.totals;

  pdf.tiles([
    ['Amount paid', rs(t.amountPaid)],
    ['Paid orders', String(t.paidOrders)],
    ['Orders', String(t.orders)],
    ['Invoiced', `${rs(t.invoiced)} (${t.invoices})`],
  ]);
  pdf.note(`Orders, invoices and amounts are for ${periodText === 'All time' ? 'all time' : periodText}. Amount paid counts successful orders only.`);

  pdf.section('By month');
  pdf.table(
    [{ label: 'Month', width: 60 }, { label: 'Orders', width: 40, align: 'right' }, { label: 'Paid', align: 'right' }],
    report.monthly.map(m => [monthLabel(m.month), String(m.orders), rs(m.spent)]),
    'No orders in this period.',
  );

  pdf.section('Orders');
  pdf.table(
    [{ label: 'Order', width: 34, wrap: true }, { label: 'Date', width: 22 }, { label: 'Item', width: 50, wrap: true }, { label: 'Price', width: 24, align: 'right' },
      { label: 'Payment', width: 18 }, { label: 'Status', width: 16, color: v => STATUS_RGB[v] }, { label: 'Invoice', wrap: true }],
    report.orders.map(o => [o.orderNo || '-', dateLabel(o.date), o.detail ? `${o.item} (${o.detail})` : o.item, rs(o.amount), dash(methodLabel(o.gateway)), ORDER_STATUS[o.status] || o.status, o.invoiceNo || 'No invoice']),
    'No orders in this period.',
  );

  pdf.section('Invoices');
  pdf.table(
    [{ label: 'Invoice', width: 44, wrap: true }, { label: 'Date', width: 24 }, { label: 'Item', width: 30, wrap: true }, { label: 'Subtotal', width: 22, align: 'right' },
      { label: 'Tax', width: 16, align: 'right' }, { label: 'Total', width: 22, align: 'right' }, { label: 'Method', width: 16 }, { label: 'Status', color: v => STATUS_RGB[v] }],
    report.invoices.map(i => [i.invoiceNo, dateLabel(i.date), i.item, rs(i.subTotal), i.tax ? rs(i.tax) : '-', rs(i.total), dash(methodLabel(i.paymentMethod)), PAYMENT_STATUS[i.paymentStatus] || i.paymentStatus]),
    'No invoices in this period.',
  );
  const missing = report.orders.filter(o => o.status === 'success' && !o.invoiceNo);
  if (missing.length) pdf.note(`${missing.length} paid order${missing.length === 1 ? ' has' : 's have'} no invoice: ${missing.map(o => `${o.item}, ${rs(o.amount)} on ${dateLabel(o.date)}`).join('; ')}.`);

  return pdf.save(`purchases_${report.period?.from || 'all-time'}_to_${report.period?.to || todayYMD()}.pdf`, output);
}
