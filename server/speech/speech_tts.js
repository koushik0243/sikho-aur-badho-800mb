import OpenAI from 'openai';

// Text to natural speech for the learner "Read aloud" / "Read back" buttons. The browser's own
// voices sound robotic; a neural voice from the speech model reads English and Hindi like a
// person. The audio comes back as base64 MP3 so the page can play it from a local blob.

export const TTS_MAX_CHARS = 600;
const MODEL = () => process.env.SPEECH_TTS_MODEL || 'gpt-4o-mini-tts';
const VOICE = () => process.env.SPEECH_TTS_VOICE || 'coral';
const STYLE = 'Speak like a warm, clear, friendly teacher talking to a learner: natural human pacing and intonation, short pauses at commas and full stops, never robotic or monotone. Hindi in Devanagari is read as native Hindi; English is read in a neutral Indian-English accent.';

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

/** The text to speak, trimmed and checked. */
export function ttsInput(text) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw badRequest('There is no text to read.');
  if (clean.length > TTS_MAX_CHARS) throw badRequest(`Text to read is too long (at most ${TTS_MAX_CHARS} characters at a time).`);
  return clean;
}

/** Speaks the text: { audio: <base64 mp3>, mime: 'audio/mpeg' }. */
export async function speakText(text, { client } = {}) {
  const input = ttsInput(text);
  if (!client && !process.env.OPENAI_API_KEY) throw Object.assign(new Error('Voice reading is not configured.'), { statusCode: 503 });
  const openai = client || new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 30 * 1000 });
  const res = await openai.audio.speech.create({
    model: MODEL(), voice: VOICE(), input, instructions: STYLE, response_format: 'mp3',
  });
  const audio = Buffer.from(await res.arrayBuffer());
  return { audio: audio.toString('base64'), mime: 'audio/mpeg' };
}

// A person reads a few pieces a minute; this only stops a script from running up the bill.
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 90;
const hits = new Map();

/** True when this user may ask for another piece now. */
export function allowTts(userId, now = Date.now()) {
  const recent = (hits.get(userId) || []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) { hits.set(userId, recent); return false; }
  recent.push(now);
  hits.set(userId, recent);
  return true;
}
