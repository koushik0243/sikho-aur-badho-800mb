'use client';

import SuperAdminShell from '../SuperAdminShell';
import useOrgSelect from '../Organizations/useOrgSelect';
import LearnersReport from './LearnersReport';

const traineeUrl = (id) => `report/trainees/${id}`;

/** Super admin · Report → Learners: pick an organization and a learner. */
export default function SuperAdminLearnersReport() {
  const { orgId, orgName, orgSelect } = useOrgSelect();
  return (
    <SuperAdminShell activeSection="report-learners">
      <LearnersReport orgId={orgId} orgName={orgName} orgSelect={orgSelect} reportUrl={traineeUrl} />
    </SuperAdminShell>
  );
}
