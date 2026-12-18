import { Suspense } from 'react';
import SuperAdminCourseCertificate from '../../../Components/SuperAdmin/Organizations/SuperAdminCourseCertificate';

export const metadata = { title: 'Course Certificate' };
export default function CourseCertificatePage() {
  return <Suspense fallback={null}><SuperAdminCourseCertificate /></Suspense>;
}
