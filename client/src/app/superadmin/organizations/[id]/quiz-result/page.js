import { Suspense } from 'react';
import OrgQuizResult from '../../../../../Components/SuperAdmin/Organizations/OrgQuizResult';
export const metadata = { title: 'Quiz Result · Organizations' };
export default function OrgQuizResultPage() {
  return <Suspense fallback={null}><OrgQuizResult /></Suspense>;
}
