// "Category › Sub-category" labels for a course (QA A10). A course's sub-categories come
// with their category (server/courses/course.service.js SUB_CATEGORIES_WITH_PARENT), so a
// sub-category is never shown on its own, where several share a name ("test 1").

export const PATH_SEPARATOR = ' › ';

const idOf = (v) => String(v?._id ?? v ?? '');

/** "Cotton Industry › test 2" for a populated sub-category; its name alone without a category. */
export function subCategoryLabel(sub) {
  if (!sub || typeof sub !== 'object') return '';
  const parent = sub.categoryId?.title;
  return parent ? `${parent}${PATH_SEPARATOR}${sub.name}` : (sub.name || '');
}

/**
 * The one line to show for a course: its main category, with its first sub-category under
 * that category when there is one ("Cotton Industry › test 2"), else the category alone.
 * @param {{ catId?: object, subCatIds?: object[] }} course
 * @returns {string}
 */
export function courseCategoryPath(course) {
  const main = course?.catId;
  const title = main?.title || '';
  const subs = Array.isArray(course?.subCatIds) ? course.subCatIds.filter(s => s && typeof s === 'object') : [];
  const under = subs.find(s => main && idOf(s.categoryId) === idOf(main));
  if (under) return `${title}${PATH_SEPARATOR}${under.name}`;
  if (!title && subs[0]) return subCategoryLabel(subs[0]);
  return title;
}

const INDENT = '   '; // non-breaking: a plain space is collapsed inside <option>

/**
 * Categories as dropdown options in tree order, each indented by its level and marked with
 * "↳" below the top level (QA B27).
 * @param {{ _id: string, title?: string, name?: string, parentId?: string|null }[]} categories
 * @returns {{ _id: string, label: string, depth: number }[]}
 */
export function categoryOptions(categories) {
  const list = Array.isArray(categories) ? categories : [];
  const ids = new Set(list.map(c => String(c._id)));
  const children = new Map();
  list.forEach(c => {
    const parent = c.parentId && ids.has(String(c.parentId)) ? String(c.parentId) : '';
    children.set(parent, [...(children.get(parent) || []), c]);
  });
  const out = [];
  const seen = new Set();
  const walk = (parent, depth) => (children.get(parent) || []).forEach(c => {
    if (seen.has(String(c._id))) return; // a broken parent loop can't repeat a row
    seen.add(String(c._id));
    out.push({ _id: String(c._id), depth, label: `${INDENT.repeat(depth)}${depth > 0 ? '↳ ' : ''}${c.title ?? c.name ?? ''}` });
    walk(String(c._id), depth + 1);
  });
  walk('', 0);
  return out;
}
