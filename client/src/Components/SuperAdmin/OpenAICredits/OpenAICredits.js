'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { EmptyState } from '../AdminKit/ListParts';
import { s, usd, count, creditBalance, Tile, Pager, PAGE_SIZE, REASON } from './OpenAIParts';

// Super admin → OpenAI Credits: the balance and OpenAI's own spend and usage (needs an
// Admin key on the server). The credits added are on OpenAI Credits List. OpenAI has no API
// for the prepaid balance, so it is worked out: credits added − what OpenAI billed since the
// first credit, used up against the oldest credit first (server/openai_usage).
// The spending periods in the filter. OpenAI keeps one year of billing, so longer ones are cut to that.
const PERIODS = [
  { id: '7d', label: 'last 7 days', days: 7 },
  { id: '15d', label: 'last 15 days', days: 15 },
  { id: '1m', label: 'last 1 month', days: 30 },
  { id: '2m', label: 'last 2 months', days: 60 },
  { id: '3m', label: 'last 3 months', days: 90 },
  { id: '6m', label: 'last 6 months', days: 180 },
  { id: '12m', label: 'last 12 months', days: 365 },
  { id: '1y', label: 'last 1 year', days: 365 },
  { id: '2y', label: 'last 2 years', days: 730 },
  { id: '3y', label: 'last 3 years', days: 1095 },
  { id: '4y', label: 'last 4 years', days: 1460 },
  { id: '5y', label: 'last 5 years', days: 1825 },
];

/** OpenAI's usage by day and model, 20 per page. */
function UsageTable({ records }) {
  const [page, setPage] = useState(1);
  const rows = records.usage;
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return (
    <>
      <div className={s.card}>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead><tr><th>Day</th><th>Used for</th><th>Model</th><th className={s.num}>Requests</th><th className={s.num}>Tokens (in / out)</th><th>Quantity</th><th className={s.num}>Spend that day</th></tr></thead>
            <tbody>
              {rows.length === 0 ? (
                <tr className={s.emptyRow}><td colSpan={7}><EmptyState>OpenAI shows no usage in this period.</EmptyState></td></tr>
              ) : shown.map((r, i) => (
                <tr key={`${r.day}-${r.kind}-${r.model}-${i}`}>
                  <td className={s.nowrap}>{r.day.split('-').reverse().join('-')}</td>
                  <td>{r.kind}</td>
                  <td className={s.nowrap}>{r.model}</td>
                  <td className={s.num}>{count(r.requests)}</td>
                  <td className={s.num}>{r.inputTokens || r.outputTokens ? `${count(r.inputTokens)} / ${count(r.outputTokens)}` : '—'}</td>
                  <td>{r.quantity || '—'}</td>
                  <td className={s.num}>{usd(records.costs.byDay.find(d => d.day === r.day)?.usd ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} total={rows.length} onPage={setPage} singular="row" plural="rows" />
      </div>
      <p className={s.hint}>OpenAI&apos;s usage figures can lag by a few minutes.</p>
    </>
  );
}

export default function OpenAICredits() {
  const [status, setStatus] = useState(null);
  const [period, setPeriod] = useState('1m');
  const [loaded, setLoaded] = useState({ period: null, records: null });
  const [creditSummary, setCreditSummary] = useState(null);
  const records = loaded.period === period ? loaded.records : null;

  useEffect(() => {
    apiServiceHandler('GET', `openai-usage/summary?t=${Date.now()}`)
      .then(res => setStatus(res?.data || null))
      .catch(() => toast.warning('Could not load the OpenAI status.'));
    apiServiceHandler('GET', `openai-usage/credits?page=1&limit=1&t=${Date.now()}`)
      .then(res => setCreditSummary(res?.summary || null))
      .catch(() => setCreditSummary(null));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const { days } = PERIODS.find(p => p.id === period);
    apiServiceHandler('GET', `openai-usage/openai-records?days=${days}&t=${Date.now()}`)
      .then(res => { if (!cancelled) setLoaded({ period, records: res?.data || null }); })
      .catch(() => { if (!cancelled) setLoaded({ period, records: { connected: false, reason: 'unreachable' } }); });
    return () => { cancelled = true; };
  }, [period]);

  return (
    <SuperAdminShell activeSection="openai-credits">
      <div className={s.listHead}>
        <div>
          <h1 className={s.pageTitle}>OpenAI Credits</h1>
          <p className={s.pageSubtitle}>The OpenAI account balance and what it has spent</p>
        </div>
      </div>

      {status && !status.keyConfigured && (
        <p className={`${s.alert} ${s.alertWarn}`} role="alert"><span><strong>No OpenAI key is set.</strong> Add OPENAI_API_KEY to the server&apos;s .env file; AI features will not work until then.</span></p>
      )}
      {status?.outOfCredits && (
        <p className={`${s.alert} ${s.alertBad}`} role="alert">
          <span><strong>OpenAI says there are no credits left.</strong> AI marking and question generation are not working (answers are marked by the word-match fallback). Add credits at platform.openai.com → Billing, then record them on OpenAI Credits List.</span>
        </p>
      )}
      {records && !records.connected && (
        <p className={`${s.alert} ${s.alertWarn}`} role="alert"><span>{REASON[records.reason] || REASON.unreachable}{records.message ? ` (${records.message})` : ''}</span></p>
      )}

      <section className={s.tiles} aria-label="OpenAI account">
        <Tile hero danger={creditBalance(creditSummary).depleted} label="Credits remaining" value={creditSummary ? (creditSummary.addedUsd > 0 ? usd(creditBalance(creditSummary).balance) : '—') : '…'}
          sub={creditSummary ? (creditSummary.addedUsd > 0 ? `${usd(creditSummary.addedUsd)} added in total` : 'No credits recorded. Add them on OpenAI Credits List.') : ''} />
      </section>

      <div className={s.usageHead}>
        <h2 className={s.cardHead}>Usage by day and model (from OpenAI)</h2>
        <select className={s.periodSelect} aria-label="Spending period" value={period} onChange={e => setPeriod(e.target.value)}>
          {PERIODS.map(p => <option key={p.id} value={p.id}>Spent, {p.label}</option>)}
        </select>
      </div>
      {!records && <p className={s.hint}>Loading usage from OpenAI…</p>}
      {records?.clamped && <p className={s.hint}>OpenAI keeps one year of billing, so this shows the last 12 months.</p>}
      {records?.connected && <UsageTable key={period} records={records} />}
    </SuperAdminShell>
  );
}
