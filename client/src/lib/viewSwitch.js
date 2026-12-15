import apiServiceHandler from '../service/apiService';
import { USER_TYPE_ROUTES } from '../redux/slices/authSlice';

// "Learn myself": a store owner switches between the store and their own learner view
// (server/users/self_learner.js). The server answers with the other view's login, which
// replaces this one in the same place a sign-in keeps it (localStorage, or this tab only
// in a super admin's "Log in as" tab — lib/tabSession.js). A full page load then starts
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
  const { secret, ...user } = res?.data || {};
  if (!secret || !user.user_type) throw new Error('The switch could not be completed. Please try again.');
  localStorage.setItem('adminToken', secret);
  localStorage.setItem('authUser', JSON.stringify(user));
  localStorage.setItem('authUserType', user.user_type);
  window.location.replace(USER_TYPE_ROUTES[user.user_type] || '/login');
}
