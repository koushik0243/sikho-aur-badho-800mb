import { Suspense } from 'react';
import OrgLearnerEdit from '../../../../../../Components/SuperAdmin/OrgUserAssignment/OrgLearnerEdit';

// useSearchParams (?back=) needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <OrgLearnerEdit />
    </Suspense>
  );
}
