import User from '../users/user.model.js';

// Who may see one learner's results (certificate status, aptitude attempts): a super admin,
// the learner, or an owner / admin / manager of the learner's own organization.
const ORG_VIEWER_ROLES = ['owner', 'admin', 'manager'];

/**
 * @param {{ _id?: string }} requester the signed-in user (req.user)
 * @param {string} learnerId
 * @returns {Promise<boolean>}
 */
export async function canViewLearner(requester, learnerId) {
  if (!requester?._id) return false;
  if (String(requester._id) === String(learnerId)) return true;
  const [me, learner] = await Promise.all([
    User.findById(requester._id).select('user_type orgId orgRole deletedAt').lean(),
    User.findById(learnerId).select('orgId deletedAt').lean(),
  ]);
  if (!me || me.deletedAt || !learner || learner.deletedAt) return false;
  if (me.user_type === 'superadmin') return true;
  return !!me.orgId && !!learner.orgId && String(me.orgId) === String(learner.orgId)
    && ORG_VIEWER_ROLES.includes(me.orgRole);
}
