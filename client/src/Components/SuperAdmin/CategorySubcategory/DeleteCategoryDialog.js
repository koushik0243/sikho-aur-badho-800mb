'use client';

import { useEffect, useMemo, useState } from 'react';
import { Modal, Button } from 'react-bootstrap';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import d from './DeleteCategoryDialog.module.css';

// Deleting a category / sub-category (QA B5). It first asks the server which courses use it
// or anything under it (GET course-category/usage/:id). In use: the courses are listed and
// can be moved to another category in one step (POST course-category/move-courses/:id);
// only then can it be deleted. The server refuses the delete as well while it is in use.

const SHOWN_COURSES = 5;
const PATH_SEPARATOR = ' › ';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * @param {{
 *   item: { _id: string, name: string, source: 'category'|'subcategory', childCount?: number } | null,
 *   items: Array<{ _id: string, name: string, ancestors: string[] }>,  every row of the tree
 *   onClose: () => void,
 *   onDeleted: () => void,
 * }} props
 */
export default function DeleteCategoryDialog({ item, items, onClose, onDeleted }) {
  const [usage, setUsage]       = useState(null); // { count, courses } once loaded
  const [loadError, setLoadError] = useState('');
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy]         = useState(false);

  const itemId = item?._id;
  useEffect(() => {
    if (!itemId) return undefined;
    let cancelled = false;
    setUsage(null); setLoadError(''); setTargetId('');
    apiServiceHandler('GET', `course-category/usage/${itemId}?t=${Date.now()}`)
      .then(res => { if (!cancelled) setUsage(res?.data || { count: 0, courses: [] }); })
      .catch(err => { if (!cancelled) setLoadError(err?.message || 'Could not check which courses use it.'); });
    return () => { cancelled = true; };
  }, [itemId]);

  // Where the courses can go: any other category, not this one or one under it, shown by path.
  const targets = useMemo(() => {
    if (!itemId) return [];
    const nameOf = new Map(items.map(i => [i._id, i.name]));
    return items
      .filter(i => i._id !== itemId && !i.ancestors.includes(itemId))
      .map(i => ({ id: i._id, label: [...i.ancestors.map(a => nameOf.get(a)), i.name].filter(Boolean).join(PATH_SEPARATOR) }));
  }, [items, itemId]);

  if (!item) return null;
  const inUse = (usage?.count ?? 0) > 0;
  const endpoint = item.source === 'subcategory' ? `course-subcategory/delete/${item._id}` : `course-category/delete-tree/${item._id}`;

  async function moveCourses() {
    if (!targetId) return;
    setBusy(true);
    try {
      const res = await apiServiceHandler('POST', `course-category/move-courses/${item._id}`, { targetId });
      toast.success(res?.message || 'Courses moved.');
      const fresh = await apiServiceHandler('GET', `course-category/usage/${item._id}?t=${Date.now()}`);
      setUsage(fresh?.data || { count: 0, courses: [] });
    } catch (err) {
      toast.warning(err?.message || 'The courses could not be moved.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteItem() {
    setBusy(true);
    try {
      await apiServiceHandler('GET', endpoint);
      toast.success(`"${item.name}" deleted.`);
      onDeleted();
    } catch (err) {
      // Still in use (another admin added a course meanwhile): show the latest list.
      if (err?.data?.inUse) setUsage({ count: err.data.count, courses: err.data.courses || [] });
      toast.warning(err?.message || 'Delete failed.');
    } finally {
      setBusy(false);
    }
  }

  const children = item.childCount ? ` Its ${plural(item.childCount, 'sub-category is', 'sub-categories are')} deleted with it.` : '';

  return (
    <Modal show onHide={() => !busy && onClose()}>
      <Modal.Header closeButton>
        <Modal.Title className={d.title}>Delete &ldquo;{item.name}&rdquo;</Modal.Title>
      </Modal.Header>
      <Modal.Body className={d.body}>
        {!usage && !loadError && <p className={d.muted}>Checking which courses use it…</p>}
        {loadError && <p className={d.error} role="alert">{loadError}</p>}
        {usage && !inUse && <p>No course uses it.{children} This can&apos;t be undone.</p>}
        {inUse && (
          <>
            <p className={d.warn} role="alert">
              Used by <strong>{plural(usage.count, 'course', 'courses')}</strong>. Move {usage.count === 1 ? 'it' : 'them'} to another category before deleting.
            </p>
            <ul className={d.courses}>
              {usage.courses.slice(0, SHOWN_COURSES).map(course => <li key={course._id}>{course.title}</li>)}
              {usage.count > SHOWN_COURSES && <li className={d.muted}>and {usage.count - SHOWN_COURSES} more</li>}
            </ul>
            <label className={d.label} htmlFor="move-courses-target">Move {usage.count === 1 ? 'it' : 'them'} to</label>
            <div className={d.moveRow}>
              <select id="move-courses-target" className={d.select} value={targetId} onChange={e => setTargetId(e.target.value)} disabled={busy}>
                <option value="">Choose a category…</option>
                {targets.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
              <Button variant="primary" size="sm" onClick={moveCourses} disabled={!targetId || busy}>
                {busy ? 'Moving…' : 'Move courses'}
              </Button>
            </div>
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="danger" size="sm" onClick={deleteItem} disabled={busy || !usage || inUse}>
          Delete
        </Button>
        <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
      </Modal.Footer>
    </Modal>
  );
}
