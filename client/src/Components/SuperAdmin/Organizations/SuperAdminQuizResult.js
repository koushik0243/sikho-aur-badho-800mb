'use client';

import SuperAdminShell from '../SuperAdminShell';
import QuizResult from '../../StoreOwner/QuizResult/QuizResult';
import useOrgSelect from './useOrgSelect';

/** Super admin · Quiz Result — the store owner review page, with an organization picker. */
export default function SuperAdminQuizResult() {
  const { orgId, orgName, orgSelect } = useOrgSelect();
  return (
    <SuperAdminShell activeSection="quiz-result">
      {/* key: a new organization starts the learner / course / chapter picks afresh. */}
      <QuizResult key={orgId || 'none'} orgId={orgId} orgName={orgName} orgSelect={orgSelect} />
    </SuperAdminShell>
  );
}
