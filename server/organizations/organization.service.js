import mongoose from 'mongoose';
import Organization from './organization.model.js';

const { ObjectId } = mongoose.Types;

const buildQuery = (filters = {}) => {
    const query = { deletedAt: null };
    if (filters.status) query.status = filters.status;
    if (filters.ownerId && ObjectId.isValid(filters.ownerId)) {
        query.ownerId = new ObjectId(filters.ownerId);
    }
    if (filters.search) {
        const escaped = String(filters.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        query.org_name = { $regex: escaped, $options: 'i' };
    }
    // A store owner's own organization only (organization.controller.js).
    if (filters.id) query._id = ObjectId.isValid(filters.id) ? new ObjectId(filters.id) : null;
    return query;
};

const populateRefs = (query) =>
    query
        .populate('ownerId', '_id name email phone whatsapp_no')
        .populate('industryTypeIds', '_id name');

export const checkOrganizationName = async (name, excludeId = null) => {
    try {
        const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
        if (!clean) return null;
        // The name as a literal (a '(' or '+' in it used to break or widen the match), any
        // case, any spacing.
        const literal = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
        const query = { org_name: { $regex: new RegExp(`^\\s*${literal}\\s*$`, 'i') }, deletedAt: null };
        if (excludeId && ObjectId.isValid(String(excludeId))) query._id = { $ne: new ObjectId(String(excludeId)) };
        return await Organization.findOne(query).select('_id org_name').lean();
    } catch (error) {
        throw error;
    }
};

export const createOrganization = async (data = {}) => {
    try {
        return await new Organization({
            ownerId: (data.ownerId && ObjectId.isValid(data.ownerId)) ? data.ownerId : null,
            org_name: data.org_name || null,
            org_desc: data.org_desc || null,
            org_logo: data.org_logo || null,
            org_email: data.org_email || null,
            org_phone: data.org_phone || null,
            org_address1: data.org_address1 || null,
            org_address2: data.org_address2 || null,
            org_city: data.org_city || null,
            org_state: data.org_state || null,
            org_country: data.org_country || null,
            org_zipcode: data.org_zipcode || null,
            org_gst_no: data.org_gst_no ? String(data.org_gst_no).trim().toUpperCase() : null,
            org_website: data.org_website || null,
            hr_manager_email: data.hr_manager_email || null,
            hr_manager_no: data.hr_manager_no || null,
            industry: data.industry || null,
            industryTypeIds: Array.isArray(data.industryTypeIds) ? data.industryTypeIds.filter(id => ObjectId.isValid(id)) : [],
            course_ids: Array.isArray(data.course_ids) ? data.course_ids.filter(id => ObjectId.isValid(id)) : [],
            emp_count: data.emp_count || null,
            email_digest: data.email_digest ?? false,
            credit_alert: data.credit_alert ?? false,
            zoom_reminder: data.zoom_reminder ?? false,
            cert_issue_alert: data.cert_issue_alert ?? false,
            status: data.status || 'active'
        }).save();
    } catch (error) {
        throw error;
    }
};

export const editOrganization = async (editId) => {
    try {
        return await populateRefs(
            Organization.findOne({ _id: editId, deletedAt: null })
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const updateOrganization = async (updateId, data) => {
    try {
        const fields = [
            'ownerId', 'org_name', 'org_desc', 'org_logo', 'org_email', 'org_phone',
            'org_address1', 'org_address2', 'org_city', 'org_state', 'org_country', 'org_zipcode', 'org_gst_no',
            'org_website', 'hr_manager_email', 'hr_manager_no',
            'industry', 'industryTypeIds', 'course_ids', 'emp_count',
            'email_digest', 'credit_alert', 'zoom_reminder', 'cert_issue_alert',
            'status'
        ];
        const updateFields = {};
        for (const field of fields) {
            if (data[field] !== undefined) {
                if (field === 'ownerId') {
                    updateFields[field] = (data[field] && ObjectId.isValid(data[field])) ? data[field] : null;
                } else if (field === 'industryTypeIds' || field === 'course_ids') {
                    updateFields[field] = Array.isArray(data[field]) ? data[field].filter(id => ObjectId.isValid(id)) : [];
                } else {
                    updateFields[field] = data[field];
                }
            }
        }

        if (Object.keys(updateFields).length === 0) {
            return await populateRefs(
                Organization.findOne({ _id: updateId, deletedAt: null })
            ).lean();
        }

        updateFields.updatedAt = new Date();

        return await Organization.findOneAndUpdate(
            { _id: updateId, deletedAt: null },
            { $set: updateFields },
            { returnDocument: 'before', runValidators: true }
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const listOrganization = async (filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await populateRefs(
            Organization.find(query).sort({ createdAt: -1 })
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const findOwnedOrganizationId = async (ownerId) => {
    if (!ObjectId.isValid(String(ownerId))) return null;
    const org = await Organization.findOne({ ownerId: new ObjectId(String(ownerId)), deletedAt: null }).select('_id').lean();
    return org?._id || null;
};

export const listOrganizationOptions = async (filters = {}) =>
    Organization.find(buildQuery(filters)).select('_id org_name status').sort({ org_name: 1 }).lean();

export const listOrganizationPagination = async (page, limit, filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await populateRefs(
            Organization.find(query)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const getOrganizationCount = async (filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await Organization.countDocuments(query);
    } catch (error) {
        throw error;
    }
};

// How long after "Add Organization" an organization may still be discarded (below).
const DISCARD_WINDOW_MS = 15 * 60 * 1000;

/**
 * Removes an organization that Add Organization has just created when its owner account
 * could not be saved (QA B2), so no organization is left without an owner. Only one that
 * is a few minutes old, has no owner and no accounts is removed; anything else is refused.
 * @returns {Promise<boolean>} whether it was removed
 */
export const discardNewOrganization = async (id) => {
    if (!ObjectId.isValid(String(id))) return false;
    const orgId = new ObjectId(String(id));
    const hasAccounts = await mongoose.connection.db.collection('users').countDocuments({ orgId }, { limit: 1 });
    if (hasAccounts) return false;
    const result = await Organization.deleteOne({
        _id: orgId,
        ownerId: null,
        deletedAt: null,
        createdAt: { $gte: new Date(Date.now() - DISCARD_WINDOW_MS) },
    });
    return result.deletedCount === 1;
};

/**
 * Deletes an organization and switches off every account that signs in through it: its
 * store owner, the owner's own learner profile and all its learners. They can no longer
 * sign in, and any session they have open ends on its next request (_helpers/session.js).
 * @returns {Promise<{ organization: object|null, disabledAccounts: number }>}
 */
export const deleteOrganization = async (delId) => {
    const organization = await Organization.findOneAndUpdate(
        { _id: delId, deletedAt: null },
        { $set: { deletedAt: new Date(), status: 'inactive' } },
        { returnDocument: 'before' }
    );
    const disabledAccounts = organization ? await disableOrganizationAccounts(organization) : 0;
    return { organization, disabledAccounts };
};

/**
 * Sets the organization's active accounts to inactive. Each is marked with the
 * organization it was switched off for (disabledByOrgId), so these can be told apart from
 * accounts an admin deactivated by hand if the organization is ever brought back.
 * Also used by scripts/disable-deleted-org-accounts.mjs for organizations deleted earlier.
 * @param {{ _id: any, ownerId?: any }} organization
 * @returns {Promise<number>} how many accounts were switched off
 */
export async function disableOrganizationAccounts(organization) {
    const orgId = new ObjectId(String(organization._id));
    const owner = organization.ownerId && ObjectId.isValid(String(organization.ownerId))
        ? new ObjectId(String(organization.ownerId)) : null;
    const who = [{ orgId }, ...(owner ? [{ _id: owner }, { selfOf: owner }] : [])];
    const result = await mongoose.connection.db.collection('users').updateMany(
        { deletedAt: null, status: 'active', user_type: { $ne: 'superadmin' }, $or: who },
        { $set: { status: 'inactive', disabledByOrgId: orgId, updatedAt: new Date() } },
    );
    return result.modifiedCount;
}
