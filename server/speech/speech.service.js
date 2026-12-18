import OpenAI from 'openai';
import { toFile } from 'openai';

const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

// Answers are spoken in English or Hindi. Whisper's verbose_json reports the
// detected language by full name.
const SUPPORTED_ANSWER_LANGUAGES = ['english', 'hindi'];
const LANGUAGE_CODE = { english: 'en', hindi: 'hi' };
// A short Devanagari prompt steers Whisper to write Hindi in Devanagari script.
const HINDI_SCRIPT_PROMPT = 'यह उत्तर हिंदी में है।';

// Whisper's own "this wasn't speech" rule: a stretch it thinks is probably
// silence/noise AND is unsure about the words is dropped — this is where
// background chatter and noise turn into stray words.
const NO_SPEECH_PROB = 0.6;
const LOW_CONFIDENCE_LOGPROB = -1;

// Whisper's own repetition signal (QA C19/D12): a segment whose text compresses this well is a
// loop ("I like teamwork. I like teamwork. I like teamwork…") rather than speech.
const MAX_COMPRESSION_RATIO = 2.4;

const sameWords = (a, b) => normalizeForCompare(a) === normalizeForCompare(b);
function normalizeForCompare(text) {
  return String(text).toLowerCase().replace(/[\s.,!?;:'"“”‘’।॥-]+/g, ' ').trim();
}

/**
 * Removes a sentence said again right after itself (QA C19/D12: the same sentence 4–6 times in
 * a row in the answer box). Sentences end with . ! ? or the Hindi danda । ; only back-to-back
 * repeats go — the same sentence said again later in the answer stays.
 */
export function collapseRepeats(text) {
  const sentences = String(text || '').match(/[^.!?।]+[.!?।]*\s*/g) || [];
  const kept = [];
  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    if (kept.length && sameWords(kept[kept.length - 1], sentence)) continue;
    kept.push(sentence.trim());
  }
  return kept.join(' ').trim();
}

/**
 * Text of a verbose_json result, without the stretches Whisper flags as non-speech or as a
 * repetition loop, and without a segment that only repeats the one before it.
 */
function spokenText(result) {
  const segments = Array.isArray(result?.segments) ? result.segments : null;
  if (!segments) return collapseRepeats(String(result?.text || '').trim());
  const texts = [];
  for (const seg of segments) {
    if (seg.no_speech_prob > NO_SPEECH_PROB && seg.avg_logprob < LOW_CONFIDENCE_LOGPROB) continue;
    if (seg.compression_ratio > MAX_COMPRESSION_RATIO) continue;
    const t = String(seg.text || '').trim();
    if (!t || (texts.length && sameWords(texts[texts.length - 1], t))) continue;
    texts.push(t);
  }
  return collapseRepeats(texts.join(' ').trim());
}

// ── Hindi must come out in Devanagari ─────────────────────────────────────────
// Whisper often writes Hindi speech in English letters ("mera naam Ravi hai") when it
// detects the language itself — sometimes even labelling it English. Such text is put
// back into Devanagari: first by transcribing again with Hindi forced (plus a Devanagari
// prompt), and if that still comes back in Latin letters, by rewriting the words in
// Devanagari (English words a speaker used stay in English).
const DEVANAGARI = /[\u0900-\u097F]/g;
const LATIN = /[A-Za-z]/g;
// Common Hindi words as they are written in English letters (words that are also common
// English words — "the", "to", "me", "par" — are left out).
const ROMAN_HINDI_WORDS = new Set([
  'hai', 'hain', 'ho', 'hota', 'hoti', 'hote', 'tha', 'thi', 'ka', 'ki', 'ke', 'ko', 'se', 'mein',
  'aur', 'ya', 'nahi', 'nahin', 'kya', 'kyun', 'kyunki', 'kaise', 'kab', 'kahan', 'jo', 'yeh', 'ye', 'woh', 'wo',
  'mera', 'meri', 'mere', 'hum', 'humein', 'tum', 'aap', 'apna', 'apne', 'apni', 'unka', 'unki', 'uska', 'uski', 'isme',
  'karna', 'karte', 'karta', 'karti', 'kar', 'raha', 'rahi', 'rahe', 'gaya', 'gayi', 'liye', 'lekin', 'bhi', 'sab',
  'bahut', 'acha', 'achha', 'accha', 'matlab', 'jaise', 'agar', 'toh', 'hamare', 'hamara', 'sakte', 'sakta',
]);

/** Share of letters that are Devanagari (0–1); null when the text has no letters. */
function devanagariShare(text) {
  const dev = (String(text).match(DEVANAGARI) || []).length;
  const lat = (String(text).match(LATIN) || []).length;
  return dev + lat === 0 ? null : dev / (dev + lat);
}

/** Whether Latin-letter text reads like Hindi written in English letters. */
export function looksLikeRomanHindi(text) {
  const words = String(text).toLowerCase().match(/[a-z]+/g) || [];
  if (words.length < 2) return false;
  const hindi = words.filter(w => ROMAN_HINDI_WORDS.has(w)).length;
  return hindi >= 2 && hindi / words.length >= 0.2;
}

/** Hindi written in English letters → Devanagari (English words stay English). */
async function toDevanagari(client, text) {
  try {
    const res = await client.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0,
      max_tokens: Math.min(1500, 60 + String(text).length * 3),
      messages: [
        { role: 'system', content: 'You convert Hindi written in English letters (romanised Hindi / Hinglish) into Hindi in Devanagari script. Keep the same words and meaning — do not translate, summarise or add anything. Keep genuinely English words (technical terms, names of things) in English letters. Reply with the converted text only.' },
        { role: 'user', content: String(text) },
      ],
    });
    const out = String(res?.choices?.[0]?.message?.content || '').trim();
    return out && devanagariShare(out) > 0 ? out : text;
  } catch {
    return text; // keep what was heard rather than lose the answer
  }
}

