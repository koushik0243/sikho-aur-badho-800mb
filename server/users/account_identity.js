import crypto from 'crypto';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import User from './user.model.js';
import { sendEmail } from '../_helpers/sendEmail.js';
import { replaceSessionClaims } from '../_helpers/loginSession.js';
import { assertLoginAllowed, recordLoginFailure, recordLoginSuccess } from '../_helpers/loginThrottle.js';
import { emailCodeMessage, emailChangedMessage, phoneChangedMessage } from './identity_emails.js';

/*
 * A learner changes their own sign-in details (learner Profile → Sign-in details):
 *
 *   POST /user/me/email/request  { newEmail, password }  → a 6-digit code is emailed to newEmail
 *   POST /user/me/email/verify   { code }                → the email is changed
 *   PUT  /user/me/phone          { newPhone, password }  → the sign-in phone number is changed
 *
 * Authorisation: the learner must be signed in AND re-enter their current password; a new
 * email must also be proven with the code sent to it. Wrong passwords count towards the
 * same lock-out as sign-in (loginThrottle.js). After a change the old address is told.
 *
 * The account itself (its _id) never changes, and every course record — assignments,
 * progress, quiz attempts, assignment uploads, certificates, notes, reviews — points at
 * the _id, not the email or phone, so all of it stays with the learner.
 */

const CODE_TTL_MS = 10 * 60 * 1000;   // a code works for 10 minutes
const RESEND_AFTER_MS = 60 * 1000;    // a new code at most once a minute
const MAX_CODE_ATTEMPTS = 5;          // then the learner asks for a new code
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LEARNER = 'employee';

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The code as stored: keyed with the server secret, so the stored value can't be reversed. */
const codeHash = (userId, code) => crypto
  .createHmac('sha256', String(process.env.JWT_SECRET))
  .update(`${userId}:${code}`)
  .digest('hex');

const sameHash = (a, b) => {
  const x = Buffer.from(String(a || ''), 'hex');
  const y = Buffer.from(String(b || ''), 'hex');
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

/** "Learner@Example.com " → "learner@example.com"; '' when it isn't an email. */
export function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 254 ? email : '';
}

/**
 * "+91 98765-43210" → "9876543210"; other countries keep their "+" code ("+44 7700 900123"
 * → "+447700900123"); '' when it isn't a phone number. Stored as typed at sign-in.
 */
export function normalizePhone(value) {
  let phone = String(value ?? '').replace(/[\s\-().]/g, '');
  if (/^\+91\d{10}$/.test(phone)) phone = phone.slice(3);
  else if (/^0\d{10}$/.test(phone)) phone = phone.slice(1);
  return /^(\d{10}|\+\d{10,15})$/.test(phone) ? phone : '';
}

/** Signed-in learner, with password (for the re-check). */
async function signedInLearner(req, { forChange = true } = {}) {
  const id = String(req.user?._id || '');
  if (!mongoose.isValidObjectId(id)) throw httpError(401, 'Please sign in again.');
  const user = await User.findOne({ _id: id, deletedAt: null })
    .select('+pendingEmail +pendingEmailCodeHash +pendingEmailExpires +pendingEmailSentAt +pendingEmailAttempts');
  if (!user) throw httpError(401, 'Please sign in again.');
  if (user.user_type !== LEARNER) throw httpError(403, 'Only learners can change their sign-in details here.');
  // A store owner's own learner profile signs in through the owner's account (self_learner.js).
  if (forChange && user.selfOf) throw httpError(403, "Your sign-in details are your store owner account's. Change them from the Store Profile.");
  return user;
}

/** Throws unless `password` is the learner's current password (counts towards lock-out). */
async function assertPassword(user, password, ip) {
  const key = `identity:${user._id}`;
  assertLoginAllowed(key, ip);
  const ok = await bcrypt.compare(String(password ?? ''), user.password);
  if (!ok) {
    recordLoginFailure(key, ip);
    throw httpError(400, 'Your current password is not correct.');
  }
  recordLoginSuccess(key);
}

