// OpenAI's own usage and cost records, read with an ADMIN key (OPENAI_ADMIN_KEY — made by an
// organization owner at platform.openai.com → Settings → Admin keys; a normal API key is
// refused with "Missing scopes: api.usage.read"). This is OpenAI's real billing data, unlike
// our call log (openai_usage.service.js), which only sees calls made by this server.
// OpenAI offers no API for the prepaid credit balance (only a browser session can read it), so the
// balance is worked out from the credits the super admin records (openai_credits.service.js).
const BASE = 'https://api.openai.com/v1/organization';
const DAY = 86400;
const MAX_PAGES = 12;
const LIMIT_DAYS = 363; // OpenAI keeps cost data for one year only
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();

async function getPages(path, params, adminKey) {
  const rows = [];
  let page = null;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const qs = new URLSearchParams({ ...params, ...(page ? { page } : {}) });
    const res = await fetch(`${BASE}/${path}?${qs}`, { headers: { Authorization: `Bearer ${adminKey}` } });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) {
      const err = new Error(json?.error?.message || (typeof json?.error === 'string' ? json.error : '') || `OpenAI answered ${res.status}.`);
      err.status = res.status;
      throw err;
    }
    rows.push(...(json?.data || []));
    if (!json?.has_more || !json?.next_page) break;
    page = json.next_page;
  }
  return rows;
}

const dayKey = (unix) => new Date(unix * 1000).toISOString().slice(0, 10);
const round = (n, places = 4) => Math.round(n * 10 ** places) / 10 ** places;

/** Turns the three usage endpoints' buckets into one list: { day, kind, model, requests, inputTokens, outputTokens, quantity }. */
export function shapeUsage({ completions = [], speeches = [], transcriptions = [] }) {
  const out = [];
  const each = (buckets, fn) => buckets.forEach(b => (b.results || []).forEach(r => out.push({ day: dayKey(b.start_time), ...fn(r) })));
  each(completions, r => ({ kind: 'Text', model: r.model || '—', requests: r.num_model_requests || 0, inputTokens: r.input_tokens || 0, outputTokens: r.output_tokens || 0, quantity: null }));
  each(speeches, r => ({ kind: 'Text to speech', model: r.model || '—', requests: r.num_model_requests || 0, inputTokens: 0, outputTokens: 0, quantity: `${(r.characters || 0).toLocaleString('en-US')} characters` }));
  each(transcriptions, r => ({ kind: 'Speech to text', model: r.model || '—', requests: r.num_model_requests || 0, inputTokens: 0, outputTokens: 0, quantity: `${Math.round(r.seconds || 0)} s audio` }));
  return out.filter(r => r.requests > 0 || r.inputTokens > 0 || r.outputTokens > 0).sort((a, b) => b.day.localeCompare(a.day) || a.kind.localeCompare(b.kind));
}

/** Turns the costs endpoint's buckets into { totalUsd, byDay[{ day, usd }], byItem[{ item, usd }] }. */
export function shapeCosts(buckets = []) {
  const byDay = new Map();
  const byItem = new Map();
  let total = 0;
  buckets.forEach(b => (b.results || []).forEach(r => {
    const usd = Number(r.amount?.value) || 0;
    total += usd;
    const day = dayKey(b.start_time);
    byDay.set(day, (byDay.get(day) || 0) + usd);
    const item = r.line_item || 'Other';
    byItem.set(item, (byItem.get(item) || 0) + usd);
  }));
  return {
    totalUsd: round(total),
    byDay: [...byDay.entries()].map(([day, usd]) => ({ day, usd: round(usd) })).sort((a, b) => b.day.localeCompare(a.day)),
    byItem: [...byItem.entries()].map(([item, usd]) => ({ item, usd: round(usd) })).sort((a, b) => b.usd - a.usd),
  };
}

/**
 * Everything OpenAI billed from `sinceDate` to now (costs endpoint). OpenAI keeps cost data for
 * one year, so an earlier date is moved up to that limit (`clamped`). Never throws.
 * @returns {Promise<{ connected: boolean, spentUsd?: number, from?: Date, clamped?: boolean, reason?: string, message?: string }>}
 */
export async function fetchSpentSince(sinceDate) {
  const adminKey = process.env.OPENAI_ADMIN_KEY;
  if (!adminKey) return { connected: false, reason: 'not_configured' };
  const earliest = Math.floor(Date.now() / 1000) - LIMIT_DAYS * DAY;
  const wanted = Math.floor(new Date(sinceDate).getTime() / 1000);
  const start = Math.max(earliest, wanted);
  const key = `since-${start - (start % DAY)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  try {
    const costs = await getPages('costs', { start_time: String(start - (start % DAY)), bucket_width: '1d', limit: '180' }, adminKey);
    const value = { connected: true, spentUsd: shapeCosts(costs).totalUsd, from: new Date(start * 1000), clamped: wanted < earliest };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (error) {
    console.error(`[openai_admin] could not read OpenAI spend (${error.status || ''}): ${error.message}`);
    return { connected: false, reason: error.status === 401 || error.status === 403 ? 'refused' : 'unreachable', message: String(error.message).slice(0, 200) };
  }
}

/**
 * OpenAI's own record of the last `days` days: cost by day and line item, and requests / tokens by model.
 * A longer period than OpenAI keeps (one year) is cut to that and flagged `clamped`.
 * Never throws: { connected: false, reason } says what to do instead.
 */
export async function fetchOpenAIRecords(days = 30) {
  const adminKey = process.env.OPENAI_ADMIN_KEY;
  if (!adminKey) return { connected: false, reason: 'not_configured' };
  const wanted = Math.max(1, parseInt(days, 10) || 30);
  const span = Math.min(LIMIT_DAYS, wanted);
  const clamped = wanted > 366;
  const hit = cache.get(span);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ...hit.value, clamped };
  const start = Math.floor(Date.now() / 1000) - span * DAY;
  const common = { start_time: String(start), bucket_width: '1d', limit: String(Math.min(31, span)), group_by: 'model' };
  try {
    const [costs, completions, speeches, transcriptions] = await Promise.all([
      getPages('costs', { start_time: String(start), bucket_width: '1d', limit: String(Math.min(180, span)), group_by: 'line_item' }, adminKey),
      getPages('usage/completions', common, adminKey),
      getPages('usage/audio_speeches', common, adminKey),
      getPages('usage/audio_transcriptions', common, adminKey),
    ]);
    const value = { connected: true, days: span, costs: shapeCosts(costs), usage: shapeUsage({ completions, speeches, transcriptions }), fetchedAt: new Date() };
    cache.set(span, { at: Date.now(), value });
    return { ...value, clamped };
  } catch (error) {
    console.error(`[openai_admin] could not read OpenAI usage (${error.status || ''}): ${error.message}`);
    return { connected: false, reason: error.status === 401 || error.status === 403 ? 'refused' : 'unreachable', message: String(error.message).slice(0, 200) };
  }
}
