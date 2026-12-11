'use client';

import { useState, useEffect, useRef, useId } from 'react';
import { toast } from 'sonner';
import { DownloadIcon } from './ReportParts';
import s from './Report.module.css';
import p from './ReportPdf.module.css';

const FAILED = 'Could not create the PDF. Please try again.';
const TAB_URL_LIFETIME_MS = 60 * 1000; // a PDF opened in a new tab has loaded well before this

export const EyeIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M10 12a2 2 0 100-4 2 2 0 000 4z" />
    <path fillRule="evenodd" d="M.458 10C1.732 5.943 5.522 3 10 3s8.268 2.943 9.542 7c-1.274 4.057-5.064 7-9.542 7S1.732 14.057.458 10zM14 10a4 4 0 11-8 0 4 4 0 018 0z" clipRule="evenodd" />
  </svg>
);

/** Phones (and browsers without a PDF viewer) can't show a PDF inside the page: use a new tab there. */
const opensInTab = () => navigator.pdfViewerEnabled === false
  || window.matchMedia('(max-width: 768px) and (pointer: coarse)').matches;

/**
 * View / Export for a report PDF.
 * @param {(output: 'save' | 'blob') => Promise<{ blob?: Blob, filename: string }>} build
 *   builds the PDF: a generate*PDF call that passes `output` through
 * @returns {{ busy: null | 'view' | 'export', viewPdf, exportPdf, preview: null | { url, filename }, closePreview }}
 */
export function useReportPdf(build) {
  const [busy, setBusy] = useState(null);
  const [preview, setPreview] = useState(null);

  // Frees the previewed file when the preview closes or the page goes away.
  useEffect(() => (preview ? () => URL.revokeObjectURL(preview.url) : undefined), [preview]);

  async function exportPdf() {
    setBusy('export');
    try {
      await build('save');
    } catch {
      toast.warning(FAILED);
    } finally {
      setBusy(null);
    }
  }

  async function viewPdf() {
    // Opened inside the click so popup blockers allow it; filled once the PDF is ready.
    const tab = opensInTab() ? window.open('', '_blank') : null;
    if (tab) {
      tab.document.title = 'Preparing PDF…';
      if (tab.document.body) tab.document.body.textContent = 'Preparing PDF…';
    }
    setBusy('view');
    try {
      const { blob, filename } = await build('blob');
      const url = URL.createObjectURL(blob);
      if (tab && !tab.closed) {
        tab.location.href = url;
        setTimeout(() => URL.revokeObjectURL(url), TAB_URL_LIFETIME_MS);
      } else {
        setPreview({ url, filename });
      }
    } catch {
      tab?.close();
      toast.warning(FAILED);
    } finally {
      setBusy(null);
    }
  }

  return { busy, viewPdf, exportPdf, preview, closePreview: () => setPreview(null) };
}

/**
 * A modal dialog (native <dialog>: the page behind is inert, Esc closes) that
 * returns focus to the button that opened it. Close is focused first.
 */
export function ReportDialog({ title, subtitle, actions, onClose, children, size = 'full' }) {
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    dialog.querySelector('[data-autofocus]')?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      if (dialog.open) dialog.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`${p.dialog} ${size === 'full' ? p.full : p.fit}`}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className={p.inner}>
        <header className={p.head}>
          <div className={p.headText}>
            <h2 id={titleId} className={p.title}>{title}</h2>
            {subtitle && <p className={p.sub}>{subtitle}</p>}
          </div>
          <div className={p.headActions}>
            {actions}
            <button type="button" className={p.closeBtn} onClick={onClose} data-autofocus>Close</button>
          </div>
        </header>
        <div className={p.body}>{children}</div>
      </div>
    </dialog>
  );
}

/** The PDF shown in the page, with Export (same file, same name) and Close. */
export function PdfPreviewDialog({ title, url, filename, onClose }) {
  return (
    <ReportDialog
      title={title}
      subtitle={filename}
      onClose={onClose}
      actions={<a href={url} download={filename} className={`${s.exportBtn} ${p.linkBtn}`}><DownloadIcon /> Export PDF</a>}
    >
      <iframe src={`${url}#view=FitH`} title={`${title} (PDF preview)`} className={p.frame} />
    </ReportDialog>
  );
}

/**
 * The report header's "View PDF" + "Export PDF" buttons and the preview dialog.
 * @param {{ title: string, build: (output: 'save' | 'blob') => Promise<object>, disabled?: boolean }} props
 */
export function PdfActions({ title, build, disabled }) {
  const pdf = useReportPdf(build);
  const off = Boolean(disabled || pdf.busy);
  return (
    <div className={p.actions}>
      <button type="button" className={`${s.exportBtn} ${p.viewBtn}`} onClick={pdf.viewPdf} disabled={off}>
        <EyeIcon /> {pdf.busy === 'view' ? 'Preparing PDF…' : 'View PDF'}
      </button>
      <button type="button" className={s.exportBtn} onClick={pdf.exportPdf} disabled={off}>
        <DownloadIcon /> {pdf.busy === 'export' ? 'Preparing PDF…' : 'Export PDF'}
      </button>
      {pdf.preview && <PdfPreviewDialog title={title} {...pdf.preview} onClose={pdf.closePreview} />}
    </div>
  );
}
