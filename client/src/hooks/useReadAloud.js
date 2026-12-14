'use client';
import { useState, useRef, useEffect, useCallback, useSyncExternalStore } from 'react';

/*
 * Read-aloud for learner screens (course page Overview / Notes / Reviews), using the
 * browser's own speech voices (Web Speech API — no server call, nothing leaves the device).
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

export const readAloudSupported = () =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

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
  const utterRef = useRef(null);   // the live utterance — kept referenced so Chrome can't drop it mid-read

  useEffect(() => {
    if (!readAloudSupported()) return undefined;
    // Voices load asynchronously in Chrome; asking once starts the load.
    window.speechSynthesis.getVoices();
    return () => {
      runRef.current += 1;
      utterRef.current = null;
      window.speechSynthesis.cancel();
    };
  }, []);

  const finish = useCallback(() => {
    utterRef.current = null;
    setSpeaking(false);
    setPaused(false);
    setCurrentKey(null);
  }, []);

  // Reads piece `i`, then the next one when it ends.
  const speakFrom = useCallback(function speakPiece(i, run) {
    if (runRef.current !== run) return;
    const pieces = piecesRef.current;
    if (i >= pieces.length) { finish(); return; }
    indexRef.current = i;
    const piece = pieces[i];
    const u = new SpeechSynthesisUtterance(piece);
    u.lang = speechLangFor(piece);
    const voice = pickVoice(u.lang);
    if (voice) u.voice = voice;
    u.rate = RATE;
    u.onend = () => speakPiece(i + 1, run);
    // 'interrupted' / 'canceled' come from our own stop / pause / new speak: not an error.
    // Any other error (e.g. no voice for this language) skips just this piece.
    u.onerror = (e) => { if (!['interrupted', 'canceled'].includes(e.error)) speakPiece(i + 1, run); };
    utterRef.current = u;
    window.speechSynthesis.speak(u);
  }, [finish]);

  const stop = useCallback(() => {
    runRef.current += 1;
    if (readAloudSupported()) window.speechSynthesis.cancel();
    piecesRef.current = [];
    finish();
  }, [finish]);

  const speak = useCallback((items, key = null) => {
    if (!readAloudSupported()) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const run = ++runRef.current;
    const pieces = (items || []).flatMap(t => splitForSpeech(t));
    if (!pieces.length) { stop(); return; }
    piecesRef.current = pieces;
    indexRef.current = 0;
    setSpeaking(true);
    setPaused(false);
    setCurrentKey(key);
    voicesReady().then(() => {
      if (runRef.current !== run) return;
      synth.cancel();
      synth.resume(); // Chrome can be left "paused" by another page/tab; reading would never start
      speakFrom(0, run);
    });
  }, [stop, speakFrom]);

  const pause = useCallback(() => {
    if (!readAloudSupported() || !piecesRef.current.length) return;
    runRef.current += 1; // the cancelled piece's events must not move on
    window.speechSynthesis.cancel();
    setPaused(true);
  }, []);

  const resume = useCallback(() => {
    if (!readAloudSupported() || !piecesRef.current.length) return;
    const run = ++runRef.current;
    setPaused(false);
    window.speechSynthesis.cancel();
    speakFrom(indexRef.current, run);
  }, [speakFrom]);

  return { supported, speaking, paused, currentKey, speak, pause, resume, stop };
}
