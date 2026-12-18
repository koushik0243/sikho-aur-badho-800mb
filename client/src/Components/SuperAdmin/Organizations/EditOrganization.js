'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import { API_URL } from '../../../lib/constant';
import SuperAdminShell from '../SuperAdminShell';
import IndustryTypeTree from './IndustryTypeTree';
import SelectedIndustryTypes from './SelectedIndustryTypes';
import OrgAddressFields, { EMPTY_ORG_ADDRESS, addressErrors, appendAddress, addressFromOrg, loadIndiaCities } from './OrgAddressFields';
import OwnerWhatsAppField from './OwnerWhatsAppField';
import { DEFAULT_PHONE_ISO, countryByName, formatIntlPhone, intlPhoneProblem, parseIntlPhone } from '../../../lib/intlPhone';
import sPage from "./EditOrganization.module.css";
import PasswordInput from '../../PasswordInput/PasswordInput';
import { withAdminKit } from '../AdminKit/AdminKit';
import OwnerLearnerPanel from './OwnerLearnerPanel';
import { orgFormConflicts, fieldErrorFrom, checkTakenOnBlur } from './orgFormConflicts';

// Page styles + the shared super admin look.
const s = withAdminKit(sPage);

// Taller Industry Type list so more options show without scrolling.
const INDUSTRY_LIST_HEIGHT = 200;

