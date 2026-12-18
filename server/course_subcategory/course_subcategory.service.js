import CourseSubCategory from './course_subcategory.model.js';
import CourseCategory from '../course_category/course_category.model.js';
import { cleanName, sameNamePattern, exceptId, uniqueSlug, fieldError } from '../_helpers/uniqueName.js';
import { assertSiblingNameFree, assertNotInUse } from '../course_category/category_rules.js';

// A→Z ignoring case and with numbers in order ("asad" before "Cotton", "Item 2" before "Item 10").
const NAME_ORDER = { locale: 'en', strength: 2, numericOrdering: true };

// Sub-categories of a deleted category are not shown (QA A10: deleted ones stayed in lists).
const buildQuery = async (filters = {}) => {
    const query = { deletedAt: null };
    if (filters.status) query.status = filters.status;
    const deletedCategories = await CourseCategory.find({ deletedAt: { $ne: null } }).distinct('_id');
    query.categoryId = filters.categoryId ? filters.categoryId : { $nin: deletedCategories };
    return query;
};

/** Throws unless the category exists (a sub-category always sits under one). */
async function assertCategoryExists(categoryId) {
    const exists = categoryId && await CourseCategory.exists({ _id: categoryId, deletedAt: null }).catch(() => null);
    if (!exists) throw fieldError(400, 'Choose the category this sub-category belongs to.', 'categoryId');
}

export const createCourseSubCategory = async (data, userId = null) => {
    try {
        // One name per category, ignoring case and spacing (QA B3; category_rules.js).
        const name = cleanName(data.name);
        await assertCategoryExists(data.categoryId);
        await assertSiblingNameFree({ name, parentId: data.categoryId });
        return await new CourseSubCategory({
            name,
            slug: await uniqueSlug(CourseSubCategory, name),
            description: data.description,
            categoryId: data.categoryId,
            cat_subcat_image: data.cat_subcat_image || null,
            createdBy: userId,
            status: data.status || 'active'
        }).save();
    } catch (error) {
        throw error;
    }
};

export const editCourseSubCategory = async (editId) => {
    try {
        return await CourseSubCategory.findOne({ _id: editId, deletedAt: null }).populate('categoryId', 'title').lean();
    } catch (error) {
        throw error;
    }
};

export const updateCourseSubCategory = async (updateId, data) => {
    try {
        const { name, description, categoryId, status, cat_subcat_image } = data;
        const updateFields = {};

        const current = await CourseSubCategory.findOne({ _id: updateId, deletedAt: null }).select('name categoryId').lean();
        if (!current) return null;
        if (categoryId !== undefined) await assertCategoryExists(categoryId);
        if (name !== undefined || categoryId !== undefined) {
            await assertSiblingNameFree({ name: name ?? current.name, parentId: categoryId ?? current.categoryId, excludeId: updateId });
        }
        if (name !== undefined) {
            updateFields.name = cleanName(name);
            updateFields.slug = await uniqueSlug(CourseSubCategory, name, updateId);
        }
        if (description !== undefined) updateFields.description = description;
        if (categoryId !== undefined) updateFields.categoryId = categoryId;
        if (status !== undefined) updateFields.status = status;
        if (cat_subcat_image !== undefined) updateFields.cat_subcat_image = cat_subcat_image;

        if (Object.keys(updateFields).length === 0) {
            return await CourseSubCategory.findOne({ _id: updateId, deletedAt: null }).lean();
        }

        updateFields.updatedAt = new Date();

        return await CourseSubCategory.findOneAndUpdate(
            { _id: updateId, deletedAt: null },
            { $set: updateFields },
            { returnDocument: 'before', runValidators: true }
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const listCourseSubCategory = async (filters = {}) => {
    try {
        const query = await buildQuery(filters);
        return await CourseSubCategory.find(query).populate('categoryId', 'title').sort({ name: 1 }).collation(NAME_ORDER).lean();
    } catch (error) {
        throw error;
    }
};

export const listCourseSubCategoryPagination = async (page, limit, filters = {}) => {
    try {
        const query = await buildQuery(filters);
        return await CourseSubCategory.find(query)
            .populate('categoryId', 'title')
            .sort({ name: 1 }).collation(NAME_ORDER)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();
    } catch (error) {
        throw error;
    }
};

export const getCourseSubCategoryCount = async (filters = {}) => {
    try {
        const query = await buildQuery(filters);
        return await CourseSubCategory.countDocuments(query);
    } catch (error) {
        throw error;
    }
};

export const deleteCourseSubCategory = async (delId) => {
    try {
        await assertNotInUse(delId); // QA B5: never while a course uses it
        return await CourseSubCategory.findOneAndUpdate(
            { _id: delId, deletedAt: null },
            { $set: { deletedAt: new Date(), status: 'inactive' } },
            { returnDocument: 'before' }
        ).lean();
    } catch (error) {
        throw error;
    }
};

export const checkCourseSubCategoryName = async (name, excludeId = null, categoryId = undefined) => {
    try {
        const query = { name: sameNamePattern(name), deletedAt: null, ...exceptId(excludeId) };
        if (categoryId) query.categoryId = categoryId;
        const existing = await CourseSubCategory.findOne(query).lean();
        return { isDuplicate: !!existing };
    } catch (error) {
        throw error;
    }
};
