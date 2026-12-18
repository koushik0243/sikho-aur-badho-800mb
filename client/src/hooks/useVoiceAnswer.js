'use client';
import { useState, useRef, useEffect, useCallback } from 'react';
import apiServiceHandler from '../service/apiService';
import { openMic, createLevelTracker, createPhraseFilter } from './voiceGate';

/*
 * Voice-to-text for one answer box (learner quiz + aptitude test).
 *
 * The answer text comes from the server (OpenAI Whisper), not the browser's
 * speech service — that one stops after pauses, caps session length and drops
 * on network hiccups, so an answer built from it sometimes stopped mid-way.
 *
 *  • One continuous microphone recording per answer, for up to 15 minutes —
 *    pauses never end it; only the learner's stop tap (or the limit) does.
 *  • Each time the learner pauses briefly, the phrase just spoken is sent for
 *    transcription and APPENDED to the answer (in the language spoken: Hindi in
 *    Devanagari, English in English). Very long stretches without a pause are
 *    sent every 25 s. Silent stretches are never sent.
 *  • Surrounding sounds (people nearby, TV, traffic) are muted before
 *    recording — see voiceGate.js — so only the learner's voice is sent.
 *  • The browser's speech service, where available, only drives a grey live
 *    preview (`liveText`) — in Hindi (Devanagari) unless the learner is answering
 *    in English. A phrase's preview stays on screen after the pause until the
 *    server's text replaces it, so nothing disappears while the learner speaks.
 *    If the preview drops out nothing is lost: the answer comes from the recording.
 */

export const MAX_RECORDING_MS = 15 * 60 * 1000;   // 15 minutes per answer
const PAUSE_MS = 800;                // this much silence after speech ends a phrase
const MAX_SEGMENT_MS = 25 * 1000;    // a phrase is sent at the latest after this long
const NO_VAD_SEGMENT_MS = 15 * 1000; // segment length when silence can't be measured
const MIN_SPEECH_MS = 300;           // shorter "speech" is noise — not sent
const VAD_TICK_MS = 20;
const MAX_TICK_GAP_MS = 250;         // background tabs tick slowly — don't count a long gap as speech/silence
// Whisper sometimes "hears" these in near-silence; drop them from short phrases.
const HALLUCINATIONS = ['thank you.', 'thank you', 'thanks for watching!', 'thanks for watching.', 'you', '.', 'bye.', 'धन्यवाद।', 'धन्यवाद'];
const PREVIEW_RESTART_MS = 250;
const PREVIEW_WATCHDOG_MS = 1000;
const MIC_RETRY_MS = 2000;           // how often to retry a lost microphone

const RECORDER_MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];

function pickRecorderMimeType() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  return RECORDER_MIME_CANDIDATES.find(t => MediaRecorder.isTypeSupported(t)) || '';
}

// Joins speech fragments with single spaces, ignoring empty ones.
function joinSpeech(...parts) {
  return parts.map(p => String(p || '').trim()).filter(Boolean).join(' ');
}

