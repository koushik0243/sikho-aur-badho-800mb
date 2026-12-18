import { Suspense } from 'react';
import StoreOwnerLearnersReport from '../../../../Components/StoreOwner/Reports/LearnersReport';

export const metadata = { title: 'Learners · Reports' };
export default function LearnersReportPage() {
  return <Suspense fallback={null}><StoreOwnerLearnersReport /></Suspense>;
}
