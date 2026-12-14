import { Suspense } from 'react';
import SuperAdminAptitudeResult from '../../../Components/SuperAdmin/Organizations/SuperAdminAptitudeResult';

export default function AptitudeResultPage() {
  return <Suspense fallback={null}><SuperAdminAptitudeResult /></Suspense>;
}
