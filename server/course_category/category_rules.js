import mongoose from 'mongoose';
import CourseCategory from './course_category.model.js';
import CourseSubCategory from '../course_subcategory/course_subcategory.model.js';
import Course from '../courses/course.model.js';
import { withParentCategories } from '../courses/course_category_parents.js';
import { fieldError, nameProblem, sameNamePattern, exceptId } from '../_helpers/uniqueName.js';

/**
 * Category / Sub-Category rules (super admin → Category / Sub-Category, the course builder).
 *
 * The tree shows categories (course_category, parentId) and sub-categories
 * (course_subcategory, categoryId) together, so both kinds under one parent are siblings:
 *   • QA B3 — a name is used once among its siblings, ignoring case and spacing (the same
 *     name may appear under different parents, e.g. "Basics" in two categories).
 *   • QA B5 — a category or sub-category still used by a course can't be deleted: the
 *     courses must be moved to another category first (moveCoursesOff).
 */

const { ObjectId } = mongoose.Types;
const oid = (id) => (id && ObjectId.isValid(String(id)) ? new ObjectId(String(id)) : null);
const MAX_DEPTH = 20;
const COURSE_LIST_MAX = 50;

export const NAME_TAKEN_MESSAGE = 'A category or sub-category with this name already exists here.';
const notFound = () => fieldError(404, 'Category not found.');

/**
 * Throws a 400 / 409 (field 'title') when `name` can't be used under `parentId`.
 * @param {{ name: string, parentId?: any, excludeId?: any }} args parentId null = top level
 */
export async function assertSiblingNameFree({ name, parentId = null, excludeId = null }) {
  const problem = nameProblem(name);
  if (problem) throw fieldError(400, problem, 'title');
  const pattern = sameNamePattern(name);
  const parent = oid(parentId);
  const [cat, sub] = await Promise.all([
    CourseCategory.exists({ deletedAt: null, title: pattern, parentId: parent, ...exceptId(excludeId) }),
    parent ? CourseSubCategory.exists({ deletedAt: null, name: pattern, categoryId: parent, ...exceptId(excludeId) }) : null,
  ]);
  if (cat || sub) throw fieldError(409, NAME_TAKEN_MESSAGE, 'title');
}

/** The parent a category or sub-category sits under (null = top level), or undefined if unknown. */
export async function parentOf(id) {
  const [cat, sub] = await Promise.all([
    CourseCategory.findOne({ _id: oid(id), deletedAt: null }).select('parentId').lean(),
    CourseSubCategory.findOne({ _id: oid(id), deletedAt: null }).select('categoryId').lean(),
  ]);
  if (cat) return cat.parentId || null;
  if (sub) return sub.categoryId || null;
  return undefined;
}

/** A node and everything under it: { categoryIds, subCategoryIds } (ObjectIds). */
export async function subtreeOf(rootId) {
  const root = oid(rootId);
  if (!root) return { categoryIds: [], subCategoryIds: [] };
  const [cats, subs] = await Promise.all([
    CourseCategory.find({ deletedAt: null }).select('_id parentId').lean(),
    CourseSubCategory.find({ deletedAt: null }).select('_id categoryId').lean(),
  ]);
  const isCat = new Set(cats.map(c => String(c._id)));
  const children = new Map();
  const link = (parent, child) => { if (parent) children.set(String(parent), [...(children.get(String(parent)) || []), String(child)]); };
  cats.forEach(c => link(c.parentId, c._id));
  subs.forEach(s => link(s.categoryId, s._id));

  const seen = new Set();
  let level = [String(root)];
  for (let depth = 0; level.length && depth < MAX_DEPTH; depth += 1) {
    level.forEach(id => seen.add(id));
    level = level.flatMap(id => children.get(id) || []).filter(id => !seen.has(id));
  }
  const ids = [...seen];
  return {
    categoryIds: ids.filter(id => isCat.has(id)).map(id => new ObjectId(id)),
    subCategoryIds: ids.filter(id => !isCat.has(id)).map(id => new ObjectId(id)),
  };
}

// Every id in every field: older courses hold some category ids in subCatIds and the
// other way round.
const usingFilter = ({ categoryIds, subCategoryIds }) => {
  const all = [...categoryIds, ...subCategoryIds];
  return {
    deletedAt: null,
    status: { $ne: 'deleted' },
    $or: [{ catId: { $in: all } }, { catIds: { $in: all } }, { subCatIds: { $in: all } }],
  };
};

/**
 * The courses (not deleted) that use a node or anything under it.
 * @returns {Promise<{ count: number, courses: Array<{ _id, title, status }> }>}
 */
export async function coursesUsing(rootId) {
  const tree = await subtreeOf(rootId);
  const filter = usingFilter(tree);
  const [count, courses] = await Promise.all([
    Course.countDocuments(filter),
    Course.find(filter).select('_id title status').sort({ title: 1 }).limit(COURSE_LIST_MAX).lean(),
  ]);
  return { count, courses };
}

/**
 * Throws a 409 when courses still use the node or anything under it (QA B5). The reply
 * carries the count and the course titles, for the page to show and offer the move.
 */
export async function assertNotInUse(rootId) {
  const usage = await coursesUsing(rootId);
  if (!usage.count) return;
  const courses = usage.count === 1 ? '1 course' : `${usage.count} courses`;
  throw Object.assign(fieldError(409, `Used by ${courses}. Move ${usage.count === 1 ? 'it' : 'them'} to another category first.`), {
    data: { inUse: true, ...usage },
  });
}

/**
 * Moves every course off a node (and everything under it) onto `targetId`, a category or
 * sub-category outside that branch. Its parents come with it (course_category_parents.js).
 * @returns {Promise<number>} how many courses were moved
 */
export async function moveCoursesOff(rootId, targetId) {
  const tree = await subtreeOf(rootId);
  if (!tree.categoryIds.length && !tree.subCategoryIds.length) throw notFound();
  const target = oid(targetId);
  const inBranch = [...tree.categoryIds, ...tree.subCategoryIds].some(id => target && id.equals(target));
  if (!target || inBranch || (await parentOf(target)) === undefined) {
    throw fieldError(400, 'Choose another category to move the courses to (not this one or one under it).', 'targetId');
  }
  const targetIsCategory = Boolean(await CourseCategory.exists({ _id: target, deletedAt: null }));
  const removed = new Set([...tree.categoryIds, ...tree.subCategoryIds].map(String));

  const courses = await Course.find(usingFilter(tree)).select('_id catId catIds subCatIds').lean();
  for (const course of courses) {
    const keep = (list) => (list || []).map(String).filter(id => !removed.has(id));
    const catIds = keep(course.catIds?.length ? course.catIds : [course.catId].filter(Boolean));
    const subCatIds = keep(course.subCatIds);
    (targetIsCategory ? catIds : subCatIds).unshift(String(target));
    const fields = await withParentCategories({ catIds, subCatIds });
    await Course.updateOne({ _id: course._id }, { $set: { ...fields, updatedAt: new Date() } });
  }
  return courses.length;
}
