import { redirect } from 'next/navigation';

// Quiz results moved to /learner/quiz-results (Assessments menu).
export default function QuizRedirectPage() {
  redirect('/learner/quiz-results');
}
