// Login-session utilities shared by all three portals (SuperAdmin, StoreOwner, Learner).
//
// A login lasts exactly as long as its token: the server issues it with an expiry (JWT
// `exp`, JWT_EXPIRE on the server). There is no inactivity timeout and closing the
// browser does not sign anyone out. Every action in a portal (each request, click, form
// submit, key press and page navigation — see hooks/useAuthGuard.js and
// service/apiService.js) first checks the stored token: when it is missing or expired,
// the user is signed out and sent to the login page.
//
// The token lives in localStorage (many pages read it directly from there for one-off
// requests).

const AUTH_LOCAL_KEYS = ['adminToken', 'BHARAT_TOKEN', 'authUser', 'authUserType'];
// Left behind by the removed 30-minute inactivity rule; cleared on sign-out.
const LEGACY_LOCAL_KEYS = ['lastActivityAt'];
const LEGACY_SESSION_KEYS = ['sessionAlive'];

// Treat the token as expired a little early, so a request never leaves with seconds to go.
const EXPIRY_SKEW_MS = 5 * 1000;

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

/** This tab's stored login token (without "Bearer "), or null. */
export function getStoredToken() {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('adminToken') || localStorage.getItem('BHARAT_TOKEN');
  if (!raw || raw === 'undefined' || raw === 'null') return null;
  const token = String(raw).trim().replace(/^"|"$/g, '');
  return (token.startsWith('Bearer ') ? token.slice(7).trim() : token) || null;
}

/** When the token expires (ms since epoch), from its `exp` claim; null if it carries none. */
export function tokenExpiresAt(token) {
  try {
    const part = String(token || '').split('.')[1];
    if (!part) return null;
    const payload = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    return Number.isFinite(payload?.exp) ? payload.exp * 1000 : null;
  } catch {
    return null; // not a readable JWT — the server will judge it
  }
}

/** A token's claims (not verified — the server does that), or null. */
export function tokenClaims(token = getStoredToken()) {
  try {
    const part = String(token || '').split('.')[1];
    return part ? JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) : null;
  } catch {
    return null;
  }
}

/** The account a token belongs to (its `_id` claim), or null. */
function tokenAccount(token) {
  const id = tokenClaims(token)?._id;
  return id ? String(id) : null;
}

/**
 * True when `to` is the other view of the same person as `from` ("Learn myself"): a store
 * owner switching to their learner view (viewAsOwner) or back. Not a different login.
 */
export function isViewSwitch(from, to) {
  const a = tokenClaims(from);
  const b = tokenClaims(to);
  if (!a?._id || !b?._id) return false;
  return (Boolean(b.viewAsOwner) && String(b.viewAsOwner) === String(a._id))
    || (Boolean(a.viewAsOwner) && String(a.viewAsOwner) === String(b._id));
}

/** True while this tab is a store owner's learner view (opened with "Switch to Learner view"). */
export const inLearnerView = () => Boolean(tokenClaims()?.viewAsOwner);

/** Fired on window when renewStoredToken replaces this tab's token: detail { from, to }. */
export const TOKEN_RENEWED_EVENT = 'auth:token-renewed';

/**
 * Stores a fresh token the server issued for the SAME account (e.g. after a learner
 * changed their sign-in email), and tells the session guard (hooks/useAuthGuard.js), which
 * would otherwise read a changed token as "someone else signed in" and end the session.
 * @returns {boolean} false (nothing stored) when the token is for another account
 */
export function renewStoredToken(token) {
  if (typeof window === 'undefined') return false;
  const from = getStoredToken();
  const account = tokenAccount(token);
  if (!token || !account || account !== tokenAccount(from)) return false;
  localStorage.setItem('adminToken', token);
  window.dispatchEvent(new CustomEvent(TOKEN_RENEWED_EVENT, { detail: { from, to: token } }));
  return true;
}

/** True once the token's expiry time has passed (false if it has no expiry). */
export function isTokenExpired(token = getStoredToken()) {
  const expiresAt = tokenExpiresAt(token);
  return expiresAt !== null && Date.now() >= expiresAt - EXPIRY_SKEW_MS;
}

/**
 * Why the stored login can't be used, or null when it can:
 *   'missing' — no token is stored (signed out, or storage was cleared)
 *   'expired' — the token's expiry time has passed
 */
export function sessionProblem() {
  const token = getStoredToken();
  if (!token) return 'missing';
  if (isTokenExpired(token)) return 'expired';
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
};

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

/** The user's own "Logout": clears the login and opens the login page (no message). */
export function signOut() {
  if (typeof window === 'undefined') return;
  signingOut = true;
  clearStoredSession();
  if (window.location.pathname !== '/login') window.location.replace('/login');
}

/**
 * Sends the browser to /login WITHOUT clearing storage — for when another tab now holds a
 * different, valid login that must not be wiped (the login page then follows that login).
 */
export function goToLogin(reason) {
  if (typeof window === 'undefined' || window.location.pathname === '/login') return;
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
 * The check every portal action runs first. On a portal page with a missing or expired
 * token it signs the user out (login page) and returns false; otherwise true. Public pages
 * (login, signup, …) always return true.
 */
export function ensureActiveSession() {
  if (!isPortalPage() || signingOut) return true;
  const problem = sessionProblem();
  if (!problem) return true;
  forceLogout(problem);
  return false;
}
