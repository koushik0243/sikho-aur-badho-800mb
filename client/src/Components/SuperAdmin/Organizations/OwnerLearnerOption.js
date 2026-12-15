'use client';

import { LEARNER_NAME_MAX } from './ownerLearner';
import s from './OwnerLearner.module.css';

/**
 * Add Organization → Owner Account: "The owner will also take courses". When ticked, the
 * owner gets their own learner profile in this organization, on the same login and number
 * (no second WhatsApp No needed). Asks only for the name printed on certificates.
 * @param {{ value: { on: boolean, name: string }, onChange: (next: { on: boolean, name: string }) => void,
 *           error?: string, disabled?: boolean }} props
 */
export default function OwnerLearnerOption({ value, onChange, error = '', disabled = false }) {
  return (
    <div className={`${s.box} ${value.on ? s.on : ''}`}>
      <label className={s.check} htmlFor="owner-learns">
        <input id="owner-learns" type="checkbox" className={s.tick} checked={value.on} disabled={disabled}
          onChange={e => onChange({ ...value, on: e.target.checked })} />
        <span className={s.checkText}>
          <span className={s.checkTitle}>The owner will also take courses</span>
          <span className={s.checkHint}>
            Adds the owner as a learner in this organization, using the same login and WhatsApp No — no second
            number needed. The owner switches between their store and learner view from the menu under their
            initials. Each course assigned to the owner uses one learner seat.
          </span>
        </span>
      </label>

      {value.on && (
        <div className={s.nameRow}>
          <label className={s.label} htmlFor="owner-learner-name">
            Owner&apos;s name <span style={{ color: '#dc2626' }}>*</span>
          </label>
          <input id="owner-learner-name" className={s.input} type="text" autoComplete="off"
            maxLength={LEARNER_NAME_MAX} value={value.name} disabled={disabled}
            placeholder="e.g. Rahul Sharma"
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? 'owner-learner-name-error' : 'owner-learner-name-hint'}
            onChange={e => onChange({ ...value, name: e.target.value })} />
          {error
            ? <span id="owner-learner-name-error" className={s.error} role="alert">{error}</span>
            : <span id="owner-learner-name-hint" className={s.hint}>Printed on the owner&apos;s certificates.</span>}
        </div>
      )}
    </div>
  );
}
