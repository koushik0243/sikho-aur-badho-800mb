import mongoose from 'mongoose';
import CourseCategory from '../course_category/course_category.model.js';
import CourseSubCategory from '../course_subcategory/course_subcategory.model.js';

/**
 * A course never has a sub-category without the category above it (QA A10: lists showed
 * "Category —" next to "test 1"). Whenever a course's categories are saved, the parents of
 * every chosen sub-category and child category are added: a sub-category's category, a
 * child category's parent (which, in older data, can itself be a sub-category), and so on up.
 * The builder ticks them for the user as well (AddCourseBuilder.js toggleCat).
 */

const { ObjectId } = mongoose.Types;
const MAX_DEPTH = 20; // a broken parent chain (a loop) can't run forever
const valid = (id) => ObjectId.isValid(String(id));

/**
 * @param {{ catIds?: any[], catId?: any, subCatIds?: any[] }} body the course fields being saved
 * @returns {Promise<{ catIds?: string[], catId?: string|null, subCatIds?: string[] }>} the
 *   category fields with their parents added; {} when the body changes no categories
 */
export async function withParentCategories(body) {
    const hasCats = Array.isArray(body.catIds) || (body.catId !== undefined && body.catId !== null && body.catId !== '');
    const hasSubs = Array.isArray(body.subCatIds);
    if (!hasCats && !hasSubs) return {};

    const sentCats = Array.isArray(body.catIds) ? body.catIds : (hasCats ? [body.catId] : []);
    const cats = [...new Set(sentCats.filter(valid).map(String))];
    const subs = [...new Set((hasSubs ? body.subCatIds : []).filter(valid).map(String))];

    const [allCats, allSubs] = await Promise.all([
        CourseCategory.find({ deletedAt: null }).select('_id parentId').lean(),
        CourseSubCategory.find({ deletedAt: null }).select('_id categoryId').lean(),
    ]);
    const catParent = new Map(allCats.map(c => [String(c._id), c.parentId ? String(c.parentId) : null]));
    const subParent = new Map(allSubs.map(s => [String(s._id), s.categoryId ? String(s.categoryId) : null]));

    const addCat = (id) => { if (id && catParent.has(id) && !cats.includes(id)) cats.push(id); };
    const addSub = (id) => { if (id && subParent.has(id) && !subs.includes(id)) subs.push(id); };
    for (let round = 0; round < MAX_DEPTH; round += 1) {
        const before = cats.length + subs.length;
        subs.forEach(id => addCat(subParent.get(id)));
        cats.forEach(id => {
            const parent = catParent.get(id);
            if (!parent) return;
            if (catParent.has(parent)) addCat(parent);
            else addSub(parent); // older data: a child category under a sub-category
        });
        if (cats.length + subs.length === before) break;
    }

    // The course's main category (catId) stays the first one chosen; added parents follow.
    return { catIds: cats, catId: cats[0] || null, ...(hasSubs || subs.length ? { subCatIds: subs } : {}) };
}
