import mongoose from 'mongoose';

/**
 * "Unassigned learners" — one meaning everywhere (QA A9): a learner account (not deleted)
 * with no course assigned, whether or not it belongs to an organization. The super admin
 * dashboard tile and the Unassigned User page both use this, so their numbers match.
 * Accounts switched off because their organization was deleted are left out: they are
 * listed under Organizations → Deleted organizations.
 */

const MAX_LIMIT = 100;
const users = () => mongoose.connection.db.collection('users');
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const learnerMatch = (search) => {
  const match = { deletedAt: null, user_type: 'employee', disabledByOrgId: { $in: [null] } };
  const q = String(search ?? '').trim();
  if (q) match.$or = [{ name: { $regex: escapeRegex(q), $options: 'i' } }, { email: { $regex: escapeRegex(q), $options: 'i' } }];
  return match;
};

const withoutCourse = [
  { $lookup: { from: 'course_assignments', let: { uid: '$_id' }, pipeline: [{ $match: { $expr: { $eq: ['$userId', '$$uid'] } } }, { $limit: 1 }, { $project: { _id: 1 } }], as: 'assigned' } },
  { $match: { assigned: { $size: 0 } } },
];

const rowFields = [
  { $lookup: { from: 'organizations', localField: 'orgId', foreignField: '_id', as: 'org' } },
  { $project: { name: 1, email: 1, status: 1, createdAt: 1, orgId: 1, selfOf: 1, orgName: { $first: '$org.org_name' }, orgDeleted: { $gt: [{ $first: '$org.deletedAt' }, null] } } },
];

/** A store owner's own learner profile shows the owner's email (like the User model's reads). */
async function withOwnerEmails(rows) {
  const ownerIds = [...new Set(rows.filter(r => r.selfOf).map(r => String(r.selfOf)))];
  if (!ownerIds.length) return rows;
  const owners = await users().find({ _id: { $in: ownerIds.map(id => new mongoose.Types.ObjectId(id)) } }, { projection: { email: 1 } }).toArray();
  const emailOf = new Map(owners.map(o => [String(o._id), o.email]));
  return rows.map(r => (r.selfOf ? { ...r, email: emailOf.get(String(r.selfOf)) || '' } : r));
}

/**
 * One page of unassigned learners, newest first.
 * @returns {Promise<{ data: object[], total: number, totalPages: number, currentPage: number }>}
 */
export async function listUnassignedLearners({ page = 1, limit = 50, search = '' } = {}) {
  const size = Math.min(Math.max(parseInt(limit, 10) || 50, 1), MAX_LIMIT);
  const current = Math.max(parseInt(page, 10) || 1, 1);
  const [result] = await users().aggregate([
    { $match: learnerMatch(search) },
    ...withoutCourse,
    { $facet: {
      total: [{ $count: 'n' }],
      data: [{ $sort: { createdAt: -1, _id: -1 } }, { $skip: (current - 1) * size }, { $limit: size }, ...rowFields],
    } },
  ]).toArray();
  const total = result?.total?.[0]?.n || 0;
  return { data: await withOwnerEmails(result?.data || []), total, totalPages: Math.ceil(total / size) || 1, currentPage: current };
}

/** For the dashboard: how many, how many of them have no organization, and the newest few. */
export async function unassignedLearnerSummary(recent = 5) {
  const [result] = await users().aggregate([
    { $match: learnerMatch() },
    ...withoutCourse,
    { $facet: {
      count: [{ $count: 'n' }],
      noOrganization: [{ $match: { orgId: null } }, { $count: 'n' }],
      recent: [{ $sort: { createdAt: -1, _id: -1 } }, { $limit: recent }, ...rowFields],
    } },
  ]).toArray();
  return {
    count: result?.count?.[0]?.n || 0,
    noOrganization: result?.noOrganization?.[0]?.n || 0,
    recent: await withOwnerEmails(result?.recent || []),
  };
}
