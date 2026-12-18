import { Suspense } from 'react';
import AssignmentResultList from '../../../Components/SuperAdmin/AssignmentResult/AssignmentResultList';

export const metadata = { title: 'Assignment Result' };
export default function AssignmentResultPage() {
  return <Suspense fallback={null}><AssignmentResultList /></Suspense>;
}
