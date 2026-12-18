import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { sendEmail } from '../_helpers/sendEmail.js';

// Super admin two-step sign-in. After the right password (or Google sign-in) a super admin
// gets no session yet: a 6-digit code is emailed to the account, and only that code opens
// the session (sign_in.js, POST /user/verify-otp).
//
//   • The code is single-use, valid 10 minutes, and allows 5 wrong tries.
//   • It is stored only as an HMAC (keyed with JWT_SECRET) in `login_otps`, never in plain
//     text, so reading the database doesn't reveal it; MongoDB removes old entries (TTL).
//   • The browser holds a short-lived "challenge" token naming the pending sign-in. It
//     carries a `purpose`, so it never works as a login token (middleware/authMiddleware.js).

const COLLECTION = 'login_otps';
export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_GAP_MS = 30 * 1000;
export const OTP_MAX_SENDS = 5;
const CHALLENGE_PURPOSE = 'login-otp';
const CHALLENGE_EXPIRES_IN = '20m';

const otps = () => mongoose.connection.db.collection(COLLECTION);

let ttlIndex = null;
function ensureTtlIndex() {
  ttlIndex ??= otps().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch((err) => {
    ttlIndex = null;
    console.error(`[login-otp] could not create the ${COLLECTION} TTL index: ${err.message}`);
  });
  return ttlIndex;
}

const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
const digest = (cid, code) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${cid}:${String(code).trim()}`).digest('hex');

/** "ab***@example.com" — enough for the user to recognise the address. */
export function maskEmail(email) {
  const [name, domain] = String(email || '').split('@');
  if (!domain) return '';
  return `${name.slice(0, 2)}${'*'.repeat(Math.max(3, name.length - 2))}@${domain}`;
}

const otpMail = (code) => `<div style="max-width:600px;margin:auto;font-family:sans-serif;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;">
  <div style="background:#0b7b7b;padding:24px 32px;"><h2 style="color:#fff;margin:0;font-size:20px;">Your sign-in code</h2></div>
  <div style="padding:32px;">
    <p style="color:#374151;font-size:14px;line-height:1.6;">Use this code to finish signing in to the super admin portal. It is valid for <strong>10 minutes</strong> and works once.</p>
    <p style="font-size:30px;font-weight:700;letter-spacing:8px;color:#0b7b7b;text-align:center;margin:28px 0;">${code}</p>
    <p style="color:#6b7280;font-size:13px;">If you did not just sign in, someone knows your password: change it now and tell your team.</p>
  </div>
