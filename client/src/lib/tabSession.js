/*
 * Per-tab login for "Log in as store owner" (super admin → Organizations → Log in).
 *
 * The app keeps its sign-in marker in localStorage, which every tab shares. A tab opened
 * from the Log in icon gets the store owner's (or learner's) marker in its own
 * sessionStorage instead (see src/app/impersonate/page.js), and installTabSession() makes
 * that tab read and write its login keys there. The marker names the tab's own cookie slot
 * (utils/authSession.js authHeaders): the server keeps that sign-in in separate cookies, so
 * the super admin's own sign-in in their other tabs is untouched.
 *
 * It must run before any app code reads the login, so it is called from
 * src/instrumentation-client.js, which Next.js runs before the app loads and hydrates.
 * (It used to be public/tab-session.js loaded by next/script "beforeInteractive", whose
 * <script> tag made React log "Encountered a script tag while rendering React component"
 * whenever the root layout was re-rendered in the browser.)
 *
 * Only the login keys below are redirected, and only while this tab carries the
 * "impersonation" marker. Closing the tab (or "Exit") ends the store owner session.
 */

const FLAG = 'impersonation';
const PREFIX = 'imp:';
const KEYS = Object.freeze({ authSession: true, adminToken: true, BHARAT_TOKEN: true, authUser: true, authUserType: true });
const isLoginKey = (key) => Object.prototype.hasOwnProperty.call(KEYS, key);

export function installTabSession() {
  if (typeof window === 'undefined' || window.__tabSession) return; // once per page

  try {
    const proto = Storage.prototype;
    const get = proto.getItem;
    const set = proto.setItem;
    const del = proto.removeItem;
    const tab = window.sessionStorage;
    const shared = window.localStorage;

    // The hand-off page (/impersonate) opens in a brand-new tab. Mark it per-tab before the
    // app starts, so nothing the app does in this tab can touch (or clear) the super
    // admin's shared login.
    if (window.location.pathname === '/impersonate' && get.call(tab, FLAG) === null) {
      set.call(tab, FLAG, JSON.stringify({ pending: true }));
    }

    const redirected = (store, key) => store === shared && isLoginKey(key) && get.call(tab, FLAG) !== null;

    proto.getItem = function getItem(key) {
      return redirected(this, key) ? get.call(tab, PREFIX + key) : get.call(this, key);
    };
    proto.setItem = function setItem(key, value) {
      return redirected(this, key) ? set.call(tab, PREFIX + key, value) : set.call(this, key, value);
    };
    proto.removeItem = function removeItem(key) {
      return redirected(this, key) ? del.call(tab, PREFIX + key) : del.call(this, key);
    };

    window.__tabSession = {
      /** { orgName, by } while this tab is logged in as a store owner ({ pending } during the hand-off), else null. */
      info() {
        const raw = get.call(tab, FLAG);
        if (raw === null) return null;
        try { return JSON.parse(raw) || {}; } catch { return {}; }
      },
      /** The login every tab shares (the super admin's), bypassing this tab's own. */
      sharedLogin(key) {
        return isLoginKey(key) ? get.call(shared, key) : null;
      },
      /** Save the "Log in as" sign-in (its marker, with the cookie slot) for this tab only. */
      start(login, info) {
        set.call(tab, FLAG, JSON.stringify(info || {}));
        set.call(tab, PREFIX + 'authSession', JSON.stringify(login.session));
        set.call(tab, PREFIX + 'authUser', JSON.stringify(login.user));
        set.call(tab, PREFIX + 'authUserType', login.userType || '');
      },
      /** End the store owner login in this tab (the super admin stays logged in). */
      exit() {
        Object.keys(KEYS).forEach((key) => del.call(tab, PREFIX + key));
        del.call(tab, FLAG);
      },
    };
  } catch {
    // Storage unavailable (private mode / blocked): the app behaves as before.
  }
}
