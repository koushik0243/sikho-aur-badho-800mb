import { Suspense } from 'react';
import AssignmentResult from '../../../Components/StoreOwner/AssignmentResult/AssignmentResult';

// useSearchParams (?learnerId=&courseId=&chapterId=) needs a Suspense boundary.
export const metadata = { title: 'Assignment Result' };
export default function Page() {
  return (
    <Suspense fallback={null}>
      <AssignmentResult />
    </Suspense>
  );
}