</div>`;

/**
 * Emails the code. For local development only (never in production), LOGIN_OTP_CONSOLE=1
 * prints it to the server log instead, and a failed email is reported there too, so the
 * flow can be tried without a mail account.
 */
async function deliver(email, code) {
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction && process.env.LOGIN_OTP_CONSOLE === '1') {
    console.info(`[login-otp] (development) sign-in code for ${email}: ${code}`);
    return;
  }
  try {
    await sendEmail(email, 'Your super admin sign-in code', otpMail(code));
  } catch (err) {
    if (isProduction) throw Object.assign(new Error("We couldn't send your sign-in code. Please try again in a minute."), { statusCode: 503 });
    console.warn(`[login-otp] email failed (${err.message}); (development) sign-in code for ${email}: ${code}`);
  }
}

/**
 * Starts a super admin's two-step sign-in: stores and emails a new code.
 * @param {{ _id: any, email: string }} user
 * @param {{ mustChangePassword?: boolean }} [opts]  the password used was too weak: after
 *   the code, the user must set a new one before getting a session (sign_in.js)
 * @returns {Promise<{ requiresOtp: true, challenge: string, sentTo: string }>}
 */
export async function startLoginOtp(user, { mustChangePassword = false } = {}) {
  ensureTtlIndex();
  const cid = crypto.randomUUID();
  const code = newCode();
  const now = Date.now();
  await otps().insertOne({
    _id: cid, userId: user._id, hash: digest(cid, code), attempts: 0, sends: 1,
    sentAt: new Date(now), expiresAt: new Date(now + OTP_TTL_MS),
  });
  await deliver(user.email, code);
  const challenge = jwt.sign(
    { purpose: CHALLENGE_PURPOSE, cid, _id: String(user._id), ...(mustChangePassword ? { mcp: true } : {}) },
    process.env.JWT_SECRET,
    { expiresIn: CHALLENGE_EXPIRES_IN },
  );
  return { requiresOtp: true, challenge, sentTo: maskEmail(user.email) };
}

/** The pending sign-in a challenge token names, or null when it is invalid or expired. */
export function readChallenge(challenge) {
  try {
    const claims = jwt.verify(String(challenge || ''), process.env.JWT_SECRET);
    return claims?.purpose === CHALLENGE_PURPOSE && claims.cid && claims._id ? claims : null;
  } catch {
    return null;
  }
}

const sameHash = (a, b) => typeof a === 'string' && a.length === b.length
  && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Checks a code. Each guess first takes one of the 5 tries in a single atomic update, and
 * only then is the code compared, so many guesses sent at once still get only 5 tries in
 * total. A right code is consumed (deleted) atomically, so it can't be used twice.
 * @returns {Promise<{ ok: true } | { ok: false, reason: 'expired'|'locked'|'wrong', triesLeft?: number }>}
 */
export async function checkLoginOtp(cid, code) {
  const now = new Date();
  const doc = await otps().findOneAndUpdate(
    { _id: cid, expiresAt: { $gt: now }, attempts: { $lt: OTP_MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!doc) {
    // No try left (or no such code): a used-up code is removed so it can't linger.
    const spent = await otps().findOneAndDelete({ _id: cid, expiresAt: { $gt: now } });
    return { ok: false, reason: spent ? 'locked' : 'expired' };
  }
  if (sameHash(doc.hash, digest(cid, code))) {
    // Delete only the code that was checked: a resend in between replaced it.
    const used = await otps().findOneAndDelete({ _id: cid, hash: doc.hash });
    return used ? { ok: true } : { ok: false, reason: 'expired' };
  }
  if (doc.attempts >= OTP_MAX_ATTEMPTS) {
    await otps().deleteOne({ _id: cid });
    return { ok: false, reason: 'locked' };
  }
  return { ok: false, reason: 'wrong', triesLeft: OTP_MAX_ATTEMPTS - doc.attempts };
}

/**
 * Sends a new code for the same pending sign-in (the old one stops working). The wrong
 * tries already used still count: a resend gives a new code, not 5 more guesses. The
 * 30-second gap and the 5-send limit are checked in the same atomic update that replaces
 * the code, so requests sent at once can't slip past them.
 * @returns {Promise<{ ok: true, sentTo: string } | { ok: false, reason: 'expired'|'wait'|'limit', waitSeconds?: number }>}
 */
export async function resendLoginOtp(cid, email) {
  const now = Date.now();
  const code = newCode();
  const updated = await otps().findOneAndUpdate(
    {
      _id: cid, expiresAt: { $gt: new Date(now) }, attempts: { $lt: OTP_MAX_ATTEMPTS },
      sentAt: { $lte: new Date(now - OTP_RESEND_GAP_MS) }, sends: { $lt: OTP_MAX_SENDS },
    },
    { $set: { hash: digest(cid, code), sentAt: new Date(now), expiresAt: new Date(now + OTP_TTL_MS) }, $inc: { sends: 1 } },
  );
  if (!updated) {
    const doc = await otps().findOne({ _id: cid, expiresAt: { $gt: new Date(now) }, attempts: { $lt: OTP_MAX_ATTEMPTS } });
    if (!doc) return { ok: false, reason: 'expired' };
    if (doc.sends >= OTP_MAX_SENDS) return { ok: false, reason: 'limit' };
    const sinceLast = now - new Date(doc.sentAt).getTime();
    return { ok: false, reason: 'wait', waitSeconds: Math.max(1, Math.ceil((OTP_RESEND_GAP_MS - sinceLast) / 1000)) };
  }
  await deliver(email, code);
  return { ok: true, sentTo: maskEmail(email) };
}
