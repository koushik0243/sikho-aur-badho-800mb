import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { newSessionId, revokeSession, sessionKey, SESSION_ENDED_MESSAGE } from './session.js';

// Sign-in sessions kept in httpOnly cookies (QA S1 + S3). Page scripts never see a login
// token, so a script injected into a page (XSS) can't read or copy one.
//
//   • Access cookie  `sab_at` — a short-lived JWT (ACCESS_TOKEN_TTL, default 15 minutes)
//     with the account's claims. Every API call is checked with it (middleware/
//     authMiddleware.js → _helpers/session.js checkSession).
//   • Refresh cookie `sab_rt` — "<sid>.<secret>", valid for the whole sign-in (JWT_EXPIRE,
//     default 10 hours, counted from sign-in — using the app doesn't make it last longer).
//     When the access token has run out, the next call uses it to get a new access token
//     without the user noticing. Each use replaces it with a new secret; an older secret
//     coming back means it was copied, and that ends the sign-in (refreshSession has the
//     rules for calls sent together and for an answer that never arrived).
//   • Server side, each sign-in is one record in `login_sessions` (removed by MongoDB when
//     it ends). Logout deletes it and records the session id in `revoked_sessions`, so
//     neither cookie works again anywhere.
//
// Cookies are httpOnly, SameSite=Strict (AUTH_COOKIE_SAMESITE) and Secure on https
// (AUTH_COOKIE_SECURE overrides). SameSite=Strict needs the site and the API on the same
// registrable domain (staging1.… and api1.sikhoaurbadho.com are): other sites' pages,
// links and forms never send them, which also protects the GET /delete/… routes.
//
// A super admin's "Log in as" tab has its own pair of cookies, named with a random per-tab
// slot ("sab_at_imp-…"). That tab sends the slot in the X-Auth-Slot header (it is not a
// secret: without the cookie it opens nothing), so the super admin's own sign-in in the
// other tabs is never replaced.

const COLLECTION = 'login_sessions';
const ACCESS_COOKIE = 'sab_at';
const REFRESH_COOKIE = 'sab_rt';
export const SLOT_HEADER = 'X-Auth-Slot';
const SLOT_PATTERN = /^imp-[A-Za-z0-9_-]{16,64}$/;
const REFRESH_GRACE_MS = 30 * 1000;
const DEFAULT_SESSION_MS = 10 * 60 * 60 * 1000;
const DEFAULT_ACCESS_MS = 15 * 60 * 1000;
/** "Log in as" tabs open at once (each adds two cookies to every API call). */
export const MAX_IMPERSONATION_SLOTS = 6;

export const NO_LOGIN_MESSAGE = 'Not authorized, no token';

const UNIT_MS = { ms: 1, s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 };

/**
 * A duration such as "15m", "10h", "2d" or "900" (seconds) in milliseconds; fallbackMs when
 * the value is missing or unreadable.
 */
export function durationMs(value, fallbackMs) {
  const m = /^\s*(\d+)\s*(ms|s|m|h|d)?\s*$/i.exec(String(value ?? ''));
  if (!m || Number(m[1]) <= 0) return fallbackMs;
  return Number(m[1]) * UNIT_MS[(m[2] || 's').toLowerCase()];
}

const sessionTtlMs = () => durationMs(process.env.JWT_EXPIRE, DEFAULT_SESSION_MS);
const accessTtlMs = () => durationMs(process.env.ACCESS_TOKEN_TTL, DEFAULT_ACCESS_MS);

const sessions = () => mongoose.connection.db.collection(COLLECTION);
let ttlIndex = null;
function ensureTtlIndex() {
  ttlIndex ??= sessions().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch((err) => {
    ttlIndex = null;
    console.error(`[login-session] could not create the ${COLLECTION} TTL index: ${err.message}`);
  });
  return ttlIndex;
}

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const newSecret = () => crypto.randomBytes(32).toString('base64url');

/** A new slot name for a "Log in as" tab. */
export const newImpersonationSlot = () => `imp-${crypto.randomBytes(18).toString('base64url')}`;

/** The slot this request names (X-Auth-Slot), '' for the normal sign-in, or null if malformed. */
export function slotOf(req) {
  const raw = req.get?.(SLOT_HEADER) ?? req.headers?.[SLOT_HEADER.toLowerCase()];
  if (raw === undefined || raw === '') return '';
  return SLOT_PATTERN.test(String(raw)) ? String(raw) : null;
}


function cookieSameSite() {
  const v = String(process.env.AUTH_COOKIE_SAMESITE || '').toLowerCase();
  return ['strict', 'lax', 'none'].includes(v) ? v : 'strict';
}