function extensionFor(mimetype = '') {
  if (mimetype.includes('ogg')) return 'ogg';
  if (mimetype.includes('wav')) return 'wav';
  if (mimetype.includes('mp4') || mimetype.includes('m4a')) return 'mp4';
  return 'webm';
}

// ── GPT-4o transcription (first choice) ──────────────────────────────────────
// Whisper decides the language per phrase and, on a short Hindi phrase, often calls it
// English and writes it in English letters ("हमेशा हेलमेट पहनें" → "Hamisha Hail Meat").
// gpt-4o-transcribe, told that speech is English and/or Hindi, writes English in English
// letters and Hindi in Devanagari, including mixed speech ("यह वीडियो बहुत useful है").
// It reports no language, so the language is read from the script of the text.
// SPEECH_TRANSCRIBE_MODEL in .env can name another model of the same family.
const transcribeModel = () => process.env.SPEECH_TRANSCRIBE_MODEL || 'gpt-4o-transcribe';
const SCRIPT_PROMPT = 'The speaker talks in English or Hindi, or mixes them. Write English words in English letters and Hindi words in Devanagari script (हिंदी). Do not translate.';

/** 'hindi' when most letters are Devanagari, 'english' when they are Latin, else null. */
export function languageOfText(text) {
  const share = devanagariShare(text);
  if (share === null) return null;
  return share >= 0.5 ? 'hindi' : 'english';
}

// On noise or near-silence the model returns its prompt, or "context:", instead of speech.
const NOT_SPEECH = /^\s*context\s*:?\s*$/i;
const isNotSpeech = (text) => {
  const t = String(text).toLowerCase();
  return NOT_SPEECH.test(t) || SCRIPT_PROMPT.toLowerCase().includes(t) || t.includes('do not translate');
};
// Hindi heard as Urdu comes back in Arabic script; the Whisper path forces Hindi for it.
const ARABIC_SCRIPT = /[؀-ۿ]/;

