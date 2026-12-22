'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import apiServiceHandler from '../../../service/apiService';
import SuperAdminShell from '../SuperAdminShell';
import { EmptyState, SkeletonRows } from '../AdminKit/ListParts';
import { s, usd, creditBalance, dayText, dayInput, todayInput, Pager, PAGE_SIZE, REASON } from './OpenAIParts';

// Super admin → OpenAI Credits List: every credit added to the OpenAI account, with add / edit,
// each credit's used and balance, and the credits remaining (server/openai_usage).
// Same row-action icons as the course builder list.
const EDIT_ICON = (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
  </svg>
);
const TRASH_ICON = (
  <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
  </svg>
);
const EMPTY_FORM =() => ({ id: null, amountUsd: '', addedOn: todayInput(), note: '' });

/** Add / edit form for one credit entry. */
function CreditForm({ form, setForm, onSaved }) {
  const [saving, setSaving] = useState(false);
  const editing = Boolean(form.id);

  async function save(e) {
    e.preventDefault();
    const amount = Number(form.amountUsd);
    if (form.amountUsd.trim() === '' || !Number.isFinite(amount) || amount <= 0) { toast.warning('Enter the credit amount in dollars, more than 0.'); return; }
    if (!form.addedOn || form.addedOn > todayInput()) { toast.warning('Choose the date the credit was added (today or earlier).'); return; }
    setSaving(true);
    try {
      const body = { amountUsd: amount, addedOn: form.addedOn, note: form.note };
      if (editing) await apiServiceHandler('PUT', `openai-usage/credits/${form.id}`, body);
      else await apiServiceHandler('POST', 'openai-usage/credits', body);
      toast.success(editing ? 'Credit updated.' : 'Credit added.');
      setForm(EMPTY_FORM());
      onSaved();
    } catch (error) {
      toast.error(error?.message || 'Could not save the credit.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={s.balanceForm} onSubmit={save} aria-label={editing ? 'Edit credit' : 'Add credit'}>
      <label className={s.balanceField}>
        <span>Credit added (USD)</span>
        <input className={s.balanceInput} inputMode="decimal" placeholder="e.g. 25.00" value={form.amountUsd} onChange={e => setForm({ ...form, amountUsd: e.target.value })} />
      </label>
      <label className={s.balanceField}>
        <span>Date added</span>
        <input type="date" className={s.balanceInput} max={todayInput()} value={form.addedOn} onChange={e => setForm({ ...form, addedOn: e.target.value })} />
      </label>
      <label className={s.balanceField}>
        <span>Note (optional)</span>
        <input className={s.balanceInput} style={{ width: 240 }} maxLength={200} placeholder="e.g. invoice number" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} />
      </label>
      <button type="submit" className={s.saveBtn} disabled={saving}>{saving ? 'Saving…' : editing ? 'Update credit' : 'Add credit'}</button>
      {editing && <button type="button" className={s.clearBtn} onClick={() => setForm(EMPTY_FORM())}>Cancel</button>}
    </form>
  );
}

/** The credits added to OpenAI: a remaining box, add / edit, and the list (20 per page) with each credit's used and balance. */
function CreditsSection() {
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loaded, setLoaded] = useState({ key: null, rows: [], total: 0, summary: null });
  const [reload, setReload] = useState(0);
  const key = `${page}-${reload}`;
  const loading = loaded.key !== key;

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', `openai-usage/credits?page=${page}&limit=${PAGE_SIZE}&t=${Date.now()}`)
      .then(res => {
        if (cancelled) return;
        const total = Number(res?.total) || 0;
        const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
        if ((res?.data || []).length === 0 && page > lastPage) { setPage(lastPage); return; }
        setLoaded({ key, rows: res?.data || [], total, summary: res?.summary || null });
      })
      .catch(() => {
        if (cancelled) return;
        setLoaded({ key, rows: [], total: 0, summary: null });
        toast.warning('Could not load the credits list. Please try again.');
      });
    return () => { cancelled = true; };
  }, [key, page]);

  async function removeCredit(r) {
    if (!window.confirm(`Delete the ${usd(r.amountUsd)} credit added on ${dayText(r.addedAt)}? The balance will be recalculated.`)) return;
    try {
      await apiServiceHandler('DELETE', `openai-usage/credits/${r._id}`);
      toast.success('Credit deleted.');
      if (form.id === r._id) setForm(EMPTY_FORM());
      setReload(n => n + 1);
    } catch (error) {
      toast.error(error?.message || 'Could not delete the credit.');
    }
  }

  const { rows, total, summary } = loaded;
  return (
    <>
      <h2 className={s.cardHead}>Credits added to OpenAI</h2>
      <div className={`${s.card} ${s.balanceCard}`}>
        <div className={`${s.remainBox} ${creditBalance(summary).depleted ? s.remainDanger : ''}`} aria-label="Credits remaining">
          <span className={s.tileLabel}>Credits remaining</span>
          <span className={s.remainValue}>{summary ? usd(creditBalance(summary).balance) : '…'}</span>
          <span className={s.tileSub}>
            {summary ? (summary.spendKnown
              ? `${usd(summary.addedUsd)} added − ${usd(summary.spentUsd)} billed by OpenAI since ${dayText(summary.since)}${summary.clamped ? ' (OpenAI only keeps one year of billing)' : ''}${summary.overspentUsd > 0 ? ` · billed ${usd(summary.overspentUsd)} more than the credits added` : ''}`
              : `${REASON[summary.spendReason] || REASON.unreachable} The balance below shows the credits added without any spend taken off.`) : ''}
          </span>
        </div>
        <CreditForm form={form} setForm={setForm} onSaved={() => { setPage(1); setReload(n => n + 1); }} />
      </div>

      <div className={s.card}>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead><tr><th>Date added</th><th>Note</th><th className={s.num}>Credit added</th><th className={s.num}>Used</th><th className={s.num}>Balance</th><th /></tr></thead>
            <tbody>
              {loading ? <SkeletonRows columns={6} /> : rows.length === 0 ? (
                <tr className={s.emptyRow}><td colSpan={6}><EmptyState>No credits recorded yet. Add each top-up above so the balance can be worked out.</EmptyState></td></tr>
              ) : rows.map(r => (
                <tr key={r._id}>
                  <td className={s.nowrap}>{dayText(r.addedAt)}</td>
                  <td>{r.note || '—'}</td>
                  <td className={s.num}>{usd(r.amountUsd)}</td>
                  <td className={s.num}>{usd(r.usedUsd)}</td>
                  <td className={s.num}><strong>{usd(r.balanceUsd)}</strong></td>
                  <td className={s.num}>
                    <div className={s.actions}>
                      <button type="button" data-action="edit" className={s.btnEdit} title="Edit" aria-label={`Edit the credit added on ${dayText(r.addedAt)}`}
                        onClick={() => { setForm({ id: r._id, amountUsd: String(r.amountUsd), addedOn: dayInput(r.addedAt), note: r.note || '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                        {EDIT_ICON}
                      </button>
                      <button type="button" data-action="delete" className={s.btnDelete} title="Delete" aria-label={`Delete the credit added on ${dayText(r.addedAt)}`}
                        onClick={() => removeCredit(r)}>
                        {TRASH_ICON}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} total={total} onPage={setPage} singular="credit" plural="credits" />
      </div>
      <p className={s.hint}>What OpenAI bills is taken off the oldest credit first, so each row shows how much of it has been used and what is left.</p>
    </>
  );
}


export default function OpenAICreditsList() {
  return (
    <SuperAdminShell activeSection="openai-credits-list">
      <div className={s.listHead}>
        <div>
          <h1 className={s.pageTitle}>OpenAI Credits List</h1>
          <p className={s.pageSubtitle}>Every credit added to the OpenAI account, and how much of each is left</p>
        </div>
      </div>
      <CreditsSection />
    </SuperAdminShell>
  );
}