/** Another account (any, even a deleted one: the email index is unique) already has it. */
const emailTaken = (email, exceptId) => User.exists({
  _id: { $ne: exceptId },
  email: { $regex: `^${escapeRegex(email)}$`, $options: 'i' },
});

/** Another current account signs in with this phone number. */
const phoneTaken = (phone, exceptId) => User.exists({ _id: { $ne: exceptId }, deletedAt: null, phone });

/**
 * The same sign-in continues with the new details (_helpers/loginSession.js): new login
 * cookies, the same session and end. A super admin's "Log in as" stays marked as one.
 * @returns {Promise<object>} the public session info for the response
 */
const renewSignIn = (req, res, user) => replaceSessionClaims(req, res, {
  _id: String(user._id), email: user.email, name: user.name, user_type: user.user_type,
  ...(req.user?.impersonatedBy ? { impersonatedBy: req.user.impersonatedBy } : {}),
});

/** What the browser keeps about the signed-in account (the login response's shape). */
const sessionUser = (user) => ({
  _id: user._id, name: user.name, email: user.email, phone: user.phone || null,
  user_type: user.user_type, orgId: user.orgId, orgRole: user.orgRole, status: user.status,
});

/** Sends a notice; a failure is logged, never shown (the change itself is already saved). */
async function notify(to, { subject, html }) {
  try { await sendEmail(to, subject, html); }
  catch (err) { console.error(`[account_identity] could not email ${to}:`, err?.message || err); }
}

