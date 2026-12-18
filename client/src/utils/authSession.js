// Login-session utilities shared by all three portals (SuperAdmin, StoreOwner, Learner).
//
// The login itself lives in httpOnly cookies the API sets (server/_helpers/loginSession.js):
// page scripts never see a token, so a script injected into a page can't steal one. The
// browser sends the cookies with every API call (lib/apiCredentials.js); an access token
// that ran out is renewed there without the user noticing.
//
// What this tab keeps (localStorage 'authSession', no secret) is only a marker of the
// sign-in: its public id, the account, when it ends, and for a super admin's "Log in as"
// tab the cookie slot that tab uses (lib/tabSession.js keeps it in that tab only).
// A sign-in lasts until its end time (JWT_EXPIRE on the server). There is no inactivity
// timeout and closing the browser does not sign anyone out. Every action in a portal (each
// request, click, form submit, key press and page navigation — see hooks/useAuthGuard.js and
// service/apiService.js) first checks the marker: when it is missing or past its end, the
// user is signed out and sent to the login page.

import { API_URL } from '../lib/constant';

const SESSION_KEY = 'authSession';
// adminToken / BHARAT_TOKEN: where logins were kept before the cookies; cleared on sign-out.
const AUTH_LOCAL_KEYS = [SESSION_KEY, 'authUser', 'authUserType', 'adminToken', 'BHARAT_TOKEN'];
// Left behind by the removed 30-minute inactivity rule; cleared on sign-out.
const LEGACY_LOCAL_KEYS = ['lastActivityAt'];
const LEGACY_SESSION_KEYS = ['sessionAlive'];

// Treat the sign-in as over a little early, so a request never leaves with seconds to go.
const EXPIRY_SKEW_MS = 5 * 1000;

/** Header naming a "Log in as" tab's cookie slot (server/_helpers/loginSession.js). */
export const SLOT_HEADER = 'X-Auth-Slot';

// Pages that need a login. Anything else (login, signup, impersonate hand-off, …) is public.
const PORTAL_PATH = /^\/(superadmin|storeowner|learner|creator)(\/|$)/;
// Public pages inside a portal folder (no login needed; see app/storeowner/layout.js).
const PUBLIC_PORTAL_PATH = /^\/storeowner\/signup\/?$/;

/** True on a page that needs a login (a portal page). */
export function isPortalPage() {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  return PORTAL_PATH.test(path) && !PUBLIC_PORTAL_PATH.test(path);
}

/**
 * @typedef {{ id: string, account: string, userType: string, viewAsOwner: boolean,
 *             expiresAt: number|null, slot?: string }} SessionMarker
 */

/** This tab's sign-in marker, or null when it holds none. */
export function currentSession() {
  if (typeof window === 'undefined') return null;
  try {
    const marker = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return marker?.id && marker.account ? marker : null;
  } catch {
    return null;
  }
}

/** The signed-in account's id, or null. */
export const currentAccountId = () => currentSession()?.account || null;

/**
 * The marker for a login response: user fields + session { id, expiresAt, slot? }.
 * @returns {SessionMarker|null} null when the response carries no session
 */
export function markerFor(data) {
  const session = data?.session;
  if (!session?.id || !data?._id) return null;
  return {
    id: String(session.id),
    account: String(data._id),
    userType: String(data.user_type || ''),
    viewAsOwner: Boolean(data.viewAsOwner),
    expiresAt: Number.isFinite(session.expiresAt) ? session.expiresAt : null,
    ...(session.slot ? { slot: String(session.slot) } : {}),
  };
}

/** Stores the marker of a sign-in that just happened (its cookies were set by the server). */
export function saveSession(data) {
  const marker = markerFor(data);
  if (!marker || typeof window === 'undefined') return null;
  localStorage.setItem(SESSION_KEY, JSON.stringify(marker));
  return marker;
}

/**
 * True when `to` is the other view of the same sign-in as `from` ("Learn myself": a store
 * owner switching to their learner view or back): same sign-in id, other account.
 */
export function isViewSwitch(from, to) {
  return Boolean(from?.id && to?.id && from.id === to.id && from.account !== to.account);
}

/** True while this tab is a store owner's learner view (opened with "Switch to Learner view"). */
export const inLearnerView = () => Boolean(currentSession()?.viewAsOwner);

/** Headers that pick this tab's sign-in: a "Log in as" tab names its cookie slot. */
export function authHeaders() {
  const slot = currentSession()?.slot;
  return slot ? { [SLOT_HEADER]: slot } : {};
}

/** Fired on window when renewSession replaces this tab's marker: detail { from, to }. */
export const SESSION_RENEWED_EVENT = 'auth:session-renewed';

/**
 * Stores the marker of the SAME sign-in continuing with new details (e.g. after a learner
 * changed their sign-in email), and tells the session guard (hooks/useAuthGuard.js), which
 * would otherwise read a changed marker as "someone else signed in" and end the session.
 * @returns {boolean} false (nothing stored) when it is another sign-in or account
 */
export function renewSession(data) {
  if (typeof window === 'undefined') return false;
  const from = currentSession();
  const to = markerFor(data);
  if (!from || !to || to.id !== from.id || to.account !== from.account) return false;
  localStorage.setItem(SESSION_KEY, JSON.stringify(to));
  window.dispatchEvent(new CustomEvent(SESSION_RENEWED_EVENT, { detail: { from, to } }));
  return true;
}

