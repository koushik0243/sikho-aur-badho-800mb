import mongoose from 'mongoose';

// A record of every call the server makes to OpenAI: what for, which model, tokens, an
// estimated cost, and whether it worked (e.g. 429 credit_balance_exhausted). Written by the
// logging fetch in openai_client.js, read on super admin → OpenAI Credits. Prompts, answers
// and audio are never stored. Raw collection writes, so the audit log's model hooks don't
// record them as changes of the request.
export const USAGE_COLLECTION = 'openai_usage_logs';

// USD per 1M tokens { in, out }. An estimate from OpenAI's public prices — edit when they change.
const TOKEN_PRICES = [
  ['gpt-4o-mini-transcribe', { in: 3, out: 6 }],
  ['gpt-4o-transcribe', { in: 6, out: 10 }],
  ['gpt-4o-mini-tts', { in: 0.6, out: 12 }],
  ['gpt-4o-mini', { in: 0.15, out: 0.6 }],
  ['gpt-4o', { in: 2.5, out: 10 }],
  ['gpt-4.1-mini', { in: 0.4, out: 1.6 }],
  ['gpt-4.1', { in: 2, out: 8 }],
];
const WHISPER_PER_MINUTE = 0.006; // whisper-1, by audio seconds when the reply reports them

/** Estimated USD of one call, or null when its model/usage can't be priced (cost then isn't counted). */
export function estimateCostUsd({ model, inputTokens, outputTokens, audioSeconds }) {
  const name = String(model || '').toLowerCase();
  if (name.startsWith('whisper') && audioSeconds > 0) return (audioSeconds / 60) * WHISPER_PER_MINUTE;
  const price = TOKEN_PRICES.find(([prefix]) => name.startsWith(prefix))?.[1];
  if (!price || !(inputTokens > 0 || outputTokens > 0)) return null;
  return ((inputTokens || 0) * price.in + (outputTokens || 0) * price.out) / 1e6;
}

const PURPOSE = [
  [/chat\/completions/, 'Text (questions, answer marking)'],
  [/audio\/transcriptions/, 'Speech to text'],
  [/audio\/speech/, 'Text to speech'],
  [/embeddings/, 'Embeddings'],
];
export const purposeOf = (url) => PURPOSE.find(([rx]) => rx.test(url))?.[1] || 'Other';

const col = (name) => mongoose.connection.db.collection(name);

/** Saves one call. Never throws: logging must not break the feature that called OpenAI. */
export async function recordUsage(entry) {
  try {
    if (mongoose.connection.readyState !== 1) return;
    await col(USAGE_COLLECTION).insertOne({ at: new Date(), ...entry });
  } catch (error) {
    console.error('[openai_usage] could not record a call:', error.message);
  }
}

const sumCost = async (filter) => {
  const [r] = await col(USAGE_COLLECTION).aggregate([
    { $match: filter },
    { $group: { _id: null, cost: { $sum: { $ifNull: ['$costUsd', 0] } }, calls: { $sum: 1 }, failed: { $sum: { $cond: ['$ok', 0, 1] } }, inTok: { $sum: { $ifNull: ['$inputTokens', 0] } }, outTok: { $sum: { $ifNull: ['$outputTokens', 0] } } } },
  ]).toArray();
  return { cost: r?.cost || 0, calls: r?.calls || 0, failed: r?.failed || 0, inputTokens: r?.inTok || 0, outputTokens: r?.outTok || 0 };
};

/** Totals for the top of the page: our own call log's spend and whether OpenAI last said "out of credits". */
export async function usageSummary() {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [all, month, lastCall, lastFailure] = await Promise.all([
    sumCost({}),
    sumCost({ at: { $gte: monthStart } }),
    col(USAGE_COLLECTION).find({}).sort({ at: -1 }).limit(1).next(),
    col(USAGE_COLLECTION).find({ ok: false }).sort({ at: -1 }).limit(1).next(),
  ]);
  const round = (n) => Math.round(n * 10000) / 10000;
  const outOfCredits = Boolean(lastCall && !lastCall.ok && lastCall.errorCode === 'credit_balance_exhausted');
  return {
    keyConfigured: Boolean(process.env.OPENAI_API_KEY),
    total: { ...all, cost: round(all.cost) },
    thisMonth: { ...month, cost: round(month.cost) },
    outOfCredits,
    lastCallAt: lastCall?.at || null,
    lastFailure: lastFailure ? { at: lastFailure.at, code: lastFailure.errorCode || null, message: lastFailure.errorMessage || null, status: lastFailure.status ?? null } : null,
  };
}
