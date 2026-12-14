'use client';

import SuperAdminShell from '../SuperAdminShell';
import CourseCertificate from '../../StoreOwner/CourseCertificate/CourseCertificate';
import useOrgSelect from './useOrgSelect';

/** Super admin · Course Certificate — the store owner certificate page, with an organization picker. */
export default function SuperAdminCourseCertificate() {
  const { orgId, orgSelect } = useOrgSelect();
  return (
    <SuperAdminShell activeSection="course-certificate">
      {/* key: a new organization starts the learner / course picks afresh. */}
      <CourseCertificate key={orgId || 'none'} orgId={orgId} orgSelect={orgSelect} />
    </SuperAdminShell>
  );
}
