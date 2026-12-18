'use client';
import { useState, useRef, useEffect, useCallback, useSyncExternalStore } from 'react';
import apiServiceHandler from '../service/apiService';

/*
 * Read-aloud for learner screens (course page Overview / Notes / Reviews).
 *
 *  • The voice is a natural, human-sounding neural voice made by the server (POST /speech/tts,
 *    speech/speech_tts.js), played piece by piece; the next piece is fetched while the current
 *    one plays, so there is no gap. The browser's own voices sound robotic, so they are only the
 *    fallback — used for a piece when the server voice is unavailable (offline, not configured,
 *    too many requests), and for the rest of that reading so it doesn't stall on every piece.
 *
 *  • Text is cleaned first: HTML tags and entities, bullet marks and line breaks become
 *    plain sentences, so the voice never says "nbsp" or runs list lines together.
 *  • Text in Devanagari is read with a Hindi voice, anything else with an English
 *    (India) voice, so a mixed list is read in each piece's own language.
 *  • Long text is read in short pieces, one after another (the next starts when the
 *    previous ends): Chrome stops a single long utterance after ~15 s and can drop a long
 *    queue of utterances, which left the reader stuck on "Reading aloud…".
 *  • It waits (briefly) for the browser's voices to load, so the first click already uses
 *    the right voice instead of the browser default.
 *  • Pause stops at the current piece and Resume reads that piece again — the browser's own
 *    pause/resume is unreliable with Chrome's online voices.
 *  • Only one thing is read at a time; leaving the screen stops it.
 */

const MAX_CHUNK_CHARS = 160;
const DEVANAGARI = /[ऀ-ॿ]/;
const VOICES_WAIT_MS = 1500;
const RATE = 0.95;

const browserVoiceSupported = () =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';
export const readAloudSupported = () =>
  browserVoiceSupported() || (typeof window !== 'undefined' && typeof window.Audio !== 'undefined');

/** base64 mp3 → a playable blob URL (the page's security policy allows blob: media, not data:). */
function audioUrlFromBase64(base64, mime = 'audio/mpeg') {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

/** 'hi-IN' for text containing Devanagari, otherwise 'en-IN'. */
export const speechLangFor = (text) => (DEVANAGARI.test(String(text || '')) ? 'hi-IN' : 'en-IN');

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };
const decodeEntities = (t) => t
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
const ENDS_SENTENCE = /[.!?।॥:;]$/;

/**
 * Plain, speakable text: no HTML, no entities, no bullet marks; every line (or list item)
 * becomes its own sentence so the voice pauses between them.
 */
export function speechText(text) {
  const plain = decodeEntities(String(text || '')
    .replace(/<\s*(br|\/p|\/li|\/h[1-6]|\/div)\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' '));
  return plain
    .split(/\n+/)
    .map(line => line
      .replace(/^\s*(?:[-*•·▪◦‣–—]+|\d+[.)])\s+/, '') // bullet marks / "1." numbering
      .replace(/\s+/g, ' ')
      .trim())
    .filter(Boolean)
    .map(line => (ENDS_SENTENCE.test(line) ? line : `${line}.`))
    .join(' ');
}

