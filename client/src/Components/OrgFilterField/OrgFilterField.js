'use client';

import css from './OrgFilterField.module.css';

/**
 * "Organization" dropdown for a screen's filters: on its own row above them, or with
 * `inline` as one more field inside the row. It takes the host screen's CSS module so it
 * matches the Learner / Course fields (classes: filterGroup, filterLabel, selectWrap,
 * select, selectArrow).
 *
 * @param {{
 *   styles: Record<string, string>,
 *   chevron: React.ReactNode,
 *   options: { _id: string, org_name: string }[],
 *   value: string,
 *   loading: boolean,
 *   onChange: (id: string) => void,
 *   inline?: boolean,
 * }} props
 */
export default function OrgFilterField({ styles: s, chevron, options, value, loading, onChange, inline = false }) {
  const field = (
    <label className={s.filterGroup}>
      <span className={s.filterLabel}>Organization</span>
      <span className={s.selectWrap}>
        <select
          className={s.select}
          value={value}
          onChange={e => onChange(e.target.value)}
          disabled={loading}
        >
          <option value="">{loading ? 'Loading organizations…' : 'Select an organization'}</option>
          {options.map(o => (
            <option key={o._id} value={String(o._id)}>{o.org_name || 'Untitled organization'}</option>
          ))}
        </select>
        <span className={s.selectArrow}>{chevron}</span>
      </span>
    </label>
  );
  return inline ? field : <div className={css.orgRow}>{field}</div>;
}
