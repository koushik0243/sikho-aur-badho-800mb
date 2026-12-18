import CourseCategory from './course_category.model.js';
import CourseSubCategory from '../course_subcategory/course_subcategory.model.js';
import { cleanName, sameNamePattern, exceptId, uniqueSlug, fieldError } from '../_helpers/uniqueName.js';
import { assertSiblingNameFree, assertNotInUse, subtreeOf, parentOf } from './category_rules.js';

// A→Z ignoring case and with numbers in order ("asad" before "Cotton", "Item 2" before "Item 10").
const NAME_ORDER = { locale: 'en', strength: 2, numericOrdering: true };

const buildQuery = (filters = {}) => {
    const query = { deletedAt: null };
    if (filters.status) query.status = filters.status;
    return query;
};

export const createCourseCategory = async (data, userId = null) => {
    try {
        // One name per parent, ignoring case and spacing (QA B3; category_rules.js).
        const title = cleanName(data.title);
        const parentId = data.parentId || null;
        if (parentId && (await parentOf(parentId)) === undefined) throw fieldError(400, 'The parent category no longer exists.', 'parentId');
        await assertSiblingNameFree({ name: title, parentId });
        return await new CourseCategory({
            title,
            slug: await uniqueSlug(CourseCategory, title),
            desc: data.desc || '',
            parentId,
            cat_subcat_image: data.cat_subcat_image || null,
            totalCourses: data.totalCourses || 0,
            createdBy: userId,
            status: data.status || 'active'
        }).save();
    } catch (error) {
        throw error;
    }
};

export const editCourseCategory = async (editId) => {
    try {
        return await CourseCategory.findOne({ _id: editId, deletedAt: null }).lean();
    } catch (error) {
        throw error;
    }
};

export const updateCourseCategory = async (updateId, data) => {
    try {
        const { title, desc, cat_subcat_image, totalCourses, status } = data;
        const updateFields = {};

        const current = await CourseCategory.findOne({ _id: updateId, deletedAt: null }).select('title parentId').lean();
        if (!current) return null;
        const parentId = 'parentId' in data ? (data.parentId || null) : current.parentId;
        if ('parentId' in data && parentId) await assertParentAllowed(updateId, parentId);
        if (title !== undefined || 'parentId' in data) {
            // Checked again when the name or the place changes (QA B3).
            await assertSiblingNameFree({ name: title ?? current.title, parentId, excludeId: updateId });
        }
        if (title !== undefined) {
            updateFields.title = cleanName(title);
            updateFields.slug = await uniqueSlug(CourseCategory, title, updateId);
        }
        if (desc !== undefined) updateFields.desc = desc;
        if (cat_subcat_image !== undefined) updateFields.cat_subcat_image = cat_subcat_image;
        if (totalCourses !== undefined) updateFields.totalCourses = totalCourses;
        if (status !== undefined) updateFields.status = status;
        if ('parentId' in data) updateFields.parentId = data.parentId || null;

        if (Object.keys(updateFields).length === 0) {
            return await CourseCategory.findOne({ _id: updateId, deletedAt: null }).lean();
        }

        updateFields.updatedAt = new Date();

        return await CourseCategory.findOneAndUpdate(
            { _id: updateId, deletedAt: null },
            { $set: updateFields },
            { returnDocument: 'after', runValidators: true }
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const listCourseCategory = async (filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await CourseCategory.find(query).sort({ title: 1 }).collation(NAME_ORDER).lean();
    } catch (error) {
        throw error;
    }
};

export const listCourseCategoryPagination = async (page, limit, filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await CourseCategory.find(query)
            .sort({ title: 1 }).collation(NAME_ORDER)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();
    } catch (error) {
        throw error;
    }
};

export const getCourseCategoryCount = async (filters = {}) => {
    try {
        const query = buildQuery(filters);
        return await CourseCategory.countDocuments(query);
    } catch (error) {
        throw error;
    }
};

export const deleteCourseCategory = async (delId) => {
    try {
        await assertNotInUse(delId); // QA B5: never while a course uses it or anything under it
        return await CourseCategory.findOneAndUpdate(
            { _id: delId, deletedAt: null },
            { $set: { deletedAt: new Date(), status: 'inactive' } },
            { returnDocument: 'before' }
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const checkCourseCategoryTitle = async (title, excludeId = null, parentId = undefined) => {
    try {
        const query = { title: sameNamePattern(title), deletedAt: null, ...exceptId(excludeId) };
        if (parentId !== undefined) query.parentId = parentId || null;
        const existing = await CourseCategory.findOne(query).lean();
        return { isDuplicate: !!existing };
    } catch (error) {
        throw error;
    }
};

export const listAllCategories = async () => {
    try {
        return await CourseCategory.find({ deletedAt: null })
            .sort({ title: 1 }).collation(NAME_ORDER)
            .lean();
    } catch (error) {
        throw error;
    }
};

export const deleteCategoryTree = async (rootId) => {
    // Soft-delete a node and everything under it: child categories and sub-categories
    // (sub-categories used to be left behind under a deleted category). Refused while a
    // course still uses any of them (QA B5).
    try {
        await assertNotInUse(rootId);
        const { categoryIds, subCategoryIds } = await subtreeOf(rootId);
        const gone = { $set: { deletedAt: new Date(), status: 'inactive', updatedAt: new Date() } };
        const [cats, subs] = await Promise.all([
            CourseCategory.updateMany({ _id: { $in: categoryIds }, deletedAt: null }, gone),
            CourseSubCategory.updateMany({ _id: { $in: subCategoryIds }, deletedAt: null }, gone),
        ]);
        return { deleted: cats.modifiedCount + subs.modifiedCount };
    } catch (error) {
        throw error;
    }
};

/** A category can't be moved under itself or under something below it (a loop). */
async function assertParentAllowed(id, parentId) {
    if ((await parentOf(parentId)) === undefined) throw fieldError(400, 'The parent category no longer exists.', 'parentId');
    const { categoryIds, subCategoryIds } = await subtreeOf(id);
    if ([...categoryIds, ...subCategoryIds].some(x => String(x) === String(parentId))) {
        throw fieldError(400, 'A category can\'t be placed under itself or one of its own sub-categories.', 'parentId');
    }
}