/** Splits text into pieces of at most `max` characters, at sentence ends, then at spaces. */
export function splitForSpeech(text, max = MAX_CHUNK_CHARS) {
  const clean = speechText(text);
  if (!clean) return [];
  // A sentence ends at . ! ? । ॥ followed by a space — so "2.5" or "₹1,299.00" stay whole.
  const sentences = clean.split(/(?<=[.!?।॥])\s+/);
  const pieces = [];
  for (const sentence of sentences) {
    let rest = sentence.trim();
    while (rest.length > max) {
      // Prefer a comma, then a space, so a long sentence is cut at a natural pause.
      const comma = rest.lastIndexOf(', ', max);
      const space = rest.lastIndexOf(' ', max);
      const cut = comma > max / 2 ? comma + 1 : (space > max / 2 ? space : max);
      pieces.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
  }
  // Join short sentences back together so the voice doesn't pause after every one.
  return pieces.reduce((out, p) => {
    const last = out[out.length - 1];
    if (last && last.length + p.length + 1 <= max && speechLangFor(last) === speechLangFor(p)) out[out.length - 1] = `${last} ${p}`;
    else out.push(p);
    return out;
  }, []);
}

const normLang = (l) => String(l || '').replace('_', '-').toLowerCase();
// Natural / online voices (Edge "Online (Natural)", Chrome "Google …") sound far better.
const voiceRank = (v) => (/natural|online|google/i.test(v.name) ? 0 : 1);

function pickVoice(lang) {
  if (!browserVoiceSupported()) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const want = normLang(lang);
  const base = want.split('-')[0];
  const best = (list) => [...list].sort((a, b) => voiceRank(a) - voiceRank(b))[0] || null;
  return best(voices.filter(v => normLang(v.lang) === want))
    || best(voices.filter(v => normLang(v.lang).startsWith(`${base}-`) || normLang(v.lang) === base))
    || null;
}

/** Resolves once the browser has its voice list (Chrome loads it asynchronously), or after a short wait. */
function voicesReady() {
  if (!browserVoiceSupported()) return Promise.resolve();
  const synth = window.speechSynthesis;
  if ((synth.getVoices() || []).length) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => { synth.removeEventListener?.('voiceschanged', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, VOICES_WAIT_MS);
    synth.addEventListener?.('voiceschanged', done);
  });
}

const noSubscribe = () => () => {};

/**
 * @returns {{ supported: boolean, speaking: boolean, paused: boolean, currentKey: string|null,
 *   speak: (items: string[], key?: string) => void, pause: () => void, resume: () => void, stop: () => void }}
 *   `key` names what is being read (e.g. a note id), so a screen can mark it.
 */
