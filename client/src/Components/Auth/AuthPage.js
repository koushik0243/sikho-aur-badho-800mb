'use client';

import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  selectAuthView,
  selectIsAuthenticated,
  selectDashboardRoute,
  setResetToken,
  setWelcomeData,
  selectResetToken,
} from '../../redux/slices/authSlice';
import AuthSlider from './AuthSlider';
import LoginForm from './LoginForm';
import OtpForm from './OtpForm';
import ForgotPasswordForm from './ForgotPasswordForm';
import ResetLinkSentForm from './ResetLinkSentForm';
import SetNewPasswordForm from './SetNewPasswordForm';
import WelcomeScreen from './WelcomeScreen';
import styles from './Auth.module.css';
import { toast } from 'sonner';
import { LOGOUT_REASONS, afterLoginPath } from '../../utils/authSession';

/**
 * The sign-in page. `initialView="forgotPassword"` is the /forgot-password route (QA F9):
 * the same screen with its own address, so it can be linked and the Back button works.
 */
export default function AuthPage({ initialView = null }) {
  const dispatch = useDispatch();
  const router = useRouter();
  const searchParams = useSearchParams();

  const authView = useSelector(selectAuthView);
  const isAuthenticated = useSelector(selectIsAuthenticated);
  const dashboardRoute = useSelector(selectDashboardRoute);
  // A reset link (?token=) or, for a super admin whose password must change, the sign-in step.
  const stateResetToken = useSelector(selectResetToken);

  // Handle reset-password token from URL (?token=xxx)
  useEffect(() => {
    const resetToken = searchParams.get('token');
    const type = searchParams.get('type'); // 'reset' | 'activate'

    if (resetToken && type === 'reset') {
      dispatch(setResetToken(resetToken));
    }

    if (resetToken && type === 'activate') {
      // Invitation link — decode welcome data from query params
      dispatch(
        setWelcomeData({
          name: searchParams.get('name') || '',
          store: searchParams.get('store') || '',
          role: searchParams.get('role') || '',
          plan: searchParams.get('plan') || '',
          activationToken: resetToken,
        })
      );
    }
  }, [dispatch, searchParams]);

  // Signed out automatically (/login?reason=expired etc.): say why, once.
  useEffect(() => {
    const message = LOGOUT_REASONS[searchParams.get('reason')];
    if (message) toast.info(message, { id: 'logout-reason', duration: 8000 });
  }, [searchParams]);

  // Signed in: back to the page they were opening (?next=, e.g. a link in an email) when
  // it belongs to their own portal, otherwise their dashboard.
  const next = searchParams.get('next');
  useEffect(() => {
    if (isAuthenticated) {
      router.replace(afterLoginPath(next, dashboardRoute));
    }
  }, [isAuthenticated, dashboardRoute, next, router]);

  function renderForm() {
    // On /forgot-password the form stays until the link is sent; "login" there means the
    // initial state, not a request to leave (the Back link navigates to /login itself).
    const view = initialView && authView === 'login' ? initialView : authView;
    switch (view) {
      case 'otp':
        return <OtpForm />;
      case 'forgotPassword':
        return <ForgotPasswordForm />;
      case 'resetLinkSent':
        return <ResetLinkSentForm />;
      case 'setNewPassword':
        return <SetNewPasswordForm resetToken={searchParams.get('token') || stateResetToken} />;
      case 'welcome':
        return <WelcomeScreen />;
      case 'login':
      default:
        return <LoginForm />;
    }
  }

  return (
    <div className={styles.authWrapper}>
      <AuthSlider />
      <div className={styles.formPanel}>
        {renderForm()}
      </div>
    </div>
  );
}
