import OpenAICredit from './openai_credit.model.js';
import { fetchSpentSince } from './openai_admin.js';

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** A YYYY-MM-DD day in India as the Date it starts at, or null. Not in the future. */
export function parseAddedDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(text || ''))) return null;
  const d = new Date(`${text}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime()) || d.getTime() > Date.now()) return null;
  return d;
}

/** Checks the form fields: { amountUsd, addedAt, note } or throws a 400 saying what to fix. */
export function cleanCreditInput(body = {}) {
  const fail = (message) => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  const amount = Number(body.amountUsd);
  if (!(typeof body.amountUsd === 'number' || (typeof body.amountUsd === 'string' && body.amountUsd.trim() !== '')) || !Number.isFinite(amount) || amount <= 0 || amount > 1e6) {
    fail('Enter the credit amount in dollars, more than 0.');
  }
  const addedAt = parseAddedDay(body.addedOn);
  if (!addedAt) fail('Choose the date the credit was added (today or earlier).');
  return { amountUsd: round2(amount), addedAt, note: String(body.note || '').trim().slice(0, 200) };
}

/**
 * Spend is used up against the credits oldest first. Returns each credit (oldest first) with
 * what was used from it and what is left, plus totals.
 * @param {{ _id: any, amountUsd: number }[]} creditsOldestFirst
 * @param {number} spentUsd everything OpenAI billed since the first credit was added
 */
export function allocateSpend(creditsOldestFirst, spentUsd) {
  let left = Math.max(0, Number(spentUsd) || 0);
  const rows = creditsOldestFirst.map(c => {
    const used = Math.min(c.amountUsd, left);
    left -= used;
    return { ...c, usedUsd: round2(used), balanceUsd: round2(c.amountUsd - used) };
  });
  const addedUsd = round2(rows.reduce((s, c) => s + c.amountUsd, 0));
  return { rows, addedUsd, remainingUsd: round2(rows.reduce((s, c) => s + c.balanceUsd, 0)), overspentUsd: round2(left) };
}

/** One page of credits added (newest first) with each one's used / balance, and the box totals. */
export async function listCredits({ page = 1, limit = DEFAULT_LIMIT } = {}) {
  const pageNo = Math.max(1, parseInt(page, 10) || 1);
  const perPage = Math.min(MAX_LIMIT, Math.max(1, parseInt(limit, 10) || DEFAULT_LIMIT));
  const all = await OpenAICredit.find({}).sort({ addedAt: 1, _id: 1 }).lean();
  const first = all[0]?.addedAt || null;
  const spent = first ? await fetchSpentSince(first) : { connected: true, spentUsd: 0, from: null, clamped: false };
  const { rows, addedUsd, remainingUsd, overspentUsd } = allocateSpend(all.map(c => ({ ...c })), spent.connected ? spent.spentUsd : 0);
  const newestFirst = [...rows].reverse();
  return {
    rows: newestFirst.slice((pageNo - 1) * perPage, pageNo * perPage),
    total: rows.length, page: pageNo, limit: perPage,
    summary: {
      addedUsd, remainingUsd, overspentUsd,
      spentUsd: spent.connected ? spent.spentUsd : null,
      spendKnown: spent.connected, spendReason: spent.connected ? null : spent.reason, spendMessage: spent.message || null,
      since: spent.from || first, clamped: Boolean(spent.clamped),
    },
  };
}

export async function addCredit(body, userId) {
  return OpenAICredit.create({ ...cleanCreditInput(body), createdBy: userId || null, updatedBy: userId || null });
}

export async function editCredit(id, body, userId) {
  const doc = await OpenAICredit.findById(id);
  if (!doc) throw Object.assign(new Error('That credit entry was not found.'), { statusCode: 404 });
  Object.assign(doc, cleanCreditInput(body), { updatedBy: userId || null });
  return doc.save();
}

export async function deleteCredit(id) {
  const doc = await OpenAICredit.findById(id);
  if (!doc) throw Object.assign(new Error('That credit entry was not found.'), { statusCode: 404 });
  await doc.deleteOne();
  return { _id: doc._id };
}