// POST /user/me/email/request { newEmail, password }
export const requestEmailChange = async (req, res, next) => {
  try {
    const user = await signedInLearner(req);
    const newEmail = normalizeEmail(req.body?.newEmail);
    if (!newEmail) throw httpError(400, 'Please enter a valid email address.');
    if (newEmail === String(user.email).toLowerCase()) throw httpError(400, 'This is already your email address.');
    await assertPassword(user, req.body?.password, req.ip);
    if (await emailTaken(newEmail, user._id)) throw httpError(409, 'Another account already uses this email address.');

    const now = Date.now();
    const lastSent = user.pendingEmailSentAt ? new Date(user.pendingEmailSentAt).getTime() : 0;
    if (user.pendingEmail === newEmail && now - lastSent < RESEND_AFTER_MS) {
      const wait = Math.ceil((RESEND_AFTER_MS - (now - lastSent)) / 1000);
      throw httpError(429, `A code was just sent. You can ask for a new one in ${wait} seconds.`);
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    await User.updateOne({ _id: user._id }, {
      $set: {
        pendingEmail: newEmail,
        pendingEmailCodeHash: codeHash(user._id, code),
        pendingEmailExpires: new Date(now + CODE_TTL_MS),
        pendingEmailSentAt: new Date(now),
        pendingEmailAttempts: 0,
      },
    });
    try {
      const message = emailCodeMessage({ name: user.name, newEmail, code, minutes: CODE_TTL_MS / 60000 });
      await sendEmail(newEmail, message.subject, message.html);
    } catch (err) {
      console.error('[account_identity] could not send the code:', err?.message || err);
      await User.updateOne({ _id: user._id }, { $set: { pendingEmail: null, pendingEmailCodeHash: null, pendingEmailExpires: null } });
      throw httpError(502, 'We could not send the code to that address. Please check it and try again.');
    }
    res.status(200).json({
      status: 200,
      message: `We sent a 6-digit code to ${newEmail}.`,
      data: { pendingEmail: newEmail, expiresInSeconds: CODE_TTL_MS / 1000, resendAfterSeconds: RESEND_AFTER_MS / 1000 },
    });
  } catch (error) {
    next(error);
  }
};

// POST /user/me/email/verify { code }
export const verifyEmailChange = async (req, res, next) => {
  try {
    const user = await signedInLearner(req);
    const code = String(req.body?.code ?? '').replace(/\s/g, '');
    if (!user.pendingEmail || !user.pendingEmailCodeHash) throw httpError(400, 'There is no email change waiting. Please start again.');
    if (!user.pendingEmailExpires || Date.now() > new Date(user.pendingEmailExpires).getTime()) {
      throw httpError(400, 'This code has expired. Please ask for a new one.');
    }
    if ((user.pendingEmailAttempts || 0) >= MAX_CODE_ATTEMPTS) {
      throw httpError(429, 'Too many wrong codes. Please ask for a new one.');
    }
    if (!/^\d{6}$/.test(code) || !sameHash(user.pendingEmailCodeHash, codeHash(user._id, code))) {
      await User.updateOne({ _id: user._id }, { $inc: { pendingEmailAttempts: 1 } });
      const left = MAX_CODE_ATTEMPTS - (user.pendingEmailAttempts || 0) - 1;
      throw httpError(400, left > 0
        ? `That code is not correct. ${left} ${left === 1 ? 'try' : 'tries'} left.`
        : 'That code is not correct. Please ask for a new one.');
    }

    const oldEmail = user.email;
    const newEmail = user.pendingEmail;
    if (await emailTaken(newEmail, user._id)) throw httpError(409, 'Another account already uses this email address.');
    let saved;
    try {
      saved = await User.findOneAndUpdate(
        { _id: user._id, pendingEmail: newEmail },
        { $set: { email: newEmail, pendingEmail: null, pendingEmailCodeHash: null, pendingEmailExpires: null, pendingEmailAttempts: 0 } },
        { returnDocument: 'after' },
      ).lean();
    } catch (err) {
      if (err?.code === 11000) throw httpError(409, 'Another account already uses this email address.');
      throw err;
    }
    if (!saved) throw httpError(409, 'The email change was cancelled. Please start again.');

    await notify(oldEmail, emailChangedMessage({ name: saved.name, oldEmail, newEmail }));
    res.status(200).json({
      status: 200,
      message: 'Your email address has been changed.',
      data: { user: sessionUser(saved), session: await renewSignIn(req, res, saved) },
    });
  } catch (error) {
    next(error);
  }
};

// PUT /user/me/phone { newPhone, password }
export const changePhone = async (req, res, next) => {
  try {
    const user = await signedInLearner(req);
    const newPhone = normalizePhone(req.body?.newPhone);
    if (!newPhone) throw httpError(400, 'Please enter a valid mobile number (10 digits, or + and the country code).');
    if (newPhone === user.phone) throw httpError(400, 'This is already your mobile number.');
    await assertPassword(user, req.body?.password, req.ip);
    if (await phoneTaken(newPhone, user._id)) throw httpError(409, 'Another account already uses this mobile number.');

    const oldPhone = user.phone;
    const saved = await User.findOneAndUpdate(
      { _id: user._id }, { $set: { phone: newPhone } }, { returnDocument: 'after' },
    ).lean();

    await notify(saved.email, phoneChangedMessage({ name: saved.name, oldPhone, newPhone }));
    res.status(200).json({
      status: 200,
      message: 'Your mobile number has been changed.',
      data: { user: sessionUser(saved), session: await renewSignIn(req, res, saved) },
    });
  } catch (error) {
    next(error);
  }
};

// GET /user/me/email/pending — an email change waiting for its code (so the page can resume it).
export const pendingEmailChange = async (req, res, next) => {
  try {
    const user = await signedInLearner(req, { forChange: false });
    const waiting = !user.selfOf && user.pendingEmail && user.pendingEmailExpires && Date.now() < new Date(user.pendingEmailExpires).getTime();
    res.status(200).json({ status: 200, message: 'Successfully fetched.', data: { pendingEmail: waiting ? user.pendingEmail : null } });
  } catch (error) {
    next(error);
  }
};
