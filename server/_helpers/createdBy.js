import mongoose from 'mongoose';

// "Created by" snapshot for records a person creates (orders): their name, email and account
// type at that moment, kept on the record so it still reads right if the account changes
// later. When a super admin works inside a store owner's account (impersonation), the store
// owner is the creator and the super admin is noted as `via_name`.

const ROLE_LABEL = { superadmin: 'Super admin', organization: 'Store owner', employee: 'Learner', creator: 'Creator' };

const users = () => mongoose.connection.db.collection('users');
const findUser = (id) => (mongoose.isValidObjectId(String(id || ''))
  ? users().findOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { projection: { name: 1, email: 1, user_type: 1 } })
  : null);

/**
 * @param {import('express').Request} req  a request behind `protect`
 * @returns {Promise<{ user_id, name, email, user_type, role, via_name } | null>}
 */
export async function createdBySnapshot(req) {
  const id = req?.user?._id;
  if (!id) return null;
  const [user, admin] = await Promise.all([findUser(id), req.user.impersonatedBy ? findUser(req.user.impersonatedBy) : null]);
  if (!user) return null;
  return {
    user_id: user._id,
    name: user.name || user.email || '',
    email: user.email || '',
    user_type: user.user_type || null,
    role: ROLE_LABEL[user.user_type] || '',
    via_name: admin ? (admin.name || admin.email || 'Super admin') : null,
  };
}
