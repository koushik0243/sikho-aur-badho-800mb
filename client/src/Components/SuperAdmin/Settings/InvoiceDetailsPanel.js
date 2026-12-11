'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import { withAdminKit } from '../AdminKit/AdminKit';
import sPage from './Settings.module.css';
import SignatureField from './SignatureField';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

// The seller's details printed on every tax invoice PDF (super admin and store owner).
// Same fields and formats as server/settings/invoice_company.service.js.
const GROUPS = [
  {
    title: 'Company',
    fields: [
      { key: 'company_name', label: 'Company Name', required: true, max: 100, wide: true },
      { key: 'address', label: 'Address', max: 300, wide: true, hint: 'Printed under the company name.' },
      { key: 'state', label: 'State', max: 60 },
      { key: 'state_code', label: 'State Code', max: 2, pattern: /^\d{2}$/, message: '2 digits, e.g. 09.', hint: 'GST state code, e.g. 09 for Uttar Pradesh.' },
    ],
  },
  {
    title: 'Tax',
    fields: [
      { key: 'gstin', label: 'GSTIN', max: 15, upper: true, mono: true, pattern: /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, message: '15 characters, e.g. 09ABCDE1234F1Z5.' },
      { key: 'pan', label: 'PAN', max: 10, upper: true, mono: true, pattern: /^[A-Z]{5}\d{4}[A-Z]$/, message: '10 characters, e.g. ABCDE1234F.' },
      { key: 'sac_code', label: 'SAC Code', max: 8, mono: true, pattern: /^\d{4,8}$/, message: '4 to 8 digits.', hint: 'Printed in the HSN/SAC column of every course line.' },
    ],
  },
  {
    title: 'Contact',
    fields: [
      { key: 'phone', label: 'Phone', max: 30, pattern: /^[+\d][\d\s-]{5,28}$/, message: 'Enter a valid phone number.' },
      { key: 'email', label: 'Email', max: 120, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, message: 'Enter a valid email address.' },
      { key: 'website', label: 'Website', max: 120, pattern: /^[^\s]+\.[^\s]+$/, message: 'e.g. sikhoaurbadho.com.' },
    ],
  },
  {
    title: 'Bank Details',
    fields: [
      { key: 'bank_account_name', label: "A/c Holder's Name", max: 100 },
      { key: 'bank_name', label: 'Bank Name', max: 100 },
      { key: 'bank_account_no', label: 'Account Number', max: 20, mono: true, pattern: /^\d{6,20}$/, message: '6 to 20 digits.' },
      { key: 'bank_branch', label: 'Branch', max: 100 },
      { key: 'bank_ifsc', label: 'IFSC', max: 11, upper: true, mono: true, pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/, message: '11 characters, e.g. SBIN0001234.' },
      { key: 'upi_id', label: 'UPI ID', max: 60, pattern: /^[\w.-]{2,}@[A-Za-z][\w.-]*$/, message: 'e.g. name@bank.' },
    ],
  },
  {
    title: 'Invoice Text',
    wide: true,
    fields: [
      { key: 'jurisdiction', label: 'Jurisdiction', max: 100, wide: true, hint: 'Footer: "SUBJECT TO … JURISDICTION".' },
      { key: 'declaration', label: 'Declaration', max: 500, multiline: 4 },
      { key: 'terms', label: 'Terms & Conditions', max: 1000, multiline: 6, hint: 'One term per line; they are numbered on the invoice.' },
    ],
  },
];
const FIELDS = GROUPS.flatMap(g => g.fields);
const EMPTY = Object.fromEntries(FIELDS.map(f => [f.key, '']));

function validate(values) {
  const errors = {};
  for (const f of FIELDS) {
    const value = String(values[f.key] ?? '').trim();
    if (f.required && !value) errors[f.key] = `Please enter the ${f.label.toLowerCase()}.`;
    else if (value.length > f.max) errors[f.key] = `At most ${f.max} characters.`;
    else if (value && f.pattern && !f.pattern.test(f.upper ? value.toUpperCase() : value)) errors[f.key] = f.message;
  }
  return errors;
}

const sameValues = (a, b) => FIELDS.every(f => String(a?.[f.key] ?? '') === String(b?.[f.key] ?? ''));

