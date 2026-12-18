'use client';

import LearnerShell from '../../Components/Learner/LearnerShell';
import PortalGate from '../../Components/PortalGate/PortalGate';

// Only a learner's sign-in (or a store owner's learner view) renders the portal.
export default function LearnerLayout({ children }) {
  return (
    <PortalGate account="employee">
      <LearnerShell>{children}</LearnerShell>
    </PortalGate>
  );
}
