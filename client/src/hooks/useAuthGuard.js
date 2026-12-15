'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import axios from 'axios';
import { API_URL } from '../lib/constant';
import {
  ensureActiveSession, forceLogout, goToLogin, sessionProblem,
  getStoredToken, tokenExpiresAt, TOKEN_RENEWED_EVENT, isViewSwitch, tokenClaims,
} from '../utils/authSession';
import { USER_TYPE_ROUTES } from '../redux/slices/authSlice';

// User actions checked before they run: clicks (buttons, links, menu items, icons — so
// create / edit / view / delete and link navigation), form submits, key presses and
// value changes. Listened for on window in the capture phase, so the check runs before
// any of the app's own handlers — and a refused action never reaches them.
const ACTION_EVENTS = ['click', 'auxclick', 'submit', 'keydown', 'change'];

// The token is also checked every 30 s and at the exact moment it expires, so an open
// page doesn't keep showing data on a dead login while nobody touches it. An interval
// (not only one long setTimeout) because timers don't fire reliably across sleep.
const CHECK_INTERVAL_MS = 30 * 1000;

// Ask the server whether the login is still good this often (and when the tab comes back
// into view, at most every SERVER_CHECK_MIN_GAP_MS). Catches what the token alone can't
// show: a deleted or deactivated account, or a token the server no longer accepts.
const SERVER_CHECK_INTERVAL_MS = 2 * 60 * 1000;
const SERVER_CHECK_MIN_GAP_MS = 30 * 1000;

// setTimeout can't wait longer than ~24.8 days.
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/** GET /user/session with this tab's token; a 401 means the login is over. */
async function sessionIsValid(token) {
  try {
    await axios.get(`${API_URL}/user/session?t=${Date.now()}`, { headers: { Authorization: `Bearer ${token}` } });
    return true;
  } catch (err) {
    // Only a definite "no" ends the session — a network blip or server error must not.
    return err?.response?.status !== 401;
  }
}

/**
 * Keeps each portal (SuperAdmin / StoreOwner / Learner) usable only with a live login.
 * The user is signed out and sent to the login page when, at any action or page change:
 *   • no login token is stored (signed out, or storage cleared), or
 *   • the token has expired,
 * and also when the server says the login is no longer valid (account deleted or
 * deactivated, token rejected), or another tab signed out / in as someone else.
 * There is no inactivity timeout, and closing the browser does not sign out.
 * Mount once per portal shell.
 */
export default function useAuthGuard() {
  const pathname = usePathname();

  // Every page change (link, menu, router.push, back/forward) checks the login first.
  useEffect(() => { ensureActiveSession(); }, [pathname]);

  useEffect(() => {
    // The login this page was opened with (or its renewal for the same account,
    // see renewStoredToken).
    let startToken = getStoredToken();
    if (!ensureActiveSession() || !startToken) return undefined;

    let ended = false;
    const end = (reason, clear = true) => {
      if (ended) return;
      ended = true;
      if (clear) forceLogout(reason); else goToLogin(reason);
    };

    /** True while the stored login is present, unexpired and the one this page started with. */
    const checkLocally = () => {
      if (ended) return false;
      const problem = sessionProblem();
      if (problem) { end(problem); return false; }
      const current = getStoredToken();
      if (current !== startToken) {
        // The same person switched between store and learner view in another tab: follow it.
        if (isViewSwitch(startToken, current)) {
          ended = true;
          window.location.replace(USER_TYPE_ROUTES[tokenClaims(current)?.user_type] || '/login');
          return false;
        }
        end('changed', false); // another login now
        return false;
      }
      return true;
    };

    // Before any user action: a refused action is stopped before the app sees it.
    const guardAction = (e) => {
      if (checkLocally()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    let lastServerCheck = 0;
    const checkWithServer = async () => {
      if (!checkLocally() || Date.now() - lastServerCheck < SERVER_CHECK_MIN_GAP_MS) return;
      lastServerCheck = Date.now();
      // Re-check after the request: a newer login in another tab must not be cleared.
      if (!(await sessionIsValid(startToken)) && getStoredToken() === startToken) end('invalid');
    };

    const handleReturn = () => { if (document.visibilityState !== 'hidden') checkWithServer(); };
    // Another tab changed the stored login (sign-out, or sign-in as another account).
    const handleStorage = (e) => {
      if (e.key === null || ['adminToken', 'BHARAT_TOKEN'].includes(e.key)) checkLocally();
    };

    // Exactly when the token runs out (the interval below covers sleep/hibernate).
    let expiryTimer = null;
    const watchExpiry = () => {
      if (expiryTimer) clearTimeout(expiryTimer);
      const expiresAt = tokenExpiresAt(startToken);
      expiryTimer = expiresAt
        ? setTimeout(checkLocally, Math.min(MAX_TIMEOUT_MS, Math.max(0, expiresAt - Date.now())))
        : null;
    };
    watchExpiry();

    // This tab renewed its own token for the same account (renewStoredToken checked that):
    // carry on with the new one instead of reading it as another login.
    const handleRenewed = (e) => {
      if (ended || e.detail?.from !== startToken || getStoredToken() !== e.detail?.to) return;
      startToken = e.detail.to;
      watchExpiry();
    };

    ACTION_EVENTS.forEach((evt) => window.addEventListener(evt, guardAction, true));
    window.addEventListener('popstate', checkLocally);
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('focus', handleReturn);
    window.addEventListener('storage', handleStorage);
    window.addEventListener(TOKEN_RENEWED_EVENT, handleRenewed);
    const localTimer = setInterval(checkLocally, CHECK_INTERVAL_MS);
    const serverTimer = setInterval(checkWithServer, SERVER_CHECK_INTERVAL_MS);
    checkWithServer(); // once on open: a page restored from cache may hold a dead login

    return () => {
      ended = true;
      ACTION_EVENTS.forEach((evt) => window.removeEventListener(evt, guardAction, true));
      window.removeEventListener('popstate', checkLocally);
      document.removeEventListener('visibilitychange', handleReturn);
      window.removeEventListener('focus', handleReturn);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(TOKEN_RENEWED_EVENT, handleRenewed);
      clearInterval(localTimer);
      clearInterval(serverTimer);
      if (expiryTimer) clearTimeout(expiryTimer);
    };
  }, []);
}
