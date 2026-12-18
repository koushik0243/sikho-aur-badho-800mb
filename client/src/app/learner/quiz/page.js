import { redirect } from 'next/navigation';

// Quiz results moved to /learner/quiz-results (Assessments menu).
export const metadata = { title: 'Quiz' };
export default function QuizRedirectPage() {
  redirect('/learner/quiz-results');
}
