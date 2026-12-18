import { Suspense } from 'react';
import QuizResult from '../../../Components/StoreOwner/QuizResult/QuizResult';
export const metadata = { title: 'Quiz Result' };
export default function QuizResultPage() {
  return <Suspense fallback={null}><QuizResult /></Suspense>;
}
