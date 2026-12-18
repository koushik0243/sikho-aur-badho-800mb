import { Suspense } from 'react';
import OrgLearnerEdit from '../../../../../../Components/SuperAdmin/OrgUserAssignment/OrgLearnerEdit';

// useSearchParams (?back=) needs a Suspense boundary.
export const metadata = { title: 'Edit · Organization User Assignment' };
export default function Page() {
  return (
    <Suspense fallback={null}>
      <OrgLearnerEdit />
    </Suspense>
  );
}
