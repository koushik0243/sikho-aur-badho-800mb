import { Suspense } from 'react';
import AssignmentResult from '../../../Components/StoreOwner/AssignmentResult/AssignmentResult';

// useSearchParams (?learnerId=&courseId=&chapterId=) needs a Suspense boundary.
export default function Page() {
  return (
    <Suspense fallback={null}>
      <AssignmentResult />
    </Suspense>
  );
}
