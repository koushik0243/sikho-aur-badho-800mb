import Tag from './tag.model.js';
import { cleanName, nameProblem, sameNamePattern, exceptId, uniqueSlug, fieldError } from '../_helpers/uniqueName.js';

// One tag per name, ignoring case and spacing (QA B3: "Demo" and "demo " were both saved).
export const TAG_TAKEN_MESSAGE = 'A tag with this name already exists.';
async function assertTagNameFree(title, excludeId = null) {
    const problem = nameProblem(title, 'Tag name');
    if (problem) throw fieldError(400, problem, 'title');
    if (await Tag.exists({ deletedAt: null, title: sameNamePattern(title), ...exceptId(excludeId) })) {
        throw fieldError(409, TAG_TAKEN_MESSAGE, 'title');
    }
}

/** { isDuplicate } for the tag forms' check while typing. */
export const checkTagTitle = async (title, excludeId = null) => ({
    isDuplicate: Boolean(cleanName(title) && await Tag.exists({ deletedAt: null, title: sameNamePattern(title), ...exceptId(excludeId) })),
});

const buildQuery = (filters = {}) => {
    const query = { deletedAt: null };
    if (filters.status) query.status = filters.status;
    return query;
};

export const createTag = async (data, userId = null) => {
    try {
        const title = cleanName(data.title);
        await assertTagNameFree(title);
        return await new Tag({
            title,
            slug: await uniqueSlug(Tag, title),
            desc: data.desc || '',
            createdBy: userId,
            status: data.status || 'active'
        }).save();
    } catch (error) {
        throw error;
    }
};

export const getTag = async (id) => {
    try {
        return await Tag.findOne({ _id: id, deletedAt: null }).lean();
    } catch (error) {
        throw error;
    }
};

export const updateTag = async (id, data) => {
    try {
        const updateFields = {};
        if (data.title !== undefined) {
            await assertTagNameFree(data.title, id);
            updateFields.title = cleanName(data.title);
            updateFields.slug = await uniqueSlug(Tag, data.title, id);
        }
        if (data.desc !== undefined) updateFields.desc = data.desc;
        if (data.status !== undefined) updateFields.status = data.status;
        updateFields.updatedAt = new Date();

        return await Tag.findOneAndUpdate(
            { _id: id, deletedAt: null },
            { $set: updateFields },
            { returnDocument: 'after', runValidators: true }
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const listTags = async (filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await Tag.find(query).sort({ title: 1 }).lean();
    } catch (error) {
        throw error;
    }
};

export const listTagsPagination = async (page, limit, filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await Tag.find(query)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();
    } catch (error) {
        throw error;
    }
};

export const getTagCount = async (filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await Tag.countDocuments(query);
    } catch (error) {
        throw error;
    }
};

export const deleteTag = async (id) => {
    try {
        return await Tag.findOneAndUpdate(
            { _id: id, deletedAt: null },
            { $set: { deletedAt: new Date() } },
            { returnDocument: 'after' }
        ).lean();
    } catch (error) {
        throw error;
    }
};
