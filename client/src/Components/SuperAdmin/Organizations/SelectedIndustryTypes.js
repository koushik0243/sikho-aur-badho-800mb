'use client';

import styles from './SelectedIndustryTypes.module.css';

/**
 * Every industry type ticked in the tree, by name (a child shows its parent: "IT › Software"),
 * instead of only a count. Shown above the tree on Add / Edit Organization.
 * @param {{ industryTypes: { _id: any, name: string, parentId?: any }[], selectedIds: string[] }} props
 */
export default function SelectedIndustryTypes({ industryTypes, selectedIds }) {
  if (!selectedIds.length) return null;
  const byId = new Map(industryTypes.map(t => [String(t._id), t]));
  const nameOf = (id) => {
    const parts = [];
    for (let t = byId.get(String(id)), guard = 0; t && guard < 10; guard += 1) {
      parts.unshift(t.name);
      const parent = t.parentId?._id ?? t.parentId;
      t = parent ? byId.get(String(parent)) : null;
    }
    return parts.join(' › ');
  };
  return (
    <ul className={styles.list} aria-label={`Selected industry types (${selectedIds.length})`}>
      {selectedIds.map(id => (
        <li key={id} className={styles.chip}>{nameOf(id) || 'Industry type'}</li>
      ))}
    </ul>
  );
}
