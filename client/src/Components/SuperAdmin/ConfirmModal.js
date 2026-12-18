'use client';

import { Modal, Button } from 'react-bootstrap';

/**
 * Reusable Bootstrap confirm dialog.
 *
 * Props:
 *   show        – boolean, controls visibility
 *   title       – modal heading (default: "Confirm")
 *   message     – body text
 *   confirmLabel – confirm button text (default: "Delete")
 *   onConfirm   – called when user clicks confirm
 *   onCancel    – called when user clicks cancel or closes
 *   confirmVariant – Bootstrap colour of the confirm button (default: "danger")
 *   confirmDisabled – greys out the confirm button (e.g. until a name is typed)
 *   children    – shown under the message (details, a confirmation box, …)
 */
export default function ConfirmModal({
  show,
  title = 'Confirm',
  message = 'Are you sure?',
  confirmLabel = 'Delete',
  onConfirm,
  onCancel,
  confirmVariant = 'danger',
  confirmDisabled = false,
  children = null,
}) {
  return (
    <Modal show={show} onHide={onCancel}>
      <Modal.Header closeButton>
        <Modal.Title style={{ fontSize: 16, fontWeight: 600 }}>{title}</Modal.Title>
      </Modal.Header>
      <Modal.Body style={{ fontSize: 14 }}>{message}{children}</Modal.Body>
      <Modal.Footer>
        <Button variant={confirmVariant} size="sm" onClick={onConfirm} disabled={confirmDisabled}>
          {confirmLabel}
        </Button>
        <Button variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
