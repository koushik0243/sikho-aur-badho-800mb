'use client';

import SuperAdminShell from '../SuperAdminShell';
import AptitudeResult from '../../StoreOwner/AptitudeResult/AptitudeResult';
import useOrgSelect from './useOrgSelect';

/** Super admin · Aptitude Result — a learner's aptitude test review, with an organization picker. */
export default function SuperAdminAptitudeResult() {
  const { orgId, orgName, orgSelect } = useOrgSelect();
  return (
    <SuperAdminShell activeSection="aptitude-result">
      {/* key: a new organization starts the learner / course / attempt picks afresh. */}
      <AptitudeResult key={orgId || 'none'} orgId={orgId} orgName={orgName} orgSelect={orgSelect} />
    </SuperAdminShell>
  );
}
