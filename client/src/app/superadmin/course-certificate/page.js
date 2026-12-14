import { Suspense } from 'react';
import SuperAdminCourseCertificate from '../../../Components/SuperAdmin/Organizations/SuperAdminCourseCertificate';

export default function CourseCertificatePage() {
  return <Suspense fallback={null}><SuperAdminCourseCertificate /></Suspense>;
}
