import s from './KpiRow.module.css';

/**
 * A row of number tiles for super admin list pages (same look as Category / Sub-Category).
 * A tile with onClick is a toggle button (e.g. a list filter); `active` marks the selected one.
 * @param {{ items: { key: string, label: string, value: import('react').ReactNode, hint?: string,
 *   tone?: ''|'good'|'warn'|'bad'|'info', icon?: import('react').ReactNode,
 *   onClick?: () => void, active?: boolean }[], label?: string, dense?: boolean }} props
 *   dense — narrower minimum tile width, for rows of five or more tiles
 */
export default function KpiRow({ items, label = 'Overview', dense = false }) {
  return (
    <section className={`${s.kpis} ${dense ? s.kpisDense : ''}`} aria-label={label}>
      {items.map(it => {
        const cls = `${s.kpi} ${it.tone ? s[`kpi_${it.tone}`] : ''} ${it.onClick ? s.kpiBtn : ''} ${it.active ? s.kpiActive : ''}`;
        const body = (
          <>
            {it.icon && <span className={s.kpiIcon} aria-hidden="true">{it.icon}</span>}
            <div className={s.kpiText}>
              <div className={s.kpiValue}>{it.value}</div>
              <div className={s.kpiLabel}>{it.label}</div>
              <div className={s.kpiHint}>{it.hint || ' '}</div>
            </div>
          </>
        );
        return it.onClick
          // data-tile: exempt from the global 40px text-button height (globals.css)
          ? <button key={it.key} type="button" data-tile="" className={cls} onClick={it.onClick} aria-pressed={Boolean(it.active)}>{body}</button>
          : <div key={it.key} className={cls}>{body}</div>;
      })}
    </section>
  );
}
