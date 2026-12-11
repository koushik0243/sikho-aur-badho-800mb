'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { withAdminKit } from '../AdminKit/AdminKit';
import { gstSplitOn, formatGstPercent } from '../../../lib/gstLines';
import sPage from './Settings.module.css';
import InvoiceDetailsPanel from './InvoiceDetailsPanel';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

// CGST + SGST together, as the server allows (server/settings/setting.service.js).
const MAX_GST_PERCENT = 100;
const GST_INPUT_PATTERN = /^\d{0,3}(\.\d{0,2})?$/;
const EXAMPLE_AMOUNT = 1000;
const round2 = (n) => Math.round(n * 100) / 100;
const fmtRs = (n) => `Rs. ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Why a rate can't be saved, or null. */
function rateError(value, name) {
  const text = String(value ?? '').trim();
  const n = Number(text);
  if (text === '' || !Number.isFinite(n) || n < 0 || n > MAX_GST_PERCENT) return `Enter a ${name} rate from 0 to ${MAX_GST_PERCENT}.`;
  return null;
}

const TaxIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4zm2.5 4.5a1 1 0 100-2 1 1 0 000 2zm6.207-1.207a1 1 0 00-1.414-1.414l-5 5a1 1 0 101.414 1.414l5-5zM12.5 13.5a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
  </svg>
);

function RateField({ id, label, hint, value, error, disabled, onChange }) {
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label} <span className={s.required}>*</span></label>
      <div className={[s.affix, error && s.affixInvalid, disabled && s.affixDisabled].filter(Boolean).join(' ')}>
        <input id={id} className={s.input} type="text" inputMode="decimal" placeholder="9"
          value={value} disabled={disabled}
          aria-invalid={Boolean(error)} aria-describedby={`${id}-hint`}
          onChange={e => {
            const val = e.target.value.trim();
            if (GST_INPUT_PATTERN.test(val)) onChange(val);
          }} />
        <span className={s.affixText} aria-hidden="true">%</span>
      </div>
      {error
        ? <p id={`${id}-hint`} className={s.errorMsg}>{error}</p>
        : <p id={`${id}-hint`} className={s.hint}>{hint}</p>}
    </div>
  );
}

/**
 * Super admin → Setting: platform-wide GST. CGST + SGST for organizations in the company's
 * state, IGST for organizations in another state (server/settings/gst_place.js).
 */
export default function Settings() {
  const [gst, setGst] = useState({ cgst: '', sgst: '', igst: '' });
  const [saved, setSaved] = useState(null); // { cgst, sgst, igst } once loaded
  const [loadFailed, setLoadFailed] = useState(false);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'setting/gst')
      .then(res => {
        const cgst = Number(res?.data?.cgst_percent);
        const sgst = Number(res?.data?.sgst_percent);
        const igst = Number(res?.data?.igst_percent ?? cgst + sgst);
        if (![cgst, sgst, igst].every(Number.isFinite)) throw new Error('bad GST');
        if (cancelled) return;
        setGst({ cgst: String(cgst), sgst: String(sgst), igst: String(igst) });
        setSaved({ cgst, sgst, igst });
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        toast.warning('Could not load the GST rates. Please refresh the page.');
      });
    return () => { cancelled = true; };
  }, []);

  function setRate(key, val) {
    const next = { ...gst, [key]: val };
    setGst(next);
    // After a failed save, re-check as the user types, so a fixed rate (or a fixed total)
    // clears its message at once.
    if (Object.keys(errors).length) setErrors(validate(next));
  }

  function validate(values = gst) {
    const e = {};
    const cgstError = rateError(values.cgst, 'CGST');
    const sgstError = rateError(values.sgst, 'SGST');
    if (cgstError) e.cgst = cgstError;
    if (sgstError) e.sgst = sgstError;
    const igstError = rateError(values.igst, 'IGST');
    if (igstError) e.igst = igstError;
    if (!cgstError && !sgstError && Number(values.cgst) + Number(values.sgst) > MAX_GST_PERCENT) {
      e.sgst = `CGST and SGST together can be at most ${MAX_GST_PERCENT}%.`;
    }
    return e;
  }

  const rates = { cgst: round2(Number(gst.cgst) || 0), sgst: round2(Number(gst.sgst) || 0), igst: round2(Number(gst.igst) || 0) };
  const changed = saved !== null && (rates.cgst !== saved.cgst || rates.sgst !== saved.sgst || rates.igst !== saved.igst);
  const example = gstSplitOn(EXAMPLE_AMOUNT, rates.cgst, rates.sgst);
  const exampleIgst = round2(EXAMPLE_AMOUNT * (rates.igst / 100));

  async function handleSubmit(e) {
    e.preventDefault();
    if (saved === null || saving) return;
    const errs = validate();
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setErrors({});
    setSaving(true);
    try {
      const res = await apiServiceHandler('PUT', 'setting/gst', { cgst_percent: rates.cgst, sgst_percent: rates.sgst, igst_percent: rates.igst });
      const next = {
        cgst: Number(res?.data?.cgst_percent ?? rates.cgst),
        sgst: Number(res?.data?.sgst_percent ?? rates.sgst),
        igst: Number(res?.data?.igst_percent ?? rates.igst),
      };
      setSaved(next);
      setGst({ cgst: String(next.cgst), sgst: String(next.sgst), igst: String(next.igst) });
      toast.success('GST rates saved.');
    } catch (err) {
      toast.warning(err?.message || 'Could not save the GST rates.');
    } finally {
      setSaving(false);
    }
  }

  function resetForm() {
    if (!saved) return;
    setGst({ cgst: String(saved.cgst), sgst: String(saved.sgst), igst: String(saved.igst) });
    setErrors({});
  }

  const loading = saved === null && !loadFailed;

  return (
    <SuperAdminShell activeSection="platform-settings">
      <div className={s.pageHead}>
        <h1 className={s.pageTitle}>Setting</h1>
        <p className={s.pageSubtitle}>Platform-wide settings for every organization</p>
      </div>

      <form className={s.panel} onSubmit={handleSubmit} noValidate aria-labelledby="gst-title">
        <div className={s.panelHead}>
          <span className={s.panelIcon}>{TaxIcon}</span>
          <div>
            <h2 id="gst-title" className={s.panelTitle}>GST</h2>
            <p className={s.panelSub}>
              Added to the course amount on every purchase. An organization in your company&apos;s state (Invoice Details → State) pays CGST + SGST; one in another state pays IGST instead. Organizations without a state pay CGST + SGST.
            </p>
          </div>
        </div>

        {loading || loadFailed ? (
          <p className={s.loading} role="status">
            {loadFailed ? 'Could not load the GST rates. Please refresh the page.' : 'Loading…'}
          </p>
        ) : (
          <div className={`${s.panelBody} ${s.gstBody}`}>
            <div className={s.grid}>
              <RateField id="setting-cgst" label="CGST" hint="Central GST"
                value={gst.cgst} error={errors.cgst} disabled={saved === null || saving}
                onChange={val => setRate('cgst', val)} />
              <RateField id="setting-sgst" label="SGST" hint="State GST"
                value={gst.sgst} error={errors.sgst} disabled={saved === null || saving}
                onChange={val => setRate('sgst', val)} />
              <RateField id="setting-igst" label="IGST" hint="Integrated GST — organizations in another state"
                value={gst.igst} error={errors.igst} disabled={saved === null || saving}
                onChange={val => setRate('igst', val)} />
            </div>

            <div className={s.totals} aria-live="polite">
              <div className={s.total}>
                <span className={s.totalLabel}>Same state</span>
                <span className={s.totalValue}>{formatGstPercent(rates.cgst + rates.sgst)}%</span>
                <span className={s.example}>
                  On {fmtRs(EXAMPLE_AMOUNT)}: CGST {fmtRs(example.cgstAmount)} + SGST {fmtRs(example.sgstAmount)} = {fmtRs(example.gstAmount)}
                </span>
              </div>
              <div className={s.total}>
                <span className={s.totalLabel}>Other states</span>
                <span className={s.totalValue}>{formatGstPercent(rates.igst)}%</span>
                <span className={s.example}>On {fmtRs(EXAMPLE_AMOUNT)}: IGST {fmtRs(exampleIgst)}</span>
              </div>
            </div>
          </div>
        )}

        <div className={s.panelActions}>
          <button type="button" className={s.btnCancel} onClick={resetForm} disabled={!changed || saving}>
            Reset
          </button>
          <button type="submit" className={s.btnSave} disabled={!changed || saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>

      <InvoiceDetailsPanel />
    </SuperAdminShell>
  );
}