async function transcribeWithGpt4o(client, asFile) {
  const result = await client.audio.transcriptions.create({
    file: await asFile(),
    model: transcribeModel(),
    response_format: 'json',
    prompt: SCRIPT_PROMPT,
  });
  let text = String(result?.text || '').trim();
  if (!text || isNotSpeech(text)) return { text: '', language: null };
  if (ARABIC_SCRIPT.test(text)) throw new Error('transcribed in Urdu script');
  // Rare: Hindi still written in English letters — put it into Devanagari.
  if (languageOfText(text) === 'english' && looksLikeRomanHindi(text)) text = await toDevanagari(client, text);
  return { text, language: languageOfText(text) };
}

/**
 * Transcribes one answer recording (or one phrase of it) in the language it was
 * spoken in — English in Latin script, Hindi in Devanagari.
 * @param {Buffer} buffer
 * @param {string} mimetype
 * @param {{ languageHint?: string }} [opts] 'english' | 'hindi' — the language
 *   detected for the previous phrase of the same answer; used when Whisper
 *   can't tell on a short phrase.
 * @returns {Promise<{ text: string, language: string|null }>}
 */
export const transcribeAudioBuffer = async (buffer, mimetype = 'audio/webm', opts = {}) => {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OpenAI API key is not configured. Set OPENAI_API_KEY in .env');
  }
  if (!buffer || buffer.length === 0) {
    return { text: '', language: null };
  }
  if (buffer.length > MAX_AUDIO_BYTES) {
    const err = new Error('Recording is too long to transcribe. Please answer in a shorter clip.');
    err.statusCode = 400;
    throw err;
  }

  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 30 * 1000 });
  const asFile = () => toFile(buffer, `recording.${extensionFor(mimetype)}`, { type: mimetype });

  // First choice: the GPT-4o transcription model, which writes each language in its own
  // script by itself. If it fails (model not available to this API key, outage, …) the
  // Whisper path below is used, as before.
  try {
    return await transcribeWithGpt4o(client, asFile);
  } catch (err) {
    console.error(`[speech] ${transcribeModel()} failed, using whisper-1:`, err?.message || err);
  }

  // Let Whisper detect English vs Hindi so the text comes back in that
  // language's own script instead of everything being forced into English.
  const detected = await client.audio.transcriptions.create({
    file: await asFile(),
    model: 'whisper-1',
    response_format: 'verbose_json',
  });
  const language = String(detected?.language || '').toLowerCase();
  const text = spokenText(detected);
  const transcribeHindi = async () => spokenText(await client.audio.transcriptions.create({
    file: await asFile(),
    model: 'whisper-1',
    response_format: 'verbose_json',
    language: 'hi',
    prompt: HINDI_SCRIPT_PROMPT,
  }));
  // Hindi in English letters → Devanagari (see "Hindi must come out in Devanagari").
  const inDevanagari = async (latinText) => {
    const again = await transcribeHindi();
    if (again && devanagariShare(again) >= 0.5) return again;
    return toDevanagari(client, again || latinText);
  };

  if (language === 'hindi') {
    const share = devanagariShare(text);
    if (share !== null && share < 0.5) return { text: await inDevanagari(text), language };
    return { text, language };
  }
  if (language === 'english') {
    if (looksLikeRomanHindi(text)) return { text: await inDevanagari(text), language: 'hindi' };
    return { text, language };
  }

  // Not English or Hindi — usually Hindi detected as Urdu (written in Urdu
  // script), or a short phrase Whisper couldn't place. Transcribe again in the
  // answer's language: the hint from the previous phrase, otherwise Hindi.
  const target = SUPPORTED_ANSWER_LANGUAGES.includes(opts.languageHint) ? opts.languageHint : 'hindi';
  if (target === 'hindi') {
    const again = await transcribeHindi();
    const share = devanagariShare(again);
    return { text: share !== null && share < 0.5 ? await toDevanagari(client, again) : again, language: target };
  }
  const retry = await client.audio.transcriptions.create({
    file: await asFile(),
    model: 'whisper-1',
    response_format: 'verbose_json',
    language: LANGUAGE_CODE[target],
  });
  return { text: spokenText(retry), language: target };
};
