// Emails sent with notifications (same look as the course-assigned email). Every value from
// the database is HTML-escaped before it goes into the email.

export const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Absolute link into the app for an email button; '' when CLIENT_URL isn't set. */
export function appUrl(path) {
    const base = String(process.env.CLIENT_URL || '').trim().replace(/\/+$/, '');
    return base && path ? `${base}${path}` : '';
}

const rupees = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * The shared layout. `bodyHtml` must already be safe HTML (built with escapeHtml).
 * @param {{ heading: string, greetingName?: string, bodyHtml: string, cta?: { label: string, path: string } }} input
 */
export function layoutEmail({ heading, greetingName, bodyHtml, cta }) {
    const href = cta ? appUrl(cta.path) : '';
    const button = href
        ? `<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding-top:8px;">
             <a href="${escapeHtml(href)}" style="display:inline-block;background:#0b7b7b;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;padding:12px 32px;border-radius:8px;">${escapeHtml(cta.label)}</a>
           </td></tr></table>`
        : '';
    return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
        <tr><td style="background:#0b7b7b;padding:28px 40px;text-align:center;">
          <div style="font-size:22px;font-weight:800;color:#ffffff;">sikhø <span style="color:#a8e6e6;">aur</span> badhø</div>
        </td></tr>
        <tr><td style="background:#e8f5f5;padding:20px 40px;text-align:center;border-bottom:1px solid #d0eaea;">
          <div style="font-size:18px;font-weight:700;color:#0b7b7b;">${escapeHtml(heading)}</div>
        </td></tr>
        <tr><td style="padding:32px 40px;font-size:14px;color:#1a2b2b;line-height:1.7;">
          ${greetingName ? `<p style="margin:0 0 16px;">Hi <strong>${escapeHtml(greetingName)}</strong>,</p>` : ''}
          ${bodyHtml}
          ${button}
        </td></tr>
        <tr><td style="background:#f9fbfb;border-top:1px solid #e8edf0;padding:18px 40px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#9aadad;">© ${new Date().getFullYear()} sikhø aur badhø — Learning Management System</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** Order lines table: course, learners, amount. */
export function orderItemsTable(items = []) {
    const rows = items.map(i => `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e8edf0;">${escapeHtml(i.title)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e8edf0;text-align:center;">${escapeHtml(i.learners)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e8edf0;text-align:right;">${escapeHtml(rupees(i.line_total))}</td>
      </tr>`).join('');
    return `<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #c8e8e8;border-radius:8px;margin:0 0 20px;font-size:13px;">
      <tr style="background:#f0f9f9;"><th align="left" style="padding:8px 10px;">Course</th><th style="padding:8px 10px;">Learners</th><th align="right" style="padding:8px 10px;">Amount</th></tr>
      ${rows}
    </table>`;
}

export { rupees };
