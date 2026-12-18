import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { trackActiveDay } from '../user_activity/track_active_day.js';
import { checkSession, requestAccount } from '../_helpers/session.js';
import { readLogin, sessionKeyOf, clearLoginCookies } from '../_helpers/loginSession.js';
dotenv.config();

const unauthorized = (res, message) => res.status(401).json({ status: 401, message });

/**
 * The signed-in account of a request, from its login cookies (_helpers/loginSession.js —
 * an expired access token is renewed here), when its session was not logged out and every
 * account it relies on is still active (_helpers/session.js).
 * @returns {Promise<{ claims, key, account } | { problem: string }>}
 */
export async function signedIn(req, res) {
  const login = await readLogin(req, res);
  if (login.problem) {
    if (login.clear) clearLoginCookies(req, res);
    return { problem: login.problem };
  }
  const key = sessionKeyOf(login.claims);
  const { account, problem } = await checkSession(key, login.claims);
  if (problem) {
    clearLoginCookies(req, res);
    return { problem };
  }
  return { claims: login.claims, key, account };
}

/**
 * True for a browser request that is not an API call from page code: a link, a form, an
 * <img> or <iframe> (Sec-Fetch-Mode navigate / no-cors) with no Origin. The sign-in cookies
 * go with those too (to any page of the same site), so they must not act — e.g. the
 * GET …/delete/:id routes. The app calls the API with axios/fetch (mode cors, with an
 * allowed Origin — CORS in app.js checks it). Files and videos use middleware/mediaAuth.js.
 */
function notFromApp(req) {
  const mode = req.get('sec-fetch-mode');
  return !req.get('origin') && Boolean(mode) && mode !== 'cors' && mode !== 'same-origin';
}

/**
 * Every signed-in API call. Sets req.user (the login's claims), req.sessionKey (for logout)
 * and req.account (see accountAccess.js); 401 otherwise.
 */
const protect = async (req, res, next) => {
  if (notFromApp(req)) {
    return res.status(403).json({ status: 403, message: 'Open this from the app.' });
  }
  let result;
  try {
    result = await signedIn(req, res);
  } catch (err) {
    return next(err);
  }
  if (result.problem) return unauthorized(res, result.problem);
  req.user = result.claims;
  req.sessionKey = result.key;
  req.account = requestAccount(result.account);
  trackActiveDay(result.claims); // daily active users (reports)
  return next();
};

/**
 * Use after `protect`: only super admins may continue (e.g. changing the
 * master lists that every organization's dropdowns use).
 */
export const requireSuperAdmin = async (req, res, next) => {
  const denied = () => res.status(403).json({ status: 403, message: 'Only a super admin can do this.' });
  // The account as it is now (loaded by `protect`), not the role the token was issued with.
  if (req.account) return req.account.user_type === 'superadmin' ? next() : denied();
  if (req.user?.user_type === 'superadmin') return next();
  if (req.user?.user_type) return denied();
  // Tokens from the admin OTP login used to carry no user_type: check the account's role.
  try {
    if (!mongoose.isValidObjectId(req.user?._id)) return denied();
    const user = await mongoose.connection.db.collection('users').findOne(
      { _id: new mongoose.Types.ObjectId(String(req.user._id)) }, { projection: { user_type: 1 } },
    );
    return user?.user_type === 'superadmin' ? next() : denied();
  } catch (err) {
    return next(err);
  }
};

export default protect;