/** Super admin → Setting → Invoice Details: the seller's details on every tax invoice. */
export default function InvoiceDetailsPanel() {
  const [values, setValues] = useState(EMPTY);
  const [saved, setSaved] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'setting/invoice-company')
      .then(res => {
        if (cancelled) return;
        const data = { ...EMPTY, ...(res?.data || {}) };
        setValues(data);
        setSaved(data);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        toast.warning('Could not load the invoice details. Please refresh the page.');
      });
    return () => { cancelled = true; };
  }, []);

  function setField(key, value) {
    const next = { ...values, [key]: value };
    setValues(next);
    if (Object.keys(errors).length) setErrors(validate(next));
  }

  const changed = saved !== null && !sameValues(values, saved);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!changed || saving) return;
    const errs = validate(values);
    setErrors(errs);
    if (Object.keys(errs).length) {
      document.getElementById(`invoice-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const res = await apiServiceHandler('PUT', 'setting/invoice-company', values);
      const data = { ...EMPTY, ...(res?.data || values) };
      setValues(data);
      setSaved(data);
      toast.success('Invoice details saved.');
    } catch (err) {
      toast.warning(err?.message || 'Could not save the invoice details.');
    } finally {
      setSaving(false);
    }
  }

  const loading = saved === null && !loadFailed;

  return (
    <form className={`${s.panel} ${s.panelSpaced}`} onSubmit={handleSubmit} noValidate aria-labelledby="invoice-title">
      <div className={s.panelHead}>
        <span className={s.panelIcon} aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2 6a1 1 0 011-1h6a1 1 0 110 2H7a1 1 0 01-1-1zm1 3a1 1 0 100 2h6a1 1 0 100-2H7z" clipRule="evenodd" />
          </svg>
        </span>
        <div>
          <h2 id="invoice-title" className={s.panelTitle}>Invoice Details</h2>
          <p className={s.panelSub}>
            Your company&apos;s details on every tax invoice PDF, for the super admin and store owners. Blank fields print as &quot;—&quot;.
          </p>
        </div>
      </div>

      {loading || loadFailed ? (
        <p className={s.loading} role="status">
          {loadFailed ? 'Could not load the invoice details. Please refresh the page.' : 'Loading…'}
        </p>
      ) : (
        <div className={`${s.panelBody} ${s.groups}`}>
          {GROUPS.map(group => (
            <fieldset key={group.title} className={`${s.group} ${group.wide ? s.groupWide : ''}`}>
              <legend className={s.groupTitle}>{group.title}</legend>
              <div className={s.grid}>
                {group.fields.map(f => {
                  const id = `invoice-${f.key}`;
                  const msgId = `${id}-msg`;
                  const error = errors[f.key];
                  const common = {
                    id,
                    className: `${s.input} ${f.mono ? s.mono : ''}`,
                    value: values[f.key] ?? '',
                    maxLength: f.max,
                    disabled: saving,
                    'aria-invalid': Boolean(error),
                    'aria-describedby': error || f.hint ? msgId : undefined,
                    onChange: e => setField(f.key, f.upper ? e.target.value.toUpperCase() : e.target.value),
                  };
                  return (
                    <div key={f.key} className={`${s.field} ${f.wide ? s.fieldWide : ''}`}>
                      <label htmlFor={id}>
                        {f.label}{f.required && <span className={s.required}> *</span>}
                      </label>
                      {f.multiline
                        ? <textarea rows={f.multiline} {...common} className={`${s.input} ${s.textarea}`} />
                        : <input type="text" autoComplete="off" spellCheck={false} {...common} />}
                      {error
                        ? <p id={msgId} className={s.errorMsg}>{error}</p>
                        : f.hint ? <p id={msgId} className={s.hint}>{f.hint}</p> : null}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <fieldset className={`${s.group} ${s.groupWide}`}>
            <legend className={s.groupTitle}>Authorised Signature</legend>
            <SignatureField />
          </fieldset>
        </div>
      )}

      <div className={s.panelActions}>
        <button type="button" className={s.btnCancel} disabled={!changed || saving}
          onClick={() => { setValues(saved); setErrors({}); }}>
          Reset
        </button>
        <button type="submit" className={s.btnSave} disabled={!changed || saving}>
          {saving ? 'Saving…' : 'Save Changes'}
        </button>
      </div>
    </form>
  );
}
