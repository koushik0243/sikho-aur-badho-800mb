import apiServiceHandler, { clearGetCache } from '../../../service/apiService';

// Add / Edit Organization: is the organization name, the owner's email or WhatsApp No
// already used by someone else? Checked before anything is saved (QA B2), so the form
// shows the problem under the field instead of creating half an organization. The server
// checks again when saving (409 with the field it is about: fieldErrorFrom below).

export const ORG_NAME_TAKEN = 'An organization with this name already exists.';
export const EMAIL_TAKEN = 'Another account already uses this email address.';
export const WHATSAPP_TAKEN = 'Another account already uses this WhatsApp number.';

// The server's field names → this form's error keys.
const FORM_FIELD = { org_name: 'org_name', email: 'owner_email', whatsapp_no: 'owner_whatsapp' };

/** A refusal from the server about one field → { [form error key]: message }, or null. */
export function fieldErrorFrom(err) {
  const key = FORM_FIELD[err?.field];
  return key ? { [key]: err.message } : null;
}

const TAKEN_MESSAGES = new Set([ORG_NAME_TAKEN, EMAIL_TAKEN, WHATSAPP_TAKEN]);

/**
 * Checks one field when the user leaves it and shows or clears its "already used" message
 * (other messages under the field are left alone).
 * @param {(update: (prev: object) => object) => void} setErrors
 * @param {'org_name'|'owner_email'|'owner_whatsapp'} key
 * @param {object} values as for orgFormConflicts
 */
export async function checkTakenOnBlur(setErrors, key, values) {
  const taken = await orgFormConflicts(values);
  setErrors(prev => {
    if (taken[key]) return { ...prev, [key]: taken[key] };
    if (!TAKEN_MESSAGES.has(prev[key])) return prev;
    const { [key]: _cleared, ...rest } = prev;
    return rest;
  });
}

const query = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();

/**
 * @param {{ orgName?: string, orgId?: string, email?: string, whatsapp?: string, ownerUserId?: string }} values
 *   only the values given are checked; orgId / ownerUserId are the records being edited
 * @returns {Promise<Record<string, string>>} form error key → message ({} when all are free)
 */
export async function orgFormConflicts({ orgName, orgId, email, whatsapp, ownerUserId }) {
  clearGetCache(); // fresh answers, not a minute-old cached one
  const errors = {};
  const checks = [];
  if (orgName?.trim()) {
    checks.push(apiServiceHandler('GET', `organization/check?${query({ name: orgName.trim(), excludeId: orgId })}`)
      .then(res => { if (res?.data?._id) errors.org_name = ORG_NAME_TAKEN; }));
  }
  if (email?.trim() || whatsapp) {
    checks.push(apiServiceHandler('GET', `user/admin/check-exists?${query({ email: email?.trim().toLowerCase(), whatsapp_no: whatsapp, excludeUserId: ownerUserId })}`)
      .then(res => {
        if (res?.data?.emailExists) errors.owner_email = EMAIL_TAKEN;
        if (res?.data?.whatsappExists) errors.owner_whatsapp = WHATSAPP_TAKEN;
      }));
  }
  // A failed check doesn't block saving: the server checks again and says what is wrong.
  await Promise.all(checks.map(p => p.catch(() => {})));
  return errors;
}
