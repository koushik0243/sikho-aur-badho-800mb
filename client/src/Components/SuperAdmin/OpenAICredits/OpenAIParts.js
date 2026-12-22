import { withAdminKit } from '../AdminKit/AdminKit';
import { PageGap, ResultCount, pageItems } from '../AdminKit/ListParts';
import auditStyles from '../AuditLog/AuditLog.module.css';
import ownStyles from './OpenAICredits.module.css';

// Parts shared by the two OpenAI pages: OpenAI Credits (balance, spend, usage) and
// OpenAI Credits List (credits added, add / edit).
export const s = withAdminKit({ ...auditStyles, ...ownStyles });
export const PAGE_SIZE = 20;
export const IST = 'Asia/Kolkata';
export const usd = (n) => (n === null || n === undefined ? '—' : `${n < 0 ? '-' : ''}$${Math.abs(Number(n)).toFixed(2)}`);

/**
 * The balance as the credits pages show it: credits added − billed, which goes below 0 once OpenAI has
 * billed more than was added (e.g. $10 added, $10.01 billed → -$0.01). `depleted` = billed ≥ added (the
 * Credits remaining box turns red). Before any credit is added, or while the spend is unknown, it is the plain remaining.
 */
export function creditBalance(summary) {
  if (!summary) return { balance: null, depleted: false };
  if (!summary.spendKnown || !(summary.addedUsd > 0)) return { balance: summary.remainingUsd, depleted: false };
  const balance = Math.round((summary.addedUsd - summary.spentUsd) * 100) / 100;
  return { balance, depleted: summary.spentUsd >= summary.addedUsd };
}
export const count = (n) => Number(n || 0).toLocaleString('en-IN');
export const dayText = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { timeZone: IST, day: '2-digit', month: '2-digit', year: 'numeric' }).replaceAll('/', '-');
};
export const dayInput = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: IST });
export const todayInput = () => new Date().toLocaleDateString('en-CA', { timeZone: IST });

export const REASON = {
  not_configured: 'Not connected. OpenAI only shares its cost and usage records with an Admin key (OPENAI_ADMIN_KEY on the server).',
  refused: 'OpenAI refused the Admin key. Check that it is an Admin key (sk-admin-…) with usage access.',
  unreachable: 'Could not reach OpenAI just now.',
};

export function Tile({ label, value, sub, hero, danger }) {
  return (
    <div className={`${s.tile} ${hero ? s.tileHero : ''} ${danger ? s.tileDanger : ''}`}>
      <span className={s.tileLabel}>{label}</span>
      <span className={s.tileValue}>{value}</span>
      {sub && <span className={s.tileSub}>{sub}</span>}
    </div>
  );
}

export function Pager({ page, total, onPage, singular, plural }) {
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);
  return (
    <div className={s.pagination}>
      <div className={s.footerLeft}><ResultCount from={from} to={to} total={total} singular={singular} plural={plural} /></div>
      <div className={s.paginationBtns}>
        <button type="button" className={s.pageBtn} disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        {pageItems(page, totalPages).map(p => (typeof p !== 'number' ? <PageGap key={p} /> : (
          <button key={p} type="button" aria-current={p === page ? 'page' : undefined}
            className={`${s.pageBtn} ${p === page ? s.pageBtnActive : ''}`} onClick={() => onPage(p)}>{p}</button>
        )))}
        <button type="button" className={s.pageBtn} disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

