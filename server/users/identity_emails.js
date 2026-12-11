// Emails for a learner changing their sign-in details (account_identity.js): the code sent
// to a new email address, and the security alerts sent after a change. Same look as the
// other platform emails (teal header, white card — e.g. "New Course Assigned"). Built from
// tables with inline styles so they render the same in Gmail, Outlook and phone mail apps.

const BRAND = '#0b7b7b';
const BRAND_SOFT = '#e8f5f5';
const INK = '#1a2b2b';
const MUTED = '#5f7272';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const esc = (text) => String(text ?? '').replace(/[&<>"']/g, ch => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/** "10 Dec 2026, 3:42 pm IST" */
export function istTime(date = new Date()) {
  return `${new Date(date).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  })} IST`;
}

// ?verify=email opens the change-email box on its code step (after signing in, if needed).
const profileUrl = (query = '') => `${String(process.env.CLIENT_URL || '').trim().replace(/\/+$/, '')}/learner/profile${query}`;

/** Label / value rows (e.g. Old email / New email / When). */
function detailRows(rows) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3ecec;border-radius:10px;border-collapse:separate;margin:0 0 22px;">
    ${rows.map(([label, value], i) => `<tr>
      <td style="padding:12px 16px;${i ? 'border-top:1px solid #eef3f3;' : ''}font-size:13px;color:${MUTED};width:38%;vertical-align:top;">${esc(label)}</td>
      <td style="padding:12px 16px;${i ? 'border-top:1px solid #eef3f3;' : ''}font-size:14px;color:${INK};font-weight:600;word-break:break-all;">${value}</td>
    </tr>`).join('')}
  </table>`;
}

function button(label, href) {
  if (!/^https?:\/\//.test(href)) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px;"><tr>
    <td style="background:${BRAND};border-radius:8px;">
      <a href="${esc(href)}" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">${esc(label)}</a>
    </td></tr></table>`;
}

/** The shared frame: hidden preview line, brand header, hero, body, footer. */
function layout({ preheader, icon, heading, body }) {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f4f6f8;font-family:${FONT};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f4f6f8;">${esc(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
        <tr><td style="background:${BRAND};padding:26px 32px;text-align:center;">
          <div style="font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.5px;">sikhø <span style="color:#a8e6e6;">aur</span> badhø</div>
          <div style="font-size:11px;color:#a8e6e6;margin-top:4px;letter-spacing:0.08em;text-transform:uppercase;">Learning Management System</div>
        </td></tr>
        <tr><td style="background:${BRAND_SOFT};padding:22px 32px;text-align:center;border-bottom:1px solid #d0eaea;">
          <div style="font-size:30px;line-height:1;margin-bottom:8px;">${icon}</div>
          <div style="font-size:19px;font-weight:700;color:${BRAND};">${esc(heading)}</div>
        </td></tr>
        <tr><td style="padding:28px 32px 8px;font-size:15px;line-height:1.6;color:${INK};">${body}</td></tr>
        <tr><td style="padding:18px 32px 26px;border-top:1px solid #eef3f3;font-size:12px;line-height:1.6;color:#8a9a9a;text-align:center;">
          This is an automated message about your account — please don’t reply to it.<br>
          © ${year} sikhø aur badhø
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

const reassurance = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
  <tr><td style="background:#f0f7f7;border-left:4px solid ${BRAND};border-radius:6px;padding:12px 16px;font-size:13.5px;color:#2f4a4a;">
    ✅ Your courses, progress and certificates stay with your account — nothing is lost.
  </td></tr></table>`;

const notYouBox = (whatToDo) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
  <tr><td style="background:#fef3f2;border:1px solid #fecdca;border-radius:10px;padding:14px 16px;font-size:13.5px;line-height:1.55;color:#7a271a;">
    <strong style="color:#b42318;">Wasn’t you?</strong> ${whatToDo}
  </td></tr></table>`;

/**
 * The code to confirm a new sign-in email (sent TO the new address). The old address is
 * not shown: if the learner mistyped, a stranger would otherwise see it.
 */
export function emailCodeMessage({ name, newEmail, code, minutes }) {
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  return {
    subject: `${code} is your code to confirm your new sign-in email`,
    html: layout({
      preheader: `Your code is ${code}. It expires in ${minutes} minutes.`,
      icon: '🔐',
      heading: 'Confirm your new email address',
      body: `
        <p style="margin:0 0 14px;">Hi ${esc(name || 'there')},</p>
        <p style="margin:0 0 20px;">You asked to sign in with <strong style="color:${BRAND};">${esc(newEmail)}</strong> from now on.
        Enter this code in the <strong>Change sign-in email</strong> box on your profile to confirm it:</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px;">
          <tr><td align="center" style="background:${BRAND_SOFT};border:2px dashed #9fd3d3;border-radius:12px;padding:20px 12px;">
            <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:${MUTED};margin-bottom:6px;">Your verification code</div>
            <div aria-label="${esc(code)}" style="font-family:'SFMono-Regular',Consolas,'Courier New',monospace;font-size:34px;font-weight:800;letter-spacing:10px;color:${INK};">${spaced}</div>
          </td></tr>
        </table>
        <p style="margin:0 0 22px;text-align:center;font-size:13px;color:${MUTED};">⏱ Expires in <strong>${minutes} minutes</strong> · can be used once</p>
        ${button('Enter the code', profileUrl('?verify=email'))}
        ${reassurance}
        <p style="margin:0 0 18px;font-size:13px;color:${MUTED};">
          <strong style="color:${INK};">Didn’t ask for this?</strong> Just ignore this email — nothing changes unless the code is entered.
          Never share this code with anyone; our team will never ask for it.
        </p>`,
    }),
  };
}

/** Security alert to the OLD address after the sign-in email changed. */
export function emailChangedMessage({ name, oldEmail, newEmail, at = new Date() }) {
  return {
    subject: 'Security alert: your sign-in email was changed',
    html: layout({
      preheader: `Your sign-in email is now ${newEmail}.`,
      icon: '🛡️',
      heading: 'Your sign-in email was changed',
      body: `
        <p style="margin:0 0 14px;">Hi ${esc(name || 'there')},</p>
        <p style="margin:0 0 18px;">The email address you use to sign in to your learning account was just changed.
        From now on, sign in with the new address.</p>
        ${detailRows([
          ['Previous email', esc(oldEmail)],
          ['New email', `<span style="color:${BRAND};">${esc(newEmail)}</span>`],
          ['Changed on', esc(istTime(at))],
        ])}
        ${reassurance}
        ${notYouBox('Contact your organisation’s administrator straight away so they can secure your account. This address will no longer receive sign-in emails.')}`,
    }),
  };
}

/** Security alert to the learner's email after the sign-in mobile number changed. */
export function phoneChangedMessage({ name, oldPhone, newPhone, at = new Date() }) {
  return {
    subject: 'Security alert: your sign-in mobile number was changed',
    html: layout({
      preheader: `You can now sign in with ${newPhone}.`,
      icon: '📱',
      heading: 'Your sign-in mobile number was changed',
      body: `
        <p style="margin:0 0 14px;">Hi ${esc(name || 'there')},</p>
        <p style="margin:0 0 18px;">The mobile number you can use to sign in to your learning account was just ${oldPhone ? 'changed' : 'added'}.</p>
        ${detailRows([
          ...(oldPhone ? [['Previous number', esc(oldPhone)]] : []),
          ['New number', `<span style="color:${BRAND};">${esc(newPhone)}</span>`],
          ['Changed on', esc(istTime(at))],
        ])}
        ${button('Review my profile', profileUrl())}
        ${reassurance}
        ${notYouBox('Change your password and contact your organisation’s administrator straight away.')}`,
    }),
  };
}