export default function useReadAloud() {
  // false while rendering on the server, so the first client render matches it.
  const supported = useSyncExternalStore(noSubscribe, readAloudSupported, () => false);
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [currentKey, setCurrentKey] = useState(null);
  const runRef = useRef(0);        // bumped on every speak / pause / stop, so callbacks of an old run do nothing
  const piecesRef = useRef([]);    // what is being read, split into pieces
  const indexRef = useRef(0);      // the piece being read (Resume starts it again)
  const utterRef = useRef(null);   // the live browser utterance — kept referenced so Chrome can't drop it mid-read
  const audioRef = useRef(null);   // the live natural-voice audio of the piece being read
  const cacheRef = useRef(new Map()); // piece index → Promise of its audio URL (null when unavailable)
  const browserOnlyRef = useRef(false); // the natural voice failed in this reading: use the browser voice for the rest

  const dropAudio = useCallback(() => {
    const a = audioRef.current;
    audioRef.current = null;
    if (a) { a.onended = null; a.onerror = null; a.pause(); }
  }, []);

  const clearCache = useCallback(() => {
    for (const pending of cacheRef.current.values()) pending.then(url => url && URL.revokeObjectURL(url));
    cacheRef.current = new Map();
  }, []);

  useEffect(() => {
    if (!readAloudSupported()) return undefined;
    // Voices load asynchronously in Chrome; asking once starts the load.
    if (browserVoiceSupported()) window.speechSynthesis.getVoices();
    return () => {
      runRef.current += 1;
      utterRef.current = null;
      dropAudio();
      clearCache();
      if (browserVoiceSupported()) window.speechSynthesis.cancel();
    };
  }, [dropAudio, clearCache]);

  const finish = useCallback(() => {
    utterRef.current = null;
    dropAudio();
    setSpeaking(false);
    setPaused(false);
    setCurrentKey(null);
  }, [dropAudio]);

  // The natural voice for piece `i`: an audio URL, or null when the server can't make it.
  const audioFor = useCallback((i) => {
    const cache = cacheRef.current;
    if (!cache.has(i)) {
      const text = piecesRef.current[i];
      cache.set(i, text
        ? apiServiceHandler('POST', 'speech/tts', { text })
          .then(res => (res?.data?.audio ? audioUrlFromBase64(res.data.audio, res.data.mime) : null))
          .catch(() => null)
        : Promise.resolve(null));
    }
    return cache.get(i);
  }, []);

  // Reads piece `i` with the browser's own voice (the fallback), then goes on to the next one.
  const speakWithBrowser = useCallback((i, run, next) => {
    if (!browserVoiceSupported()) { next(i + 1); return; }
    const piece = piecesRef.current[i];
    const u = new SpeechSynthesisUtterance(piece);
    u.lang = speechLangFor(piece);
    const voice = pickVoice(u.lang);
    if (voice) u.voice = voice;
    u.rate = RATE;
    u.onend = () => next(i + 1);
    // 'interrupted' / 'canceled' come from our own stop / pause / new speak: not an error.
    // Any other error (e.g. no voice for this language) skips just this piece.
    u.onerror = (e) => { if (runRef.current === run && !['interrupted', 'canceled'].includes(e.error)) next(i + 1); };
    utterRef.current = u;
    window.speechSynthesis.speak(u);
  }, []);

  // Reads piece `i`, then the next one when it ends.
  const speakFrom = useCallback(function speakPiece(i, run) {
    if (runRef.current !== run) return;
    const pieces = piecesRef.current;
    if (i >= pieces.length) { finish(); return; }
    indexRef.current = i;
    const next = (n) => speakPiece(n, run);
    if (browserOnlyRef.current) { speakWithBrowser(i, run, next); return; }
    if (i + 1 < pieces.length) audioFor(i + 1); // fetch the next piece while this one plays
    audioFor(i).then((url) => {
      if (runRef.current !== run) return;
      const fallBack = () => { browserOnlyRef.current = true; speakWithBrowser(i, run, next); };
      if (!url) { fallBack(); return; }
      const a = new Audio(url);
      audioRef.current = a;
      a.onended = () => { if (runRef.current === run) next(i + 1); };
      a.onerror = () => { if (runRef.current === run) fallBack(); };
      a.play().catch(() => { if (runRef.current === run) fallBack(); });
    });
  }, [finish, audioFor, speakWithBrowser]);

  const stop = useCallback(() => {
    runRef.current += 1;
    if (browserVoiceSupported()) window.speechSynthesis.cancel();
    dropAudio();
    clearCache();
    piecesRef.current = [];
    finish();
  }, [finish, dropAudio, clearCache]);

  const speak = useCallback((items, key = null) => {
    if (!readAloudSupported()) return;
    if (browserVoiceSupported()) window.speechSynthesis.cancel();
    dropAudio();
    clearCache();
    const run = ++runRef.current;
    const pieces = (items || []).flatMap(t => splitForSpeech(t));
    if (!pieces.length) { stop(); return; }
    piecesRef.current = pieces;
    indexRef.current = 0;
    browserOnlyRef.current = false;
    setSpeaking(true);
    setPaused(false);
    setCurrentKey(key);
    voicesReady().then(() => {
      if (runRef.current !== run) return;
      if (browserVoiceSupported()) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.resume(); // Chrome can be left "paused" by another page/tab; reading would never start
      }
      speakFrom(0, run);
    });
  }, [stop, speakFrom, dropAudio, clearCache]);

  const pause = useCallback(() => {
    if (!readAloudSupported() || !piecesRef.current.length) return;
    runRef.current += 1; // the cancelled piece's events must not move on
    if (browserVoiceSupported()) window.speechSynthesis.cancel();
    dropAudio();
    setPaused(true);
  }, [dropAudio]);

  const resume = useCallback(() => {
    if (!readAloudSupported() || !piecesRef.current.length) return;
    const run = ++runRef.current;
    setPaused(false);
    if (browserVoiceSupported()) window.speechSynthesis.cancel();
    speakFrom(indexRef.current, run);
  }, [speakFrom]);

  return { supported, speaking, paused, currentKey, speak, pause, resume, stop };
}