function cookieSecure(req) {
  const v = String(process.env.AUTH_COOKIE_SECURE || '').toLowerCase();
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (cookieSameSite() === 'none') return true; // browsers refuse SameSite=None without Secure
  const forwarded = String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  return Boolean(req.secure) || forwarded === 'https';
}

// On https the names carry the __Host- prefix: the browser then only keeps them when they
// were set by this host with Secure, Path=/ and no Domain, so a page on another subdomain
// of the site can't plant or replace them.
const cookiePrefix = (req) => (cookieSecure(req) ? '__Host-' : '');
const cookieName = (req, kind, slot) => `${cookiePrefix(req)}${slot ? `${kind}_${slot}` : kind}`;

const cookieOptions = (req, maxAgeMs) => ({
  httpOnly: true,
  secure: cookieSecure(req),
  sameSite: cookieSameSite(),
  path: '/',
  ...(maxAgeMs === undefined ? {} : { maxAge: Math.max(0, maxAgeMs) }),
});

function setLoginCookies(req, res, { slot, access, refresh, expiresAt }) {
  // Both live until the sign-in ends; the access JWT's own `exp` makes it short-lived.
  const maxAge = expiresAt.getTime() - Date.now();
  res.cookie(cookieName(req, ACCESS_COOKIE, slot), access, cookieOptions(req, maxAge));
  if (refresh) res.cookie(cookieName(req, REFRESH_COOKIE, slot), refresh, cookieOptions(req, maxAge));
}

/** Removes this slot's login cookies from the browser. */
export function clearLoginCookies(req, res, slot = req.authSlot || '') {
  const opts = cookieOptions(req);
  res.clearCookie(cookieName(req, ACCESS_COOKIE, slot), opts);
  res.clearCookie(cookieName(req, REFRESH_COOKIE, slot), opts);
}

/** Claims without the JWT's own timing fields. */
function baseClaims(claims) {
  const { iat, exp, nbf, se, ...rest } = claims || {};
  return rest;
}

function signAccess(claims, expiresAt) {
  const end = expiresAt.getTime();
  const exp = Math.floor(Math.min(Date.now() + accessTtlMs(), end) / 1000);
  return jwt.sign({ ...baseClaims(claims), se: Math.floor(end / 1000), exp }, process.env.JWT_SECRET);
}

/**
 * What the browser keeps about a sign-in (no secret): a public id that stays the same for
 * the whole sign-in (also across the store / learner view switch), when it ends, and the
 * slot of a "Log in as" tab.
 */
export const publicSession = (sid, expiresAt, slot) => ({
  id: sha256(`login-session:${sid}`).slice(0, 24),
  expiresAt: expiresAt.getTime(),
  ...(slot ? { slot } : {}),
});

/**
 * Starts a sign-in: stores the session and sets its cookies on the response.
 * @param {object} claims  the account's claims (_id, email, user_type, …)
 * @param {{ slot?: string, ttlMs?: number }} [opts]
 * @returns {Promise<{ id: string, expiresAt: number, slot?: string }>} for the login response
 */
export async function startSession(req, res, claims, { slot = '', ttlMs } = {}) {
  ensureTtlIndex();
  const now = Date.now();
  const sid = newSessionId();
  const expiresAt = new Date(now + (ttlMs ?? sessionTtlMs()));
  const stored = { ...baseClaims(claims), _id: String(claims._id), sid, st: Math.floor(now / 1000) };
  const secret = newSecret();
  await sessions().insertOne({
    _id: sid, userId: stored._id, slot: slot || null, claims: stored,
    refreshHash: sha256(secret), prevRefreshHash: null, prevUntil: null,
    createdAt: new Date(now), expiresAt,
  });
  setLoginCookies(req, res, { slot, access: signAccess(stored, expiresAt), refresh: `${sid}.${secret}`, expiresAt });
  return publicSession(sid, expiresAt, slot);
}

/**
 * The same sign-in continues with new claims — a store owner switching between the store
 * and their learner view, or new sign-in details after an email change. Behind `protect`.
 * @returns {Promise<{ id: string, expiresAt: number, slot?: string }>}
 */
export async function replaceSessionClaims(req, res, claims) {
  const sid = req.user?.sid;
  const stored = { ...baseClaims(claims), _id: String(claims._id), sid, st: req.user?.st };
  const doc = sid && await sessions().findOneAndUpdate(
    { _id: sid, expiresAt: { $gt: new Date() } },
    { $set: { claims: stored, userId: stored._id } },
    { returnDocument: 'after' },
  );
  if (!doc) throw Object.assign(new Error(SESSION_ENDED_MESSAGE), { statusCode: 401 });
  const slot = req.authSlot || '';
  setLoginCookies(req, res, { slot, access: signAccess(stored, doc.expiresAt), expiresAt: doc.expiresAt });
  return publicSession(sid, doc.expiresAt, slot);
}

