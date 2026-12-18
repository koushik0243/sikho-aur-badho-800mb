import { Suspense } from 'react';
import AuthPage from '../../Components/Auth/AuthPage';

export const metadata = {
  title: 'Forgot password',
  description: 'Get a password reset link for your SikhoAurBadho account.',
};

export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <AuthPage initialView="forgotPassword" />
    </Suspense>
  );
}
