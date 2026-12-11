'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import ConfirmModal from '../ConfirmModal';
import { withAdminKit } from '../AdminKit/AdminKit';
import sPage from './Settings.module.css';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

const MAX_BYTES = 500 * 1024;   // same limit as the server (invoice_signature.service.js)
const fmtKb = (bytes) => `${Math.max(1, Math.round((Number(bytes) || 0) / 1024))} KB`;

/** Whether a PNG file actually has see-through pixels (not just an alpha channel). */
async function hasTransparency(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Why a chosen file can't be the signature, or '' when it can. */
async function fileProblem(file) {
  if (!file) return 'Please choose a PNG image.';
  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name || '');
  if (!isPng) return 'The signature must be a PNG image.';
  if (file.size > MAX_BYTES) return `The signature image is ${fmtKb(file.size)}; it can be at most 500 KB.`;
  try {
    if (!(await hasTransparency(file))) return 'The PNG has no transparent background. Please upload a signature saved with a transparent background.';
  } catch {
    return 'This PNG could not be read. Please try another file.';
  }
  return '';
}

/**
 * Super admin → Setting → Invoice Details → Signature: the authorised signatory's signature
 * printed on every invoice PDF. Saved as soon as it is chosen (not with Save Changes).
 */
export default function SignatureField() {
  const inputRef = useRef(null);
  const [signature, setSignature] = useState(undefined); // undefined loading, null none
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'setting/invoice-signature')
      .then(res => { if (!cancelled) setSignature(res?.data || null); })
      .catch(() => { if (!cancelled) { setSignature(null); setError('Could not load the signature. Please refresh the page.'); } });
    return () => { cancelled = true; };
  }, []);

  async function upload(file) {
    if (busy) return;
    setError('');
    const problem = await fileProblem(file);
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('signature', file);
      const res = await apiServiceHandler('POST', 'setting/invoice-signature', fd);
      setSignature(res?.data || null);
      toast.success('Signature saved. It now appears on every invoice PDF.');
    } catch (err) {
      setError(err?.message || 'Could not save the signature. Please try again.');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  async function remove() {
    setConfirmRemove(false);
    setBusy(true);
    setError('');
    try {
      await apiServiceHandler('DELETE', 'setting/invoice-signature');
      setSignature(null);
      toast.success('Signature removed.');
    } catch (err) {
      setError(err?.message || 'Could not remove the signature. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const choose = () => inputRef.current?.click();
  const loading = signature === undefined;

  return (
    <div className={s.signature}>
      <ConfirmModal
        show={confirmRemove}
        title="Remove Signature"
        message="Remove the signature? Invoice PDFs will then show only “Authorised Signatory”."
        confirmLabel="Remove"
        onConfirm={remove}
        onCancel={() => setConfirmRemove(false)}
      />
      <input ref={inputRef} id="invoice-signature" type="file" accept="image/png" className={s.srOnly}
        aria-describedby="invoice-signature-msg" onChange={e => upload(e.target.files?.[0])} disabled={busy} />

      <div
        className={`${s.sigDrop} ${dragging ? s.sigDropActive : ''} ${error ? s.sigDropInvalid : ''}`}
        onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files?.[0]); }}
      >
        {loading ? (
          <span className={s.sigEmpty}>Loading…</span>
        ) : signature ? (
          // A small data-URL preview: next/image would add nothing here.
          // eslint-disable-next-line @next/next/no-img-element
          <img className={s.sigImage} src={signature.data_url} alt="Saved signature" />
        ) : (
          <button type="button" className={s.sigEmptyBtn} onClick={choose} disabled={busy}
            aria-label="Upload signature: a PNG with a transparent background">
            <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM6.293 6.707a1 1 0 010-1.414l3-3a1 1 0 011.414 0l3 3a1 1 0 01-1.414 1.414L11 5.414V13a1 1 0 11-2 0V5.414L7.707 6.707a1 1 0 01-1.414 0z" clipRule="evenodd" />
            </svg>
            <span className={s.sigEmptyTitle}>Upload signature</span>
            <span className={s.sigEmptyText}>Click or drop a PNG with a transparent background</span>
          </button>
        )}
      </div>

      <div className={s.sigSide}>
        <p className={s.sigTitle}>{signature ? 'Signature on invoices' : 'No signature yet'}</p>
        <p className={s.hint}>
          {signature
            ? `${signature.width} × ${signature.height} px · ${fmtKb(signature.size)}. Printed above “Authorised Signatory” on every invoice PDF.`
            : 'Printed above “Authorised Signatory” on every invoice PDF. PNG with a transparent background, up to 500 KB.'}
        </p>
        {error && <p id="invoice-signature-msg" className={s.errorMsg} role="alert">{error}</p>}
        <div className={s.sigActions}>
          <button type="button" className={s.btnCancel} onClick={choose} disabled={busy || loading}>
            {busy ? 'Saving…' : signature ? 'Replace' : 'Upload PNG'}
          </button>
          {signature && (
            <button type="button" className={s.sigRemove} onClick={() => setConfirmRemove(true)} disabled={busy}>
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
