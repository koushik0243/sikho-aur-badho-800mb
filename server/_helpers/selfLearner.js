// "Learn myself": a store owner's own learner profile (users/self_learner.js).
//
// Every account needs its own email (the users.email index is unique), so the linked
// learner is saved with an internal address built from the owner's id. Nothing is ever
// sent there and nobody sees it:
//   • emails to it go to the owner's current email (resolveRecipients, used by sendEmail)
//   • user reads show the owner's email in its place (the User model's find hook)
// It ends in the reserved ".invalid" domain, so it can never be a real mailbox.
// Pure functions only (no database), so they can be unit tested.

export const SELF_EMAIL_DOMAIN = 'self-learner.invalid';
const OBJECT_ID = '[a-f\\d]{24}';
// self-<owner id>@…, or self-<owner id>-<time>@… for a profile that was deleted and kept.
const SELF_EMAIL_RE = new RegExp(`^self-(${OBJECT_ID})(?:-\\d+)?@${SELF_EMAIL_DOMAIN.replace(/\./g, '\\.')}$`, 'i');

/** The internal email of an owner's linked learner. */
export const selfEmailFor = (ownerId) => `self-${String(ownerId).toLowerCase()}@${SELF_EMAIL_DOMAIN}`;

/** The internal email a deleted linked learner keeps, freeing selfEmailFor for a new one. */
export const retiredSelfEmailFor = (ownerId, at = new Date()) =>
  `self-${String(ownerId).toLowerCase()}-${new Date(at).getTime()}@${SELF_EMAIL_DOMAIN}`;

/** The owner id inside an internal email, or null for any other address. */
export function ownerIdFromSelfEmail(email) {
  const m = SELF_EMAIL_RE.exec(String(email ?? '').trim());
  return m ? m[1].toLowerCase() : null;
}

export const isSelfEmail = (email) => ownerIdFromSelfEmail(email) !== null;

/** A "to" value (string, comma list or array) → trimmed addresses. */
export function splitRecipients(to) {
  const list = Array.isArray(to) ? to : String(to ?? '').split(',');
  return list.map(a => String(a ?? '').trim()).filter(Boolean);
}

/**
 * Replaces internal addresses with their owners' emails and drops repeats.
 * @param {string|string[]} to
 * @param {Map<string, string>} ownerEmails owner id → current email (missing: no one to send to)
 * @returns {string[]}
 */
export function resolveRecipients(to, ownerEmails) {
  const out = [];
  for (const address of splitRecipients(to)) {
    const ownerId = ownerIdFromSelfEmail(address);
    const real = ownerId ? ownerEmails.get(ownerId) : address;
    if (real && !isSelfEmail(real) && !out.some(a => a.toLowerCase() === real.toLowerCase())) out.push(real);
  }
  return out;
}

/** The owner ids behind the internal addresses in a "to" value. */
export const ownerIdsInRecipients = (to) =>
  [...new Set(splitRecipients(to).map(ownerIdFromSelfEmail).filter(Boolean))];

/**
 * Whether a switch request is allowed. Returns an error [status, message] or null.
 *   'toLearner': a store owner account opens its own active linked learner
 *   'toOwner'  : a learner session opened by its owner goes back to that active owner
 */
export function switchProblem(direction, { claims, owner, learner }) {
  const active = (u) => u && !u.deletedAt && (u.status || 'active') === 'active';
  if (direction === 'toLearner') {
    if (claims?.viewAsOwner) return [400, 'You are already in learner view.'];
    if (!owner || owner.user_type !== 'organization') return [403, 'Only a store owner can open their learner view.'];
    if (!active(owner)) return [403, 'Your account is not active.'];
    if (!learner) return [404, 'Add yourself as a learner first.'];
    if (String(learner.selfOf) !== String(owner._id)) return [403, 'This is not your learner profile.'];
    if (!active(learner)) return [400, 'Your learner profile is not active. Reactivate it from the Dashboard.'];
    return null;
  }
  if (!claims?.viewAsOwner) return [400, 'This session was not opened from a store owner account.'];
  if (!learner || String(learner.selfOf || '') !== String(claims.viewAsOwner)) return [403, 'This learner profile is not linked to that store owner.'];
  if (!owner || String(owner._id) !== String(claims.viewAsOwner) || owner.user_type !== 'organization') return [403, 'The store owner account was not found.'];
  if (!active(owner)) return [401, 'Your store owner account is not active. Please sign in again.'];
  return null;
}

/**
 * Claims for the token of the other view. It ends when the current login does (exp is
 * carried over), so switching never makes a session last longer. A super admin's
 * "Log in as" (impersonatedBy) is carried too.
 */
export function switchedClaims(direction, { claims, owner, learner }) {
  const base = direction === 'toLearner'
    ? { _id: String(learner._id), email: learner.email, name: learner.name, user_type: 'employee', viewAsOwner: String(owner._id) }
    : { _id: String(owner._id), email: owner.email, name: owner.name, user_type: 'organization' };
  if (claims?.impersonatedBy) base.impersonatedBy = claims.impersonatedBy;
  // Same sign-in, same session: Logout in either view ends both (_helpers/session.js).
  if (claims?.sid) base.sid = claims.sid;
  if (Number.isFinite(claims?.exp)) base.exp = claims.exp;
  return base;
}

/**
 * Who a duplicate-number check should ignore besides the record being edited: an owner
 * and their own linked learner may share a WhatsApp number (no one else may).
 * @param {{ _id: any, selfOf?: any } | null} edited the record being edited (excludeUserId)
 * @returns {string[]} ids to leave out of the matches
 */
export function sharedNumberExclusions(edited) {
  if (!edited) return [];
  const ids = [String(edited._id)];
  if (edited.selfOf) ids.push(String(edited.selfOf));
  return ids;
}

const NAME_MIN = 2;
const NAME_MAX = 80;
/** The learner name to save (it is printed on certificates): trimmed, single-spaced. */
export function cleanLearnerName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < NAME_MIN || name.length > NAME_MAX) return { error: `Enter your name (${NAME_MIN}–${NAME_MAX} characters).` };
  if (/[<>]/.test(name)) return { error: 'The name cannot contain < or >.' };
  return { name };
}
