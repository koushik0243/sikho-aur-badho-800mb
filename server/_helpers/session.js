import crypto from 'crypto';
import mongoose from 'mongoose';

// Sign-in sessions: what makes a login token usable, checked on EVERY API call (see
// middleware/authMiddleware.js), not only by the portals' periodic GET /user/session.
//
//   • Logout ends the session for good. Each sign-in gets a session id (`sid` claim) that
//     every token of that sign-in carries (the store owner's learner-view switch, a renewed
//     token after an email change). Logout records the sid in `revoked_sessions`, so the
//     token — and any copy of it — is refused from then on, not just forgotten by the
//     browser. Tokens issued before sids existed are revoked by their own hash.
//   • Only an active account may use the app. A suspended, inactive or deleted account is
//     refused on its next request, even with a token that hasn't expired. A session opened
//     on someone else's behalf (super admin "Log in as", a store owner's learner view)
//     also ends when that person's own account stops being active.

const REVOKED = 'revoked_sessions';
// Revoked entries outlive the tokens they block, then MongoDB removes them (TTL index).
const KEEP_AFTER_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

export const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again.';
export const ACCOUNT_NOT_ACTIVE_MESSAGE = 'Your account is not active. Please contact your administrator.';

/** A new session id, for the `sid` claim of a fresh sign-in. */
export const newSessionId = () => crypto.randomUUID();

/**
 * The key a token's session is revoked under: its sid, or for an older token without one,
 * the token's own hash.
 * @param {string} token
 * @param {{ sid?: string } | null} claims
 * @returns {string}
 */
export function sessionKey(token, claims) {
  if (claims?.sid) return `s:${claims.sid}`;
  return `t:${crypto.createHash('sha256').update(String(token ?? '')).digest('hex')}`;
}

/**
 * Why this account may not use the app right now, or null when it may. Only an account
 * whose status is exactly "active" may — the same rule as sign-in (assertActiveStatus).
 * @param {{ status?: string, deletedAt?: Date|null } | null} account
 * @returns {string|null}
 */
export function accountProblem(account) {
  if (!account || account.deletedAt) return 'deleted';
  return account.status === 'active' ? null : (account.status || 'inactive');
}

const users = () => mongoose.connection.db.collection('users');
const revoked = () => mongoose.connection.db.collection(REVOKED);

let ttlIndex = null;
function ensureTtlIndex() {
  ttlIndex ??= revoked().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch((err) => {
    ttlIndex = null; // try again next time
    console.error(`[session] could not create the ${REVOKED} TTL index: ${err.message}`);
  });
  return ttlIndex;
}

/**
 * Ends a session: every token carrying this key is refused from now on.
 * @param {string} key   from sessionKey()
 * @param {{ userId?: string, exp?: number }} info  exp = the token's `exp` claim (seconds)
 */
export async function revokeSession(key, { userId, exp } = {}) {
  ensureTtlIndex();
  const until = Math.max((Number(exp) || 0) * 1000, Date.now()) + KEEP_AFTER_EXPIRY_MS;
  await revoked().updateOne(
    { _id: key },
    { $setOnInsert: { userId: userId ? String(userId) : null, revokedAt: new Date(), expiresAt: new Date(until) } },
    { upsert: true },
  );
}

const isRevoked = async (key) => Boolean(await revoked().findOne({ _id: key }, { projection: { _id: 1 } }));

const oid = (id) => (id && mongoose.isValidObjectId(id) ? new mongoose.Types.ObjectId(String(id)) : null);

const ACCOUNT_FIELDS = { user_type: 1, orgId: 1, orgRole: 1, status: 1, deletedAt: 1, selfOf: 1, passwordChangedAt: 1, passwordChangeSid: 1 };

/**
 * True when the sign-in began before the account's password last changed — a reset or
 * change ends every earlier sign-in, so a stolen login stops working. The session the user
 * changed their own password from is kept. The sign-in time is `st` (access tokens are
 * renewed during a sign-in, so their `iat` is newer), or `iat` for a token without one.
 * Both are whole seconds, so a sign-in from the same second as the change is allowed.
 */
