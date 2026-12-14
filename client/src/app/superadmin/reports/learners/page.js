import { Suspense } from 'react';
import SuperAdminLearnersReport from '../../../../Components/SuperAdmin/Reports/SuperAdminLearnersReport';

export default function LearnersReportPage() {
  return <Suspense fallback={null}><SuperAdminLearnersReport /></Suspense>;
}
