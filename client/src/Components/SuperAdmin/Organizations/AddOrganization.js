'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import IndustryTypeTree from './IndustryTypeTree';
import SelectedIndustryTypes from './SelectedIndustryTypes';
import OrgAddressFields, { EMPTY_ORG_ADDRESS, addressErrors, appendAddress } from './OrgAddressFields';
import OwnerWhatsAppField from './OwnerWhatsAppField';
import { DEFAULT_PHONE_ISO, countryByName, formatIntlPhone, intlPhoneProblem } from '../../../lib/intlPhone';
import sPage from "./AddOrganization.module.css";
import PasswordInput from '../../PasswordInput/PasswordInput';
import { withAdminKit } from '../AdminKit/AdminKit';
import OwnerLearnerOption from './OwnerLearnerOption';
import { addOwnerLearner, learnerNameProblem } from './ownerLearner';
import { orgFormConflicts, fieldErrorFrom, checkTakenOnBlur } from './orgFormConflicts';
import useUnsavedChangesWarning from '../../../hooks/useUnsavedChangesWarning';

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
// "The owner will also take courses": off, or on with the name printed on certificates.
const NO_OWNER_LEARNER = Object.freeze({ on: false, name: '' });

export default function AddOrganization() {
  const router = useRouter();

  const [orgName, setOrgName]                   = useState('');
  const [logoFile, setLogoFile]                 = useState(null);
  const [logoPreview, setLogoPreview]           = useState('');
  const [industryTypeIds, setIndustryTypeIds]   = useState([]);
  const [industryTypes, setIndustryTypes]       = useState([]);
  const [ownerEmail, setOwnerEmail]             = useState('');
  const [ownerPhone, setOwnerPhone]             = useState(NO_PHONE);
  const [ownerPassword, setOwnerPassword]       = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [pwReadOnly, setPwReadOnly]             = useState(true);
  const [confirmPwReadOnly, setConfirmPwReadOnly] = useState(true);
  const [address, setAddress]                   = useState(EMPTY_ORG_ADDRESS);
  const [ownerLearner, setOwnerLearner]         = useState(NO_OWNER_LEARNER);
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

  useEffect(() => {
    apiServiceHandler('GET', 'industry-type/list-all')
      .then(indRes => {
        const types = Array.isArray(indRes?.data) ? indRes.data : (Array.isArray(indRes) ? indRes : []);
        setIndustryTypes(types);
      })
      .catch(() => {});
  }, []);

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
  }

  function validate() {
    const e = {};
    if (!orgName.trim()) e.org_name = 'Organization name is required.';
    // Industry is asked here, so the owner isn't sent to fill it in later (QA B9).
    if (!industryTypeIds.length) e.industry = 'Choose at least one industry type.';
    if (!ownerEmail.trim()) e.owner_email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim()))
      e.owner_email = 'Enter a valid email address.';
    const phoneError = intlPhoneProblem(ownerPhone.iso, ownerPhone.number, { required: true });
    if (phoneError) e.owner_whatsapp = phoneError;
    if (!ownerPassword) e.owner_password = 'Password is required.';
    else if (ownerPassword.length < 8) e.owner_password = 'Password must be at least 8 characters.';
    if (ownerPassword !== ownerConfirmPassword)
      e.owner_confirm = 'Passwords do not match.';
    if (ownerLearner.on) {
      const nameError = learnerNameProblem(ownerLearner.name);
      if (nameError) e.owner_learner_name = nameError;
    }
    return { ...e, ...addressErrors(address) };
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const e2 = validate();
    if (Object.keys(e2).length) { setErrors(e2); return; }
    setErrors({});
    setSubmitting(true);
    const email = ownerEmail.trim().toLowerCase();
    const whatsapp = formatIntlPhone(ownerPhone.iso, ownerPhone.number);
    let orgId = null;
    try {
      // Name, email and WhatsApp No are checked before anything is created (QA B2).
      const taken = await orgFormConflicts({ orgName, email, whatsapp });
      if (Object.keys(taken).length) {
        setErrors(taken);
        toast.warning('Some details are already in use. Please check the highlighted fields.');
        return;
      }

      const fd = new FormData();
      fd.append('org_name', orgName.trim());
      fd.append('ownerId', '');
      fd.append('industryTypeIds', JSON.stringify(industryTypeIds));
      fd.append('status', 'active');
      if (logoFile) fd.append('org_logo', logoFile);
      appendAddress(fd, address);
      const orgRes = await apiServiceHandler('POST', 'organization/create', fd);
      orgId = orgRes?.data?._id ?? orgRes?.data?.id ?? orgRes?._id ?? orgRes?.id ?? null;

      let userRes;
      try {
        userRes = await apiServiceHandler('POST', 'user/admin/create', {
          name:        email,
          email,
          password:    ownerPassword,
          whatsapp_no: whatsapp,
          user_type:   'organization',
          orgId,
          orgRole:     'owner',
          status:      'active',
        });
      } catch (ownerErr) {
        // No organization is left behind without its owner.
        if (orgId) await apiServiceHandler('POST', `organization/discard/${orgId}`, {}).catch(() => {});
        throw ownerErr;
      }
      const userId = userRes?.data?._id ?? userRes?.data?.id ?? userRes?._id ?? userRes?.id ?? null;

      if (orgId && userId) {
        await apiServiceHandler('PUT', `organization/update/${orgId}`, { ownerId: userId });
      }

      // The owner learns too: their own learner profile on the same login and number.
      if (ownerLearner.on && orgId && userId) {
        try {
          await addOwnerLearner(userId, ownerLearner.name);
        } catch (learnerErr) {
          toast.warning(`Organization created, but the owner could not be added as a learner: ${learnerErr?.message || 'please try again'}. Use “Add owner as learner” on the organization page.`, { duration: 9000 });
          router.push(`/superadmin/organizations/${orgId}`);
          return;
        }
        toast.success('Organization created. The owner is also a learner — assign them courses like any learner.');
      } else {
        toast.success('Organization created successfully.');
      }
      router.push('/superadmin/organizations');
    } catch (err) {
      const fieldError = fieldErrorFrom(err);
      if (fieldError) setErrors(fieldError);
      toast.warning(err?.message || 'Failed to create organization. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  // Leaving a half-filled form asks first (QA B24).
  useUnsavedChangesWarning(Boolean(orgName.trim() || ownerEmail.trim()));

  return (
    <SuperAdminShell activeSection="organizations">
      <button className={s.backBtn} onClick={() => router.push('/superadmin/organizations')}>
        {BackArrow} Back to Organizations
      </button>

      <h1 className={s.pageTitle}>Add Organization</h1>
      <p className={s.pageSubtitle}>Create a new organization</p>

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
                    onBlur={() => checkTakenOnBlur(setErrors, 'org_name', { orgName })}
                    autoComplete="off"
                  />
                  {errors.org_name && <span className={s.errorMsg}>{errors.org_name}</span>}
                </div>

                <div className={s.formGroup}>
                  <label className={s.label}>Logo Image</label>
                  {logoPreview ? (
                    <div className={s.imagePreviewWrap}>
                      <img src={logoPreview} alt="Logo preview" className={s.imagePreview} />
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
                  Industry Type <span className={s.required}>*</span>
                </label>
                <SelectedIndustryTypes industryTypes={industryTypes} selectedIds={industryTypeIds} />
                <IndustryTypeTree
                  industryTypes={industryTypes}
                  setIndustryTypes={setIndustryTypes}
                  selectedIds={industryTypeIds}
                  setSelectedIds={(update) => { setIndustryTypeIds(update); clearError('industry'); }}
                  listHeight={INDUSTRY_LIST_HEIGHT}
                />
                {errors.industry && <span className={s.errorMsg} role="alert">{errors.industry}</span>}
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
            <div className={s.formRow}>
              <div className={s.formGroup}>
                <label className={s.label} htmlFor="owner-email">Email <span className={s.required}>*</span></label>
                <input id="owner-email" aria-invalid={errors.owner_email ? 'true' : undefined}
                  className={s.input}
                  type="email"
                  placeholder="owner@organization.com"
                  value={ownerEmail}
                  onChange={e => { setOwnerEmail(e.target.value); clearError('owner_email'); }}
                  onBlur={() => checkTakenOnBlur(setErrors, 'owner_email', { email: ownerEmail })}
                  autoComplete="off"
                />
                {errors.owner_email && <span className={s.errorMsg}>{errors.owner_email}</span>}
              </div>
              <OwnerWhatsAppField phone={ownerPhone} setPhone={changePhone} error={errors.owner_whatsapp} s={s} />
            </div>
            <div className={s.formRow}>
              <div className={s.formGroup}>
                <label className={s.label} htmlFor="owner-password">Password <span className={s.required}>*</span></label>
                <PasswordInput id="owner-password" aria-invalid={errors.owner_password ? 'true' : undefined}
                  className={s.input}
                  placeholder="Minimum 8 characters"
                  value={ownerPassword}
                  onChange={e => { setOwnerPassword(e.target.value); clearError('owner_password', 'owner_confirm'); }}
                  readOnly={pwReadOnly}
                  onFocus={() => setPwReadOnly(false)}
                  autoComplete="new-password"
                />
                {errors.owner_password && <span className={s.errorMsg}>{errors.owner_password}</span>}
              </div>
              <div className={s.formGroup}>
                <label className={s.label} htmlFor="owner-confirm-password">Confirm Password <span className={s.required}>*</span></label>
                <PasswordInput id="owner-confirm-password" aria-invalid={errors.owner_confirm ? 'true' : undefined}
                  className={s.input}
                  placeholder="Re-enter password"
                  value={ownerConfirmPassword}
                  onChange={e => { setOwnerConfirmPassword(e.target.value); clearError('owner_confirm'); }}
                  readOnly={confirmPwReadOnly}
                  onFocus={() => setConfirmPwReadOnly(false)}
                  autoComplete="new-password"
                />
                {errors.owner_confirm && <span className={s.errorMsg}>{errors.owner_confirm}</span>}
              </div>
            </div>
            <OwnerLearnerOption value={ownerLearner} onChange={setOwnerLearner}
              error={errors.owner_learner_name} disabled={submitting} />
          </div>
        </div>

        {errors.submit && <p className={s.errorMsg}>{errors.submit}</p>}
        <div className={s.formActions}>
          <button type="button" className={s.btnCancel} onClick={() => router.push('/superadmin/organizations')}>
            Cancel
          </button>
          <button type="submit" className={s.btnSubmit} disabled={submitting}>
            {submitting ? 'Creating…' : 'Create Organization'}
          </button>
        </div>
      </form>
    </SuperAdminShell>
  );
}