/** True once the sign-in's end time has passed (false if it has none). */
export function isSessionOver(marker = currentSession()) {
  const end = marker?.expiresAt;
  return Number.isFinite(end) && Date.now() >= end - EXPIRY_SKEW_MS;
}

/**
 * Why this tab's sign-in can't be used, or null when it can:
 *   'missing' — no sign-in is stored (signed out, or storage was cleared)
 *   'expired' — the sign-in's end time has passed
 */
export function sessionProblem() {
  const marker = currentSession();
  if (!marker) return 'missing';
  if (isSessionOver(marker)) return 'expired';
  return null;
}

/** Clears every stored auth artifact (local + session storage). Safe to call anytime. */
export function clearStoredSession() {
  if (typeof window === 'undefined') return;
  [...AUTH_LOCAL_KEYS, ...LEGACY_LOCAL_KEYS].forEach((key) => localStorage.removeItem(key));
  LEGACY_SESSION_KEYS.forEach((key) => sessionStorage.removeItem(key));
}

// Why the user was sent to the login page (shown there once, see Components/Auth/AuthPage.js).
export const LOGOUT_REASONS = {
  expired: 'Your session has expired. Please sign in again.',
  missing: 'You are not signed in. Please sign in to continue.',
  invalid: 'Your session is no longer valid. Please sign in again.',
  changed: 'You signed in or out in another tab. Please sign in again to continue here.',
  // The server refused the login because the account was suspended or deactivated.
  inactive: 'Your account is not active. Please contact your administrator.',
};

/**
 * The login-page reason for a 401 the server sent back for a sign-in we did have:
 * 'inactive' when it said the account is not active, otherwise 'invalid'.
 * @param {unknown} error  an axios error (or anything with response.data.message)
 */
export function reasonFor401(error) {
  return /not active/i.test(String(error?.response?.data?.message || '')) ? 'inactive' : 'invalid';
}

// Set while the user signs out on purpose, so the checks below don't also report
// "not signed in" for a request or click that happens on the way to the login page.
let signingOut = false;

/**
 * Hard-logout: clears storage and sends the browser to /login via a full navigation
 * (not router.push) so every in-memory Redux/component state resets cleanly too.
 * @param {keyof LOGOUT_REASONS} [reason]  shown on the login page
 */
export function forceLogout(reason) {
  if (typeof window === 'undefined') return;
  clearStoredSession();
  goToLogin(signingOut ? undefined : reason);
}

/**
 * Tells the server to end this sign-in for good (POST /user/logout): its cookies are
 * removed and its tokens stop working everywhere — a copy included. `keepalive` lets the
 * request finish while the page moves on to the login screen.
 * @param {Record<string, string>} [headers]  authHeaders() of the sign-in to end
 */
export function endSessionOnServer(headers = authHeaders()) {
  try {
    fetch(`${API_URL}/user/logout`, {
      method: 'POST',
      credentials: 'include',
      headers,
      keepalive: true,
    }).catch(() => { /* offline: the sign-in still ends on its own */ });
  } catch { /* fetch unavailable */ }
}

/** The user's own "Logout": ends the login on the server, clears it here and opens the login page (no message). */
export function signOut() {
  if (typeof window === 'undefined') return;
  signingOut = true;
  endSessionOnServer();
  clearStoredSession();
  if (!/^\/(login|forgot-password)\/?$/.test(window.location.pathname)) window.location.replace('/login');
}

/**
 * Sends the browser to /login WITHOUT clearing storage — for when another tab now holds a
 * different, valid login that must not be wiped (the login page then follows that login).
 */
export function goToLogin(reason) {
  if (typeof window === 'undefined' || /^\/(login|forgot-password)\/?$/.test(window.location.pathname)) return;
  window.location.href = loginPath(reason);
}

/**
 * The login page's address. From a portal page it carries ?next= (that page), so after
 * signing in the user lands where they were going, e.g. a link in an email.
 * @param {keyof LOGOUT_REASONS} [reason]  shown on the login page
 */
export function loginPath(reason) {
  const params = new URLSearchParams();
  if (reason && LOGOUT_REASONS[reason]) params.set('reason', reason);
  if (typeof window !== 'undefined' && isPortalPage()) {
    params.set('next', `${window.location.pathname}${window.location.search}`);
  }
  const query = params.toString();
  return query ? `/login?${query}` : '/login';
}

/**
 * Where to go after signing in: ?next= when it is a page of the signed-in account's own
 * portal (same site only — never another site or another account type's pages), else
 * that account's dashboard.
 * @param {string|null} next         the ?next= value
 * @param {string} dashboardRoute    e.g. '/learner/dashboard'
 */
export function afterLoginPath(next, dashboardRoute) {
  const portal = /^\/[a-z]+\//.exec(String(dashboardRoute || ''))?.[0]; // '/learner/'
  const target = String(next || '');
  const sameSitePath = /^\/(?![\/\\])/.test(target) && !/[\r\n]/.test(target);
  return portal && sameSitePath && target.startsWith(portal) ? target : dashboardRoute;
}

/**
 * The check every portal action runs first. On a portal page with a missing or ended
 * sign-in it signs the user out (login page) and returns false; otherwise true. Public pages
 * (login, signup, …) always return true.
 */
export function ensureActiveSession() {
  if (!isPortalPage() || signingOut) return true;
  const problem = sessionProblem();
  if (!problem) return true;
  forceLogout(problem);
  return false;
}
