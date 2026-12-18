import apiServiceHandler from '../service/apiService';
import { USER_TYPE_ROUTES } from '../redux/slices/authSlice';
import { saveSession } from '../utils/authSession';

// "Learn myself": a store owner switches between the store and their own learner view
// (server/users/self_learner.js). The same sign-in continues as the other view: the server
// renews its cookies, and the answer's marker replaces this one where a sign-in keeps it
// (localStorage, or this tab only in a super admin's "Log in as" tab — lib/tabSession.js). A full page load then starts
// the other portal cleanly; other open tabs follow it (hooks/useAuthGuard.js).

const SWITCH_PATH = Object.freeze({
  learner: 'user/self-learner/switch',
  store: 'user/self-learner/switch-back',
});

/**
 * @param {'learner' | 'store'} to
 * @returns {Promise<void>} resolves as the page starts loading the other view; rejects
 *          with the server's message when the switch is refused
 */
export async function switchView(to) {
  const res = await apiServiceHandler('POST', SWITCH_PATH[to], {});
  const { session, ...user } = res?.data || {};
  if (!user.user_type || !saveSession({ ...user, session })) throw new Error('The switch could not be completed. Please try again.');
  localStorage.setItem('authUser', JSON.stringify(user));
  localStorage.setItem('authUserType', user.user_type);
  window.location.replace(USER_TYPE_ROUTES[user.user_type] || '/login');
}