export function signedInBeforePasswordChange(account, claims) {
  const changedAt = account.passwordChangedAt ? new Date(account.passwordChangedAt).getTime() : 0;
  const signedInAt = Number(claims?.st ?? claims?.iat);
  if (!changedAt || !Number.isFinite(signedInAt) || signedInAt <= 0) return false;
  if (account.passwordChangeSid && claims.sid === account.passwordChangeSid) return false;
  return (signedInAt + 1) * 1000 <= changedAt;
}

/** The people a session acts for besides its own account (they must stay active too). */
function sponsorIds(claims) {
  return [claims?.viewAsOwner, claims?.impersonatedBy].map(oid).filter(Boolean);
}

const organizations = () => mongoose.connection.db.collection('organizations');
const ORG_ACCOUNT_TYPES = new Set(['organization', 'employee']);

/**
 * True when a store owner, store admin or learner belongs to a deleted organization. Deleting
 * an organization also switches its accounts off (organization.service.js), but this check
 * keeps them out even if one is later set back to active or added to that organization.
 */
async function organizationDeleted(account) {
  const orgId = ORG_ACCOUNT_TYPES.has(account.user_type) ? oid(account.orgId) : null;
  if (!orgId) return false;
  return Boolean(await organizations().findOne({ _id: orgId, deletedAt: { $ne: null } }, { projection: { _id: 1 } }));
}

/**
 * Checks a verified token's session: not logged out, and every account it relies on is
 * active. One round of parallel lookups.
 * @param {string} key      sessionKey() of the token
 * @param {object} claims   the verified JWT claims
 * @returns {Promise<{ account: object } | { problem: string }>}
 */
export async function checkSession(key, claims) {
  const id = oid(claims?._id);
  if (!id) return { problem: SESSION_ENDED_MESSAGE };
  const sponsors = sponsorIds(claims);
  const [account, sponsorDocs, ended] = await Promise.all([
    users().findOne({ _id: id }, { projection: ACCOUNT_FIELDS }),
    sponsors.length ? users().find({ _id: { $in: sponsors } }, { projection: ACCOUNT_FIELDS }).toArray() : [],
    isRevoked(key),
  ]);
  if (ended) return { problem: SESSION_ENDED_MESSAGE };
  if (accountProblem(account)) return { problem: ACCOUNT_NOT_ACTIVE_MESSAGE };
  if (signedInBeforePasswordChange(account, claims)) return { problem: SESSION_ENDED_MESSAGE };
  if (await organizationDeleted(account)) return { problem: ACCOUNT_NOT_ACTIVE_MESSAGE };
  const sponsorOk = sponsors.every(s => !accountProblem(sponsorDocs.find(d => String(d._id) === String(s))));
  if (!sponsorOk) return { problem: SESSION_ENDED_MESSAGE };
  // A sponsor's password change ends what was opened with their sign-in before it: a super
  // admin's "Log in as" (its own session, started at `st`) and an owner's learner view (the
  // owner's own session).
  const sponsorDoc = (id) => sponsorDocs.find(d => String(d._id) === String(id));
  if (claims.impersonatedBy && signedInBeforePasswordChange(sponsorDoc(claims.impersonatedBy) || {}, { st: claims.st ?? claims.iat })) {
    return { problem: SESSION_ENDED_MESSAGE };
  }
  if (claims.viewAsOwner && signedInBeforePasswordChange(sponsorDoc(claims.viewAsOwner) || {}, claims)) {
    return { problem: SESSION_ENDED_MESSAGE };
  }
  // A learner view stays tied to the owner who opened it.
  if (claims.viewAsOwner && String(account.selfOf || '') !== String(claims.viewAsOwner)) return { problem: SESSION_ENDED_MESSAGE };
  return { account };
}

/** The signed-in account in the shape accountAccess.requester() caches on req.account. */
export const requestAccount = (account) => ({
  _id: String(account._id),
  user_type: account.user_type || null,
  orgId: account.orgId ? String(account.orgId) : null,
  orgRole: account.orgRole || null,
});
