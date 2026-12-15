'use client';

import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { INDIAN_STATES, gstNoError } from '../../../lib/orderBilling';
import COUNTRIES, { INDIA } from '../../../lib/data/countries';

// The organization's address, shared by SuperAdmin → Organizations → Add / Edit.
// Country lists every country (lib/data/countries.js). For India, State picks the City list
// (lib/data/indiaCities.js, loaded on demand; "Other" lets a missing town be typed), the
// pincode has 6 digits and a GST No. can be given. Other countries type their state and
// city, the postal code is optional and there is no GST No.
// Saved as the organization's org_* address fields (the server checks the same rules).

/** City select value that shows the "type it" box. */
export const OTHER_CITY = '__other__';
const [FIRST_COUNTRY, ...OTHER_COUNTRIES] = COUNTRIES.map(c => c.name);   // India, then A–Z
const COUNTRY_NAMES = new Set(COUNTRIES.map(c => c.name));
const PINCODE_RE = /^[1-9]\d{5}$/;
const PINCODE_LENGTH = 6;
const POSTAL_CODE_RE = /^[A-Z0-9][A-Z0-9 -]{1,9}$/;
const POSTAL_CODE_LENGTH = 10;
const GSTIN_LENGTH = 15;

export const isIndia = country => (country || INDIA) === INDIA;

export const EMPTY_ORG_ADDRESS = Object.freeze({
  address1: '', address2: '', country: 'India', state: '', city: '', cityOther: '', pincode: '', gstNo: '',
});

let citiesPromise = null;
/** { [state]: city[] }, imported once and shared. */
export function loadIndiaCities() {
  if (!citiesPromise) {
    citiesPromise = import('../../../lib/data/indiaCities')
      .then(m => m.default)
      .catch(err => { citiesPromise = null; throw err; });
  }
  return citiesPromise;
}

/** The city list, or null while it loads ({} if it could not be loaded). */
function useIndiaCities() {
  const [cities, setCities] = useState(null);
  useEffect(() => {
    let alive = true;
    loadIndiaCities()
      .then(list => { if (alive) setCities(list); })
      .catch(() => {
        if (!alive) return;
        setCities({});
        toast.warning('Could not load the city list. Choose "Other" to type the city.');
      });
    return () => { alive = false; };
  }, []);
  return cities;
}

/** The city to save: the picked one, or the typed one for "Other" (always typed outside India). */
const cityOf = a => (a.city === OTHER_CITY ? a.cityOther.trim() : a.city.trim());

/** A saved organization → form values (a city not in its state's list goes in "Other"). */
export function addressFromOrg(org = {}, cities = {}) {
  const country = org.org_country || INDIA;
  const state = org.org_state || '';
  const city = org.org_city || '';
  const inList = !isIndia(country) || (cities?.[state] || []).includes(city);
  return {
    address1:  org.org_address1 || '',
    address2:  org.org_address2 || '',
    country,
    state,
    city:      !city ? '' : (inList ? city : OTHER_CITY),
    cityOther: city && !inList ? city : '',
    pincode:   org.org_zipcode || '',
    gstNo:     org.org_gst_no || '',
  };
}

/** Field → message for each problem (keys match the server's org_* fields). */
export function addressErrors(a) {
  const e = {};
  if (!a.address1.trim()) e.org_address1 = 'Address line 1 is required.';
  if (!a.country) e.org_country = 'Country is required.';
  const pin = a.pincode.trim();
  if (!isIndia(a.country)) {
    if (!cityOf(a)) e.org_city = 'City is required.';
    if (pin && !POSTAL_CODE_RE.test(pin)) e.org_zipcode = 'Enter a valid postal code (2–10 letters or digits).';
    return e;
  }
  if (!a.state) e.org_state = 'State is required.';
  if (!cityOf(a)) e.org_city = a.city === OTHER_CITY ? 'Type the city name.' : 'City is required.';
  if (!pin) e.org_zipcode = 'Pincode is required.';
  else if (!PINCODE_RE.test(pin)) e.org_zipcode = 'Enter a 6-digit pincode.';
  const gstError = gstNoError(a.gstNo, a.state);
  if (gstError) e.org_gst_no = gstError;
  return e;
}

/** Adds the address to the organization's create / update FormData. */
export function appendAddress(fd, a) {
  fd.append('org_address1', a.address1.trim());
  fd.append('org_address2', a.address2.trim());
  fd.append('org_country', a.country);
  fd.append('org_state', a.state.trim());
  fd.append('org_city', cityOf(a));
  fd.append('org_zipcode', a.pincode.trim());
  // GST No. is Indian only; another country clears a saved one.
  fd.append('org_gst_no', isIndia(a.country) ? a.gstNo.replace(/\s/g, '').toUpperCase() : '');
}

/**
 * @param {{
 *   address: typeof EMPTY_ORG_ADDRESS,
 *   setAddress: (update: (prev: typeof EMPTY_ORG_ADDRESS) => typeof EMPTY_ORG_ADDRESS) => void,
 *   errors: Record<string, string>,
 *   s: Record<string, string>,   // the page's CSS module
 *   onCountryChange?: (country: string) => void,
 * }} props
 */
