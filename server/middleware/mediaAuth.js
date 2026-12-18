import jwt from 'jsonwebtoken';
import express from 'express';
import path from 'path';
import { userMayReadUpload, COURSE_NOT_FOUND_MESSAGE } from '../_helpers/learnerCourseAccess.js';
import { checkSession } from '../_helpers/session.js';
import { signedIn } from './authMiddleware.js';
import { browserHoldsSession } from '../_helpers/loginSession.js';

// Course content under /uploads is not public: lesson videos, lesson images,
// assignment files and course intro videos are only served with a valid,
// short-lived media token. <video>/<img> tags can't send an Authorization
// header, so the token travels as ?mt=… on the file URL. The token alone is not
// enough: the request must also carry the cookies of the sign-in it was made for
// (the browser sends them with <video>/<img> loads), so a copied link works only in
// that signed-in browser, and stops when its token expires or the user signs out.
// Course thumbnails, category images and organization logos stay public.

export const MEDIA_TOKEN_TTL_SECONDS = 2 * 60 * 60; // 2 hours
const MEDIA_TOKEN_PURPOSE = 'media';

export const PROTECTED_UPLOAD_PREFIXES = [
  '/lesson-videos/',
  '/lesson-images/',
  '/assignments/',
  '/courses/videos/',
  '/courses/documents/', // intro video supporting PDFs (courses/course_intro_pdfs.js)
];

// Lower-cased: on Windows (and other case-insensitive disks) /Lesson-Videos/ is the same folder.
const isProtectedPath = (p) => PROTECTED_UPLOAD_PREFIXES.some(prefix => p.toLowerCase().startsWith(prefix));

/**
 * Signs a media token for a logged-in user (req.user from `protect`). It carries the
 * login's session key (`sk`), so file links stop working when that session logs out.
 */
export function signMediaToken(user, loginSessionKey) {
  return jwt.sign(
    { _id: user?._id, purpose: MEDIA_TOKEN_PURPOSE, ...(loginSessionKey ? { sk: loginSessionKey } : {}) },
    process.env.JWT_SECRET,
    { expiresIn: MEDIA_TOKEN_TTL_SECONDS }
  );
}

/**
 * The user id behind a ?mt= media token, or null. It must be a media token (never a login
 * token in a URL) whose login session is still good: not logged out, account active
 * (_helpers/session.js). A media token answers for the login it came from — and only in
 * the browser holding that login's cookies (QA S4): a link copied out of the page, shared
 * or opened in another browser or a download tool gets nothing.
 */
async function mediaTokenUserId(token, req) {
  let claims;
  try { claims = jwt.verify(token, process.env.JWT_SECRET); } catch { return null; }
  if (!claims?._id || claims.purpose !== MEDIA_TOKEN_PURPOSE) return null;
  const sid = typeof claims.sk === 'string' && claims.sk.startsWith('s:') ? claims.sk.slice(2) : null;
  if (!sid) return null; // made before tokens named their sign-in
  const { problem } = await checkSession(claims.sk, claims);
  if (problem || !(await browserHoldsSession(req, sid))) return null;
  return String(claims._id);
}

/** The user id of the request's login cookies (_helpers/loginSession.js), else null. */
async function loginUserId(req, res) {
  const result = await signedIn(req, res);
  return result.problem ? null : String(result.claims._id);
}

/** The user id of a valid media token (?mt=) or login cookie on the request, else null. */
async function mediaAccessUserId(req, res, order = ['query', 'login']) {
  for (const kind of order) {
    if (kind === 'query' && typeof req.query?.mt === 'string') {
      const userId = await mediaTokenUserId(req.query.mt, req);
      if (userId) return userId;
    }
    if (kind === 'login') {
      const userId = await loginUserId(req, res);
      if (userId) return userId;
    }
  }
  return null;
}

/**
 * Like `protect`, for media endpoints a <video> tag plays directly: accepts a media token
 * as ?mt=… first (it names the login it came from — in a "Log in as" tab that is not the
 * browser's own sign-in), else the login cookie. Sets req.user = { _id }.
 */
export async function mediaProtect(req, res, next) {
  try {
    const userId = await mediaAccessUserId(req, res);
    if (!userId) return res.status(401).json({ status: 401, message: 'Not authorized to access this file.' });
    req.user = { _id: userId };
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Blocks protected /uploads paths unless the request carries a valid token — and, for a
 * learner, unless the file belongs to a course assigned to them (404 otherwise, as the
 * course APIs answer; see _helpers/learnerCourseAccess.js).
 */
export async function guardUploads(req, res, next) {
  // req.path is relative to the /uploads mount. Decode and normalise it the way
  // the static server will (%2F, "..", "//", "\\") so nothing slips past the prefix check.
  let p;
  try { p = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/')); } catch { return res.status(400).end(); }
  if (!isProtectedPath(p)) return next();
  try {
    const userId = await mediaAccessUserId(req, res);
    if (!userId) {
      return res.status(401).json({ status: 401, message: 'Not authorized to access this file.' });
    }
    // Records store the file as '/uploads/<folder>/<name>' (course / topic controllers).
    if (!(await userMayReadUpload(userId, `/uploads${p}`))) {
      return res.status(404).json({ status: 404, message: COURSE_NOT_FOUND_MESSAGE });
    }
  } catch (err) {
    return next(err);
  }
  // Content may be shown inline but never cached by shared caches or offered as a download.
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return next();
}

// GET /media/token (behind `protect`) → a fresh media token for this user.
export const mediaTokenRouter = express.Router();
mediaTokenRouter.get('/token', (req, res) => {
  res.status(200).json({
    status: 200,
    message: 'Success.',
    data: { token: signMediaToken(req.user, req.sessionKey), expiresIn: MEDIA_TOKEN_TTL_SECONDS },
  });
});