const wordsOf = text => String(text || '').toLowerCase().replace(/[\s.,!?;:'"“”‘’।॥-]+/g, ' ').trim();

/**
 * Whether a newly transcribed phrase only repeats the end of the answer (QA C19/D12: the same
 * sentence 4–6 times in the answer box) — such a phrase is not appended again.
 */
function repeatsEnd(answer, phrase) {
  const p = wordsOf(phrase);
  if (!p) return false;
  const a = wordsOf(answer);
  return a === p || a.endsWith(` ${p}`);
}

/** The language a remembered-language screen starts in: the learner's last one, else the browser's. */
function savedLanguage(key) {
  if (!key || typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(key);
    if (saved === 'english' || saved === 'hindi') return saved;
  } catch { /* storage blocked */ }
  return /^hi\b/i.test(navigator.language || '') ? 'hindi' : 'english';
}

/**
 * @param {{ rememberLanguageKey?: string }} [opts]
 *   rememberLanguageKey — localStorage key: the live preview starts in the language the
 *   learner last spoke on such screens (notes, reviews), so English is previewed in English
 *   letters and Hindi in Devanagari from the first word. Without it (quizzes) the preview
 *   starts in Hindi, as before. The text itself always comes from the server, in the
 *   language actually spoken.
 */
export default function useVoiceAnswer({ rememberLanguageKey } = {}) {
  const [transcript, setTranscript] = useState('');
  const [liveText, setLiveText] = useState('');      // grey preview of the phrase being spoken
  const [isRecording, setIsRecording] = useState(false);
  const [recordTime, setRecordTime] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micError, setMicError] = useState('');
  // Language of the last phrase the server wrote down: 'english' | 'hindi' | ''.
  const [language, setLanguage] = useState('');

  // Bumped by reset()/clear() so late results for a previous answer are ignored.
  const sessionIdRef = useRef(0);
  const activeRef = useRef(null); // { stop(), abort() } of the recording in progress
  const transcriptRef = useRef('');
  useEffect(() => { transcriptRef.current = transcript; }, [transcript]);

  const hasNativeSpeech = typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  const hasMediaRecorder = typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined'
    && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  // Recording stopwatch
  useEffect(() => {
    if (!isRecording) return;
    const t = setInterval(() => setRecordTime(n => n + 1), 1000);
    return () => clearInterval(t);
  }, [isRecording]);

  // Never leave the microphone open when the page goes away.
  useEffect(() => () => { activeRef.current?.abort(); }, []);

  /* ── Live preview (browser speech service; best effort) ─────────────── */
  // Restarts with a fresh recognizer after every pause and revives itself if it
  // dies. Shows everything heard that the server hasn't transcribed yet:
  //   • phrases already sent (cut) but not yet back from the server stay visible,
  //     so the text never vanishes while the learner pauses — it is replaced in
  //     place by the server's text (confirm);
  //   • the phrase being spoken now, but only while the mic hears the learner
  //     (canShow) — words the browser "hears" in background noise never flash up.
  // getLang(): recognition language — Hindi by default, so Hindi is previewed in
  // Devanagari, not English letters; English once the learner is heard speaking it.
  function startLivePreview(isCurrent, canShow = () => true, getLang = () => 'hi-IN') {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return { cut() { return 0; }, confirm() {}, take() { return ''; }, relang() {}, stop() {}, fullText: () => '' };
    let committed = '';
    let sessionText = '';
    let confirmed = 0;       // text up to here is already in the answer (from the server)
    let lastCut = 0;         // text up to here was sent for transcription
    let current = null;
    let running = false;
    let starting = false;
    let restartTimer = null;
    let stopped = false;
    let dead = false;        // mic blocked etc. — preview gives up quietly
    const fullText = () => joinSpeech(committed, sessionText);
    const publish = () => {
      if (!isCurrent()) return;
      const text = fullText();
      const sentAt = Math.max(confirmed, lastCut);
      const waiting = text.slice(confirmed, sentAt);
      const speaking = canShow() ? text.slice(sentAt) : '';
      setLiveText(joinSpeech(waiting, speaking));
    };
    const alive = () => !stopped && !dead && isCurrent();
    const scheduleRestart = () => {
      if (restartTimer || !alive()) return;
      restartTimer = setTimeout(() => { restartTimer = null; spawn(); }, PREVIEW_RESTART_MS);
    };
    function spawn() {
      if (!alive()) return;
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = getLang();
      rec.onstart = () => { if (current === rec) { starting = false; running = true; } };
      rec.onresult = e => {
        if (current !== rec) return;
        sessionText = joinSpeech(...Array.from(e.results, r => r[0]?.transcript || ''));
        publish();
      };
      rec.onerror = e => {
        if (current === rec && (e.error === 'not-allowed' || e.error === 'service-not-allowed')) dead = true;
      };
      rec.onend = () => {
        if (current !== rec) return;
        running = false;
        starting = false;
        committed = joinSpeech(committed, sessionText);
        sessionText = '';
        scheduleRestart();
      };
      current = rec;
      starting = true;
      try { rec.start(); } catch { starting = false; scheduleRestart(); }
    }
    const watchdog = setInterval(() => {
      if (!alive()) return;
      if (!running && !starting && !restartTimer) scheduleRestart();
    }, PREVIEW_WATCHDOG_MS);
    spawn();
    return {
      // The phrase so far was sent for transcription; it stays shown until confirmed.
      // Returns where it ends, to confirm it later.
      cut() { lastCut = fullText().length; publish(); return lastCut; },
      // The server's text for everything up to pos is now in the answer.
      confirm(pos) { confirmed = Math.max(confirmed, Math.min(pos, fullText().length)); publish(); },
      // The previewed text up to pos (a phrase the server couldn't transcribe), confirmed.
      take(pos) {
        const end = Math.min(pos, fullText().length);
        const text = end > confirmed ? fullText().slice(confirmed, end).trim() : '';
        this.confirm(end);
        return text;
      },
      // Recognition language changed — restart the recognizer with it.
      relang() { if (current && running) { try { current.stop(); } catch { /* restarts anyway */ } } },
      stop() {
        stopped = true;
        clearTimeout(restartTimer);
        clearInterval(watchdog);
        try { current?.abort(); } catch { /* already stopped */ }
      },
      fullText,
    };
  }

  /* ── Phrase-by-phrase recording + server transcription ──────────────── */
  async function startSegmentedRecording() {
    const mySession = sessionIdRef.current;
    const isCurrent = () => sessionIdRef.current === mySession;
    const base = String(transcriptRef.current || '').trim();
    let answer = base;
    let heardAnything = false;
    let stopped = false;
    let aborted = false;

    const tracker = createLevelTracker(); // learner's voice level — kept across mic reconnects
    let mic;
    try {
      mic = await openMic(tracker);
    } catch {
      setMicError('Microphone access was blocked or unavailable. Allow microphone permission and try again.');
      return;
    }
    if (!isCurrent()) { mic.close(); return; }

    const mimeType = pickRecorderMimeType();
    let seg = null; // current phrase recording
    // Language of the answer so far, from the server: the preview listens in Hindi
    // (Devanagari) unless the learner is heard answering in English.
    let languageHint = savedLanguage(rememberLanguageKey);
    setLanguage(languageHint);
    const preview = startLivePreview(
      isCurrent,
      () => !!seg && seg.hadSpeech,
      () => (languageHint === 'english' ? 'en-IN' : 'hi-IN'),
    );

    // Transcriptions run one at a time so phrases are appended in order.
    let queue = Promise.resolve();
    let pending = 0;
    let failures = 0;
    const settleIfDone = () => {
      if (pending > 0 || !isCurrent()) return;
      setIsTranscribing(false);
      if (stopped) {
        setLiveText('');
        if (!heardAnything && answer === base) setMicError('No speech detected. Speak a little louder, closer to the microphone.');
      }
    };
    // cutAt: where this phrase ends in the live preview — its grey text stays shown
    // until the server's text replaces it.
    function enqueue(blob, speechMs, cutAt = 0) {
      pending++;
      setIsTranscribing(true);
      queue = queue.then(async () => {
        try {
          if (!isCurrent()) return;
          const fd = new FormData();
          fd.append('audio', blob, 'answer.webm');
          if (languageHint) fd.append('languageHint', languageHint);
          const res = await apiServiceHandler('POST', 'speech/transcribe', fd);
          if (!isCurrent()) return;
          const text = String(res?.data?.text ?? '').trim();
          const language = res?.data?.language;
          if (language === 'english' || language === 'hindi') {
            setLanguage(language);
            if (rememberLanguageKey) {
              try { window.localStorage.setItem(rememberLanguageKey, language); } catch { /* storage blocked */ }
            }
          }
          if (language && language !== languageHint) {
            languageHint = language;
            preview.relang(); // listen in the language the learner is speaking
          }
          const isHallucination = speechMs < 1500 && HALLUCINATIONS.includes(text.toLowerCase());
          if (text && !isHallucination) {
            heardAnything = true;
            if (!repeatsEnd(answer, text)) {
              answer = joinSpeech(answer, text);
              setTranscript(answer);
            }
          }
          preview.confirm(cutAt);
        } catch {
          failures++;
          // Keep what the browser heard for this phrase rather than lose it.
          const heard = isCurrent() ? preview.take(cutAt) : '';
          if (heard) {
            heardAnything = true;
            if (!repeatsEnd(answer, heard)) {
              answer = joinSpeech(answer, heard);
              setTranscript(answer);
            }
          }
          if (isCurrent()) setMicError(failures > 1
            ? 'Parts of your answer could not be transcribed. Check your connection — you can keep speaking.'
            : 'A part of your answer could not be transcribed. Please check it and repeat it if anything is missing.');
        } finally {
          pending--;
          settleIfDone();
        }
      });
    }

    // Only the learner's phrases are transcribed; background ones are dropped.
    const phrases = createPhraseFilter(tracker, p => enqueue(p.blob, p.speechMs, p.cutAt));

    function startSegment() {
      const rec = new MediaRecorder(mic.stream, mimeType ? { mimeType } : undefined);
      const chunks = [];
      rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };
      seg = { rec, chunks, gated: !!mic.measure, startedAt: Date.now(), speechMs: 0, silenceMs: 0, hadSpeech: false, peak: 0 };
      rec.start();
    }
    // Ends the current phrase: sends it if it held speech, then (unless the
    // recording is over) starts the next phrase straight away.
    function cut({ last = false, keepMic = false } = {}) {
      const done = seg;
      seg = null;
      if (done && done.rec.state !== 'inactive') {
        const send = !aborted && (done.gated ? done.speechMs >= MIN_SPEECH_MS : true);
        const cutAt = preview.cut(); // this phrase's preview stays until its text arrives
        done.rec.onstop = () => {
          if (send && done.chunks.length) {
            const phrase = {
              blob: new Blob(done.chunks, { type: done.rec.mimeType || 'audio/webm' }),
              speechMs: done.speechMs || MAX_SEGMENT_MS,
              peak: done.peak,
              cutAt,
            };
            if (done.gated) phrases.add(phrase, Date.now());
            else enqueue(phrase.blob, phrase.speechMs, cutAt);
          }
          if (last) {
            if (!aborted) phrases.settle(Date.now(), { final: true });
            mic.close();
            settleIfDone();
          }
        };
        done.rec.stop();
      } else if (last) {
        mic.close();
        settleIfDone();
      }
      if (!last && !keepMic) startSegment();
    }

    // However long the learner stays silent, the mic must still be listening
    // when they speak again: wake the audio engine if the browser suspended it
    // (background tab, locked screen) and reconnect the mic if it was lost.
    let reconnecting = false;
    let lastReconnectAt = 0;
    async function reconnectMic() {
      reconnecting = true;
      lastReconnectAt = Date.now();
      if (seg) cut({ keepMic: true });   // send what was said before the drop
      const old = mic;
      try {
        const fresh = await openMic(tracker);
        if (stopped || !isCurrent()) { fresh.close(); return; }
        mic = fresh;
        old.close();
        startSegment();
      } catch {
        // mic not available right now — the next tick tries again
      } finally {
        reconnecting = false;
      }
    }
    function keepMicAwake() {
      if (mic.ctx && mic.ctx.state === 'suspended') mic.ctx.resume().catch(() => {});
      if (reconnecting) return false;
      if (!mic.isLive()) {
        if (Date.now() - lastReconnectAt >= MIC_RETRY_MS) reconnectMic();
        return false;
      }
      return true;
    }

    // Speech / silence detection (learner's voice only) decides where each phrase ends.
    let lastTickAt = Date.now();
    const vad = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(now - lastTickAt, MAX_TICK_GAP_MS);
      lastTickAt = now;
      if (stopped || !keepMicAwake() || !seg) return;
      phrases.settle(now, { speaking: seg.hadSpeech });
      const age = now - seg.startedAt;
      if (mic.measure) {
        const reading = mic.measure();
        if (reading.speech) {
          seg.speechMs += dt;
          seg.silenceMs = 0;
          seg.hadSpeech = true;
          seg.peak = Math.max(seg.peak, reading.level);
        } else {
          seg.silenceMs += dt;
        }
        const pauseAfterSpeech = seg.hadSpeech && seg.silenceMs >= PAUSE_MS && seg.speechMs >= MIN_SPEECH_MS;
        if (pauseAfterSpeech || age >= MAX_SEGMENT_MS) cut();
      } else if (age >= NO_VAD_SEGMENT_MS) {
        cut();
      }
    }, VAD_TICK_MS);

    const limitTimer = setTimeout(() => {
      if (stopped || !isCurrent()) return;
      finish();
      setMicError('Recording reached the 15-minute limit and stopped. Tap the mic to continue.');
    }, MAX_RECORDING_MS);

    function finish() {
      if (stopped) return;
      stopped = true;
      clearInterval(vad);
      clearTimeout(limitTimer);
      preview.stop();
      if (activeRef.current === controller) activeRef.current = null;
      if (isCurrent()) setIsRecording(false);
      cut({ last: true });
    }
    const controller = {
      stop: finish,                                   // send the last phrase, then stop
      abort() { aborted = true; finish(); },          // stop without sending anything more
    };
    activeRef.current = controller;
    startSegment();
    setIsRecording(true);
  }

  /* ── Browsers without MediaRecorder: live recognition only ──────────── */
  function startPreviewOnlyRecording() {
    const mySession = sessionIdRef.current;
    const isCurrent = () => sessionIdRef.current === mySession;
    const base = String(transcriptRef.current || '').trim();
    const startLang = savedLanguage(rememberLanguageKey);
    const preview = startLivePreview(isCurrent, () => true, () => (startLang === 'english' ? 'en-IN' : 'hi-IN'));
    const limitTimer = setTimeout(() => controller.stop(), MAX_RECORDING_MS);
    const controller = {
      stop() {
        clearTimeout(limitTimer);
        const heard = preview.fullText();
        preview.stop();
        if (activeRef.current === controller) activeRef.current = null;
        if (!isCurrent()) return;
        setIsRecording(false);
        setLiveText('');
        if (heard) setTranscript(joinSpeech(base, heard));
        else setMicError('No speech detected. Speak a little louder, closer to the microphone.');
      },
      abort() { clearTimeout(limitTimer); preview.stop(); if (activeRef.current === controller) activeRef.current = null; },
    };
    activeRef.current = controller;
    setIsRecording(true);
  }

  function startRecording() {
    if (activeRef.current) return; // already recording
    setMicError('');
    setRecordTime(0);
    if (hasMediaRecorder) {
      startSegmentedRecording();
    } else if (hasNativeSpeech) {
      startPreviewOnlyRecording();
    } else {
      setMicError('Voice input isn’t supported in this browser.');
    }
  }

  function stopRecording() {
    if (activeRef.current) activeRef.current.stop();
    else setIsRecording(false);
  }

  const reset = useCallback((initialTranscript = '') => {
    activeRef.current?.abort();
    activeRef.current = null;
    sessionIdRef.current += 1;
    setTranscript(initialTranscript);
    setLiveText('');
    setIsRecording(false);
    setRecordTime(0);
    setMicError('');
    setIsTranscribing(false);
  }, []);

  // Discards the current answer text (and any recording in progress) so the
  // learner can start over.
  const clear = useCallback(() => reset(''), [reset]);

  return {
    transcript, setTranscript,
    liveText, language,
    isRecording, recordTime, micError, isTranscribing,
    startRecording, stopRecording, reset, clear,
    maxRecordingSeconds: MAX_RECORDING_MS / 1000,
    // No live word-by-word preview in this browser — text appears after each pause.
    usesFallback: !hasNativeSpeech,
  };
}