/** Ends a sign-in by its refresh cookie ("<sid>.<secret>"), only when the secret matches. */
async function endSessionByRefresh(raw) {
  const [sid, secret] = String(raw || '').split('.');
  if (!sid || !secret) return;
  const presented = sha256(secret);
  const doc = await sessions().findOneAndDelete({ _id: sid, $or: [{ refreshHash: presented }, { prevRefreshHash: presented }] });
  if (doc) await revokeSession(`s:${sid}`, { userId: doc.userId, exp: Math.floor(doc.expiresAt.getTime() / 1000) });
}

/**
 * Ends a sign-in for good: its tokens are refused from now on and its cookies removed.
 * Signing out of the normal sign-in also ends this browser's "Log in as" tabs.
 */
export async function endSession(req, res) {
  const sid = req.user?.sid;
  if (sid) await sessions().deleteOne({ _id: sid });
  if (req.sessionKey) await revokeSession(req.sessionKey, { userId: req.user?._id, exp: req.user?.se || req.user?.exp });
  clearLoginCookies(req, res);
  if (!req.authSlot) await endHeldSlots(req, res);
}

/**
 * Signing out when the sign-in can't be read as valid any more (account switched off,
 * password changed, …): still ends it on the server by its refresh cookie, and removes the
 * cookies. Uses the X-Auth-Slot of the request (readLogin set req.authSlot).
 */
export async function endSessionFromCookies(req, res) {
  const slot = req.authSlot;
  if (slot === undefined) return;
  await endSessionByRefresh(req.cookies?.[cookieName(req, REFRESH_COOKIE, slot)]);
  clearLoginCookies(req, res, slot);
  if (!slot) await endHeldSlots(req, res);
}

async function endHeldSlots(req, res) {
  for (const h of heldSlots(req)) {
    await endSessionByRefresh(h.raw);
    clearLoginCookies(req, res, h.slot);
  }
}

async function endSessionById(sid, doc) {
  await sessions().deleteOne({ _id: sid });
  await revokeSession(`s:${sid}`, { userId: doc?.userId, exp: doc?.expiresAt ? Math.floor(doc.expiresAt.getTime() / 1000) : undefined });
}

/**
 * A new access token (and a new refresh secret) from the refresh cookie.
 *   • the current secret: replaced by a new one;
 *   • the one before it, within REFRESH_GRACE_MS: a call sent together with the one that
 *     replaced it — only a new access token (that call set the new refresh cookie);
 *   • the one before it, later: the answer carrying its replacement never arrived (lost
 *     connection, page closed). The replacement was never used — using it would have
 *     replaced it in turn — so this is the browser that holds the sign-in: replace again;
 *   • anything older: a copy is in someone else's hands. The sign-in ends.
 */
async function refreshSession(req, res, slot, raw) {
  const [sid, secret] = String(raw).split('.');
  if (!sid || !secret) return { problem: SESSION_ENDED_MESSAGE, clear: true };
  const now = new Date();
  const presented = sha256(secret);
  const next = newSecret();
  const prevUntil = new Date(now.getTime() + REFRESH_GRACE_MS);
  let doc = await sessions().findOneAndUpdate(
    { _id: sid, refreshHash: presented, expiresAt: { $gt: now } },
    { $set: { refreshHash: sha256(next), prevRefreshHash: presented, prevUntil } },
    { returnDocument: 'after' },
  );
  let refresh = doc ? `${sid}.${next}` : undefined;
  if (!doc) {
    doc = await sessions().findOne({ _id: sid, expiresAt: { $gt: now } });
    if (!doc) return { problem: SESSION_ENDED_MESSAGE, clear: true };
    if (doc.prevRefreshHash !== presented) {
      console.warn(`[login-session] reused refresh token for session of user ${doc.userId}; signing it out`);
      await endSessionById(sid, doc);
      return { problem: SESSION_ENDED_MESSAGE, clear: true };
    }
    if (!(doc.prevUntil > now)) {
      const renewed = await sessions().findOneAndUpdate(
        { _id: sid, refreshHash: doc.refreshHash, prevRefreshHash: presented, expiresAt: { $gt: now } },
        { $set: { refreshHash: sha256(next), prevUntil } },
        { returnDocument: 'after' },
      );
      if (renewed) { doc = renewed; refresh = `${sid}.${next}`; }
    }
  }
  const access = signAccess(doc.claims, doc.expiresAt);
  setLoginCookies(req, res, { slot, access, refresh, expiresAt: doc.expiresAt });
  return { claims: jwt.decode(access) };
}

