import OpenAI from 'openai';
import { recordUsage, estimateCostUsd, purposeOf } from './openai_usage.service.js';

// Every OpenAI client in the server is made here, so each call (and each refusal, such as
// "no credits remaining") lands in the OpenAI Credits log. Only metadata is kept.

const requestFacts = (init) => {
  const body = init?.body;
  try {
    if (typeof body === 'string') {
      const j = JSON.parse(body);
      return { model: j.model || null, inputChars: typeof j.input === 'string' ? j.input.length : null };
    }
    if (body && typeof body.get === 'function') return { model: String(body.get('model') || '') || null, inputChars: null }; // multipart upload
  } catch { /* not JSON: leave unknown */ }
  return { model: null, inputChars: null };
};

async function loggedFetch(url, init) {
  const startedAt = Date.now();
  const target = String(url?.url || url);
  const facts = requestFacts(init);
  const base = { endpoint: new URL(target, 'http://x').pathname, purpose: purposeOf(target), model: facts.model };
  let res;
  try {
    res = await fetch(url, init);
  } catch (error) {
    await recordUsage({ ...base, ok: false, status: null, errorCode: 'network_error', errorMessage: String(error?.message || error).slice(0, 200), durationMs: Date.now() - startedAt });
    throw error;
  }
  // Read a copy, so the caller still gets the untouched response.
  const copy = res.clone();
  const entry = { ...base, ok: res.ok, status: res.status, durationMs: Date.now() - startedAt };
  try {
    const type = copy.headers.get('content-type') || '';
    // Errors can arrive as text/plain: read any non-audio body as text and try JSON.
    if (!/^(audio|video|application\/octet)/.test(type)) {
      const json = JSON.parse(await copy.text());
      if (!res.ok) {
        entry.errorCode = json?.error?.code || json?.error?.type || `http_${res.status}`;
        entry.errorMessage = String(json?.error?.message || '').slice(0, 200);
      } else {
        const u = json?.usage || {};
        entry.model = json?.model || entry.model;
        entry.inputTokens = u.prompt_tokens ?? u.input_tokens ?? null;
        entry.outputTokens = u.completion_tokens ?? u.output_tokens ?? null;
        entry.audioSeconds = u.seconds ?? null;
      }
    }
  } catch { /* an unreadable body only means no token counts */ }
  if (res.ok && entry.endpoint.includes('audio/speech') && facts.inputChars) entry.inputChars = facts.inputChars;
  const cost = res.ok ? estimateCostUsd(entry) : 0;
  entry.costUsd = cost;
  await recordUsage(entry);
  return res;
}

/** An OpenAI client whose calls are logged. Same options as `new OpenAI(...)`. */
export const makeOpenAI = (options = {}) => new OpenAI({ apiKey: process.env.OPENAI_API_KEY, ...options, fetch: loggedFetch });