export default function OrgAddressFields({ address, setAddress, errors, s, onCountryChange }) {
  const cities = useIndiaCities();
  const set = (key, value) => setAddress(prev => ({ ...prev, [key]: value }));
  const india = isIndia(address.country);
  const cityList = (address.state && cities?.[address.state]) || [];
  // A saved state / country outside the lists stays selectable.
  const states = address.state && !INDIAN_STATES.includes(address.state) ? [address.state, ...INDIAN_STATES] : INDIAN_STATES;
  const unlistedCountry = address.country && !COUNTRY_NAMES.has(address.country) ? address.country : '';
  const cityPlaceholder = !address.state ? 'Select a state first' : (cities ? 'Select city' : 'Loading cities…');
  const errorOf = key => errors[key] && <span className={s.errorMsg}>{errors[key]}</span>;

  // A new country starts its state, city and postal code afresh (GST No. is India only).
  function changeCountry(country) {
    setAddress(prev => ({
      ...prev, country, state: '', city: '', cityOther: '', pincode: '',
      gstNo: isIndia(country) ? prev.gstNo : '',
    }));
    onCountryChange?.(country);
  }

  return (
    <>
      <div className={s.formRow}>
        <div className={s.formGroup}>
          <label className={s.label} htmlFor="org_address1">Address Line 1 <span className={s.required}>*</span></label>
          <input id="org_address1" className={s.input} type="text" placeholder="Building, street" autoComplete="off"
            value={address.address1} onChange={e => set('address1', e.target.value)} />
          {errorOf('org_address1')}
        </div>
        <div className={s.formGroup}>
          <label className={s.label} htmlFor="org_address2">Address Line 2</label>
          <input id="org_address2" className={s.input} type="text" placeholder="Area, landmark (optional)" autoComplete="off"
            value={address.address2} onChange={e => set('address2', e.target.value)} />
        </div>
      </div>

      <div className={s.formRow}>
        <div className={s.formGroup}>
          <label className={s.label} htmlFor="org_country">Country <span className={s.required}>*</span></label>
          <select id="org_country" className={s.select} value={address.country} onChange={e => changeCountry(e.target.value)}>
            <option value={FIRST_COUNTRY}>{FIRST_COUNTRY}</option>
            <option disabled value="">──────────</option>
            {OTHER_COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
            {unlistedCountry && <option value={unlistedCountry}>{unlistedCountry}</option>}
          </select>
          {errorOf('org_country')}
        </div>
        {india ? (
          <div className={s.formGroup}>
            <label className={s.label} htmlFor="org_state">State <span className={s.required}>*</span></label>
            <select id="org_state" className={s.select} value={address.state}
              onChange={e => { const state = e.target.value; setAddress(prev => ({ ...prev, state, city: '', cityOther: '' })); }}>
              <option value="">Select state</option>
              {states.map(st => <option key={st} value={st}>{st}</option>)}
            </select>
            {errorOf('org_state')}
          </div>
        ) : (
          <div className={s.formGroup}>
            <label className={s.label} htmlFor="org_state">State / Province / Region</label>
            <input id="org_state" className={s.input} type="text" placeholder="Optional" autoComplete="off"
              value={address.state} onChange={e => set('state', e.target.value)} />
            {errorOf('org_state')}
          </div>
        )}
      </div>

      <div className={s.formRow}>
        {india ? (
          <div className={s.formGroup}>
            <label className={s.label} htmlFor="org_city">City <span className={s.required}>*</span></label>
            <select id="org_city" className={s.select} value={address.city} disabled={!address.state || !cities}
              onChange={e => set('city', e.target.value)}>
              <option value="">{cityPlaceholder}</option>
              {cityList.map(c => <option key={c} value={c}>{c}</option>)}
              {address.state && cities && <option value={OTHER_CITY}>Other (type it)</option>}
            </select>
            {address.city === OTHER_CITY && (
              <input className={s.input} type="text" placeholder="Type the city / town" autoComplete="off" aria-label="City name"
                value={address.cityOther} onChange={e => set('cityOther', e.target.value)} />
            )}
            {errorOf('org_city')}
          </div>
        ) : (
          <div className={s.formGroup}>
            <label className={s.label} htmlFor="org_city">City <span className={s.required}>*</span></label>
            <input id="org_city" className={s.input} type="text" placeholder="Type the city / town" autoComplete="off"
              value={address.city} onChange={e => set('city', e.target.value)} />
            {errorOf('org_city')}
          </div>
        )}
        {india ? (
          <div className={s.formGroup}>
            <label className={s.label} htmlFor="org_zipcode">Pincode <span className={s.required}>*</span></label>
            <input id="org_zipcode" className={s.input} type="text" inputMode="numeric" maxLength={PINCODE_LENGTH}
              placeholder="e.g. 203001" autoComplete="off"
              value={address.pincode} onChange={e => set('pincode', e.target.value.replace(/\D/g, '').slice(0, PINCODE_LENGTH))} />
            {errorOf('org_zipcode')}
          </div>
        ) : (
          <div className={s.formGroup}>
            <label className={s.label} htmlFor="org_zipcode">Postal Code</label>
            <input id="org_zipcode" className={s.input} type="text" maxLength={POSTAL_CODE_LENGTH}
              placeholder="Optional" autoComplete="off"
              value={address.pincode}
              onChange={e => set('pincode', e.target.value.replace(/[^0-9a-z -]/gi, '').toUpperCase().slice(0, POSTAL_CODE_LENGTH))} />
            {errorOf('org_zipcode')}
          </div>
        )}
      </div>

      {india && (
        <div className={s.formRow}>
          <div className={s.formGroup}>
            <label className={s.label} htmlFor="org_gst_no">GST No.</label>
            <input id="org_gst_no" className={s.input} type="text" maxLength={GSTIN_LENGTH}
              placeholder="e.g. 09ABCDE1234F1Z5 (optional)" autoComplete="off"
              value={address.gstNo} onChange={e => set('gstNo', e.target.value.replace(/[^0-9a-z]/gi, '').toUpperCase())} />
            {errorOf('org_gst_no')}
          </div>
        </div>
      )}
    </>
  );
}
