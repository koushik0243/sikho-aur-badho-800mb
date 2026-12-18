import { Suspense } from 'react';
import SuperAdminQuizResult from '../../../Components/SuperAdmin/Organizations/SuperAdminQuizResult';

export const metadata = { title: 'Quiz Result' };
export default function QuizResultPage() {
  return <Suspense fallback={null}><SuperAdminQuizResult /></Suspense>;
}
