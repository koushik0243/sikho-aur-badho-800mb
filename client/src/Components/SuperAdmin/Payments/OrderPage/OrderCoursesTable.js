'use client';

import { useState } from 'react';
import { coursePrice, lineTotal } from '../../../StoreOwner/Cart/cartFormat';
import { MAX_LEARNERS_PER_ITEM } from '../../../../lib/storeCart';
import { learnersCount } from '../../OrgCourseAssignment/CourseLearnersTable';
import { Icon, fmtAmount, styles as s } from './OrderParts';

const SEATS_TYPING = /^\d{0,5}$/;
export const SEATS_LIMIT_TEXT = `1–${MAX_LEARNERS_PER_ITEM.toLocaleString('en-IN')} seats per course`;

const matches = (course, query) => !query || String(course.title || '').toLowerCase().includes(query);

/** The header tick: on when every listed course is ticked, "partly" when some are. */
function SelectAll({ ids, selected, disabled, onChange }) {
  const on = ids.filter(id => id in selected).length;
  const all = ids.length > 0 && on === ids.length;
  return (
    <input type="checkbox" className={s.tick} aria-label={all ? 'Untick all listed courses' : 'Tick all listed courses'}
      checked={all} disabled={disabled || ids.length === 0}
      ref={el => { if (el) el.indeterminate = on > 0 && !all; }}
      onChange={() => onChange(ids, !all)} />
  );
}

/**
 * Courses × learner seats for a manual order (Add order, step 2).
 * @param {{
 *   courses: object[] | null,                     // published courses; null while loading
 *   seats: Record<string, string>,                // ticked course id → seats as typed
 *   onToggle: (id: string) => void,
 *   onToggleMany: (ids: string[], on: boolean) => void,
 *   onSeatsChange: (id: string, text: string) => void,
 *   onSeatsBlur: (id: string) => void,
 *   disabled?: boolean,
 *   error?: string,
 * }} props
 */
export default function OrderCoursesTable({ courses, seats, onToggle, onToggleMany, onSeatsChange, onSeatsBlur, disabled = false, error }) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const list = (courses || []).filter(c => matches(c, q));
  const pickable = list.filter(c => coursePrice(c) > 0).map(c => String(c._id));
  const selectedCount = Object.keys(seats).length;
  const totalSeats = Object.values(seats).reduce((n, t) => n + (learnersCount(t) || 1), 0);

  return (
    <>
      <div className={s.tableTools}>
        <div className={s.search}>
          {Icon.search}
          <input type="search" className={s.control} placeholder="Search courses" aria-label="Search courses"
            value={query} onChange={e => setQuery(e.target.value)} disabled={courses === null} />
        </div>
        <span className={`${s.pill} ${selectedCount ? '' : s.pillMuted}`} aria-live="polite">
          {selectedCount ? `${selectedCount} course${selectedCount === 1 ? '' : 's'} selected` : 'No courses selected'}
        </span>
      </div>
      {error && <p className={`${s.error} ${s.tableError}`} id="order-courses-error" role="alert">{error}</p>}

      <div className={s.tableScroll}>
        {courses === null ? <p className={s.tableMsg}>Loading courses…</p>
          : courses.length === 0 ? <p className={s.tableMsg}>No published courses yet.</p>
          : list.length === 0 ? <p className={s.tableMsg}>No course matches “{query.trim()}”.</p>
          : (
            <table className={s.table}>
              <thead>
                <tr>
                  <th className={s.th}><SelectAll ids={pickable} selected={seats} disabled={disabled} onChange={onToggleMany} /></th>
                  <th className={s.th}>Course name</th>
                  <th className={`${s.th} ${s.num} ${s.priceCol}`}>Price / seat</th>
                  <th className={`${s.th} ${s.center}`}>Seats</th>
                  <th className={`${s.th} ${s.num}`}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {list.map(c => {
                  const cid = String(c._id);
                  const on = cid in seats;
                  const unit = coursePrice(c);
                  const unpriced = !(unit > 0);
                  const count = on ? learnersCount(seats[cid]) : 0;
                  const tickId = `order-course-${cid}`;
                  return (
                    <tr key={cid} className={on ? s.rowOn : s.rowOff}>
                      <td className={s.td}>
                        <input id={tickId} type="checkbox" className={s.tick} checked={on}
                          disabled={disabled || (unpriced && !on)} onChange={() => onToggle(cid)} />
                      </td>
                      <td className={s.td}>
                        <label htmlFor={tickId} className={s.courseName}>{c.title}</label>
                        {unpriced && <span className={`${s.courseNote} ${s.courseWarn}`}>No price yet — set its price in the course builder first.</span>}
                      </td>
                      <td className={`${s.td} ${s.num} ${s.priceCol}`}>{unpriced ? <span className={s.dash}>—</span> : fmtAmount(unit)}</td>
                      <td className={`${s.td} ${s.center}`}>
                        <input type="text" inputMode="numeric" className={s.seats} aria-label={`Seats for ${c.title}`}
                          disabled={disabled || !on} placeholder="—" value={on ? (seats[cid] ?? '') : ''}
                          onChange={e => { if (SEATS_TYPING.test(e.target.value)) onSeatsChange(cid, e.target.value); }}
                          onBlur={() => onSeatsBlur(cid)} />
                      </td>
                      <td className={`${s.td} ${s.num} ${count ? s.amount : ''}`}>
                        {count ? fmtAmount(lineTotal(unit, count)) : <span className={s.dash}>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
      </div>

      <div className={s.tableFoot}>
        <span className={s.footHint}>{SEATS_LIMIT_TEXT}</span>
        <span className={s.footTotal}>{totalSeats} learner seat{totalSeats === 1 ? '' : 's'} in total</span>
      </div>
    </>
  );
}
