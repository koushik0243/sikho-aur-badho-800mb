import { Suspense } from 'react';
import OrgUserAssignmentList from '../../../Components/SuperAdmin/OrgUserAssignment/OrgUserAssignmentList';

export const metadata = { title: 'Organization User Assignment' };
export default function Page() {
  return (
    <Suspense fallback={<div style={{ padding: 24, color: '#6b7280' }}>Loading…</div>}>
      <OrgUserAssignmentList />
    </Suspense>
  );
}
