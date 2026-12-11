'use client';

import { useMemo } from 'react';
import c from './CourseCategoryPicker.module.css';

/* Category picker for the course builder, drawn like the Category / Sub-Category list page
   (super admin): dashed level guides, a caret that turns when a parent opens, a folder icon
   for top-level categories and a tag icon for sub-categories, the number of sub-categories
   and the level (L1, L2, …). Each row has a checkbox to put the course in that category. */

const svg = (d, evenOdd = true) => (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d={d} {...(evenOdd ? { fillRule: 'evenodd', clipRule: 'evenodd' } : {})} />
  </svg>
);
const Icon = {
  search: svg('M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z'),
  caret: svg('M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z'),
  folder: svg('M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z', false),
  tag: svg('M17.707 9.293a1 1 0 010 1.414l-7 7a1 1 0 01-1.414 0l-7-7A.997.997 0 012 10V5a3 3 0 013-3h5c.256 0 .512.098.707.293l7 7zM5 6a1 1 0 100-2 1 1 0 000 2z'),
};

/** Depth-first rows; each knows its ancestors (hidden when one is collapsed) and child count. */
function toRows(nodes, depth = 0, ancestors = []) {
  return nodes.flatMap(node => [
    { _id: node._id, name: node.name, depth, ancestors, childCount: node.children?.length || 0 },
    ...toRows(node.children || [], depth + 1, [...ancestors, node._id]),
  ]);
}

/**
 * @param {{
 *   tree: Array<{ _id: string, name: string, children: Array }>,
 *   selectedIds: string[],
 *   onToggle: (id: string) => void,
 *   collapsedIds: Set<string>,
 *   onCollapsedChange: (next: Set<string>) => void,
 *   search: string,
 *   onSearchChange: (value: string) => void,
 * }} props
 */
export default function CourseCategoryPicker({
  tree, selectedIds, onToggle, collapsedIds, onCollapsedChange, search, onSearchChange,
}) {
  const rows = useMemo(() => toRows(tree), [tree]);
  const parentIds = useMemo(() => rows.filter(r => r.childCount > 0).map(r => r._id), [rows]);
  const query = search.trim().toLowerCase();
  // Searching shows a flat list of every match; otherwise the tree honours collapsed parents.
  const treeMode = !query;
  const visible = treeMode
    ? rows.filter(r => !r.ancestors.some(id => collapsedIds.has(id)))
    : rows.filter(r => (r.name || '').toLowerCase().includes(query));
  const selected = new Set(selectedIds.map(String));

  function toggleCollapse(id) {
    const next = new Set(collapsedIds);
    if (next.has(id)) next.delete(id); else next.add(id);
    onCollapsedChange(next);
  }

  return (
    <div className={c.box}>
      <div className={c.toolbar}>
        <label className={c.search}>
          {Icon.search}
          <span className={c.srOnly}>Search categories</span>
          <input type="search" placeholder="Search categories…"
            value={search} onChange={e => onSearchChange(e.target.value)} />
        </label>
        <div className={c.toolRow}>
          {treeMode ? (
            <>
              <button type="button" className={c.ghostBtn}
                onClick={() => onCollapsedChange(new Set())} disabled={collapsedIds.size === 0}>
                Expand all
              </button>
              <button type="button" className={c.ghostBtn}
                onClick={() => onCollapsedChange(new Set(parentIds))}
                disabled={parentIds.length === 0 || parentIds.every(id => collapsedIds.has(id))}>
                Collapse all
              </button>
            </>
          ) : (
            <span className={c.modeNote} aria-live="polite">
              {visible.length} match{visible.length === 1 ? '' : 'es'}
            </span>
          )}
        </div>
      </div>

      <ul className={c.list} aria-label="Categories">
        {visible.length === 0 ? (
          <li className={c.empty}>{treeMode ? 'No categories yet.' : `No category matches “${search.trim()}”.`}</li>
        ) : visible.map(row => {
          const isSel = selected.has(row._id);
          const isOpen = !collapsedIds.has(row._id);
          const indent = treeMode ? row.depth : 0;
          const isRoot = row.depth === 0;
          return (
            <li key={row._id} className={`${c.row} ${isRoot ? c.rowRoot : ''} ${isSel ? c.rowSel : ''}`}>
              {Array.from({ length: indent }).map((_, i) => <span key={i} className={c.guide} aria-hidden="true" />)}
              {treeMode && row.childCount > 0 ? (
                <button type="button" className={`${c.caret} ${isOpen ? c.caretOpen : ''}`}
                  onClick={() => toggleCollapse(row._id)}
                  aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${row.name}`}>
                  {Icon.caret}
                </button>
              ) : <span className={c.caretSpace} aria-hidden="true" />}
              <label className={c.pick} title={row.name}>
                <input type="checkbox" checked={isSel} onChange={() => onToggle(row._id)} />
                <span className={`${c.nodeIcon} ${isRoot ? c.nodeRoot : ''}`}>{isRoot ? Icon.folder : Icon.tag}</span>
                <span className={c.name}>{row.name}</span>
              </label>
              {row.childCount > 0 && (
                <span className={c.childCount}
                  title={`${row.childCount} sub-categor${row.childCount === 1 ? 'y' : 'ies'}`}>
                  {row.childCount}
                </span>
              )}
              <span className={c.level} title={`Level ${row.depth + 1}`}>L{row.depth + 1}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
