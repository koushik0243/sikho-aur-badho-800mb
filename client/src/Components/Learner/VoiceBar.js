'use client';
import { useEffect, useRef } from 'react';
import s from './VoiceBar.module.css';

/*
 * The voice bar at the bottom of the learner course page's Notes and Reviews tabs.
 *   Left  — writing: "Speak" dictates into the text box (hooks/useVoiceAnswer.js, Hindi or
 *           English) and "Read back" reads the draft aloud.
 *   Right — viewing: "Read all" reads the saved notes / reviews aloud (hooks/useReadAloud.js),
 *           with Pause / Resume and Stop while it reads.
 * Starting either pauses the lesson video, so two sounds never play at once, and the two
 * never run together (the microphone would pick up the reading).
 */

const MicIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16" aria-hidden="true">
    <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd"/>
  </svg>
);
export const SpeakerIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16" aria-hidden="true">
    <path d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217z"/>
    <path d="M14.657 2.929a1 1 0 011.414 0A9.972 9.972 0 0119 10a9.972 9.972 0 01-2.929 7.071 1 1 0 01-1.414-1.414A7.971 7.971 0 0017 10a7.971 7.971 0 00-2.343-5.657 1 1 0 010-1.414zm-2.829 2.828a1 1 0 011.415 0A5.983 5.983 0 0115 10a5.984 5.984 0 01-1.757 4.243 1 1 0 01-1.415-1.415A3.984 3.984 0 0013 10a3.983 3.983 0 00-1.172-2.828 1 1 0 010-1.415z"/>
  </svg>
);
const PauseIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true">
    <path fillRule="evenodd" d="M6 4a1 1 0 011 1v10a1 1 0 11-2 0V5a1 1 0 011-1zm8 0a1 1 0 011 1v10a1 1 0 11-2 0V5a1 1 0 011-1z" clipRule="evenodd"/>
  </svg>
);
const PlayIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true">
    <path d="M6.3 2.84A1.5 1.5 0 004 4.11v11.78a1.5 1.5 0 002.3 1.27l9.344-5.891a1.5 1.5 0 000-2.538L6.3 2.841z"/>
  </svg>
);
const StopIcon = (
  <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true">
    <rect x="5" y="5" width="10" height="10" rx="1.5"/>
  </svg>
);

/** localStorage key: the language the learner last spoke in Notes / Reviews (useVoiceAnswer). */
export const VOICE_LANGUAGE_KEY = 'learnerVoiceLanguage';

/**
 * The text box's content while the learner speaks: what is written so far plus the words
 * being heard now (the browser's live preview). At each pause the server's text for that
 * phrase replaces its preview, in the language spoken (English letters / Devanagari).
 */
export function withLiveText(text, liveText) {
  return [text, liveText].map(t => String(t || '').trim()).filter(Boolean).join(' ');
}

const LANGUAGE_LABEL = { english: 'English', hindi: 'हिंदी' };

/** Pauses every playing video on the page (the lesson video), before speaking or reading aloud. */
export function pausePageVideos() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('video').forEach(v => { if (!v.paused) v.pause(); });
}

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

/**
 * @param {object} props
 * @param {ReturnType<import('../../hooks/useVoiceAnswer').default>} props.voice  dictation state
 * @param {ReturnType<import('../../hooks/useReadAloud').default>} props.reader   read-aloud state
 * @param {string} props.speakLabel      e.g. "Speak your note"
 * @param {string} props.draft           the text being written (for "Read back")
 * @param {string[]} props.readAllItems  what "Read all" reads, in order
 * @param {string} props.readAllLabel    e.g. "Read notes aloud"
 * @param {string} props.emptyLabel      shown instead of "Read all" when there is nothing to read
 * @param {boolean} [props.speakDisabled]
 */
