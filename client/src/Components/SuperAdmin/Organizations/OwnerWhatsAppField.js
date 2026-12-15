'use client';

import COUNTRIES from '../../../lib/data/countries';
import { countryByIso, parseIntlPhone, phoneNumberInput } from '../../../lib/intlPhone';
import p from './OwnerWhatsAppField.module.css';

// The organization owner's WhatsApp No for SuperAdmin → Organizations → Add / Edit:
// a country calling code (India +91 by default) and the number after it.

const [FIRST_COUNTRY, ...OTHER_COUNTRIES] = COUNTRIES;   // India, then A–Z

/**
 * @param {{
 *   phone: { iso: string, number: string },
 *   setPhone: (update: (prev: { iso: string, number: string }) => { iso: string, number: string }) => void,
 *   error?: string,
 *   s: Record<string, string>,   // the page's CSS module
 * }} props
 */
export default function OwnerWhatsAppField({ phone, setPhone, error, s }) {
  const dial = countryByIso(phone.iso)?.dial || '';

  function changeNumber(value) {
    // A pasted "+44 7911 123456" picks its own code.
    if (value.trim().startsWith('+')) {
      const parsed = parseIntlPhone(value, phone.iso);
      setPhone(() => ({ iso: parsed.iso, number: phoneNumberInput(parsed.number) }));
      return;
    }
    setPhone(prev => ({ ...prev, number: phoneNumberInput(value) }));
  }

  const option = c => <option key={c.iso} value={c.iso}>{c.name} (+{c.dial})</option>;

  return (
    <div className={s.formGroup}>
      <label className={s.label} htmlFor="owner_whatsapp">WhatsApp No <span className={s.required}>*</span></label>
      <div className={p.phoneRow}>
        <select className={`${s.select} ${p.code}`} aria-label="WhatsApp country code" value={phone.iso}
          onChange={e => setPhone(prev => ({ ...prev, iso: e.target.value }))}>
          {option(FIRST_COUNTRY)}
          <option disabled value="">──────────</option>
          {OTHER_COUNTRIES.map(option)}
        </select>
        {/* The code stays in view in front of the number (long country names get cut off above). */}
        <div className={p.numberWrap}>
          <span className={p.prefix} aria-hidden="true">+{dial}</span>
          <input id="owner_whatsapp" className={`${s.input} ${p.number}`} type="tel" inputMode="tel" autoComplete="off"
            aria-describedby="owner_whatsapp_code"
            style={{ paddingLeft: `calc(${dial.length + 1}ch + 22px)` }}
            placeholder={dial === '91' ? 'e.g. 98765 43210' : 'Mobile number'}
            value={phone.number} onChange={e => changeNumber(e.target.value)} />
          <span id="owner_whatsapp_code" className={p.srOnly}>Country code +{dial}</span>
        </div>
      </div>
      <span className={p.hint}>Pick the country code, then type the number without the leading 0.</span>
      {error && <span className={s.errorMsg}>{error}</span>}
    </div>
  );
}
