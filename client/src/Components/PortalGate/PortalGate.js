'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSelector } from 'react-redux';
import {
  selectAuthReady, selectIsAuthenticated, selectUser, selectUserType, USER_TYPE_ROUTES,
} from '../../redux/slices/authSlice';
import { loginPath } from '../../utils/authSession';

/**
 * What a portal may show: 'wait' until the saved sign-in has been read, 'login' when there is
 * none, 'elsewhere' when it belongs to another account type, else 'show'.
 * @param {{ authReady: boolean, isAuthed: boolean, accountType: string|null }} state
 * @param {string} portalAccount  'superadmin' | 'organization' | 'employee'
 */
export function portalAccess({ authReady, isAuthed, accountType }, portalAccount) {
  if (!authReady) return 'wait';
  if (!isAuthed) return 'login';
  if (!accountType) return 'wait';
  return accountType === portalAccount ? 'show' : 'elsewhere';
}

/**
 * Shows a portal's pages only to its own account type (QA C14). Until that is known nothing
 * of the portal is rendered, so a learner opening a /superadmin link never starts the super
 * admin pages' API calls; they are sent to their own dashboard (or to sign in) instead.
 * The API refuses other accounts' data in any case — this keeps the calls from being made.
 */
export default function PortalGate({ account, children }) {
  const router = useRouter();
  const authReady = useSelector(selectAuthReady);
  const isAuthed = useSelector(selectIsAuthenticated);
  const user = useSelector(selectUser);
  const userType = useSelector(selectUserType);
  const accountType = userType || user?.user_type || null;
  const access = portalAccess({ authReady, isAuthed, accountType }, account);

  useEffect(() => {
    if (access === 'login') router.replace(loginPath()); // back to this page after signing in
    if (access === 'elsewhere') router.replace(USER_TYPE_ROUTES[accountType] || '/login');
  }, [access, accountType, router]);

  if (access === 'show') return children;
  return (
    <div role="status" aria-busy="true" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#6b7280', fontSize: 14 }}>
      Loading…
    </div>
  );
}
