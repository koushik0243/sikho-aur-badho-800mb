import mongoose from 'mongoose';
import Organization from './organization.model.js';
import { checkOrganizationName } from './organization.service.js';

/**
 * Super admin → Organizations → Deleted organizations (QA B1).
 *
 * Deleting an organization switches off its store owner and learners and marks each with
 * disabledByOrgId (organization.service.js disableOrganizationAccounts). This lists those
 * organizations with the accounts switched off for them, and either brings the organization
 * back with exactly those accounts, or deletes the accounts for good. Accounts an admin had
 * deactivated by hand are never touched (they carry no marker).
 */

const { ObjectId } = mongoose.Types;
const users = () => mongoose.connection.db.collection('users');
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const ACCOUNT_FIELDS = { name: 1, email: 1, user_type: 1, orgRole: 1, status: 1, selfOf: 1, disabledByOrgId: 1 };
const MAX_LIMIT = 100;

/** Deleted organizations, newest first, each with the accounts switched off for it. */
export async function listDeletedOrganizations({ page = 1, limit = 20, search = '' } = {}) {
    const size = Math.min(Math.max(parseInt(limit, 10) || 20, 1), MAX_LIMIT);
    const current = Math.max(parseInt(page, 10) || 1, 1);
    const query = { deletedAt: { $ne: null } };
    if (search) query.org_name = { $regex: escapeRegex(String(search).trim()), $options: 'i' };

    const [orgs, total] = await Promise.all([
        Organization.find(query).select('org_name deletedAt ownerId status').sort({ deletedAt: -1 })
            .skip((current - 1) * size).limit(size).lean(),
        Organization.countDocuments(query),
    ]);
    const accounts = orgs.length
        ? await users().find(
            { disabledByOrgId: { $in: orgs.map(o => o._id) }, deletedAt: null },
            { projection: ACCOUNT_FIELDS },
        ).sort({ user_type: -1, name: 1 }).toArray()
        : [];
    const data = orgs.map(org => ({
        ...org,
        accounts: accounts.filter(a => String(a.disabledByOrgId) === String(org._id)),
    }));
    return { data, total, totalPages: Math.ceil(total / size) || 1, currentPage: current };
}

async function deletedOrganization(id) {
    if (!ObjectId.isValid(String(id))) throw httpError(400, 'A valid organization is required.');
    const org = await Organization.findOne({ _id: id, deletedAt: { $ne: null } }).lean();
    if (!org) throw httpError(404, 'Deleted organization not found.');
    return org;
}

/**
 * Brings a deleted organization back, with the accounts that were switched off when it was
 * deleted. Refused while another organization has its name.
 * @returns {Promise<{ organization: object, restoredAccounts: number }>}
 */
export async function restoreOrganization(id) {
    const org = await deletedOrganization(id);
    if (await checkOrganizationName(org.org_name)) {
        throw httpError(409, `Another organization is already called "${org.org_name}". Rename that one first.`);
    }
    await Organization.updateOne({ _id: org._id }, { $set: { deletedAt: null, status: 'active', updatedAt: new Date() } });
    const result = await users().updateMany(
        { disabledByOrgId: org._id, deletedAt: null },
        { $set: { status: 'active', updatedAt: new Date() }, $unset: { disabledByOrgId: '' } },
    );
    return { organization: { _id: org._id, org_name: org.org_name }, restoredAccounts: result.modifiedCount };
}

/**
 * Deletes for good the accounts that were switched off when the organization was deleted
 * (the same soft delete as Users → Delete: records stay for reports, nobody can sign in).
 * @returns {Promise<number>} how many accounts were deleted
 */
export async function deleteOrganizationAccounts(id) {
    const org = await deletedOrganization(id);
    const now = new Date();
    const result = await users().updateMany(
        { disabledByOrgId: org._id, deletedAt: null },
        { $set: { status: 'deleted', deletedAt: now, updatedAt: now } },
    );
    return result.modifiedCount;
}
