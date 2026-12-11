'use client';
import { useState, useRef, useEffect, useCallback, useSyncExternalStore } from 'react';

/*
 * Read-aloud for learner screens (course page Notes / Reviews), using the browser's own
 * speech voices (Web Speech API — no server call, nothing leaves the device).
 *
 *  • Text in Devanagari is read with a Hindi voice, anything else with an English
 *    (India) voice, so a mixed list of notes is read in each note's own language.
 *  • Long text is read in short pieces: Chrome stops a single long utterance after
 *    ~15 s with some voices, and short pieces also make Stop respond at once.
 *  • Only one thing is read at a time; leaving the screen stops it.
 */

const MAX_CHUNK_CHARS = 180;
const DEVANAGARI = /[ऀ-ॿ]/;

export const readAloudSupported = () =>
  typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined';

/** 'hi-IN' for text containing Devanagari, otherwise 'en-IN'. */
export const speechLangFor = (text) => (DEVANAGARI.test(String(text || '')) ? 'hi-IN' : 'en-IN');

/** Splits text into pieces of at most MAX_CHUNK_CHARS, at sentence ends, then at spaces. */
export function splitForSpeech(text, max = MAX_CHUNK_CHARS) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?।]+[.!?।]*\s*/g) || [clean];
  const pieces = [];
  for (const sentence of sentences) {
    let rest = sentence.trim();
    while (rest.length > max) {
      const cut = rest.lastIndexOf(' ', max);
      const at = cut > max / 2 ? cut : max;
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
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

function pickVoice(lang) {
  const voices = window.speechSynthesis.getVoices() || [];
  const base = lang.split('-')[0];
  return voices.find(v => v.lang === lang)
    || voices.find(v => v.lang?.replace('_', '-').toLowerCase() === lang.toLowerCase())
    || voices.find(v => v.lang?.toLowerCase().startsWith(base))
    || null;
}

/**
 * @returns {{ supported: boolean, speaking: boolean, paused: boolean, currentKey: string|null,
 *   speak: (items: string[], key?: string) => void, pause: () => void, resume: () => void, stop: () => void }}
 *   `key` names what is being read (e.g. a note id), so a screen can mark it.
 */
const noSubscribe = () => () => {};

export default function useReadAloud() {
  // false while rendering on the server, so the first client render matches it.
  const supported = useSyncExternalStore(noSubscribe, readAloudSupported, () => false);
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [currentKey, setCurrentKey] = useState(null);
  const runRef = useRef(0); // bumped on every speak / stop, so callbacks of an old run do nothing

  useEffect(() => {
    if (!readAloudSupported()) return undefined;
    // Voices load asynchronously in Chrome; asking once starts the load.
    window.speechSynthesis.getVoices();
    return () => {
      runRef.current += 1;
      window.speechSynthesis.cancel();
    };
  }, []);

  const stop = useCallback(() => {
    runRef.current += 1;
    if (readAloudSupported()) window.speechSynthesis.cancel();
    setSpeaking(false);
    setPaused(false);
    setCurrentKey(null);
  }, []);

  const speak = useCallback((items, key = null) => {
    if (!readAloudSupported()) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const run = ++runRef.current;
    const pieces = (items || []).flatMap(t => splitForSpeech(t));
    if (!pieces.length) { stop(); return; }
    setSpeaking(true);
    setPaused(false);
    setCurrentKey(key);
    pieces.forEach((piece, i) => {
      const u = new SpeechSynthesisUtterance(piece);
      u.lang = speechLangFor(piece);
      const voice = pickVoice(u.lang);
      if (voice) u.voice = voice;
      u.rate = 0.95;
      const finish = () => {
        if (runRef.current !== run) return;
        setSpeaking(false);
        setPaused(false);
        setCurrentKey(null);
      };
      if (i === pieces.length - 1) u.onend = finish;
      // 'interrupted' / 'canceled' come from our own stop or a new speak: not an error.
      u.onerror = (e) => { if (!['interrupted', 'canceled'].includes(e.error)) finish(); };
      synth.speak(u);
    });
  }, [stop]);

  const pause = useCallback(() => {
    if (!readAloudSupported() || !window.speechSynthesis.speaking) return;
    window.speechSynthesis.pause();
    setPaused(true);
  }, []);

  const resume = useCallback(() => {
    if (!readAloudSupported()) return;
    window.speechSynthesis.resume();
    setPaused(false);
  }, []);

  return { supported, speaking, paused, currentKey, speak, pause, resume, stop };
}
