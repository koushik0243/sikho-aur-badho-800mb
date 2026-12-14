import { Suspense } from 'react';
import StoreOwnerLearnersReport from '../../../../Components/StoreOwner/Reports/LearnersReport';

export default function LearnersReportPage() {
  return <Suspense fallback={null}><StoreOwnerLearnersReport /></Suspense>;
}
