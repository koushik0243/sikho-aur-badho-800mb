import { Suspense } from 'react';
import SuperAdminQuizResult from '../../../Components/SuperAdmin/Organizations/SuperAdminQuizResult';

export default function QuizResultPage() {
  return <Suspense fallback={null}><SuperAdminQuizResult /></Suspense>;
}