/**
 * The signed-in claims of this request, from its login cookies (renewing an expired access
 * token with the refresh cookie). Sets req.authSlot. Does not check the account — callers
 * run checkSession (_helpers/session.js) with sessionKeyOf(claims).
 * @returns {Promise<{ claims: object } | { problem: string, clear?: boolean }>}
 */
export async function readLogin(req, res) {
  const slot = slotOf(req);
  if (slot === null) return { problem: SESSION_ENDED_MESSAGE };
  req.authSlot = slot;
  const cookies = req.cookies || {};
  const access = cookies[cookieName(req, ACCESS_COOKIE, slot)];
  const refresh = cookies[cookieName(req, REFRESH_COOKIE, slot)];
  if (!access && !refresh) return { problem: NO_LOGIN_MESSAGE };
  if (access) {
    try {
      const claims = jwt.verify(access, process.env.JWT_SECRET);
      // Only access tokens made here (they carry the sign-in's start and end): never a media
      // or sign-in-code token, nor an older 10-hour login token copied into the cookie.
      if (claims?._id && claims.sid && Number.isFinite(claims.se) && Number.isFinite(claims.st) && !claims.purpose) return { claims };
    } catch { /* expired or unreadable: renew below */ }
  }
  if (!refresh) return { problem: SESSION_ENDED_MESSAGE, clear: true };
  return refreshSession(req, res, slot, refresh);
}

/** The revocation key of a login (see _helpers/session.js). */
export const sessionKeyOf = (claims) => sessionKey(null, claims);

/** The "Log in as" slots this browser still holds cookies for (raw: the refresh cookie). */
export function heldSlots(req) {
  const prefix = `${cookieName(req, REFRESH_COOKIE, '')}_`;
  return Object.keys(req.cookies || {})
    .filter(name => name.startsWith(prefix) && SLOT_PATTERN.test(name.slice(prefix.length)))
    .map(name => ({ slot: name.slice(prefix.length), sid: String(req.cookies[name]).split('.')[0], raw: String(req.cookies[name]) }));
}

/**
 * True when this request carries the login cookies of sign-in `sid` — in any slot of this
 * browser (its own sign-in or a "Log in as" tab). A valid access cookie of that sign-in is
 * enough; otherwise its refresh cookie must hold the sign-in's current (or previous) secret.
 * Used for file links (middleware/mediaAuth.js, QA S4): a copied link works only in the
 * browser that is signed in, never on its own.
 * @param {object} req
 * @param {string} sid
 * @returns {Promise<boolean>}
 */
export async function browserHoldsSession(req, sid) {
  if (!sid) return false;
  const cookies = req.cookies || {};
  const slots = ['', ...heldSlots(req).map(h => h.slot)];
  for (const slot of slots) {
    const access = cookies[cookieName(req, ACCESS_COOKIE, slot)];
    if (!access) continue;
    try {
      const claims = jwt.verify(access, process.env.JWT_SECRET);
      if (claims?.sid === sid && !claims.purpose) return true;
    } catch { /* expired or unreadable: try the refresh cookies */ }
  }
  for (const slot of slots) {
    const [rawSid, secret] = String(cookies[cookieName(req, REFRESH_COOKIE, slot)] || '').split('.');
    if (rawSid !== sid || !secret) continue;
    const presented = sha256(secret);
    const doc = await sessions().findOne(
      { _id: sid, expiresAt: { $gt: new Date() }, $or: [{ refreshHash: presented }, { prevRefreshHash: presented }] },
      { projection: { _id: 1 } },
    );
    if (doc) return true;
  }
  return false;
}

/**
 * Before opening another "Log in as" tab: forgets slots whose sign-in has ended (Exit,
 * expired), and when MAX_IMPERSONATION_SLOTS are still open — e.g. tabs closed without
 * Exit — ends the oldest ones, so there is always room for the new tab.
 */
export async function makeRoomForSlot(req, res) {
  const held = heldSlots(req);
  if (!held.length) return;
  const live = await sessions()
    .find({ _id: { $in: held.map(h => h.sid) }, expiresAt: { $gt: new Date() } }, { projection: { _id: 1, createdAt: 1 } })
    .sort({ createdAt: 1 })
    .toArray();
  const liveIds = new Set(live.map(d => d._id));
  for (const h of held) if (!liveIds.has(h.sid)) clearLoginCookies(req, res, h.slot);
  const excess = live.length - (MAX_IMPERSONATION_SLOTS - 1);
  for (const d of live.slice(0, Math.max(0, excess))) {
    const h = held.find(x => x.sid === d._id);
    await endSessionByRefresh(h.raw);
    clearLoginCookies(req, res, h.slot);
  }
}

/** The sign-in's end (ms), from the access token's `se` claim. */
export const sessionEndsAt = (claims) => (Number.isFinite(claims?.se) ? claims.se * 1000 : null);
