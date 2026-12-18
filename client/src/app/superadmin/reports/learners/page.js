import { Suspense } from 'react';
import SuperAdminLearnersReport from '../../../../Components/SuperAdmin/Reports/SuperAdminLearnersReport';

export const metadata = { title: 'Learners · Reports' };
export default function LearnersReportPage() {
  return <Suspense fallback={null}><SuperAdminLearnersReport /></Suspense>;
}
