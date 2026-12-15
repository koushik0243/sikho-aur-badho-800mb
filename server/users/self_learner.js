import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from './user.model.js';
import { markLoggedIn } from './user.service.js';
import { findOwnedOrganizationId } from '../organizations/organization.service.js';
import { requester, STORE_OWNER } from '../middleware/accountAccess.js';
import {
  selfEmailFor, retiredSelfEmailFor, switchProblem, switchedClaims, cleanLearnerName,
} from '../_helpers/selfLearner.js';

// "Learn myself": a store owner's own learner profile, linked to the owner (selfOf) and
// opened by switching views — one login, no second account to sign into.
//
//   GET  /user/self-learner              the owner's linked learner ({ learner } or null)
//   POST /user/self-learner { name }     add it (or reactivate it) — store owner accounts only
//   POST /user/self-learner/switch       owner session → learner session for that profile
//   POST /user/self-learner/switch-back  that learner session → the owner session
//
// A switched session is an ordinary session of the other account, so every existing
// permission check applies unchanged: in learner view nothing of the store is reachable.
// Its token ends when the current one does. Each switch is in the audit log
// (audit_log.middleware.js). Emails for the learner go to the owner (sendEmail).

const PASSWORD_BYTES = 32;        // a random password nobody knows: this profile never signs in
const users = () => mongoose.connection.db.collection('users');
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const fail = (res, [status, message]) => res.status(status).json({ status, message });

/** The signed-in account's own record (no display changes), or null. */
async function accountOf(id) {
  if (!id || !mongoose.isValidObjectId(id)) return null;
  return users().findOne({ _id: oid(id), deletedAt: null });
}

/** The owner's current (not deleted) linked learner, or null. */
const linkedLearnerOf = (ownerId) => users().findOne({ selfOf: oid(ownerId), deletedAt: null });

/** The store owner calling, or an error. */
async function ownerFromRequest(req) {
  const me = await requester(req);
  if (me?.user_type !== STORE_OWNER || req.user?.viewAsOwner) return { error: [403, 'Only a store owner can do this.'] };
  const owner = await accountOf(me._id);
  if (!owner) return { error: [401, 'Your session is no longer valid. Please sign in again.'] };
  return { owner };
}

const publicLearner = (l) => (l ? {
  _id: String(l._id), name: l.name, status: l.status, whatsapp_no: l.whatsapp_no || null, createdAt: l.createdAt,
} : null);

/** A login response, like the sign-in one (user fields + secret). */
function loginData(user, secret, extra = {}) {
  return {
    _id: String(user._id), name: user.name, email: user.email, user_type: user.user_type,
    orgId: user.orgId || null, orgRole: user.orgRole || null, status: user.status, secret, ...extra,
  };
}

function signClaims(claims) {
  const { exp, ...rest } = claims;
  return Number.isFinite(exp)
    ? jwt.sign({ ...rest, exp }, process.env.JWT_SECRET)
    : jwt.sign(rest, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRE });
}

export const getSelfLearner = async (req, res, next) => {
  try {
    if (req.user?.viewAsOwner) return res.status(200).json({ status: 200, data: { learner: null, inLearnerView: true } });
    const { owner, error } = await ownerFromRequest(req);
    if (error) return fail(res, error);
    const learner = await linkedLearnerOf(owner._id);
    res.status(200).json({ status: 200, message: 'Successfully fetched.', data: { learner: publicLearner(learner), inLearnerView: false } });
  } catch (err) {
    next(err);
  }
};

/**
 * Adds a store owner's linked learner, or reactivates the existing one (taking the name given).
 * Shared by the owner's own "Add myself as a learner" and the super admin's "Add owner as a
 * learner" (Organizations → Add / View).
 * @param {object} owner the store owner account (raw record)
 * @param {unknown} rawName the name printed on certificates
 * @param {any} createdBy who is adding it (the owner, or the super admin)
 * @returns {Promise<{ learner?: object, reactivated?: boolean, error?: [number, string] }>}
 */
async function addLinkedLearner(owner, rawName, createdBy) {
  const { name, error: nameError } = cleanLearnerName(rawName);
  if (nameError) return { error: [400, nameError] };

  const existing = await linkedLearnerOf(owner._id);
  if (existing) {
    await users().updateOne({ _id: existing._id }, { $set: { status: 'active', name, whatsapp_no: owner.whatsapp_no || null, updatedAt: new Date() } });
    return { learner: await linkedLearnerOf(owner._id), reactivated: true };
  }

  const orgId = owner.orgId || await findOwnedOrganizationId(owner._id);
  if (!orgId) return { error: [400, 'This account is not linked to an organization yet.'] };

  // A deleted profile keeps its record (and progress); free the internal email for the new one.
  const email = selfEmailFor(owner._id);
  await users().updateOne({ email, deletedAt: { $ne: null } }, { $set: { email: retiredSelfEmailFor(owner._id) } });

  try {
    const learner = await new User({
      name,
      email,
      password: crypto.randomBytes(PASSWORD_BYTES).toString('hex'),
      user_type: 'employee',
      orgId,
      orgRole: 'employee',
      createdBy: createdBy || owner._id,
      whatsapp_no: owner.whatsapp_no || null,
      status: 'active',
      isVerified: true,
      selfOf: owner._id,
    }).save();
    console.info(`[self-learner] ${createdBy && String(createdBy) !== String(owner._id) ? `super admin ${createdBy} added` : 'store owner added'} the learner profile ${learner._id} of owner ${owner._id} (org ${orgId})`);
    return { learner: learner.toObject(), reactivated: false };
  } catch (err) {
    if (err?.code === 11000) return { error: [409, 'The learner profile was just added. Refresh the page.'] };
    throw err;
  }
}

