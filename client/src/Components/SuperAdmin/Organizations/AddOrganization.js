'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import IndustryTypeTree from './IndustryTypeTree';
import OrgAddressFields, { EMPTY_ORG_ADDRESS, addressErrors, appendAddress } from './OrgAddressFields';
import sPage from "./AddOrganization.module.css";
import PasswordInput from '../../PasswordInput/PasswordInput';
import { withAdminKit } from '../AdminKit/AdminKit';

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

// Optional 10-digit Indian mobile number, with or without a +91 country code
// (matches the "+91 98765 43210" format already used elsewhere,
// e.g. client/src/Components/StoreOwner/AddLearner/AddLearner.js).
const WHATSAPP_NO_REGEX = /^(\+91[\s-]?)?[6-9]\d{9}$/;

export default function AddOrganization() {
  const router = useRouter();

  const [orgName, setOrgName]                   = useState('');
  const [logoFile, setLogoFile]                 = useState(null);
  const [logoPreview, setLogoPreview]           = useState('');
  const [industryTypeIds, setIndustryTypeIds]   = useState([]);
  const [industryTypes, setIndustryTypes]       = useState([]);
  const [ownerEmail, setOwnerEmail]             = useState('');
  const [ownerWhatsapp, setOwnerWhatsapp]       = useState('');
  const [ownerPassword, setOwnerPassword]       = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [pwReadOnly, setPwReadOnly]             = useState(true);
  const [confirmPwReadOnly, setConfirmPwReadOnly] = useState(true);
  const [address, setAddress]                   = useState(EMPTY_ORG_ADDRESS);
  const [errors, setErrors]                     = useState({});
  const [submitting, setSubmitting]             = useState(false);

  useEffect(() => {
    apiServiceHandler('GET', 'industry-type/list-all')
      .then(indRes => {
        const types = Array.isArray(indRes?.data) ? indRes.data : (Array.isArray(indRes) ? indRes : []);
        setIndustryTypes(types);
      })
      .catch(() => {});
  }, []);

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
    if (!ownerEmail.trim()) e.owner_email = 'Email is required.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim()))
      e.owner_email = 'Enter a valid email address.';
    if (!ownerWhatsapp.trim()) e.owner_whatsapp = 'WhatsApp number is required.';
    else if (!WHATSAPP_NO_REGEX.test(ownerWhatsapp.trim()))
      e.owner_whatsapp = 'Enter a valid 10-digit mobile number (optionally with +91).';
    if (!ownerPassword) e.owner_password = 'Password is required.';
    else if (ownerPassword.length < 6) e.owner_password = 'Password must be at least 6 characters.';
    if (ownerPassword !== ownerConfirmPassword)
      e.owner_confirm = 'Passwords do not match.';
    return { ...e, ...addressErrors(address) };
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const e2 = validate();
    if (Object.keys(e2).length) { setErrors(e2); return; }
    setErrors({});
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('org_name', orgName.trim());
      fd.append('ownerId', '');
      fd.append('industryTypeIds', JSON.stringify(industryTypeIds));
      fd.append('status', 'active');
      if (logoFile) fd.append('org_logo', logoFile);
      appendAddress(fd, address);
      const orgRes = await apiServiceHandler('POST', 'organization/create', fd);
      const orgId = orgRes?.data?._id ?? orgRes?.data?.id ?? orgRes?._id ?? orgRes?.id ?? null;

      const userRes = await apiServiceHandler('POST', 'user/admin/create', {
        name:        ownerEmail.trim(),
        email:       ownerEmail.trim(),
        password:    ownerPassword,
        whatsapp_no: ownerWhatsapp.trim(),
        user_type:   'organization',
        orgId,
        orgRole:     'owner',
        status:      'active',
      });
      const userId = userRes?.data?._id ?? userRes?.data?.id ?? userRes?._id ?? userRes?.id ?? null;

      if (orgId && userId) {
        await apiServiceHandler('PUT', `organization/update/${orgId}`, { ownerId: userId });
      }

      toast.success('Organization created successfully.');
      router.push('/superadmin/organizations');
    } catch (err) {
      toast.warning(err?.message || 'Failed to create organization. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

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
                  <label className={s.label}>Organization Name <span className={s.required}>*</span></label>
                  <input
                    className={s.input}
                    type="text"
                    placeholder="Enter organization name"
                    value={orgName}
                    onChange={e => setOrgName(e.target.value)}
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
                  Industry Type
                  {industryTypeIds.length > 0 && (
                    <span className={s.coursesBadge}>{industryTypeIds.length} selected</span>
                  )}
                </label>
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
            <OrgAddressFields address={address} setAddress={setAddress} errors={errors} s={s} />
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
                <label className={s.label}>Email <span className={s.required}>*</span></label>
                <input
                  className={s.input}
                  type="email"
                  placeholder="owner@organization.com"
                  value={ownerEmail}
                  onChange={e => setOwnerEmail(e.target.value)}
                  autoComplete="off"
                />
                {errors.owner_email && <span className={s.errorMsg}>{errors.owner_email}</span>}
              </div>
              <div className={s.formGroup}>
                <label className={s.label}>WhatsApp No <span className={s.required}>*</span></label>
                <input
                  className={s.input}
                  type="tel"
                  placeholder="e.g. 98765 43210"
                  value={ownerWhatsapp}
                  onChange={e => setOwnerWhatsapp(e.target.value)}
                  autoComplete="off"
                />
                {errors.owner_whatsapp && <span className={s.errorMsg}>{errors.owner_whatsapp}</span>}
              </div>
            </div>
            <div className={s.formRow}>
              <div className={s.formGroup}>
                <label className={s.label}>Password <span className={s.required}>*</span></label>
                <PasswordInput
                  className={s.input}
                  placeholder="Minimum 6 characters"
                  value={ownerPassword}
                  onChange={e => setOwnerPassword(e.target.value)}
                  readOnly={pwReadOnly}
                  onFocus={() => setPwReadOnly(false)}
                  autoComplete="new-password"
                />
                {errors.owner_password && <span className={s.errorMsg}>{errors.owner_password}</span>}
              </div>
              <div className={s.formGroup}>
                <label className={s.label}>Confirm Password <span className={s.required}>*</span></label>
                <PasswordInput
                  className={s.input}
                  placeholder="Re-enter password"
                  value={ownerConfirmPassword}
                  onChange={e => setOwnerConfirmPassword(e.target.value)}
                  readOnly={confirmPwReadOnly}
                  onFocus={() => setConfirmPwReadOnly(false)}
                  autoComplete="new-password"
                />
                {errors.owner_confirm && <span className={s.errorMsg}>{errors.owner_confirm}</span>}
              </div>
            </div>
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