export default function VoiceBar({ voice, reader, speakLabel, draft, readAllItems, readAllLabel, emptyLabel, speakDisabled = false }) {
  const { isRecording, isTranscribing, recordTime, maxRecordingSeconds, micError, language } = voice;
  const busyMic = isRecording || isTranscribing;
  const reading = reader.speaking;
  const barRef = useRef(null);

  // The learner pressed play on the lesson video: stop reading, and end the dictation (what
  // was said so far is kept), so the video never plays over them or into the microphone.
  const { stop: stopReading } = reader;
  const { stopRecording } = voice;
  useEffect(() => {
    if (!reading && !isRecording) return undefined;
    const onPlay = (e) => {
      if (e.target?.tagName !== 'VIDEO') return;
      if (reading) stopReading();
      if (isRecording) stopRecording();
    };
    document.addEventListener('play', onPlay, true);
    return () => document.removeEventListener('play', onPlay, true);
  }, [reading, isRecording, stopReading, stopRecording]);

  function toggleSpeak() {
    if (isRecording) { voice.stopRecording(); return; }
    reader.stop();
    pausePageVideos();
    // The words appear in the tab's text box: bring it into view.
    barRef.current?.parentElement?.querySelector('textarea')
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    voice.startRecording();
  }
  function read(items, key) {
    pausePageVideos();
    reader.speak(items, key);
  }

  const status = isTranscribing && !isRecording
    ? 'Writing down what you said…'
    : isRecording
      ? `Listening${LANGUAGE_LABEL[language] ? ` · ${LANGUAGE_LABEL[language]}` : ''} · ${mmss(recordTime)} / ${mmss(maxRecordingSeconds)} · speak in English or हिंदी, tap Stop when done`
      : reading
        ? (reader.paused ? 'Reading paused' : 'Reading aloud…')
        : '';

  return (
    <div ref={barRef} className={s.bar} role="region" aria-label="Voice and read-aloud" data-voice-bar="">
      {(micError || status) && (
        <div className={s.statusRow} aria-live="polite">
          {micError
            ? <span className={s.error}>{micError}</span>
            : <span className={s.status}>{status}</span>}
        </div>
      )}
      <div className={s.row}>
        <div className={s.group}>
          <button type="button"
            className={`${s.btn} ${s.btnMic} ${isRecording ? s.btnMicOn : ''}`}
            onClick={toggleSpeak}
            disabled={speakDisabled || (isTranscribing && !isRecording)}
            aria-pressed={isRecording}
            title={isRecording ? 'Stop and add what you said' : `${speakLabel} (Hindi or English)`}>
            {isRecording ? StopIcon : MicIcon}
            <span>{isRecording ? 'Stop' : speakLabel}</span>
            {isRecording && <span className={s.pulse} aria-hidden="true" />}
          </button>
          {reader.supported && (
            <button type="button" className={s.btn}
              onClick={() => read([draft], 'draft')}
              disabled={!String(draft || '').trim() || busyMic}
              title="Read what you have written aloud">
              {SpeakerIcon}<span>Read back</span>
            </button>
          )}
        </div>

        <ReadControls reader={reader} items={readAllItems} label={readAllLabel}
          emptyLabel={emptyLabel} disabled={busyMic} />
      </div>
    </div>
  );
}

/** "Read all" — or, while reading, Pause / Resume and Stop. */
function ReadControls({ reader, items, label, emptyLabel, disabled = false }) {
  if (!reader.supported) return <span className={s.muted}>Read-aloud isn’t available in this browser.</span>;
  return (
    <div className={s.group}>
      {reader.speaking ? (
        <>
          <button type="button" className={s.btn}
            onClick={reader.paused ? reader.resume : reader.pause}>
            {reader.paused ? PlayIcon : PauseIcon}<span>{reader.paused ? 'Resume' : 'Pause'}</span>
          </button>
          <button type="button" className={`${s.btn} ${s.btnStop}`} onClick={reader.stop}>
            {StopIcon}<span>Stop reading</span>
          </button>
        </>
      ) : items.length ? (
        <button type="button" className={`${s.btn} ${s.btnPrimary}`}
          onClick={() => { pausePageVideos(); reader.speak(items, 'all'); }} disabled={disabled}>
          {SpeakerIcon}<span>{label}</span>
        </button>
      ) : (
        <span className={s.muted}>{emptyLabel}</span>
      )}
    </div>
  );
}

/**
 * Read-aloud only (no dictation) — the Overview tab. Reads `items` in order, each in its own
 * language (Hindi voice for Devanagari, English otherwise), and stops if a video starts playing.
 */
export function ReadAloudBar({ reader, items, label, emptyLabel = 'Nothing to read yet' }) {
  const { speaking, paused, stop } = reader;
  useEffect(() => {
    if (!speaking) return undefined;
    const onPlay = (e) => { if (e.target?.tagName === 'VIDEO') stop(); };
    document.addEventListener('play', onPlay, true);
    return () => document.removeEventListener('play', onPlay, true);
  }, [speaking, stop]);
  return (
    <div className={s.bar} role="region" aria-label="Read aloud" data-voice-bar="">
      {speaking && (
        <div className={s.statusRow} aria-live="polite">
          <span className={s.status}>{paused ? 'Reading paused' : 'Reading aloud…'}</span>
        </div>
      )}
      <div className={s.row}>
        <ReadControls reader={reader} items={items} label={label} emptyLabel={emptyLabel} />
      </div>
    </div>
  );
}

/** A small "read this one aloud" button for a single note or review. */
export function ReadOneButton({ reader, itemKey, text, label, disabled = false }) {
  if (!reader.supported) return null;
  const active = reader.speaking && reader.currentKey === itemKey;
  return (
    <button type="button"
      className={`${s.oneBtn} ${active ? s.oneBtnOn : ''}`}
      onClick={() => { if (active) { reader.stop(); return; } pausePageVideos(); reader.speak([text], itemKey); }}
      disabled={disabled}
      aria-label={active ? 'Stop reading' : label}
      title={active ? 'Stop reading' : label}>
      {active ? StopIcon : SpeakerIcon}
    </button>
  );
}