export const createSelfLearner = async (req, res, next) => {
  try {
    const { owner, error } = await ownerFromRequest(req);
    if (error) return fail(res, error);
    if (owner.status && owner.status !== 'active') return fail(res, [403, 'Your account is not active.']);
    const result = await addLinkedLearner(owner, req.body?.name, owner._id);
    if (result.error) return fail(res, result.error);
    res.status(200).json({
      status: 200,
      message: result.reactivated ? 'Your learner profile is active.' : 'You are now a learner too.',
      data: { learner: publicLearner(result.learner) },
    });
  } catch (err) {
    next(err);
  }
};

// ── Super admin: an organization's owner learns too ─────────────────────────────────────
//   GET  /user/admin/owner-learner/:ownerId           the owner's linked learner ({ learner } or null)
//   POST /user/admin/owner-learner/:ownerId { name }  add it (or reactivate it)
// Same linked profile as "Add myself as a learner": one login (the owner's), the owner's
// WhatsApp number, emails to the owner. Use after requireSuperAdmin.

/** The store owner account behind :ownerId, or an error. */
async function storeOwnerById(ownerId) {
  const owner = await accountOf(ownerId);
  if (!owner || owner.user_type !== STORE_OWNER) return { error: [404, 'Store owner account not found.'] };
  return { owner };
}

export const getOwnerLearner = async (req, res, next) => {
  try {
    const { owner, error } = await storeOwnerById(req.params.ownerId);
    if (error) return fail(res, error);
    const learner = await linkedLearnerOf(owner._id);
    res.status(200).json({ status: 200, message: 'Successfully fetched.', data: { learner: publicLearner(learner) } });
  } catch (err) {
    next(err);
  }
};

export const createOwnerLearner = async (req, res, next) => {
  try {
    const { owner, error } = await storeOwnerById(req.params.ownerId);
    if (error) return fail(res, error);
    if (owner.status && owner.status !== 'active') return fail(res, [400, 'The owner account is not active. Activate it first.']);
    const result = await addLinkedLearner(owner, req.body?.name, req.user?._id);
    if (result.error) return fail(res, result.error);
    res.status(200).json({
      status: 200,
      message: result.reactivated ? 'The owner\'s learner profile is active again.' : 'The owner is now a learner too.',
      data: { learner: publicLearner(result.learner) },
    });
  } catch (err) {
    next(err);
  }
};

export const switchToLearner = async (req, res, next) => {
  try {
    const me = await requester(req);
    const owner = me ? await accountOf(me._id) : null;
    const learner = owner ? await linkedLearnerOf(owner._id) : null;
    const problem = switchProblem('toLearner', { claims: req.user, owner, learner });
    if (problem) return fail(res, problem);
    const secret = signClaims(switchedClaims('toLearner', { claims: req.user, owner, learner }));
    if (!req.user?.impersonatedBy) markLoggedIn(learner._id);
    console.info(`[self-learner] store owner ${owner._id} switched to learner view (${learner._id})`);
    // The learner is shown with the owner's email (its own is internal).
    res.status(200).json({
      status: 200, message: 'Switched to learner view.',
      data: loginData({ ...learner, email: owner.email }, secret, { viewAsOwner: true }),
    });
  } catch (err) {
    next(err);
  }
};

export const switchToOwner = async (req, res, next) => {
  try {
    const learner = await accountOf(req.user?._id);
    const ownerId = req.user?.viewAsOwner;
    const owner = ownerId && mongoose.isValidObjectId(ownerId) ? await accountOf(ownerId) : null;
    const problem = switchProblem('toOwner', { claims: req.user, owner, learner });
    if (problem) return fail(res, problem);
    const secret = signClaims(switchedClaims('toOwner', { claims: req.user, owner, learner }));
    console.info(`[self-learner] store owner ${owner._id} switched back to store view`);
    res.status(200).json({ status: 200, message: 'Switched to store view.', data: loginData(owner, secret) });
  } catch (err) {
    next(err);
  }
};

/**
 * After a store owner account changes: its linked learner follows the WhatsApp number,
 * and stops when the owner is deactivated or deleted (not restarted automatically).
 * @param {string} ownerId
 * @param {{ whatsapp_no?: string|null, status?: string, deleted?: boolean }} change
 */
export async function syncLinkedLearner(ownerId, change = {}) {
  if (!ownerId || !mongoose.isValidObjectId(ownerId)) return;
  const set = {};
  if (change.whatsapp_no !== undefined) set.whatsapp_no = change.whatsapp_no || null;
  if (change.deleted || (change.status && change.status !== 'active')) set.status = 'inactive';
  if (!Object.keys(set).length) return;
  await users().updateOne({ selfOf: oid(ownerId), deletedAt: null }, { $set: { ...set, updatedAt: new Date() } });
}

/** True when :id is a linked learner (its sign-in details are managed by the owner's account). */
export async function isLinkedLearner(id) {
  if (!id || !mongoose.isValidObjectId(id)) return false;
  return Boolean(await users().findOne({ _id: oid(id), selfOf: { $ne: null } }, { projection: { _id: 1 } }));
}

/**
 * Whether a session opened from a store owner (viewAsOwner) is still good: the owner is
 * active and the learner is still theirs. Other sessions: true.
 */
export async function viewSessionValid(claims) {
  if (!claims?.viewAsOwner) return true;
  const [owner, learner] = await Promise.all([accountOf(claims.viewAsOwner), accountOf(claims._id)]);
  return !switchProblem('toOwner', { claims, owner, learner });
}
