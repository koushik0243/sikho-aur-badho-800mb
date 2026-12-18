'use client';

import { useState } from 'react';
import { Modal, Button } from 'react-bootstrap';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';

const REASON_MIN = 3;
const REASON_MAX = 500;

/**
 * Cancels an issued invoice with a credit note (POST invoice/credit-note/:id). The invoice
 * stays on record, marked cancelled; its order is canceled (or refunded) and the order's
 * learners that were never assigned are taken back.
 * @param {{ invoice: object, show: boolean, onClose: () => void, onDone: (invoice: object) => void }} props
 */
export default function CreditNoteModal({ invoice, show, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [refunded, setRefunded] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    const why = reason.trim();
    if (why.length < REASON_MIN) { setError('Please give the reason for canceling this invoice.'); return; }
    setSaving(true);
    try {
      const res = await apiServiceHandler('POST', `invoice/credit-note/${invoice._id}`, { reason: why, refunded });
      toast.success(res?.message || 'Credit note issued.');
      onDone?.(res?.data?.invoice);
    } catch (err) {
      toast.warning(err?.message || 'Could not issue the credit note. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal show={show} onHide={saving ? undefined : onClose}>
      <Modal.Header closeButton={!saving}>
        <Modal.Title style={{ fontSize: 16, fontWeight: 600 }}>Cancel invoice {invoice?.invoice_no} with a credit note</Modal.Title>
      </Modal.Header>
      <Modal.Body style={{ fontSize: 14 }}>
        <p style={{ marginBottom: 10 }}>
          Issued invoices stay on record. A credit note with its own number (CN-…) cancels this one, and its order
          is marked canceled. Learners of this order that were never assigned are taken back; learners already
          assigned keep their courses. This can&apos;t be undone.
        </p>
        <label htmlFor="cn-reason" style={{ fontWeight: 600, display: 'block', marginBottom: 4 }}>
          Reason <span aria-hidden="true" style={{ color: '#b91c1c' }}>*</span>
        </label>
        <textarea id="cn-reason" className="form-control" rows={3} maxLength={REASON_MAX} value={reason} disabled={saving}
          aria-invalid={Boolean(error) || undefined} aria-describedby={error ? 'cn-reason-error' : undefined}
          placeholder="e.g. Order placed twice by mistake"
          onChange={e => { setReason(e.target.value); setError(''); }} />
        {error && <p id="cn-reason-error" style={{ color: '#b91c1c', fontSize: 12.5, margin: '4px 0 0' }}>{error}</p>}
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}>
          <input type="checkbox" checked={refunded} disabled={saving} onChange={e => setRefunded(e.target.checked)} />
          The amount was refunded to the buyer (order and invoice are marked refunded)
        </label>
      </Modal.Body>
      <Modal.Footer>
        <Button variant="danger" size="sm" onClick={submit} disabled={saving}>
          {saving ? 'Issuing…' : 'Issue credit note'}
        </Button>
        <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>Keep invoice</Button>
      </Modal.Footer>
    </Modal>
  );
}
