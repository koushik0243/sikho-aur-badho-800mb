import mongoose from 'mongoose';
import User from './user.model.js';
import { signInData, assertActiveStatus } from './user.service.js';
import { readChallenge, checkLoginOtp, resendLoginOtp } from './login_otp.js';
import { startSession, endSession, endSessionFromCookies } from '../_helpers/loginSession.js';
import { signedIn } from '../middleware/authMiddleware.js';
import { SUPERADMIN_PASSWORD_RULE } from '../_helpers/passwordPolicy.js';
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_helpers/loginThrottle.js';
import { passwordChangeStep } from './password_change.js';

//   POST /user/verify-otp  { challenge, otp }  super admin sign-in, step 2 (login_otp.js)
//   POST /user/resend-otp  { challenge }       a new code for the same sign-in
//   POST /user/logout                          ends this sign-in for good (_helpers/loginSession.js)

const RESTART_MESSAGE = 'This sign-in has expired. Please sign in again.';

const reply = (res, status, message, data) => res.status(status).json({ status, message, ...(data ? { data } : {}) });

/**
 * Answers a sign-in. A finished one (signInData) starts its cookie session — the response
 * carries only the user fields and the public session info, never a token. Anything else
 * (a super admin's emailed-code step) is sent as it is.
 */
export async function sendSignIn(req, res, message, data) {
  if (data?.passwordChangeRequired) {
    // A password someone else set (QA C7): the user chooses their own before any session.
    const { message: stepMessage, ...step } = data;
    res.locals.auditAction = 'Password accepted; must choose a new one';
    return reply(res, 200, stepMessage || message, step);
  }
  if (!data?.loginClaims) {
    if (data?.requiresOtp) res.locals.auditAction = 'Password accepted; sign-in code sent';
    return reply(res, 200, message, data);
  }
  const { loginClaims, ...user } = data;
  const session = await startSession(req, res, loginClaims);
  return reply(res, 200, message, { ...user, session });
}

/** The pending sign-in's account, when it may still sign in. */
async function challengeAccount(claims) {
  if (!mongoose.isValidObjectId(claims._id)) return null;
  const user = await User.findOne({ _id: claims._id, user_type: 'superadmin', deletedAt: null }).lean();
  if (user) assertActiveStatus(user);
  return user;
}

const WRONG_CODE = {
  expired: () => RESTART_MESSAGE,
  locked: () => 'Too many wrong codes. Please sign in again.',
  wrong: ({ triesLeft }) => `That code is not right. ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left.`,
};

export const verifyLoginOtp = async (req, res, next) => {
  try {
    const claims = readChallenge(req.body?.challenge);
    if (!claims) return reply(res, 400, RESTART_MESSAGE, { restart: true });
    const throttleKey = `otp:${claims._id}`;
    assertLoginAllowed(throttleKey, req.ip);
    const code = String(req.body?.otp ?? '').replace(/\D/g, '');
    if (code.length !== 6) return reply(res, 400, 'Enter the 6-digit code from the email.');

    const result = await checkLoginOtp(claims.cid, code);
    if (!result.ok) {
      recordLoginFailure(throttleKey, req.ip);
      return reply(res, 400, WRONG_CODE[result.reason](result), { restart: result.reason !== 'wrong' });
    }
    recordLoginSuccess(throttleKey);

    const user = await challengeAccount(claims);
    if (!user) return reply(res, 400, RESTART_MESSAGE, { restart: true });
    if (claims.mcp) {
      // The password used doesn't meet the super admin rules, or someone else set it: a new
      // one comes first.
      res.locals.auditAction = 'Sign-in code accepted; must choose a new password';
      const { message, ...step } = await passwordChangeStep(user._id, `Your password must be changed before you continue. ${SUPERADMIN_PASSWORD_RULE}`);
      return reply(res, 200, message, step);
    }
    return sendSignIn(req, res, 'Successfully logged in.', signInData(user));
  } catch (err) {
    next(err);
  }
};

export const resendLoginCode = async (req, res, next) => {
  try {
    const claims = readChallenge(req.body?.challenge);
    if (!claims) return reply(res, 400, RESTART_MESSAGE, { restart: true });
    const user = await challengeAccount(claims);
    if (!user) return reply(res, 400, RESTART_MESSAGE, { restart: true });
    const result = await resendLoginOtp(claims.cid, user.email);
    if (result.ok) return reply(res, 200, `A new code was sent to ${result.sentTo}.`, { sentTo: result.sentTo });
    if (result.reason === 'wait') return reply(res, 429, `Please wait ${result.waitSeconds} seconds before asking for another code.`);
    if (result.reason === 'limit') return reply(res, 400, 'Too many codes were sent. Please sign in again.', { restart: true });
    return reply(res, 400, RESTART_MESSAGE, { restart: true });
  } catch (err) {
    next(err);
  }
};

// No `protect`: signing out always works — a sign-in that already ended just has its
// cookies removed (X-Auth-Slot picks a "Log in as" tab's sign-in).
export const logout = async (req, res, next) => {
  try {
    const login = await signedIn(req, res);
    if (login.claims) {
      req.user = login.claims;
      req.sessionKey = login.key;
      await endSession(req, res);
    } else {
      await endSessionFromCookies(req, res); // e.g. the account was switched off: still end it
    }
    return reply(res, 200, 'Signed out.');
  } catch (err) {
    next(err);
  }
};
