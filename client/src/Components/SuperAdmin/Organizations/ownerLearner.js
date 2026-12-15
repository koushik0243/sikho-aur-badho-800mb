import apiServiceHandler from '../../../service/apiService';

// "The owner learns too", from the super admin side: the organization owner's own learner
// profile, the same one a store owner adds with "Add myself as a learner". It uses the
// owner's login, WhatsApp number and email, so nobody needs a second number
// (server: users/self_learner.js).

export const LEARNER_NAME_MIN = 2;
export const LEARNER_NAME_MAX = 80;

/** The name to save, or an error message. Printed on certificates. */
export function learnerNameProblem(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < LEARNER_NAME_MIN || name.length > LEARNER_NAME_MAX) {
    return `Enter the owner's name (${LEARNER_NAME_MIN}–${LEARNER_NAME_MAX} characters).`;
  }
  if (/[<>]/.test(name)) return 'The name cannot contain < or >.';
  return '';
}

/** The owner's linked learner ({ _id, name, status }) or null. */
export async function getOwnerLearner(ownerId) {
  const res = await apiServiceHandler('GET', `user/admin/owner-learner/${ownerId}`);
  return res?.data?.learner ?? null;
}

/** Adds the owner as a learner (or reactivates the profile). Returns the learner. */
export async function addOwnerLearner(ownerId, name) {
  const res = await apiServiceHandler('POST', `user/admin/owner-learner/${ownerId}`, {
    name: String(name ?? '').trim().replace(/\s+/g, ' '),
  });
  return res?.data?.learner ?? null;
}

/**
 * For an add-learner form: the message when an email / WhatsApp No is already a store
 * owner's (check-exists → storeOwner). Points to the owner's learner profile instead.
 * @param {{ orgName?: string|null, learnerStatus?: string|null } | null | undefined} storeOwner
 * @param {string} label 'WhatsApp No' or 'email'
 */
export function ownerTakenMessage(storeOwner, label) {
  if (!storeOwner) return '';
  const org = storeOwner.orgName ? `“${storeOwner.orgName}”` : 'an organization';
  if (storeOwner.learnerStatus === 'active') {
    return `This ${label} is the owner of ${org}, who is already a learner with it. Assign courses to that learner instead.`;
  }
  return `This ${label} belongs to the owner of ${org}. To let the owner take courses, open the organization and use “Add owner as learner”.`;
}