const BackArrow = (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

const OrgInfoIcon = (
  <svg viewBox="0 0 20 20" fill="#2563eb">
    <path fillRule="evenodd" d="M4 4a2 2 0 012-2h8a2 2 0 012 2v12a1 1 0 110 2h-3a1 1 0 01-1-1v-2a1 1 0 00-1-1H9a1 1 0 00-1 1v2a1 1 0 01-1 1H4a1 1 0 110-2V4zm3 1h2v2H7V5zm2 4H7v2h2V9zm2-4h2v2h-2V5zm2 4h-2v2h2V9z" clipRule="evenodd" />
  </svg>
);

const AddressIcon = (
  <svg viewBox="0 0 20 20" fill="#b45309">
    <path fillRule="evenodd" d="M5.05 4.05a7 7 0 119.9 9.9L10 18.9l-4.95-4.95a7 7 0 010-9.9zM10 11a2 2 0 100-4 2 2 0 000 4z" clipRule="evenodd" />
  </svg>
);

const OwnerIcon = (
  <svg viewBox="0 0 20 20" fill="#0b7b7b">
    <path fillRule="evenodd" d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z" clipRule="evenodd" />
  </svg>
);

// The owner's WhatsApp No: a country calling code and the number (saved as "+91 9876543210").
const NO_PHONE = Object.freeze({ iso: DEFAULT_PHONE_ISO, number: '' });

export default function EditOrganization() {
  const router = useRouter();
  const { id } = useParams();

  const [loading, setLoading]                   = useState(true);
  const [notFound, setNotFound]                 = useState(false);
  const [orgName, setOrgName]                   = useState('');
  const [logoFile, setLogoFile]                 = useState(null);
  const [logoPreview, setLogoPreview]           = useState('');
  const [existingLogo, setExistingLogo]         = useState('');
  const [industryTypeIds, setIndustryTypeIds]   = useState([]);
  const [industryTypes, setIndustryTypes]       = useState([]);
  const [ownerUserId, setOwnerUserId]           = useState('');
  const [ownerEmail, setOwnerEmail]             = useState('');
  const [ownerPhone, setOwnerPhone]             = useState(NO_PHONE);
  const [ownerPassword, setOwnerPassword]       = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [pwReadOnly, setPwReadOnly]             = useState(true);
  const [confirmPwReadOnly, setConfirmPwReadOnly] = useState(true);
  const [address, setAddress]                   = useState(EMPTY_ORG_ADDRESS);
  const [errors, setErrors]                     = useState({});
  const [submitting, setSubmitting]             = useState(false);

  // An error goes as soon as its field is corrected (QA B11); submit checks everything again.
  const clearError = (...keys) => setErrors(prev => {
    if (!keys.some(k => prev[k])) return prev;
    const next = { ...prev };
    keys.forEach(k => delete next[k]);
    return next;
  });
  const changeAddress = (update) => {
    const next = typeof update === 'function' ? update(address) : update;
    setAddress(next);
    const still = addressErrors(next);
    setErrors(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith('org_') || k === 'org_name' || still[k])));
  };
  const changePhone = (update) => { setOwnerPhone(update); clearError('owner_whatsapp'); };

  const load = useCallback(() => {
    if (!id) return;
    Promise.all([
      apiServiceHandler('GET', `organization/edit/${id}`).catch(() => null),
      apiServiceHandler('GET', 'industry-type/list-all').catch(() => null),
      apiServiceHandler('GET', `user/admin/list-pagination?page=1&limit=1&user_type=organization&orgId=${id}&orgRole=owner`).catch(() => null),
      // To tell whether the saved city is in its state's list (else it goes in "Other").
      loadIndiaCities().catch(() => ({})),
    ]).then(([orgRes, indRes, ownerUserRes, cities]) => {
      const org = orgRes?.data;
      if (!org) { setNotFound(true); setLoading(false); return; }

      setOrgName(org.org_name ?? '');
      setAddress(addressFromOrg(org, cities));
      if (org.org_logo) setExistingLogo(`${API_URL}${org.org_logo}`);

      const indIds = Array.isArray(org.industryTypeIds)
        ? org.industryTypeIds.map(i => String(i._id ?? i))
        : [];
      setIndustryTypeIds(indIds);

      const types = Array.isArray(indRes?.data) ? indRes.data : (Array.isArray(indRes) ? indRes : []);
      setIndustryTypes(types);

      const ownerObj = org.ownerId && typeof org.ownerId === 'object' ? org.ownerId : null;
      const ownerUserFallback = Array.isArray(ownerUserRes?.data) ? ownerUserRes.data[0] : null;
      const resolvedOwnerId = ownerObj?._id ?? (typeof org.ownerId === 'string' ? org.ownerId : '') ?? String(ownerUserFallback?._id ?? '');
      const resolvedEmail   = ownerObj?.email ?? org.owner_email ?? ownerUserFallback?.email ?? '';
      const resolvedWhatsapp = ownerObj?.whatsapp_no ?? ownerUserFallback?.whatsapp_no ?? '';
      setOwnerUserId(resolvedOwnerId);
      setOwnerEmail(resolvedEmail);
      // Numbers saved without a code were Indian (+91); a shared code (+1) prefers the address country.
      setOwnerPhone(parseIntlPhone(resolvedWhatsapp, countryByName(org.org_country)?.iso));
      setLoading(false);
    });
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // The WhatsApp code follows the address country until a number is typed.
  function followAddressCountry(country) {
    const iso = countryByName(country)?.iso;
    if (iso) setOwnerPhone(prev => (prev.number ? prev : { ...prev, iso }));
  }

  function handleLogoChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  }

  function clearLogo() {
    setLogoFile(null);
    setLogoPreview('');
    setExistingLogo('');
  }

  function validate() {
    const e = {};
    if (!orgName.trim()) e.org_name = 'Organization name is required.';
    const hasEmail    = ownerEmail.trim() !== '';
    const hasPassword = ownerPassword !== '';
    if (hasEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim()))
      e.owner_email = 'Enter a valid email address.';
    const phoneError = intlPhoneProblem(ownerPhone.iso, ownerPhone.number, { required: true });
    if (phoneError) e.owner_whatsapp = phoneError;
    if (hasPassword) {
      if (ownerPassword.length < 8) e.owner_password = 'Password must be at least 8 characters.';
      if (ownerPassword !== ownerConfirmPassword) e.owner_confirm = 'Passwords do not match.';
    }
    return { ...e, ...addressErrors(address) };
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const e2 = validate();
    if (Object.keys(e2).length) { setErrors(e2); return; }
    setErrors({});
    setSubmitting(true);
    try {
      const hasEmail    = ownerEmail.trim() !== '';
      const hasPassword = ownerPassword !== '';
      let resolvedOwnerId = ownerUserId;

      const ownerWhatsapp = formatIntlPhone(ownerPhone.iso, ownerPhone.number);
      const hasWhatsapp = ownerWhatsapp !== '';

      // Name, email and WhatsApp No are checked before anything is saved (QA B2).
      const taken = await orgFormConflicts({
        orgName, orgId: id, email: ownerEmail, whatsapp: ownerWhatsapp, ownerUserId,
      });
      if (Object.keys(taken).length) {
        setErrors(taken);
        toast.warning('Some details are already in use. Please check the highlighted fields.');
        return;
      }

      if (hasEmail || hasPassword || hasWhatsapp) {
        if (ownerUserId) {
          const userPayload = { user_type: 'organization', orgId: id, orgRole: 'owner', status: 'active' };
          if (hasEmail)     { userPayload.name = ownerEmail.trim(); userPayload.email = ownerEmail.trim(); }
          if (hasPassword)  { userPayload.password = ownerPassword; }
          if (hasWhatsapp)  { userPayload.whatsapp_no = ownerWhatsapp; }
          await apiServiceHandler('PUT', `user/admin/update/${ownerUserId}`, userPayload);
        } else if (hasEmail && hasPassword) {
          const userRes = await apiServiceHandler('POST', 'user/admin/create', {
            name:        ownerEmail.trim(),
            email:       ownerEmail.trim(),
            password:    ownerPassword,
            whatsapp_no: ownerWhatsapp,
            user_type:   'organization',
            orgId:       id,
            orgRole:     'owner',
            status:      'active',
          });
          resolvedOwnerId = userRes?.data?._id ?? userRes?.data?.id ?? userRes?._id ?? userRes?.id ?? null;
        }
      }

      const fd = new FormData();
      fd.append('org_name', orgName.trim());
      // No course_ids: the organization's courses are not changed here (they come from
      // course assignments / purchases), and the server keeps them as they are.
      fd.append('industryTypeIds', JSON.stringify(industryTypeIds));
      if (resolvedOwnerId) fd.append('ownerId', resolvedOwnerId);
      if (logoFile) fd.append('org_logo', logoFile);
      appendAddress(fd, address);
      await apiServiceHandler('PUT', `organization/update/${id}`, fd);

      toast.success('Organization updated successfully.');
      router.push('/superadmin/organizations');
    } catch (err) {
      const fieldError = fieldErrorFrom(err);
      if (fieldError) setErrors(fieldError);
      toast.warning(err?.message || 'Failed to update organization. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <SuperAdminShell activeSection="organizations">
        <p style={{ padding: '40px', color: '#6b7280' }}>Loading…</p>
      </SuperAdminShell>
    );
  }

  if (notFound) {
    return (
      <SuperAdminShell activeSection="organizations">
        <p style={{ padding: '40px', color: '#dc2626' }}>Organization not found.</p>
      </SuperAdminShell>
    );
  }

  return (
    <SuperAdminShell activeSection="organizations">
      <button className={s.backBtn} onClick={() => router.push('/superadmin/organizations')}>
        {BackArrow} Back to Organizations
      </button>

      <h1 className={s.pageTitle}>Edit Organization</h1>
      <p className={s.pageSubtitle}>Update organization details</p>

      <form onSubmit={handleSubmit} autoComplete="off">
        {/* ── Organization Information ── */}
        <div className={s.sectionCard}>
          <div className={s.sectionHeader}>
            <div className={s.sectionHeaderLeft}>{OrgInfoIcon} Organization Information</div>
          </div>
          <div className={s.sectionBody}>
            <div className={s.formRow}>
              {/* Left column: Org Name + Logo stacked */}
              <div className={s.formGroupStack}>
                <div className={s.formGroup}>
                  <label className={s.label} htmlFor="org-name">Organization Name <span className={s.required}>*</span></label>
                  <input id="org-name" aria-invalid={errors.org_name ? 'true' : undefined}
                    className={s.input}
                    type="text"
                    placeholder="Enter organization name"
                    value={orgName}
                    onChange={e => { setOrgName(e.target.value); clearError('org_name'); }}
                    onBlur={() => checkTakenOnBlur(setErrors, 'org_name', { orgName, orgId: id })}
                    autoComplete="off"
                  />
                  {errors.org_name && <span className={s.errorMsg}>{errors.org_name}</span>}
                </div>

                <div className={s.formGroup}>
                  <label className={s.label}>Logo Image</label>
                  {(logoPreview || existingLogo) ? (
                    <div className={s.imagePreviewWrap}>
                      <img src={logoPreview || existingLogo} alt="Logo preview" className={s.imagePreview} />
                      <button type="button" className={s.imageRemoveBtn} onClick={clearLogo}>Remove</button>
                    </div>
                  ) : (
                    <label className={s.imageUploadArea}>
                      <input type="file" accept="image/*" className={s.imageFileInput} onChange={handleLogoChange} autoComplete="off" />
                      <span className={s.imageUploadIcon}>
                        <svg viewBox="0 0 20 20" fill="currentColor" width="22" height="22">
                          <path fillRule="evenodd" d="M4 3a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V5a2 2 0 00-2-2H4zm12 12H4l4-8 3 6 2-4 3 6z" clipRule="evenodd" />
                        </svg>
                      </span>
                      <span className={s.imageUploadText}>Click to upload logo</span>
                      <span className={s.imageUploadHint}>PNG, JPG, WEBP up to 5 MB</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Right column: Industry Type tree */}
              <div className={s.formGroup}>
                <label className={s.label}>
                  Industry Type
                </label>
                <SelectedIndustryTypes industryTypes={industryTypes} selectedIds={industryTypeIds} />
                <IndustryTypeTree
                  industryTypes={industryTypes}
                  setIndustryTypes={setIndustryTypes}
                  selectedIds={industryTypeIds}
                  setSelectedIds={setIndustryTypeIds}
                  listHeight={INDUSTRY_LIST_HEIGHT}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ── Address ── */}
        <div className={s.sectionCard}>
          <div className={s.sectionHeader}>
            <div className={s.sectionHeaderLeft}>{AddressIcon} Address</div>
          </div>
          <div className={s.sectionBody}>
            <OrgAddressFields address={address} setAddress={changeAddress} errors={errors} s={s}
              onCountryChange={followAddressCountry} />
          </div>
        </div>

        {/* ── Owner Account ── */}
        <div className={s.sectionCard}>
          <div className={s.sectionHeader}>
            <div className={s.sectionHeaderLeft}>{OwnerIcon} Owner Account</div>
          </div>
          <div className={s.sectionBody}>
            <p style={{ fontSize: 12, color: '#6b7280', margin: '0 0 14px' }}>
              Email and password are optional — leave blank to keep existing values unchanged. WhatsApp No (with its country code) is required.
            </p>
            <div className={s.formRow}>
              <div className={s.formGroup}>
                <label className={s.label} htmlFor="owner-email">Email</label>
                <input id="owner-email" aria-invalid={errors.owner_email ? 'true' : undefined}
                  className={s.input}
                  type="email"
                  placeholder="owner@organization.com"
                  value={ownerEmail}
                  onChange={e => { setOwnerEmail(e.target.value); clearError('owner_email'); }}
                  onBlur={() => checkTakenOnBlur(setErrors, 'owner_email', { email: ownerEmail, ownerUserId })}
                  autoComplete="off"
                />
                {errors.owner_email && <span className={s.errorMsg}>{errors.owner_email}</span>}
              </div>
              <OwnerWhatsAppField phone={ownerPhone} setPhone={changePhone} error={errors.owner_whatsapp} s={s} />
            </div>
            <div className={s.formRow}>
              <div className={s.formGroup}>
                <label className={s.label} htmlFor="owner-password">New Password</label>
                <PasswordInput id="owner-password" aria-invalid={errors.owner_password ? 'true' : undefined}
                  className={s.input}
                  placeholder="Leave blank to keep current password"
                  value={ownerPassword}
                  onChange={e => { setOwnerPassword(e.target.value); clearError('owner_password', 'owner_confirm'); }}
                  readOnly={pwReadOnly}
                  onFocus={() => setPwReadOnly(false)}
                  autoComplete="new-password"
                />
                {errors.owner_password && <span className={s.errorMsg}>{errors.owner_password}</span>}
              </div>
              <div className={s.formGroup}>
                <label className={s.label} htmlFor="owner-confirm-password">Confirm New Password</label>
                <PasswordInput id="owner-confirm-password" aria-invalid={errors.owner_confirm ? 'true' : undefined}
                  className={s.input}
                  placeholder="Re-enter new password"
                  value={ownerConfirmPassword}
                  onChange={e => { setOwnerConfirmPassword(e.target.value); clearError('owner_confirm'); }}
                  readOnly={confirmPwReadOnly}
                  onFocus={() => setConfirmPwReadOnly(false)}
                  autoComplete="new-password"
                />
                {errors.owner_confirm && <span className={s.errorMsg}>{errors.owner_confirm}</span>}
              </div>
            </div>
            {/* The owner learns too (saved straight away, not with Save Organization). */}
            {ownerUserId && (
              <div style={{ marginTop: 16 }}>
                <OwnerLearnerPanel owner={{ _id: ownerUserId, email: ownerEmail }} inForm />
              </div>
            )}
          </div>
        </div>

        {errors.submit && <p className={s.errorMsg}>{errors.submit}</p>}
        <div className={s.formActions}>
          <button type="button" className={s.btnCancel} onClick={() => router.push('/superadmin/organizations')}>
            Cancel
          </button>
          <button type="submit" className={s.btnSubmit} disabled={submitting}>
            {submitting ? 'Saving…' : 'Save Organization'}
          </button>
        </div>
      </form>
    </SuperAdminShell>
  );
}
