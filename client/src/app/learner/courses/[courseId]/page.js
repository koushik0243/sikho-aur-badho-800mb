'use client';
import { useState, useEffect, useRef, use } from 'react';
import { useSelector } from 'react-redux';
import { useRouter } from 'next/navigation';
import { selectUser } from '../../../../redux/slices/authSlice';
import apiServiceHandler, { clearGetCache } from '../../../../service/apiService';
import { COURSE_DELETED_NOTE, isCourseDeletedError } from '../../../../lib/courseAvailability';
import { accessStatus, isAccessEndedError, accessErrorMessage } from '../../../../lib/accessExpiry';
import { toast } from 'sonner';
import { API_URL } from '../../../../lib/constant';
import { useMediaToken, getMediaToken, secureMediaUrl, openMediaInNewTab } from '../../../../lib/mediaToken';
import useVoiceAnswer from '../../../../hooks/useVoiceAnswer';
import useReadAloud from '../../../../hooks/useReadAloud';
import VoiceBar, { ReadAloudBar, ReadOneButton, VOICE_LANGUAGE_KEY, withLiveText } from '../../../../Components/Learner/VoiceBar';
import { normalizeQuizSettings } from '../../../../Components/Learner/quizSettings';
import { recordCourseCompletion, completedChapterIdSet, fetchCourseProgressPercent } from '../../../../Components/Learner/courseCompletion';
import {
  isQuestionAnswered, nextUnansweredCycling, answersForTimeUp, withSkipped,
} from '../../../../Components/Learner/QuestionFlow';
import { TypedAnswerBox, AnswerModeToggle } from '../../../../Components/Learner/TypedAnswer';
import { uploadAssignmentVideo, checkSubmissionFile, formatBytes, formatDayDate, videoComments, loadSubmissionVideo, pauseOtherVideos, SUBMISSION_ACCEPT, SUBMISSION_UPLOAD_NOTE, MAX_SUBMISSION_LABEL, videoLimitOf, currentAttemptOf, currentAttemptVideos, pastAttempts, reviewerRoleLabel } from '../../../../lib/assignmentSubmission';
import s from "./CourseView.module.css";
import { useLearnerCrumb } from '../../../../Components/Learner/learnerCrumb';
import { formatDate } from '../../../../lib/dateFormat';

const BackArrow = (
  <svg viewBox="0 0 20 20" fill="currentColor">
    <path fillRule="evenodd" d="M9.707 16.707a1 1 0 01-1.414 0l-6-6a1 1 0 010-1.414l6-6a1 1 0 011.414 1.414L5.414 9H17a1 1 0 110 2H5.414l4.293 4.293a1 1 0 010 1.414z" clipRule="evenodd" />
  </svg>
);

// ── Icons ─────────────────────────────────────────────────────────────────────
const Icon = {
  star:     <svg viewBox="0 0 20 20" fill="currentColor"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>,
  users:    <svg viewBox="0 0 20 20" fill="currentColor"><path d="M9 6a3 3 0 11-6 0 3 3 0 016 0zM17 6a3 3 0 11-6 0 3 3 0 016 0zM12.93 17c.046-.327.07-.66.07-1a6.97 6.97 0 00-1.5-4.33A5 5 0 0119 16v1h-6.07zM6 11a5 5 0 015 5v1H1v-1a5 5 0 015-5z"/></svg>,
  clock:    <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clipRule="evenodd"/></svg>,
  calendar: <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clipRule="evenodd"/></svg>,
  play:     <svg viewBox="0 0 20 20" fill="currentColor"><path width="24" height="24"d="M8 5L19 12L8 19V5Z" /></svg>,
  pause:    <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zM7 8a1 1 0 012 0v4a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v4a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd"/></svg>,
  playFill: <svg viewBox="0 0 20 20" fill="currentColor"><path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z"/></svg>,
  rewind:   <svg viewBox="0 0 24 24" fill="currentColor"><path d="M11.99 5V1l-5 5 5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6h-2c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/></svg>,
  forward:  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 5V1l5 5-5 5V7c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6h2c0 4.42-3.58 8-8 8s-8-3.58-8-8 3.58-8 8-8z"/></svg>,
  thumbUp:  <svg viewBox="0 0 20 20" fill="currentColor"><path d="M2 10.5a1.5 1.5 0 113 0v6a1.5 1.5 0 01-3 0v-6zM6 10.333v5.43a2 2 0 001.106 1.79l.05.025A4 4 0 008.943 18h5.416a2 2 0 001.962-1.608l1.2-6A2 2 0 0015.56 8H12V4a2 2 0 00-2-2 1 1 0 00-1 1v.667a4 4 0 01-.8 2.4L6.8 7.933a4 4 0 00-.8 2.4z"/></svg>,
  thumbDn:  <svg viewBox="0 0 20 20" fill="currentColor"><path d="M18 9.5a1.5 1.5 0 11-3 0v-6a1.5 1.5 0 013 0v6zM14 9.667v-5.43a2 2 0 00-1.105-1.79l-.05-.025A4 4 0 0011.055 2H5.64a2 2 0 00-1.962 1.608l-1.2 6A2 2 0 004.44 12H8v4a2 2 0 002 2 1 1 0 001-1v-.667a4 4 0 01.8-2.4l1.4-1.866a4 4 0 00.8-2.4z"/></svg>,
  lock:     <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd"/></svg>,
  check:    <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd"/></svg>,
  chevDown: <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clipRule="evenodd"/></svg>,
  mic:      <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd"/></svg>,
  send:     <svg viewBox="0 0 20 20" fill="currentColor"><path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z"/></svg>,
  camera:   <svg viewBox="0 0 20 20" fill="currentColor"><path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zm12.553 1.106A1 1 0 0014 8v4a1 1 0 00.553.894l2 1A1 1 0 0018 13V7a1 1 0 00-1.447-.894l-2 1z"/></svg>,
  clipCheck:<svg viewBox="0 0 20 20" fill="currentColor"><path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z"/><path fillRule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm9.707 5.707a1 1 0 00-1.414-1.414L9 12.586l-1.293-1.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/></svg>,
  fileDown: <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd"/></svg>,
  expand:   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3"/></svg>,
  compress: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 3v3a2 2 0 01-2 2H3M21 8h-3a2 2 0 01-2-2V3M3 16h3a2 2 0 012 2v3M16 21v-3a2 2 0 012-2h3"/></svg>,
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function toArr(res) {
  if (Array.isArray(res))                return res;
  if (Array.isArray(res?.data))          return res.data;
  if (Array.isArray(res?.data?.data))    return res.data.data;
  if (Array.isArray(res?.data?.list))    return res.data.list;
  if (Array.isArray(res?.list))          return res.list;
  if (Array.isArray(res?.result))        return res.result;
  return [];
}

/**
 * The course bundle's pieces in the shape each single request used to return ({ data }
 * envelope), in the order the player reads them. A piece that failed on the server, or a
 * failed bundle, is null — as each request's `.catch(() => null)` gave.
 */
function coursePlayerResponses(bundle) {
  const piece = (key) => (bundle?.[key] != null ? { data: bundle[key] } : null);
  return ['course', 'chapters', 'topics', 'reviewStats', 'progress', 'quizAttempts', 'enrolled', 'activity', 'aptitudeAttempts'].map(piece);
}

/** A failed bundle piece as an API error ({ statusCode, message }), or null if it loaded. */
function bundlePieceError(bundle, key) {
  const err = bundle?.errors?.[key];
  return err ? { statusCode: err.status, message: err.message } : null;
}

function fmtDur(hr, min, sec) {
  const h = Number(hr || 0), m = Number(min || 0), sc = Number(sec || 0);
  if (h > 0) return `${h}h ${m > 0 ? m + 'm' : ''}`.trim();
  if (m > 0) return `${m}:${String(sc).padStart(2, '0')} min`;
  if (sc > 0) return `${sc}s`;
  return null;
}
/** A lesson's stored length in seconds (measured from the video on upload); 0 when unknown. */
const storedLengthSec = (t) => (Number(t?.duration_hr) || 0) * 3600 + (Number(t?.duration_min) || 0) * 60 + (Number(t?.duration_sec) || 0);

/**
 * A chapter's length (QA C16/D11): the sum of its lesson videos — the length the player read
 * when known, else the stored one. "1h 5m" / "1:35 min" / "12s"; null when nothing is known
 * (never an estimate).
 */
function chapterLengthText(topics, measured) {
  const total = topics
    .filter(t => t?.videoUrl && getTopicType(t) === 'lesson')
    .reduce((sum, t) => sum + (Number(measured?.[String(t._id)]) > 0 ? Number(measured[String(t._id)]) : storedLengthSec(t)), 0);
  if (!(total > 0)) return null;
  if (total >= 3600) {
    const h = Math.floor(total / 3600), m = Math.round((total % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return fmtSecs(Math.round(total));
}

/** A video element's length in seconds, or 0 while unknown (never Infinity / NaN). */
const videoLength = (v) => (Number.isFinite(v?.duration) && v.duration > 0 ? v.duration : 0);

function fmtSecs(secs) {
  // Not finite: a video without a length in its header reports "Infinity" (QA D3).
  if (!secs || !Number.isFinite(secs) || secs <= 0) return null;
  const m = Math.floor(secs / 60), s = Math.floor(secs % 60);
  if (m > 0) return `${m}:${String(s).padStart(2, '0')} min`;
  return `${s}s`;
}
// ── Quiz / video activity locks ───────────────────────────────────────────────
// Quizzes and lesson videos are mutually exclusive for a learner's course in
// every tab and device, and the latest activity wins: starting a quiz rewinds
// a lesson video left part-watched elsewhere, and playing a lesson video
// cancels a quiz in progress elsewhere. A quiz can't be started while a lesson
// video is actually playing. The active tab holds a server-side lock with a
// heartbeat; other tabs poll it, and tabs in the same browser are also told
// instantly over a BroadcastChannel.
const QUIZ_LOCK_HEARTBEAT_MS = 15000;
const QUIZ_LOCK_POLL_MS      = 10000;
const QUIZ_LOCK_CHANNEL      = 'lms-quiz-lock';

// Identifies this tab, so it can tell its own locks from another tab's.
const TAB_ID = (() => {
  try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID(); } catch { /* fall through */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
})();

// kind: 'quiz' | 'video'
function broadcastLock(kind, courseId, active) {
  try {
    const ch = new BroadcastChannel(QUIZ_LOCK_CHANNEL);
    ch.postMessage({ kind, courseId: String(courseId), active, ownerId: TAB_ID });
    ch.close();
  } catch { /* BroadcastChannel unsupported — the server poll still covers it */ }
}

// Whether a quiz / a lesson video is active for this course in some OTHER tab,
// from the lock status the server reports (GET quiz-attempt/lock, or the course bundle).
function otherTabLocks(data = {}) {
  const isOthers = (lock) => !!lock?.active && lock.ownerId !== TAB_ID;
  return { quiz: isOthers(data.quiz ?? data), video: isOthers(data.video) };
}

async function fetchCourseLocks(courseId) {
  // Timestamp defeats apiServiceHandler's 60s GET cache — this must be live.
  const res  = await apiServiceHandler('GET', `quiz-attempt/lock?courseId=${courseId}&t=${Date.now()}`);
  return otherTabLocks(res?.data ?? res ?? {});
}

function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}
function timeAgo(d) {
  if (!d) return 'Recently';
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  if (days < 1) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  const w = Math.floor(days / 7);
  return w < 5 ? `${w} week${w > 1 ? 's' : ''} ago` : new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

// ── VideoPlayer ───────────────────────────────────────────────────────────────
// The learner's name + email sit in the bottom-right corner of the picture, so a screen
// recording is always traceable to the account. The picture is letter/pillar-boxed inside
// the player (fixed 2:1 box; full screen), so the corner is worked out from the video's own
// size rather than the box's — the watermark stays on the image, never on a black bar.
const WATERMARK_MARGIN_PX = 12;

/** Where the shown picture's bottom-right corner is, as right/bottom offsets in the element. */
function pictureCornerInset(video) {
  const boxW = video?.clientWidth || 0;
  const boxH = video?.clientHeight || 0;
  const vidW = video?.videoWidth || 0;
  const vidH = video?.videoHeight || 0;
  if (!boxW || !boxH || !vidW || !vidH) return { right: WATERMARK_MARGIN_PX, bottom: WATERMARK_MARGIN_PX };
  const scale = Math.min(boxW / vidW, boxH / vidH); // object-fit: contain
  const sideBar = (boxW - vidW * scale) / 2;
  const topBar = (boxH - vidH * scale) / 2;
  return { right: Math.round(sideBar + WATERMARK_MARGIN_PX), bottom: Math.round(topBar + WATERMARK_MARGIN_PX) };
}

// upNext: in a course that doesn't autoplay the next lesson ("normal"), what the "Up next"
// card shows when the video ends — { kicker, title, label, onGo } — or null for no card.
function VideoPlayer({ videoSrc, imgSrc, isPlaying, onToggle, onPlayStateChange, topicId, courseId, savedPosition, onProgress, onDurationLoad, isCompleted, serverPct, onVideoEnded, playCommand, courseCompleted, resetSignal = 0, watermark = '', onSourceError, upNext = null }) {
  const videoRef      = useRef(null);
  const containerRef  = useRef(null);
  const lastSavedRef  = useRef(0);
  const maxReachedRef = useRef(0); // furthest second ever reached this session
  const [paused,   setPaused]   = useState(true);
  const [ended,    setEnded]    = useState(false); // played to the end (shows the "Up next" card)
  const [timeNow,  setTimeNow]  = useState(0);
  const [dur,      setDur]      = useState(0);
  const [speed,    setSpeed]    = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wmInset, setWmInset] = useState({ right: WATERMARK_MARGIN_PX, bottom: WATERMARK_MARGIN_PX });

  // Pause the video whenever this tab or window loses focus (another app, tab, recorder or
  // dev tools takes it). The last frame stays on screen; Play resumes from there.
  useEffect(() => {
    function pause() { videoRef.current?.pause(); }
    function onVisibility() { if (document.hidden) pause(); }
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Keep the watermark on the picture's bottom-right corner as the player resizes, goes full
  // screen, or a new video (with another shape) loads.
  useEffect(() => {
    const video = videoRef.current;
    if (!watermark || !video) return;
    const place = () => setWmInset(pictureCornerInset(video));
    place();
    video.addEventListener('loadedmetadata', place);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    observer?.observe(video);
    return () => {
      video.removeEventListener('loadedmetadata', place);
      observer?.disconnect();
    };
  }, [watermark, videoSrc]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    }
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  function toggleFullscreen() {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      el.requestFullscreen?.();
    }
  }

  // Unmounting (e.g. moving on to a quiz) stops playback — tell the page so it
  // releases the video lock.
  useEffect(() => () => onPlayStateChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  // When topic changes: restore saved position and reset session tracking
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const pos = savedPosition || 0;
    maxReachedRef.current = pos;   // set BEFORE currentTime so handleSeeking doesn't block it
    v.currentTime = pos;
    setTimeNow(pos);
    setPaused(true);
    setEnded(false);
    onPlayStateChange?.(false);
  }, [topicId]);

  // Play requests from the sidebar's play icon. Declared after the topic-change
  // effect so a newly selected lesson restores its saved position before playing.
  useEffect(() => {
    if (!playCommand?.n || playCommand.topicId !== topicId) return;
    if (Date.now() - (playCommand.at || 0) > 2000) return; // stale request replayed on remount
    const v = videoRef.current;
    if (!v) return;
    if (playCommand.toggle && !v.paused) v.pause();
    else v.play()?.catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playCommand?.n]);

  function saveProgress(v) {
    if (!topicId || !courseId) return;
    // The server judges progress by the video's real length; 0 = this browser doesn't know it.
    onProgress?.({ topicId, courseId, watchedSeconds: Math.floor(v.currentTime), durationSeconds: Math.floor(videoLength(v)), lastPosition: Math.floor(v.currentTime) });
    lastSavedRef.current = Date.now();
  }

  function handleTimeUpdate(e) {
    const v  = e.target;
    const ct = v.currentTime;
    if (ct > maxReachedRef.current) maxReachedRef.current = ct;
    setTimeNow(ct);
    if (Date.now() - lastSavedRef.current >= 10000) saveProgress(v);
  }

  // Block forward-seeks: user cannot skip to unseen parts
  function handleSeeking(e) {
    const v = e.target;
    if (v.currentTime > maxReachedRef.current + 0.5) {
      v.currentTime = maxReachedRef.current;
    }
  }

  function handleEnded(e) {
    const v = e.target;
    if (!topicId || !courseId) return;
    const len = Math.floor(videoLength(v));
    const d = len || Math.floor(v.currentTime); // at the end, the position is the length
    onProgress?.({ topicId, courseId, watchedSeconds: d, durationSeconds: len, lastPosition: 0 });
    maxReachedRef.current = d;
    setPaused(true);
    setEnded(true);
    onPlayStateChange?.(false);
    if (document.fullscreenElement) document.exitFullscreen?.();
    onVideoEnded?.();
  }

  function handleLoadedMetadata(e) {
    if (e.target.playbackRate !== speed) e.target.playbackRate = speed; // a new video keeps the chosen speed
    const d = videoLength(e.target);
    setDur(d);
    if (d > 0) onDurationLoad?.(topicId, d);
  }
  // A video without a length in its header learns it later (the browser fires durationchange).
  function handleDurationChange(e) {
    const d = videoLength(e.target);
    if (d > 0 && d !== dur) { setDur(d); onDurationLoad?.(topicId, d); }
  }
  function handlePlay() { setPaused(false); setEnded(false); onPlayStateChange?.(true); }
  function handlePause() { setPaused(true); onPlayStateChange?.(false); }

  // A quiz was started in another tab/device — the latest activity wins, so
  // this viewing is abandoned: stop and go back to the start (watch % → 0).
  // Lesson completion and best-watched progress are kept.
  useEffect(() => {
    if (!resetSignal) return;
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    v.currentTime = 0;
    setTimeNow(0);
    setEnded(false);
    if (topicId && courseId) {
      onProgress?.({ topicId, courseId, watchedSeconds: 0, durationSeconds: Math.floor(videoLength(v)), lastPosition: 0 });
      lastSavedRef.current = Date.now();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (paused) v.play(); else v.pause();
  }

  function handleRewatch() {
    const v = videoRef.current;
    if (!v) return;
    maxReachedRef.current = 0;
    v.currentTime = 0;
    setTimeNow(0);
    v.play();
  }

  // The server never counts watched time faster than 10x real time (server progress/watch_credit.js).
  const SPEEDS = [1, 1.25, 1.5, 2, 5, 10];
  function cycleSpeed() {
    const v = videoRef.current;
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (v) v.playbackRate = next;
  }

  // Playback speed is only what the speed button sets (QA C5): any other change — e.g.
  // video.playbackRate = 16 from the browser console — is put back straight away.
  function handleRateChange(e) {
    const v = e.target;
    if (v.playbackRate !== speed) v.playbackRate = speed;
    if (v.defaultPlaybackRate !== 1) v.defaultPlaybackRate = 1;
  }

  // Rewind is always safe; forward is clamped to the furthest-watched point
  // so users still can't skip ahead of unseen content.
  function seekRelative(delta) {
    const v = videoRef.current;
    if (!v) return;
    const cap = delta > 0 ? maxReachedRef.current : v.duration || 0;
    const target = Math.max(0, Math.min(v.currentTime + delta, cap));
    v.currentTime = target;
    setTimeNow(target);
  }

  // Clicking the progress track seeks within the already-watched region only
  function handleProgressClick(e) {
    const v = videoRef.current;
    if (!v || !dur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const target = pct * dur;
    if (target <= maxReachedRef.current + 0.5) {
      v.currentTime = target;
      setTimeNow(target);
    }
  }

  function fmtT(s) {
    if (!s || !Number.isFinite(s)) return '0:00';
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }

  // In a completed course (certificate earned) every lesson counts as fully watched
  // and can be re-watched like any completed lesson.
  const watched    = isCompleted || courseCompleted;
  // localPct: real-time playback position bar
  const localPct   = dur > 0 ? Math.min(100, Math.round((timeNow / dur) * 100)) : 0;
  // displayPct: best-ever watched % (server-persisted, shown as badge). Rounded down and
  // at most 99% until the lesson is complete — "100%" only ever means watched to the end
  // (which is what unlocks the chapter's quiz).
  const displayPct = courseCompleted || isCompleted ? 100
    : Math.min(99, serverPct > 0 ? Math.floor(serverPct) : (dur > 0 ? Math.floor((maxReachedRef.current / dur) * 100) : 0));
  // Show Re-watch when video is completed and currently paused at start
  const showRewatch = watched && paused && timeNow < 1;
  // Re-watching a completed lesson: show how far through this viewing is.
  const isRewatching = watched && timeNow >= 1;
  // Watched % — shown in the control bar, just before the full-screen button.
  const watchBadge = isRewatching
    ? <span className={s.watchPctBadge}>{localPct}% re-watched</span>
    : courseCompleted
    ? <span className={`${s.watchPctBadge} ${s.watchPctCompleted}`}>{Icon.check} 100% watched</span>
    : isCompleted
    ? <span className={`${s.watchPctBadge} ${s.watchPctCompleted}`}>{Icon.check} Completed</span>
    : displayPct > 0
      ? <span className={s.watchPctBadge}>{displayPct}% watched</span>
      : null;

  if (videoSrc) {
    return (
      <div ref={containerRef} className={s.videoPlayerRoot}>
        <div className={s.videoWrap}>
          <video
            ref={videoRef}
            key={videoSrc}
            src={videoSrc}
            className={s.videoElement}
            onTimeUpdate={handleTimeUpdate}
            onSeeking={handleSeeking}
            onEnded={handleEnded}
            onLoadedMetadata={handleLoadedMetadata}
            onDurationChange={handleDurationChange}
            onPlay={handlePlay}
            onPause={handlePause}
            onRateChange={handleRateChange}
            onClick={togglePlay}
            onError={() => onSourceError?.()}
            onContextMenu={e => e.preventDefault()}
            onDragStart={e => e.preventDefault()}
            draggable={false}
            controlsList="nodownload noremoteplayback noplaybackrate"
            disablePictureInPicture
            disableRemotePlayback
            playsInline
          />

          {watermark && (
            <div className={s.videoWatermark} style={wmInset} aria-hidden="true">
              {watermark}
            </div>
          )}

          {ended && upNext && (
            <div className={s.upNext} role="region" aria-label="Up next">
              <span className={s.upNextKicker}>{upNext.kicker}</span>
              {upNext.title && <span className={s.upNextTitle}>{upNext.title}</span>}
              <div className={s.upNextActions}>
                <button type="button" className={s.upNextBtn} onClick={upNext.onGo}>
                  {upNext.label}
                  {Icon.playFill}
                </button>
                <button type="button" className={s.upNextGhost} onClick={handleRewatch}>Re-watch</button>
              </div>
            </div>
          )}

        </div>

        {/* Progress bar — below the video. Seeking is limited to the
            already-watched region so users still can't skip ahead. */}
        <div className={s.videoProgressWrap} onClick={handleProgressClick}>
          <div className={s.videoProgressTrack}>
            <div className={s.videoProgressFill} style={{ width: `${localPct}%` }}/>
            {displayPct > localPct && (
              <div className={s.videoProgressMax} style={{ left: `${displayPct}%` }}/>
            )}
            <div className={s.videoProgressHandle} style={{ left: `${localPct}%` }}/>
          </div>
        </div>

        {/* Control bar — below the progress bar, own light background */}
        <div className={s.videoControlBar}>
          <div className={s.videoControlLeft}>
            {showRewatch ? (
              <button className={s.rewatchBtn} onClick={handleRewatch}>
                <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13">
                  <path fillRule="evenodd" d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z" clipRule="evenodd"/>
                </svg>
                Re-watch
              </button>
            ) : (
              <button className={s.videoCtrlIconBtn} onClick={togglePlay} title={paused ? 'Play' : 'Pause'}>
                {paused ? Icon.playFill : Icon.pause}
              </button>
            )}
            <button className={s.videoCtrlIconBtn} onClick={() => seekRelative(-10)} title="Rewind 10s">
              {Icon.rewind}
            </button>
            <button className={s.speedBadge} onClick={cycleSpeed} title="Playback speed">
              {speed}x
            </button>
            <button className={s.videoCtrlIconBtn} onClick={() => seekRelative(10)} title="Forward 10s">
              {Icon.forward}
            </button>
            <span className={s.videoTimeTxt}>{fmtT(timeNow)} / {fmtT(dur)}</span>
          </div>
          <div className={s.videoControlRight}>
            {watchBadge}
            <button
              className={s.videoCtrlIconBtn}
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit full screen' : 'Full screen'}>
              {isFullscreen ? Icon.compress : Icon.expand}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // No-video fallback
  return (
    <div className={s.videoWrap}>
      {imgSrc
        ? <img src={imgSrc} alt="" className={s.videoThumb}/>
        : <div className={s.videoPlaceholder}/>
      }
      <div className={s.playOverlay}>
        <button className={s.playCircle} onClick={onToggle}>
          {isPlaying ? Icon.pause : Icon.playFill}
        </button>
      </div>
      <div className={s.controls}>
        <button className={s.ctrlBtn}>{isPlaying ? Icon.pause : Icon.play}</button>
        <span className={s.ctrlGap}/>
      </div>
    </div>
  );
}

// ── Course introduction (Overview) ───────────────────────────────────────────
// The course's intro video and its supporting PDFs (course builder → Basics → Intro Video).
// Both are protected uploads, opened with a media token (server/middleware/mediaAuth.js).
/** `part`: 'docs' = the supporting PDFs, 'video' = the intro video (shown under the Introduction heading). */
function CourseIntro({ course, mediaToken, refreshMediaToken, part }) {
  const videoPath = course?.intro_video && !['processing', 'failed'].includes(course.introVideoStatus)
    ? course.intro_video : null;
  const pdfs = Array.isArray(course?.intro_pdfs) ? course.intro_pdfs : [];
  // The video's URL is fixed once a token is there, so a background token refresh never
  // reloads a playing video; it changes only after the server refuses the token.
  const [video, setVideo] = useState({ path: null, src: null, retried: false });
  if (videoPath && mediaToken && video.path !== videoPath) {
    setVideo({ path: videoPath, src: secureMediaUrl(videoPath, mediaToken), retried: false });
  }
  async function retryVideo() {
    if (video.retried) return;
    const token = await refreshMediaToken();
    setVideo({ path: videoPath, src: secureMediaUrl(videoPath, token), retried: true });
  }
  async function openPdf(url) {
    if (!(await openMediaInNewTab(url))) toast.warning('Could not open the document. Please try again.');
  }
  if (part === 'docs' ? !pdfs.length : !videoPath) return null;
  return (
    <section className={s.introSection} aria-label={part === 'docs' ? 'Supporting documents' : 'Introduction video'}>
      {part === 'video' && videoPath && (
        video.src
          ? <video className={s.introVideo} src={video.src} controls preload="metadata"
              controlsList="nodownload" onContextMenu={e => e.preventDefault()} onError={retryVideo} />
          : <div className={s.introVideoLoading}>Loading video…</div>
      )}
      {part === 'docs' && (
        <div className={s.introDocs}>
          <ul className={s.introDocList}>
            {pdfs.map(p => (
              <li key={p.url}>
                <button type="button" className={s.introDoc} onClick={() => openPdf(p.url)} title={`Open ${p.name}`}>
                  <span className={s.introDocBadge} aria-hidden="true">PDF</span>
                  <span className={s.introDocName}>{p.name}</span>
                  <span className={s.introDocOpen} aria-hidden="true">Open ↗</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ── OverviewTab ───────────────────────────────────────────────────────────────
function OverviewTab({ course, chapter, mediaToken, refreshMediaToken }) {
  const points = [];
  if (course?.what_will_learn) points.push(course.what_will_learn);
  if (chapter?.desc) points.push(chapter.desc);
  const fallback = [
    'One chapter at a time — watch its lessons to 100%, pass its quiz and get its assignments approved to open the next chapter',
    'Watch the chapter’s lesson video to 100% to unlock its quiz',
    'After passing, you can take the quiz once more — the better score counts',
    'Playback tracking (5s intervals)',
    'Admin override available',
  ];
  const bullets = points.length > 0 ? points : fallback;
  // What "Read overview aloud" reads: the text on this tab, in order.
  const readItems = [course?.desc, 'Description.', ...bullets].map(t => String(t || '').trim()).filter(Boolean);
  const reader = useReadAloud();
  const hasDocs = Array.isArray(course?.intro_pdfs) && course.intro_pdfs.length > 0;
  const hasVideo = Boolean(course?.intro_video) && !['processing', 'failed'].includes(course?.introVideoStatus);
  return (
    <div className={s.overviewSection}>
      {/* Three boxes: supporting documents (as tall as its list, up to 300px), Introduction and
          Description (300px each). Longer content scrolls inside its box (CourseView.module.css). */}
      {hasDocs && (
        <div className={`${s.overviewBox} ${s.overviewBoxFit}`} tabIndex={0} role="region" aria-label="Supporting documents">
          <h4 className={s.overviewTitle}>Supporting documents</h4>
          <CourseIntro course={course} part="docs" />
        </div>
      )}
      {(hasVideo || course?.desc) && (
        <div className={s.overviewBox} tabIndex={0} role="region" aria-label="Introduction">
          <h4 className={s.overviewTitle}>Introduction</h4>
          <CourseIntro course={course} part="video" mediaToken={mediaToken} refreshMediaToken={refreshMediaToken} />
          {course?.desc && (
            <ul className={s.bulletList}>
              <li>{course.desc}</li>
            </ul>
          )}
        </div>
      )}
      <div className={s.overviewBox} tabIndex={0} role="region" aria-label="Description">
        <h4 className={s.overviewTitle}>Description</h4>
        <ul className={s.bulletList}>
          {bullets.map((p, i) => <li key={i}>{p}</li>)}
        </ul>
      </div>
      <ReadAloudBar reader={reader} items={readItems} label="Read overview aloud" />
    </div>
  );
}

// ── NoteTab ───────────────────────────────────────────────────────────────────
function NoteTab({ courseId, chapterId, topicId, topicTitle, notes, setNotes }) {
  // The note being written: typed, or spoken (useVoiceAnswer appends each phrase).
  const voice = useVoiceAnswer({ rememberLanguageKey: VOICE_LANGUAGE_KEY });
  const reader = useReadAloud();
  const text = voice.transcript;
  const setText = voice.setTranscript;
  const listening = voice.isRecording || voice.isTranscribing;
  const [saving, setSaving] = useState(false);
  const [confirmId, setConfirmId] = useState(null);   // the note asking "Delete this note?"
  const [deletingId, setDeletingId] = useState(null);

  async function handleSave() {
    if (!text.trim() || saving || listening) return;
    setSaving(true);
    try {
      const res = await apiServiceHandler('POST', 'note/create', {
        courseId,
        chapterId: chapterId || undefined,
        topicId:   topicId   || undefined,
        text: text.trim(),
      });
      const newNote = res?.data ?? res;
      if (newNote?._id) {
        setNotes(prev => [newNote, ...prev]);
        voice.clear();
      }
    } catch { /* silent */ } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id) {
    setDeletingId(id);
    try {
      await apiServiceHandler('DELETE', `note/delete/${id}`);
      if (reader.currentKey === `note-${id}`) reader.stop();
      setNotes(prev => prev.filter(n => String(n._id) !== String(id)));
      toast.success('Note deleted.');
    } catch (err) {
      toast.error(err?.message || 'The note could not be deleted. Please try again.');
    } finally {
      setDeletingId(null);
      setConfirmId(null);
    }
  }

  function fmtNoteDate(d) {
    if (!d) return '';
    const dt = new Date(d);
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      + ' · '
      + dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }

  // What "Read notes aloud" says for each saved note, newest first (as listed).
  const noteSpeech = (n, i) => `Note ${i + 1}. ${fmtNoteDate(n.createdAt).replace(' · ', ', ')}. ${n.text}`;

  return (
    <div className={s.noteWrap}>
      <span className={s.contextChip}>@ {topicTitle || 'Current Topic'}</span>
      <textarea
        className={s.noteArea}
        placeholder="Write your notes here…"
        value={listening ? withLiveText(text, voice.liveText) : text}
        onChange={e => setText(e.target.value)}
        readOnly={listening}
        aria-label="Note"
        onKeyDown={e => { if (e.ctrlKey && e.key === 'Enter') handleSave(); }}
      />
      <div className={s.noteFooter}>
        <span className={s.noteHint}>{listening ? 'Speaking… stop to edit or save' : 'Ctrl+Enter to save · or use Speak below'}</span>
        <button className={s.sendBtn} onClick={handleSave} disabled={!text.trim() || saving || listening} title="Save note">
          {saving ? <span style={{fontSize:11,padding:'0 4px'}}>…</span> : Icon.send}
        </button>
      </div>

      {/* Saved notes list */}
      {notes.length > 0 ? (
        <div className={s.notesList}>
          <p className={s.notesListLabel}>Saved Notes ({notes.length})</p>
          {notes.map(n => (
            <div key={String(n._id)} className={s.noteItem}>
              <div className={s.noteItemHeader}>
                <span className={s.noteItemDate}>{fmtNoteDate(n.createdAt)}</span>
                <span className={s.noteItemActions}>
                  <ReadOneButton reader={reader} itemKey={`note-${n._id}`} text={n.text}
                    label="Read this note aloud" disabled={listening} />
                  {String(confirmId) === String(n._id) ? (
                    <span className={s.noteConfirm} role="group" aria-label="Confirm deleting this note">
                      <span>Delete this note?</span>
                      <button type="button" className={s.noteConfirmYes} onClick={() => handleDelete(n._id)} disabled={deletingId === n._id}>
                        {deletingId === n._id ? 'Deleting…' : 'Delete'}
                      </button>
                      <button type="button" className={s.noteConfirmNo} onClick={() => setConfirmId(null)} disabled={deletingId === n._id}>Cancel</button>
                    </span>
                  ) : (
                    <button type="button" className={s.noteDeleteBtn} onClick={() => setConfirmId(n._id)} title="Delete this note" aria-label="Delete this note">
                      <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14" aria-hidden="true"><path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd"/></svg>
                      <span>Delete</span>
                    </button>
                  )}
                </span>
              </div>
              <p className={s.noteItemText}>{n.text}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className={s.notesEmpty}>No notes saved for this topic yet.</p>
      )}

      <VoiceBar
        voice={voice}
        reader={reader}
        speakLabel="Speak your note"
        draft={text}
        readAllItems={notes.map(noteSpeech)}
        readAllLabel={`Read notes aloud (${notes.length})`}
        emptyLabel="No saved notes to read yet."
      />
    </div>
  );
}

// ── ReviewsTab ────────────────────────────────────────────────────────────────
const RATING_LABEL = ['', 'Poor', 'Fair', 'Good', 'Very Good', 'Excellent'];

function ReviewsTab({ enableReview, courseId, chapterId }) {
  const [reviews,      setReviews]      = useState([]);
  const [myReview,     setMyReview]     = useState(null);
  const [loading,      setLoading]      = useState(true);
  const [userRating,   setUserRating]   = useState(0);
  const [hover,        setHover]        = useState(0);
  // The review being written: typed, or spoken (useVoiceAnswer appends each phrase).
  const voice = useVoiceAnswer({ rememberLanguageKey: VOICE_LANGUAGE_KEY });
  const reader = useReadAloud();
  const reviewText = voice.transcript;
  const setReviewText = voice.setTranscript;
  const resetReviewText = voice.reset;
  const listening = voice.isRecording || voice.isTranscribing;
  const [saving,       setSaving]       = useState(false);
  const [submitted,    setSubmitted]    = useState(false);
  const [helpfulVotes, setHelpfulVotes] = useState({}); // reviewId -> 'up' | 'down' (local only, no backend support)

  useEffect(() => {
    if (!courseId || !chapterId) return;
    let cancelled = false;
    async function fetchReviews() {
      setLoading(true);
      try {
        const [listRes, mineRes] = await Promise.all([
          apiServiceHandler('GET', `review/list?courseId=${courseId}&chapterId=${chapterId}`).catch(() => null),
          apiServiceHandler('GET', `review/mine?chapterId=${chapterId}`).catch(() => null),
        ]);
        if (cancelled) return;
        setReviews(toArr(listRes));
        const mine = mineRes?.data ?? mineRes;
        if (mine?._id) {
          setMyReview(mine);
          setUserRating(mine.rating || 0);
          resetReviewText(mine.text || '');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchReviews();
    return () => { cancelled = true; };
  }, [courseId, chapterId, resetReviewText]);

  if (!enableReview) {
    return (
      <div className={s.reviewsDisabled}>
        <span className={s.reviewsDisabledIcon}>{Icon.lock}</span>
        <p className={s.reviewsDisabledMsg}>Reviews are disabled for this course.</p>
        <p className={s.reviewsDisabledSub}>The instructor has turned off reviews for this content.</p>
      </div>
    );
  }

  async function handleSubmit() {
    if (!userRating || !reviewText.trim() || saving || listening) return;
    setSaving(true);
    try {
      const res = await apiServiceHandler('POST', 'review/submit', {
        courseId, chapterId,
        rating: userRating,
        text: reviewText.trim(),
      });
      const saved = res?.data ?? res;
      if (saved?._id) {
        setMyReview(saved);
        setReviews(prev => {
          const without = prev.filter(r => String(r._id) !== String(saved._id));
          return [{ ...saved, userId: { name: 'You' } }, ...without];
        });
        setSubmitted(true);
        setTimeout(() => setSubmitted(false), 4000);
      }
    } catch { /* silent */ } finally {
      setSaving(false);
    }
  }

  function fmtDate(d) {
    if (!d) return '';
    const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
    if (days < 1) return 'Today';
    if (days === 1) return '1 day ago';
    if (days < 7) return `${days} days ago`;
    const w = Math.floor(days / 7);
    return w < 5 ? `${w} week${w > 1 ? 's' : ''} ago`
      : new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  const activeRating = hover || userRating;
  const alreadyReviewed = !!myReview;

  const totalReviews = reviews.length;
  const avgRating = totalReviews > 0
    ? Math.round((reviews.reduce((sum, r) => sum + (r.rating || 0), 0) / totalReviews) * 10) / 10
    : 0;
  const starCounts = [5, 4, 3, 2, 1].map(star => reviews.filter(r => r.rating === star).length);

  const stars = (n) => `${n} star${n === 1 ? '' : 's'}`;
  const reviewSpeech = (r) => `${r.userId?.name || 'Learner'}, ${stars(r.rating || 0)}, ${fmtDate(r.createdAt)}. ${r.text || ''}`;
  const reviewsToRead = reviews.length
    ? [`${reviews.length} review${reviews.length === 1 ? '' : 's'} for this chapter, average ${avgRating} out of 5.`, ...reviews.map(reviewSpeech)]
    : [];

  function toggleHelpful(reviewId, vote) {
    setHelpfulVotes(prev => ({ ...prev, [reviewId]: prev[reviewId] === vote ? null : vote }));
  }

  return (
    <div className={s.reviewsWrap}>
      {/* ── Rating summary ── */}
      <div className={s.reviewSummaryCard}>
        <div className={s.reviewSummaryLeft}>
          <span className={s.reviewsPill}>Reviews</span>
          <h3 className={s.reviewSummaryTitle}>Our Customer Reviews</h3>
          <p className={s.leaveRatingLabel}>Leave a Rating</p>
          <div className={s.reviewStarRow}>
            {[1, 2, 3, 4, 5].map(n => (
              <span key={n}
                style={{ cursor: 'pointer', color: activeRating >= n ? '#f59e0b' : '#d1d5db', display: 'flex' }}
                onMouseEnter={() => setHover(n)}
                onMouseLeave={() => setHover(0)}
                onClick={() => setUserRating(n)}>
                {Icon.star}
              </span>
            ))}
            {userRating > 0 && <span className={s.ratingHint}>{RATING_LABEL[userRating]}</span>}
          </div>
        </div>

        {totalReviews > 0 && (
          <div className={s.reviewSummaryRight}>
            <div className={s.reviewAvgBox}>
              <span className={s.reviewAvgNum}>{avgRating}</span>
              <div className={s.reviewAvgStars}>
                {[1, 2, 3, 4, 5].map(n => (
                  <span key={n} style={{ color: Math.round(avgRating) >= n ? '#f59e0b' : '#d1d5db' }}>{Icon.star}</span>
                ))}
              </div>
              <span className={s.reviewAvgCount}>{totalReviews} Rating{totalReviews !== 1 ? 's' : ''}</span>
            </div>
            <div className={s.reviewBars}>
              {[5, 4, 3, 2, 1].map((star, i) => {
                const pct = totalReviews > 0 ? Math.round((starCounts[i] / totalReviews) * 100) : 0;
                return (
                  <div className={s.reviewBarRow} key={star}>
                    <span className={s.reviewBarLabel}>{star}</span>
                    <div className={s.reviewBarTrack}>
                      <div className={s.reviewBarFill} style={{ width: `${pct}%` }} />
                    </div>
                    <span className={s.reviewBarPct}>{pct}%</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ── Write / Edit review form ── */}
      <div className={s.reviewFormBox}>
        <h4 className={s.reviewFormTitle}>
          {alreadyReviewed ? 'Your Review for this Chapter' : 'Write a Review'}
        </h4>
        {userRating === 0 && (
          <p className={s.reviewFormHint}>Pick a star rating above, then share a few words about this chapter.</p>
        )}
        <textarea
          className={s.reviewTextarea}
          placeholder="Share your experience with this chapter... (or use Speak below)"
          value={listening ? withLiveText(reviewText, voice.liveText) : reviewText}
          onChange={e => setReviewText(e.target.value)}
          readOnly={listening}
          aria-label="Your review"
          rows={3}
        />
        <div className={s.reviewFormFooter}>
          {submitted && <p className={s.reviewSuccess}>
            {alreadyReviewed ? 'Review updated!' : 'Thank you! Your review has been submitted.'}
          </p>}
          <button className={s.reviewSubmitBtn} onClick={handleSubmit}
            disabled={!userRating || !reviewText.trim() || saving || listening}>
            {saving ? 'Saving…' : alreadyReviewed ? 'Update Review' : 'Submit Review'}
          </button>
        </div>
      </div>

      {/* ── Review list */}
      {loading ? (
        <p className={s.reviewsLoading}>Loading reviews…</p>
      ) : reviews.length === 0 ? (
        <p className={s.reviewsEmpty}>No reviews yet for this chapter. Be the first!</p>
      ) : (
        <>
          <h3 className={s.reviewsListTitle}>Chapter Reviews ({reviews.length})</h3>
          {reviews.map((r) => {
            const name = r.userId?.name || 'Learner';
            const rid  = String(r._id);
            const vote = helpfulVotes[rid];
            return (
              <div key={rid} className={s.reviewCard}>
                <div className={s.reviewAvatar}>{name[0].toUpperCase()}</div>
                <div className={s.reviewBody}>
                  <div className={s.reviewMeta}>
                    <span className={s.reviewName}>{name}</span>
                    <span className={s.reviewAge}>{fmtDate(r.createdAt)}</span>
                    <ReadOneButton reader={reader} itemKey={`review-${rid}`} text={reviewSpeech(r)}
                      label={`Read ${name}'s review aloud`} disabled={listening} />
                  </div>
                  <div className={s.reviewStars}>
                    {[1,2,3,4,5].map(n => (
                      <span key={n} style={{ color: r.rating >= n ? '#f59e0b' : '#d1d5db' }}>{Icon.star}</span>
                    ))}
                  </div>
                  <p className={s.reviewText}>{r.text}</p>
                  <div className={s.reviewHelpfulRow}>
                    <span className={s.reviewHelpfulLabel}>Was this review helpful?</span>
                    <button
                      className={`${s.reviewHelpfulBtn} ${vote === 'up' ? s.reviewHelpfulBtnActive : ''}`}
                      onClick={() => toggleHelpful(rid, 'up')}
                      aria-label="Mark helpful">
                      {Icon.thumbUp}
                    </button>
                    <button
                      className={`${s.reviewHelpfulBtn} ${vote === 'down' ? s.reviewHelpfulBtnActive : ''}`}
                      onClick={() => toggleHelpful(rid, 'down')}
                      aria-label="Mark not helpful">
                      {Icon.thumbDn}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </>
      )}

      <VoiceBar
        voice={voice}
        reader={reader}
        speakLabel="Speak your review"
        draft={reviewText}
        readAllItems={loading ? [] : reviewsToRead}
        readAllLabel={`Read reviews aloud (${reviews.length})`}
        emptyLabel={loading ? 'Loading reviews…' : 'No reviews to read yet.'}
      />
    </div>
  );
}

// ── Topic type detection ──────────────────────────────────────────────────────
function getTopicType(topic) {
  if (!topic) return 'lesson';
  const vt = String(topic.video_type || topic.type || topic.contentType || '').toLowerCase().trim();
  if (vt === 'zoom_link' || vt === 'zoom' || vt === 'live' || vt === 'meeting') return 'zoom';
  if (vt === 'quiz') return 'quiz';
  if (vt === 'assignment') return 'assignment';
  // 'lesson' is the video/watch type
  return 'lesson';
}

// Same order the admin course builder shows: by `order`, and when two topics
// share an order value (older courses were saved with a chapter's lesson and
// quiz both at order 1) lessons come before quizzes, then zoom links, then
// assignments — the builder's tie-break — instead of the server's
// alphabetical-by-title fallback. Array.sort is stable, so remaining ties keep
// the server's order, as the builder does.
const TOPIC_TYPE_RANK = { lesson: 0, quiz: 1, zoom: 2, assignment: 3 };
function compareTopics(a, b) {
  return ((a.order ?? 9999) - (b.order ?? 9999))
    || ((TOPIC_TYPE_RANK[getTopicType(a)] ?? 0) - (TOPIC_TYPE_RANK[getTopicType(b)] ?? 0));
}

function getTopicIcon(topic, isActive) {
  const type = getTopicType(topic);
  if (type === 'zoom')       return Icon.camera;
  if (type === 'quiz')       return Icon.clipCheck;
  if (type === 'assignment') return Icon.fileDown;
  return isActive ? Icon.pause : Icon.play;
}

/** Tells the server the learner joined a Zoom session / finished homework (used by reports). */
function recordTopicActivity(kind, courseId, topicId) {
  if (!courseId || !topicId) return;
  apiServiceHandler('POST', `topic-activity/${kind}`, { courseId, topicId: String(topicId) }).catch(() => {});
}

// ── ZoomPanel ─────────────────────────────────────────────────────────────────
function ZoomPanel({ topic, courseId, onContinue }) {
  const link = topic.videoUrl || topic.zoom_link || topic.zoomUrl || topic.link || '';
  const rawTime = topic.zoom_time || topic.scheduled_at || topic.start_time || null;

  function fmtZoomTime(d) {
    if (!d) return null;
    const dt = new Date(d);
    if (isNaN(dt.getTime())) return null;
    return dt.toLocaleString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  }

  const displayTime = fmtZoomTime(rawTime);

  return (
    <div className={s.zoomPanel}>
      <div className={s.zoomMeta}>
        <p className={s.zoomMetaRow}>
          <span className={s.zoomMetaLabel}>Topic:</span>{' '}{topic.title}
        </p>
        {displayTime && (
          <p className={s.zoomMetaRow}>
            <span className={s.zoomMetaLabel}>Time:</span>{' '}{displayTime}
          </p>
        )}
      </div>
      {link ? (
        <a href={link} target="_blank" rel="noopener noreferrer" className={s.zoomJoinBtn}
          onClick={() => recordTopicActivity('zoom-join', courseId, topic._id)}>
          <svg viewBox="0 0 20 20" fill="currentColor" width="15" height="15" style={{flexShrink:0}}>
            <path d="M2 6a2 2 0 012-2h6a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zm12.553 1.106A1 1 0 0014 8v4a1 1 0 00.553.894l2 1A1 1 0 0018 13V7a1 1 0 00-1.447-.894l-2 1z"/>
          </svg>
          Join The Zoom Meeting
        </a>
      ) : (
        <p className={s.panelNote}>Zoom link will be available when the session goes live.</p>
      )}
      {onContinue && (
        <button className={s.panelBtn} onClick={onContinue} style={{ marginTop: 16 }}>
          Continue
        </button>
      )}
    </div>
  );
}

// ── QuizPanel ─────────────────────────────────────────────────────────────────
const QuizIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="32" height="32">
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>
  </svg>
);

function ResultCircle({ passed, s }) {
  if (passed) {
    return (
      <div className={s.circleWrap}>
        <div className={`${s.circle} ${s.circlePassed}`}>
          <svg viewBox="0 0 48 48" fill="none" width="52" height="52">
            <circle cx="24" cy="24" r="22" stroke="#16a34a" strokeWidth="3" fill="#dcfce7" />
            <path d="M14 24l7 7 13-13" stroke="#16a34a" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <div className={`${s.circleRing} ${s.circleRingPassed}`} />
      </div>
    );
  }
  return (
    <div className={s.circleWrap}>
      <div className={`${s.circle} ${s.circleFailed}`}>
        <svg viewBox="0 0 48 48" fill="none" width="52" height="52">
          <circle cx="24" cy="24" r="22" stroke="#dc2626" strokeWidth="3" fill="#fee2e2" />
          <path d="M16 16l16 16M32 16L16 32" stroke="#dc2626" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      </div>
      <div className={`${s.circleRing} ${s.circleRingFailed}`} />
    </div>
  );
}

const QRowCheckIcon = (
  <svg viewBox="0 0 20 20" fill="none" width="13" height="13">
    <path d="M4 10l4 4 8-8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const QRowXIcon = (
  <svg viewBox="0 0 20 20" fill="none" width="12" height="12">
    <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

// Start screen summary of the quiz's rules (from its builder settings).
function QuizRulesNote({ settings }) {
  const items = [`Pass mark: ${settings.passingGrade}%`];
  const t = settings.timeLimitSeconds;
  if (t > 0) items.push(t < 60 ? `Time limit: ${t}s` : `Time limit: ${Math.round(t / 60)} min`);
  if (settings.attemptsAllowed > 0) items.push(`Attempts allowed: ${settings.attemptsAllowed}`);
  if (settings.maxQuestions > 0) items.push(`Answer at least ${settings.maxQuestions} questions`);
  return <p className={s.quizRulesNote}>{items.join(' · ')}</p>;
}

function QuizVideoBlockedNote() {
  return (
    <p className={s.quizBlockedNote}>
      A lesson video from this course is playing in another tab or device.
      Pause it to start the quiz.
    </p>
  );
}

// isPassed: passed before. extraAttemptUsed: the one attempt allowed after passing is used
// (the quiz is then closed). bestScore: the learner's best score so far. lessonsWatched:
// every lesson video of the chapter is watched to 100% (needed before the quiz can start).
function QuizPanel({ topic, chapterTitle, chapterNo = 0, onQuizPass, onQuizAttempt, attemptCount = 0, isPassed = false, extraAttemptUsed = false, bestScore = null, lessonsWatched = true, lessonWatchedPct = 0, onContinue, onActiveChange, videoBlocked = false, onVideoConflict, onWatchLesson }) {
  // The quiz's own rules from the course builder's Settings tab.
  const qSettings = normalizeQuizSettings(topic.quizSettings);
  const timeLimit = qSettings.timeLimitSeconds; // 0 = no limit
  const attemptsLeft = qSettings.attemptsAllowed > 0
    ? Math.max(0, qSettings.attemptsAllowed - attemptCount)
    : Infinity;
  // Before a pass the quiz's "Attempts allowed" applies; after it, exactly one more attempt.
  const quizClosed = isPassed && extraAttemptUsed;
  const outOfAttempts = isPassed ? quizClosed : attemptsLeft <= 0;
  // Whether the quiz has enough selected questions to be taken at all (checked by the server).
  const [availability, setAvailability] = useState(null); // null = checking; { available, required, message }
  const blockMessage = availability?.message || '';
  const canStart = lessonsWatched && !outOfAttempts && availability !== null && !blockMessage;
  const finalScoreText = bestScore != null ? `${bestScore}%` : 'your best score';
  const [phase,       setPhase]       = useState('start');
  const [checkingLock, setCheckingLock] = useState(false);
  const [cancelNotice, setCancelNotice] = useState(false); // quiz was cancelled by a lesson video playing elsewhere
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [questions,   setQuestions]   = useState([]);
  const [currentIdx,  setCurrentIdx]  = useState(0);
  const [answers,     setAnswers]     = useState({});   // qId -> { transcript, status }
  // qId -> speech recorded but not yet submitted, kept while the learner moves with
  // Previous / Next so it's still there on return. Never sent: only "Submit Answer" counts.
  const draftsRef = useRef({});
  const [quizElapsed, setQuizElapsed] = useState(0); // seconds spent on this attempt
  const [submitError, setSubmitError] = useState('');
  const [evalResult,   setEvalResult]   = useState(null);

  // Checked whenever the start screen is shown.
  useEffect(() => {
    if (phase !== 'start') return undefined;
    let stale = false;
    apiServiceHandler('GET', `quiz-attempt/availability?topicId=${topic._id}&t=${Date.now()}`)
      .then(res => { if (!stale) setAvailability(res?.data ?? res); })
      .catch(() => { if (!stale) setAvailability({ message: 'This quiz could not be checked. Please reload the page.' }); });
    return () => { stale = true; };
  }, [phase, topic._id]);

  // While a quiz is being taken the rest of the course is read-only — tell the
  // page so it can lock lesson playback and navigation.
  const quizActive = phase === 'loading' || phase === 'question' || phase === 'evaluating';
  useEffect(() => {
    onActiveChange?.(quizActive);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizActive]);
  useEffect(() => () => onActiveChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  // No refreshing mid-quiz: F5 / Ctrl+F5 / Ctrl+R / Ctrl+Shift+R (Cmd+R on Mac)
  // are swallowed, and the browser's own reload/close asks for confirmation.
  useEffect(() => {
    if (!quizActive) return;
    const onKeyDown = (e) => {
      const key = String(e.key || '').toLowerCase();
      if (key === 'f5' || ((e.ctrlKey || e.metaKey) && key === 'r')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [quizActive]);

  // A lesson video of this course started playing in another tab/device while
  // the quiz was running — the latest activity wins, so the quiz is abandoned.
  function cancelForVideo() {
    setPhase(p => (p === 'question' || p === 'loading' ? 'start' : p));
    setAnswers({}); setCurrentIdx(0); setQuizElapsed(0); setEvalResult(null);
    draftsRef.current = {};
    resetVoiceInput?.('');
    setCancelNotice(true);
  }

  // Same browser: the page hears the video start instantly over BroadcastChannel.
  // (Not while evaluating — the answers are already submitted.)
  useEffect(() => {
    if (videoBlocked && (phase === 'question' || phase === 'loading')) cancelForVideo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoBlocked]);

  // Hold the account-wide lock (other tabs/devices) for as long as the quiz runs.
  // The server answers { cancelled: true } once a video has started elsewhere.
  useEffect(() => {
    const cid = String(topic.courseId?._id || topic.courseId || '');
    if (!quizActive || !cid) return;
    const beat = () => apiServiceHandler('POST', 'quiz-attempt/lock', { courseId: cid, topicId: topic._id, ownerId: TAB_ID })
      .then(res => {
        const data = res?.data ?? res;
        if (data?.cancelled && phaseRef.current !== 'evaluating') cancelForVideo();
      })
      .catch(() => { /* next heartbeat retries */ });
    beat();
    broadcastLock('quiz', cid, true);
    const iv = setInterval(beat, QUIZ_LOCK_HEARTBEAT_MS);
    return () => {
      clearInterval(iv);
      apiServiceHandler('POST', 'quiz-attempt/unlock', { courseId: cid, ownerId: TAB_ID })
        .catch(() => { /* the lock lapses on its own without heartbeats */ });
      broadcastLock('quiz', cid, false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizActive]);
  const {
    transcript, setTranscript,
    isRecording, recordTime, micError, isTranscribing,
    startRecording, stopRecording, reset: resetVoiceInput, clear: clearVoiceInput, usesFallback,
    liveText, maxRecordingSeconds,
  } = useVoiceAnswer();
  const answersRef     = useRef({});
  answersRef.current   = answers;
  // Typing instead of speaking (QA C2) — kept for the whole quiz once chosen.
  const [typing, setTyping] = useState(false);

  // A lesson video of this course playing in another tab/device blocks the
  // quiz. The page's poll can be up to ~10s stale, so check live before the
  // quiz starts (and takes its own lock).
  async function isVideoPlayingElsewhere() {
    const cid = String(topic.courseId?._id || topic.courseId || '');
    if (!cid) return false;
    setCheckingLock(true);
    try {
      const { video } = await fetchCourseLocks(cid);
      if (video) onVideoConflict?.();
      return video;
    } catch {
      return false; // don't strand the learner on a network hiccup
    } finally {
      setCheckingLock(false);
    }
  }

  async function beginRetake() {
    if (!canStart) return;
    if (videoBlocked || await isVideoPlayingElsewhere()) return;
    setSubmitError('');
    draftsRef.current = {};
    setAnswers({}); setCurrentIdx(0); setQuizElapsed(0); setEvalResult(null); setPhase('question');
  }

  async function startQuiz() {
    if (!canStart) return;
    if (videoBlocked || await isVideoPlayingElsewhere()) return;
    setCancelNotice(false);
    setSubmitError('');
    setPhase('loading');
    try {
      // forLearner=true opts into the server's aptitude-level-weighted question selection
      // (see quiz_question.service.js listQuestionsForLearner) instead of the full admin pool.
      const res = await apiServiceHandler('GET', `quiz-questions/list?quizId=${topic._id}&forLearner=true&t=${Date.now()}`); // t: every attempt gets a fresh draw (defeats the GET cache)
      const qs  = toArr(res);
      if (qs.length === 0) { setPhase('empty'); return; }
      // Every question selected for the quiz, already in random order.
      setQuestions(qs);
      setCurrentIdx(0);
      setAnswers({});
      draftsRef.current = {};
      setEvalResult(null);
      setQuizElapsed(0);
      if (phaseRef.current !== 'loading') return; // cancelled while loading
      setPhase('question');
    } catch { setPhase('empty'); }
  }

  // Quiz clock: counts up; with a Time Limit set, the quiz auto-submits when it runs out.
  const quizTimeLeft = timeLimit > 0 ? Math.max(0, timeLimit - quizElapsed) : null;
  useEffect(() => {
    if (phase !== 'question') return;
    if (timeLimit > 0 && quizElapsed >= timeLimit) { handleTimeExpired(); return; }
    const t = setTimeout(() => setQuizElapsed(n => n + 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, quizElapsed]);

  // Quiz Auto Start: open straight into the questions (not after a pass, and
  // only while attempts remain). Only on first open, not after a cancel.
  const autoStartedRef = useRef(false);
  useEffect(() => {
    if (autoStartedRef.current || !availability) return;
    autoStartedRef.current = true;
    if (qSettings.quizAutoStart && !isPassed && canStart) startQuiz();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availability]);

  // Reset mic + restore the submitted answer (or unsubmitted draft) on question
  // change (timer continues across questions)
  useEffect(() => {
    if (phase !== 'question') return;
    stopRecording();
    const q     = questions[currentIdx];
    const qKey  = q ? String(q._id) : '';
    const saved = q ? answersRef.current[qKey] : null;
    resetVoiceInput(saved?.transcript || draftsRef.current[qKey] || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIdx, phase]);

  function fmtSecs(n) {
    const h = Math.floor(n / 3600);
    const mm = String(Math.floor((n % 3600) / 60)).padStart(2, '0');
    const ss = String(n % 60).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  // Time's up → submit now; every pending question is marked "Skipped".
  function handleTimeExpired() {
    stopRecording();
    submitQuiz(questions, answersForTimeUp(questions, answersRef.current));
  }

  function submitAnswer() {
    stopRecording();
    const qId = String(questions[currentIdx]._id);
    const newAnswers = { ...answers, [qId]: { status: 'answered', transcript } };
    setAnswers(newAnswers);
    moveToNextOpen(newAnswers);
  }

  // "Skip question": no answer for now; it can still be answered before the quiz is submitted.
  function skipQuestion() {
    stopRecording();
    const qId = String(questions[currentIdx]._id);
    draftsRef.current = { ...draftsRef.current, [qId]: '' };
    const newAnswers = withSkipped(answers, qId);
    setAnswers(newAnswers);
    moveToNextOpen(newAnswers);
  }

  function toggleTyping() {
    stopRecording();
    setTyping(t => !t);
  }

  // After an answer: on to the next unanswered question, wrapping round to the
  // first unanswered one after the last question. The quiz is never submitted on its
  // own here — the learner presses "Finish & Submit Quiz".
  function moveToNextOpen(answersMap) {
    const next = nextUnansweredCycling(questions, answersMap, currentIdx);
    if (next !== -1) setCurrentIdx(next);
    // else: no other question is open — stay here
  }

  // Previous / Next (and the All-questions list) move through every question in
  // order, answered ones included (shown read-only). Unsubmitted speech on the
  // question being left is kept as a draft.
  function goToQuestion(idx) {
    if (idx < 0 || idx >= questions.length || idx === currentIdx) return;
    stopRecording();
    const qId = String(questions[currentIdx]._id);
    if (answers[qId]?.status !== 'answered') {
      draftsRef.current = { ...draftsRef.current, [qId]: transcript };
    }
    setCurrentIdx(idx);
  }

  async function submitQuiz(qs, allAnswers) {
    setPhase('evaluating');
    try {
      const payload = {
        topicId:   topic._id,
        courseId:  topic.courseId  || undefined,
        chapterId: topic.chapterId || undefined,
        answers: qs.map(q => ({
          questionId:   q._id,
          userAnswer:   allAnswers[String(q._id)]?.transcript || '',
          status:       allAnswers[String(q._id)]?.status     || 'skipped',
        })),
        timeTakenSec: quizElapsed,
      };
      const res    = await apiServiceHandler('POST', 'quiz-attempt/submit', payload);
      const result = res?.data || res;
      setEvalResult(result);
      onQuizAttempt?.(String(topic._id), result);
      if (result?.passed) onQuizPass?.(String(topic._id));
      setPhase('results');
    } catch (err) {
      // e.g. no attempts left (403) — back to the start screen with the reason.
      setSubmitError(err?.response?.data?.message || 'Your quiz could not be submitted. Please try again.');
      setPhase('start');
    }
  }

  // ── Start / Loading ──────────────────────────────────────────
  if (phase === 'start' || phase === 'loading') {
    return (
      <div className={s.panelInner}>
        <div className={s.panelIcon} style={{ background: '#fef9e7', color: '#d97706' }}>{QuizIcon}</div>
        <h3 className={s.panelTitle}>{topic.title}</h3>
        <p className={s.panelSub}>
          {!lessonsWatched
            ? (attemptCount > 0 && !isPassed
              // After a failed attempt the lesson video has to be watched again, from the start.
              ? `You did not pass this quiz. Watch the complete lesson video of this chapter once more${lessonWatchedPct > 0 ? ` (${lessonWatchedPct}% watched so far)` : ''}, to the end (100%), to try the quiz again.`
              : (lessonWatchedPct > 0
                ? `You've watched ${lessonWatchedPct}% of this chapter's lesson video. Watch it to the end (100%) to unlock this quiz.`
                : 'Watch the lesson video of this chapter to 100% to unlock this quiz.'))
            : quizClosed
              ? `Quiz complete. Your final score is ${finalScoreText} — the better of your two attempts.`
              : isPassed
                ? `You passed with ${finalScoreText}. You can take this quiz one more time to improve your score — the better of the two scores counts.`
                : 'Complete this quiz to test your understanding of the chapter'}
        </p>
        <div className={s.startBtns}>
          {!lessonsWatched && onWatchLesson ? (
            <button className={s.panelBtn} onClick={onWatchLesson} disabled={phase === 'loading' || checkingLock}>
              Watch Lesson
            </button>
          ) : (
            <>
              {!quizClosed && (
                <button className={s.panelBtn} onClick={startQuiz} disabled={phase === 'loading' || checkingLock || videoBlocked || !canStart}>
                  {phase === 'loading' ? 'Loading…' : checkingLock || !availability ? 'Checking…' : isPassed ? 'Improve Score' : attemptCount > 0 ? 'Re-Take Quiz' : 'Start Quiz'}
                </button>
              )}
              {onWatchLesson && (
                <button className={s.panelBtnOutline} onClick={onWatchLesson} disabled={phase === 'loading' || checkingLock}>
                  Re-watch Lesson
                </button>
              )}
            </>
          )}
        </div>
        {videoBlocked && <QuizVideoBlockedNote />}
        {cancelNotice && !videoBlocked && (
          <p className={s.quizBlockedNote}>
            Your quiz was cancelled because a lesson video of this course was played.
            Start the quiz again when you&apos;re ready.
          </p>
        )}
        {submitError && <p className={s.quizBlockedNote}>{submitError}</p>}
        {lessonsWatched && !quizClosed && blockMessage && (
          <p className={s.quizBlockedNote} role="alert">{blockMessage}</p>
        )}
        {!quizClosed && <QuizRulesNote settings={qSettings} />}
        {!lessonsWatched ? null : isPassed ? (
          !quizClosed && (
            <p className={s.attemptNote}>
              This is your one extra attempt. Only a submitted quiz counts — if you leave it before
              submitting, you can come back and take it later.
            </p>
          )
        ) : outOfAttempts ? (
          <p className={s.quizBlockedNote}>
            You&apos;ve used all {qSettings.attemptsAllowed} attempt{qSettings.attemptsAllowed === 1 ? '' : 's'} for this quiz.
          </p>
        ) : attemptCount > 0 && (
          <p className={s.attemptNote}>
            This will be your {ordinal(attemptCount + 1)} attempt at this quiz
            {Number.isFinite(attemptsLeft) ? ` (${attemptsLeft} left)` : ''}
          </p>
        )}
      </div>
    );
  }

  // ── Empty ────────────────────────────────────────────────────
  if (phase === 'empty') {
    return (
      <div className={s.panelInner}>
        <div className={s.panelIcon} style={{ background: '#fef9e7', color: '#d97706' }}>{QuizIcon}</div>
        <h3 className={s.panelTitle}>{topic.title}</h3>
        <p className={s.panelSub}>No questions have been selected for this quiz yet.</p>
        <button className={s.panelBtn} onClick={() => setPhase('start')}>Go Back</button>
      </div>
    );
  }

  // ── Evaluating ───────────────────────────────────────────────
  if (phase === 'evaluating') {
    return (
      <div className={s.quizEvaluating}>
        <div className={s.quizEvalSpinner}/>
        <h3 className={s.quizEvalTitle}>Evaluating Your Answers…</h3>
        <p className={s.quizEvalSub}>AI is reviewing your responses. This may take a moment.</p>
      </div>
    );
  }

  // ── Results ──────────────────────────────────────────────────
  if (phase === 'results') {
    const score       = evalResult?.totalScore ?? 0;
    const passed      = evalResult?.passed     ?? false;
    const evaluated   = evalResult?.answers    ?? [];
    const timeTaken   = quizElapsed;
    const passMark    = evalResult?.passingGrade ?? qSettings.passingGrade;
    const timeTakenStr = `${Math.floor(timeTaken / 60)}m ${timeTaken % 60}s`;
    const correctCount = evaluated.filter(a => a.status !== 'skipped' && a.maxScore > 0 && (a.aiScore / a.maxScore) * 100 >= 60).length;
    const chapterLabel  = chapterTitle ? `${chapterTitle} — ${topic.title}` : topic.title;

    return (
      <div className={s.resultWrap}>

        {/* Score card */}
        <div className={s.resultCard}>
          <div className={s.resultTopBar}>
            <h2 className={s.resultTitle}>Quiz Result</h2>
            <span className={`${s.resultBadge} ${passed ? s.badgePassed : s.badgeFailed}`}>
              {passed ? `Passed — ${score}%` : `Failed — ${score}%`}
            </span>
          </div>

          <div className={s.resultBody}>
            <ResultCircle passed={passed} s={s} />
            <h3 className={`${s.outcomeText} ${passed ? s.outcomePassed : s.outcomeFailed}`}>
              {passed ? 'Quiz Passed!' : 'Quiz Failed'}
            </h3>
            <p className={s.chapterLabel}>{chapterLabel}</p>

            <div className={s.resStatsRow}>
              <div className={s.resStat}>
                <span className={s.resStatVal}>{score}%</span>
                <span className={s.resStatLbl}>Final Score</span>
              </div>
              <div className={s.resStat}>
                <span className={s.resStatVal}>{correctCount}/{evaluated.length}</span>
                <span className={s.resStatLbl}>Correct</span>
              </div>
              <div className={s.resStat}>
                <span className={s.resStatVal}>{timeTakenStr}</span>
                <span className={s.resStatLbl}>Time Taken</span>
              </div>
            </div>

            <p className={s.threshold}>Pass Threshold: {passMark}%</p>
          </div>
        </div>

        {/* Per-question breakdown */}
        {evaluated.length > 0 && (
          <div className={s.breakdownSection}>
            <p className={s.breakdownMeta}>My Progress</p>
            <h3 className={s.breakdownTitle}>Question Breakdown</h3>

            <div className={s.qList}>
              {evaluated.map((a, i) => {
                const skipped = a.status === 'skipped';
                const pct     = a.maxScore > 0 ? Math.round((a.aiScore / a.maxScore) * 100) : 0;
                const isWrong = skipped || pct < 60;
                return (
                  <div key={i} className={`${s.qRow} ${isWrong ? s.qRowWrong : ''}`}>
                    <span className={`${s.qIconCircle} ${isWrong ? s.qIconWrong : s.qIconOk}`}>
                      {isWrong ? QRowXIcon : QRowCheckIcon}
                    </span>
                    <div className={s.qContent}>
                      <p className={s.qText}>Q{i + 1} - {a.questionText}</p>
                      {skipped ? (
                        <span className={s.qSkipped}>Skipped</span>
                      ) : a.userAnswer ? (
                        <p className={s.qAnswerText}>{a.userAnswer}</p>
                      ) : null}
                      {a.aiFeedback && <p className={s.qFeedback}>{a.aiFeedback}</p>}
                    </div>
                    <span className={`${s.qScorePill} ${isWrong ? s.qScorePillWrong : s.qScorePillOk}`}>
                      {skipped ? '—' : `${pct}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className={s.resultBtns}>
          {canStart && (
            <button className={s.panelBtn} onClick={beginRetake} disabled={checkingLock || videoBlocked}>
              {checkingLock ? 'Checking…' : isPassed ? 'Improve Score' : 'Re-Take Quiz'}
            </button>
          )}
          {!passed && !isPassed && !lessonsWatched && !outOfAttempts && onWatchLesson && (
            <button className={s.panelBtn} onClick={onWatchLesson}>Watch the Lesson Again</button>
          )}
          {passed && onContinue && (
            <button className={s.panelBtn} onClick={onContinue}>
              Continue
            </button>
          )}
        </div>
        {!passed && !isPassed && !lessonsWatched && !outOfAttempts && (
          <p className={s.attemptNote}>
            To try again, watch the complete lesson video of this chapter once more, to the end (100%).
          </p>
        )}
        {videoBlocked && <QuizVideoBlockedNote />}
        {quizClosed ? (
          <p className={s.attemptNote}>
            Your final score for this quiz is {finalScoreText} — the better of your two attempts. This quiz is now closed.
          </p>
        ) : isPassed ? (
          <p className={s.attemptNote}>
            You can take this quiz one more time to improve your score — the better of the two scores counts.
          </p>
        ) : !passed && (!outOfAttempts ? (
          <p className={s.attemptNote}>
            Re-taking will be your {ordinal(attemptCount + 1)} attempt at this quiz
            {Number.isFinite(attemptsLeft) ? ` (${attemptsLeft} left)` : ''}
          </p>
        ) : (
          <p className={s.quizBlockedNote}>
            You&apos;ve used all {qSettings.attemptsAllowed} attempt{qSettings.attemptsAllowed === 1 ? '' : 's'} for this quiz.
          </p>
        ))}
      </div>
    );
  }

  // ── Question ─────────────────────────────────────────────────
  const q          = questions[currentIdx];
  const total      = questions.length;
  const qId        = String(q._id);
  const savedAns   = answers[qId];
  const isAnswered = savedAns?.status === 'answered';
  const isSkipped  = savedAns?.status === 'skipped';
  const answeredCount = questions.filter(qq => isQuestionAnswered(answers, qq)).length;
  // The quiz's minimum; the learner may answer every question before submitting.
  const required   = Math.min(availability?.required || total, total);
  const canSubmitQuiz = answeredCount >= required;
  const hasSpeech  = !!String(transcript || '').trim();
  // No moving while the mic is on or speech is being transcribed — the text
  // would otherwise land on the wrong question.
  const navLocked  = isRecording || isTranscribing;
  const navLockTip = navLocked ? 'Stop recording first' : undefined;

  return (
    <div className={s.quizVoiceWrap}>
      {/* Header bar */}
      <div className={s.quizVoiceHeader}>
        <div className={s.quizVoiceHeaderLeft}>
          <span className={s.quizVoiceTitle}>{chapterNo > 0 ? `QUIZ: Chapter ${chapterNo}` : 'QUIZ'}</span>
          <span className={s.quizVoiceSep}>\</span>
          <span className={s.quizVoiceTag}>
            <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13">
              <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd"/>
            </svg>
            Voice Enabled
          </span>
        </div>
        <div className={s.quizVoiceStats}>
          {!qSettings.hideQuizTime && (
            <>
              <div className={s.quizVoiceStat}>
                <span className={s.quizVoiceStatLbl}>{quizTimeLeft === null ? 'Time' : 'Time left'}</span>
                <span className={s.quizVoiceStatVal}
                  style={{ color: quizTimeLeft !== null && quizTimeLeft <= 60 ? '#dc2626' : undefined }}>
                  {fmtSecs(quizTimeLeft === null ? quizElapsed : quizTimeLeft)}
                </span>
              </div>
            </>
          )}
          {!qSettings.hideQuestionNumber && (
            <>
              {/* Divider only between two visible stats */}
              {!qSettings.hideQuizTime && <div className={s.quizVoiceStatDivider}/>}
              <div className={s.quizVoiceStat}>
                <span className={s.quizVoiceStatLbl}>Q. No</span>
                <span className={s.quizVoiceStatVal}>Q{currentIdx + 1}/{total}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Question Layout = All questions: every question listed; the
          highlighted one is shown below, any other can be picked. */}
      {qSettings.questionLayout === 'all' && (
        <ol className={s.quizAllList}>
          {questions.map((qq, i) => {
            const done = answers[String(qq._id)]?.status === 'answered';
            const isCurrent = i === currentIdx;
            return (
              <li key={String(qq._id)}>
                <button type="button"
                  className={`${s.quizAllItem} ${isCurrent ? s.quizAllItemCurrent : ''} ${done ? s.quizAllItemDone : ''}`}
                  disabled={isCurrent || navLocked}
                  onClick={() => goToQuestion(i)}>
                  {!qSettings.hideQuestionNumber && <span className={s.quizAllNum}>Q{i + 1}</span>}
                  <span className={s.quizAllText}>{qq.question}</span>
                  <span className={s.quizAllStatus}>{done ? 'Answered' : isCurrent ? 'Answering' : answers[String(qq._id)]?.status === 'skipped' ? 'Skipped' : 'Pending'}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {/* Question */}
      <div className={s.quizVoiceBody}>
        <p className={s.quizVoiceQuestion}>&ldquo;{q.question}&rdquo;</p>
        <p className={s.quizScoringTags}>
          Speech-To-Text &middot; Semantic Scoring &middot; Partial Credit Enabled
        </p>

        {/* Answer area */}
        <div className={s.quizVoiceAnswerBox}>
          {isSkipped && !isAnswered && (
            <p className={s.quizMicPrompt} role="status">You skipped this question — you can still answer it before the quiz is submitted.</p>
          )}
          {typing && !isAnswered ? (
            <TypedAnswerBox id={`quiz-answer-${qId}`} value={transcript || ''} onChange={setTranscript} disabled={isTranscribing} />
          ) : (
          <div className={s.quizTranscriptArea}>
            {isAnswered ? (
              <span>{savedAns.transcript || <em>No answer recorded.</em>}</span>
            ) : (transcript || liveText) ? (
              <span>
                {transcript}
                {liveText && <span className={s.quizLivePreview}>{transcript ? ' ' : ''}{liveText}</span>}
              </span>
            ) : (
              <span className={s.quizTranscriptPlaceholder}>Your answer will appear here as you speak…</span>
            )}
          </div>
          )}

          {!isAnswered && (
            <div className={s.quizClearRow}>
              <button
                type="button"
                className={s.quizClearBtn}
                onClick={clearVoiceInput}
                disabled={!hasSpeech && !isRecording && !isTranscribing}
                title="Clear your answer and record again"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13" aria-hidden="true">
                  <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd"/>
                </svg>
                Clear
              </button>
            </div>
          )}

          {isAnswered ? (
            <div className={s.quizAnsweredBadge}>
              <svg viewBox="0 0 20 20" fill="currentColor" width="14" height="14">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd"/>
              </svg>
              Answer submitted — read only
            </div>
          ) : typing ? null : (
            <div className={s.quizMicRow}>
              <button
                className={`${s.quizMicCircleBtn} ${isRecording ? s.quizMicActive : ''}`}
                onClick={() => isRecording ? stopRecording() : startRecording()}
                disabled={isTranscribing}
                title={isRecording ? 'Stop recording' : 'Start recording'}
              >
                <svg viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
                  <path fillRule="evenodd" d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z" clipRule="evenodd"/>
                </svg>
              </button>
              <div className={s.quizWaveform}>
                {isRecording
                  ? [0,1,2,3,4,5,6,7].map(i => (
                      <span key={i} className={s.quizWaveBar} style={{ animationDelay: `${i * 80}ms` }}/>
                    ))
                  : [0,1,2,3,4,5,6,7].map(i => (
                      <span key={i} className={s.quizWaveBarStatic}/>
                    ))
                }
              </div>
              <span className={s.quizMicPrompt}>
                {isTranscribing
                  ? 'Transcribing your answer…'
                  : isRecording
                  ? (usesFallback ? 'Recording · Tap Mic To Stop And Transcribe…' : 'Tap Mic To Stop · Speak Clearly In Hindi Or English…')
                  : 'Tap Mic To Start · Speak Your Answer…'}
              </span>
              <span className={s.quizMicTimer}>{fmtSecs(recordTime)} / {fmtSecs(maxRecordingSeconds)}</span>
            </div>
          )}

          {micError && !typing && <p className={s.quizMicError}>{micError}</p>}
          {!isAnswered && <AnswerModeToggle typing={typing} onToggle={toggleTyping} disabled={isTranscribing} />}
        </div>
      </div>

      <p className={s.quizProgressNote} role="status">
        Answered {answeredCount} of {total}.{' '}
        {canSubmitQuiz
          ? (answeredCount < total ? 'You can submit the quiz now, or answer more questions first.' : 'You can submit the quiz now.')
          : `Answer at least ${required} to submit the quiz (${required - answeredCount} more).`}
      </p>

      {/* Footer */}
      <div className={s.quizVoiceFooter}>
        <button type="button" className={s.quizNavBtn}
          onClick={() => goToQuestion(currentIdx - 1)}
          disabled={currentIdx === 0 || navLocked} title={navLockTip}>
          ← Previous
        </button>
        <button type="button" className={s.quizNavBtn}
          onClick={() => goToQuestion(currentIdx + 1)}
          disabled={currentIdx >= total - 1 || navLocked} title={navLockTip}>
          Next →
        </button>
        {!isAnswered && (
          <button
            type="button"
            className={s.quizSubmitAnswerBtn}
            onClick={submitAnswer}
            disabled={navLocked || !hasSpeech}
            title={!hasSpeech ? (typing ? 'Type your answer first' : 'Record or type your answer first') : undefined}
          >
            Submit Answer
          </button>
        )}
        {canSubmitQuiz && (
          <button
            type="button"
            className={s.quizFinishBtn}
            onClick={() => submitQuiz(questions, answers)}
            disabled={navLocked || (!isAnswered && hasSpeech)}
            title={!isAnswered && hasSpeech ? 'Submit or clear your current answer first' : navLockTip}
          >
            Finish &amp; Submit Quiz
          </button>
        )}
      </div>
    </div>
  );
}

/** Homework is done only once a reviewer approved it (or it was marked done before videos were required). */
const isAssignmentDone = rec => Boolean(rec) && (rec.review?.status === 'approved' || (!rec.submission && !rec.review));

// ── AssignmentPanel ───────────────────────────────────────────────────────────
// 1. Download the assignment. 2. Upload videos of the finished work — one at a time,
//    each ≤ 800 MB; "add more" by uploading again. 3. A super admin or the learner's store
//    owner reviews them: "complete" finishes the homework (the chapter can then complete),
//    "re-upload" rejects this attempt and reopens the upload for the next one (the rejected
//    attempt stays below as history). Until it is approved the chapter stays open.
const fmtShortDate = d => (d ? formatDate(d) : '');

/** One uploaded video: details, the reviewer's comment, and Play (loads and plays inline). */
function SubmittedVideoTile({ recordId, video, latest, courseId, topicId, canDelete, onDeleted }) {
  const [url, setUrl] = useState('');
  const [state, setState] = useState('idle'); // idle | loading | ready | error
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  async function remove() {
    setDeleting(true); setError('');
    try {
      const res = await apiServiceHandler('POST', 'topic-activity/assignment-video-delete', { courseId, topicId, video: video.n });
      toast.success(res?.message || 'Video deleted.');
      onDeleted?.(res?.data);
    } catch (err) {
      setError(err?.response?.data?.message || err?.message || 'Could not delete the video.');
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  }
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function play() {
    setState('loading'); setError('');
    try { setUrl(await loadSubmissionVideo(recordId, video.n)); setState('ready'); }
    catch (err) { setError(err.message); setState('error'); }
  }
  // Newest comment first, oldest last
  const comments = videoComments(video).filter(cm => cm.note).reverse();
  return (
    <li className={s.vidTile}>
      <div className={`${s.vidStage} ${state === 'ready' ? s.vidStageLive : ''}`}>
        {state !== 'ready' && (
          <>
            <span className={s.vidStageNum}>Video {video.n}{latest ? ' · Latest' : ''}</span>
            <span className={s.vidStageSize}>{formatBytes(video.size)}</span>
          </>
        )}
        {state === 'ready'
          ? <video className={s.vidPlayer} src={url} controls autoPlay playsInline controlsList="nodownload noplaybackrate noremoteplayback" disablePictureInPicture onPlay={pauseOtherVideos} />
          : (
            <button type="button" className={s.vidPlay} onClick={play}
              disabled={state === 'loading' || video.status === 'processing'} aria-label={`Play video ${video.n}`}>
              <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" /></svg>
              {/* MOV/AVI/MKV uploads are converted to MP4 on the server first (a few minutes). */}
              <span>{video.status === 'processing' ? 'Preparing video…' : state === 'loading' ? 'Loading…' : 'Play video'}</span>
            </button>
          )}
      </div>
      <div className={s.vidInfo}>
        <div className={s.vidTop}>
          <span className={s.vidLabel}>
            <svg className={s.vidFileIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="14" rx="2.5" /><path d="M16 10.5 21 7.5v9l-5-3" /></svg>
            <span className={s.vidFileName} title={video.originalName}>{video.originalName || `Video ${video.n}`}</span>
            {video.decision && (
              <span className={`${s.vidDecision} ${video.decision.status === 'approved' ? s.vidDecisionOk : s.vidDecisionBad}`}
                title={video.decision.reviewerName ? `by ${video.decision.reviewerName}` : undefined}>
                {video.decision.status === 'approved' ? 'Approved' : 'Re-upload requested'}
              </span>
            )}
          </span>
          <span className={s.vidTopRight}>
            <span className={s.vidMeta}>{fmtShortDate(video.uploadedAt)}</span>
            {canDelete && !confirming && (
              <button type="button" data-action="delete" className={s.vidDelete} title="Delete video"
                aria-label={`Delete video ${video.n}`} onClick={() => setConfirming(true)}>
                <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" /></svg>
              </button>
            )}
          </span>
        </div>
        {confirming && (
          <div className={s.vidConfirm} role="alertdialog" aria-label={`Delete video ${video.n}?`}>
            <span>Delete Video {video.n}? {video.n <= 1 && latest ? 'Your assignment will have no video until you upload one.' : 'This can\u2019t be undone.'}</span>
            <div className={s.vidConfirmBtns}>
              <button type="button" className={s.vidConfirmCancel} onClick={() => setConfirming(false)} disabled={deleting}>Cancel</button>
              <button type="button" className={s.vidConfirmDelete} onClick={remove} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete'}</button>
            </div>
          </div>
        )}
        {error && <span className={s.vidError}>{error}</span>}
        {comments.length > 0 && (
          <ul className={s.vidComments} aria-label="Comments">
            {comments.map((cm, i) => (
              <li key={i} className={s.vidCommentsItem}>
                <span className={s.vidCommentsHead}>
                  Comment <em>by</em> <strong>{cm.reviewerName || 'Reviewer'}</strong>{cm.reviewedAt && <> <em>on</em> {formatDayDate(cm.reviewedAt)}</>}
                </span>
                <p className={s.vidCommentsText}>{cm.note}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/** One "choose a video → Upload" row. After a successful upload it shows the file with a tick. */
function UploadRow({ courseId, topicId, onUploaded }) {
  const [file,      setFile]      = useState(null);
  const [error,     setError]     = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress,  setProgress]  = useState(0);
  const [doneName,  setDoneName]  = useState('');
  const inputRef = useRef(null);

  function pickFile(e) {
    const f = e.target.files?.[0] || null;
    e.target.value = '';
    if (!f) return;
    const problem = checkSubmissionFile(f);
    setFile(problem ? null : f);
    setError(problem);
  }

  async function upload() {
    if (!file || uploading) return;
    setUploading(true); setProgress(0); setError('');
    try {
      const saved = await uploadAssignmentVideo({ courseId, topicId, file, onProgress: setProgress });
      setDoneName(`${file.name} · ${formatBytes(file.size)}`);
      setFile(null);
      onUploaded(saved);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  if (doneName) {
    return (
      <li className={s.upItem}>
        <div className={s.upDoneRow}>
          <span className={s.upTick} aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" clipRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" /></svg>
          </span>
          <span className={s.upDoneName} title={doneName}>{doneName}</span>
          <span className={s.upDoneTag}>Uploaded</span>
        </div>
      </li>
    );
  }
  return (
    <li className={s.upItem}>
      <input ref={inputRef} type="file" accept={SUBMISSION_ACCEPT} className={s.subInput} onChange={pickFile} disabled={uploading} />
      <div className={s.upRow}>
        <button type="button" className={s.upPick} onClick={() => inputRef.current?.click()} disabled={uploading}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
          </svg>
          <span className={s.upPickText} title={file?.name || ''}>{file ? `${file.name} · ${formatBytes(file.size)}` : 'Choose a video…'}</span>
        </button>
        <button type="button" className={`${s.panelBtn} ${s.upBtn}${(!file || uploading) ? ` ${s.panelBtnDisabled}` : ''}`} onClick={upload} disabled={!file || uploading}>
          {uploading ? `Uploading… ${progress}%` : 'Upload'}
        </button>
      </div>
      {uploading && (
        <div className={s.subProgress} role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
          <span style={{ width: `${progress}%` }} />
        </div>
      )}
      {error && <p className={s.subError} role="alert">{error}</p>}
    </li>
  );
}

const DECISION_LABEL = { approved: 'Approved', reupload: 'Re-upload requested' };

/**
 * Earlier attempts of the homework, newest first (the newest one open): the reviewer's
 * decision with note, reviewer and date, and that attempt's videos with their comments.
 * Read-only — reviewed videos are kept as history.
 */
function AttemptHistory({ recordId, topicId, courseId, attempts }) {
  return (
    <section className={`${s.asgSection} ${s.attHist}`} aria-labelledby={`hist-h-${topicId}`}>
      <h4 id={`hist-h-${topicId}`} className={`${s.asgHeading} ${s.vidSectionTitle}`}>
        Earlier attempts <span className={s.vidCount}>{attempts.length}</span>
      </h4>
      {attempts.map((a, i) => {
        const last = a.reviews[a.reviews.length - 1];
        return (
          <details key={a.n} className={s.attItem} open={i === 0}>
            <summary className={s.attSummary}>
              <span>Attempt {a.n}</span>
              <span className={`${s.attPill} ${last?.status === 'approved' ? s.attPillOk : s.attPillBad}`}>{DECISION_LABEL[last?.status] || 'Replaced'}</span>
              <span className={s.attMeta}>{a.videos.length} video{a.videos.length === 1 ? '' : 's'}</span>
            </summary>
            {a.reviews.length > 0 && (
              <ul className={s.attDecisions} aria-label={`Reviewer's decision on attempt ${a.n}`}>
                {a.reviews.map((r, j) => (
                  <li key={j} className={s.attDecision}>
                    <span className={s.attDecisionHead}>
                      <strong>{DECISION_LABEL[r.status] || r.status}</strong> by {r.reviewerName || 'Reviewer'}
                      {reviewerRoleLabel(r.reviewerRole) ? ` (${reviewerRoleLabel(r.reviewerRole)})` : ''}
                      {r.reviewedAt ? ` on ${formatDayDate(r.reviewedAt)}` : ''}
                    </span>
                    {r.note && <p className={s.attDecisionNote}>“{r.note}”</p>}
                  </li>
                ))}
              </ul>
            )}
            {a.videos.length > 0 && (
              <ul className={s.vidGrid}>
                {[...a.videos].reverse().map(v => (
                  <SubmittedVideoTile key={`${v.n}-${v.uploadedAt}`} recordId={recordId} video={v} latest={false}
                    courseId={courseId} topicId={topicId} canDelete={false} />
                ))}
              </ul>
            )}
          </details>
        );
      })}
    </section>
  );
}

// lessonsWatched: every lesson video of the chapter is watched to 100% — needed before the
// assignment opens (an assignment already sent or approved stays open).
function AssignmentPanel({ topic, courseId, record, onSubmitted, continueLabel, onContinue, lessonsWatched = true, lessonWatchedPct = 0, onWatchLesson }) {
  const [downloading, setDownloading] = useState(false);
  const attachment = Array.isArray(topic.attachments) && topic.attachments.length > 0 ? topic.attachments[0] : null;
  const fileUrl  = attachment?.url || topic.videoUrl || topic.file_url || topic.fileUrl || '';
  const fileName = attachment?.name || (fileUrl ? fileUrl.split('/').pop() : 'assignment');
  const reviewStatus = record?.review?.status || '';
  const isDone   = isAssignmentDone(record);
  // Attempts: a rejection opens the next attempt (upload again); earlier attempts are history.
  const attempt  = currentAttemptOf(record);
  const videos   = Array.isArray(record?.videos) ? currentAttemptVideos(record) : (record?.submission ? [{ n: 1, ...record.submission }] : []);
  const history  = pastAttempts(record);
  const lastRejection = [...(record?.reviews || [])].reverse().find(r => r.status === 'reupload') || (reviewStatus === 'reupload' ? record.review : null);
  const needsReupload = !isDone && (record?.state ? record.state === 'rejected' : reviewStatus === 'reupload');
  const waiting  = videos.length > 0 && !isDone && !needsReupload; // sent, not reviewed yet
  // "How many videos can upload?" — per attempt (a rejection gives a fresh allowance)
  const limit    = videoLimitOf(topic);
  const left     = Math.max(0, limit - videos.length);
  const atLimit  = left === 0;
  // Upload rows: one "choose → Upload" row; "+ Add More" adds the next once it is uploaded.
  // They belong to one attempt: a new attempt starts again with one empty row.
  const [rowsState, setRowsState] = useState({ attempt, list: [{ id: 1, uploaded: false }] });
  const rows = rowsState.attempt === attempt ? rowsState.list : [{ id: 1, uploaded: false }];
  const setRows = fn => setRowsState(prev => ({ attempt, list: fn(prev.attempt === attempt ? prev.list : [{ id: 1, uploaded: false }]) }));
  const allRowsUploaded = rows.every(r => r.uploaded);
  const addRow = () => setRows(prev => [...prev, { id: (prev[prev.length - 1]?.id || 0) + 1, uploaded: false }]);
  const rowUploaded = (id, saved) => {
    setRows(prev => prev.map(r => (r.id === id ? { ...r, uploaded: true } : r)));
    onSubmitted?.(String(topic._id), saved);
  };

  async function handleDownload() {
    if (!fileUrl || downloading) return;
    setDownloading(true);
    const fullUrl = secureMediaUrl(fileUrl, await getMediaToken())
      || (fileUrl.startsWith('http') ? fileUrl : `${API_URL}${fileUrl}`);
    try {
      // The file is served only with the sign-in cookies (server middleware/mediaAuth.js).
      const response = await fetch(fullUrl, { credentials: fullUrl.startsWith(API_URL) ? 'include' : 'same-origin' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl; a.download = fileName;
      document.body.appendChild(a); a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(fullUrl, '_blank', 'noopener,noreferrer');
    } finally {
      setDownloading(false);
    }
  }

  // (only before anything was ever sent — a re-upload after a rejection stays open)
  if (!lessonsWatched && !isDone && videos.length === 0 && history.length === 0) {
    return (
      <div className={`${s.panelInner} ${s.assignPanel}`}>
        <div className={s.panelIcon} style={{ background: '#f1f5f9', color: '#64748b' }}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="32" height="32" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/>
          </svg>
        </div>
        <h3 className={s.panelTitle}>{topic.title}</h3>
        <p className={s.panelSub}>
          {lessonWatchedPct > 0
            ? `You've watched ${lessonWatchedPct}% of this chapter's lesson video. Watch it to the end (100%) to unlock this assignment.`
            : 'Watch the lesson video of this chapter to 100% to unlock this assignment.'}
        </p>
        {onWatchLesson && (
          <div className={s.startBtns}>
            <button type="button" className={s.panelBtn} onClick={onWatchLesson}>Watch Lesson</button>
          </div>
        )}
      </div>
    );
  }

  // Where the learner is: 1 Download → 2 Upload → 3 Review
  const hasSent = videos.length > 0;
  const stepState = [
    hasSent || isDone ? 'done' : 'active',
    isDone || (hasSent && !needsReupload) ? 'done' : 'active',
    isDone ? 'done' : needsReupload ? 'warn' : waiting ? 'active' : 'todo',
  ];
  const stepLabels = [
    ['Download', 'Get the assignment file'],
    [needsReupload ? 'Upload again' : 'Upload', 'Send a video of your work'],
    [needsReupload ? 'Re-upload requested' : isDone ? 'Approved' : 'Review', 'Your instructor checks it'],
  ];
  const chip = isDone ? { label: 'Approved', cls: s.asgChipGood }
    : needsReupload ? { label: 'Re-upload needed', cls: s.asgChipWarn }
      : waiting ? { label: 'Waiting for review', cls: s.asgChipWait }
        : { label: 'Not submitted', cls: s.asgChipIdle };

  return (
    <div className={`${s.panelInner} ${s.assignPanel}`}>
      <header className={s.asgHeader}>
        <span className={`${s.asgHeaderIcon} ${isDone ? s.asgIconGood : waiting ? s.asgIconWait : needsReupload ? s.asgIconWarn : ''}`} aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="26" height="26">
            <path d="M8 3h6l5 5v11a2 2 0 01-2 2H8a2 2 0 01-2-2V5a2 2 0 012-2z" /><path d="M14 3v5h5M9 13h6M9 17h4" />
          </svg>
        </span>
        <div className={s.asgHeaderText}>
          <span className={s.asgKicker}>Assignment{attempt > 1 ? ` · Attempt ${attempt}` : ''}</span>
          <h3 className={s.asgTitle}>{topic.title}</h3>
        </div>
        <span className={`${s.asgChip} ${chip.cls}`}>{chip.label}</span>
      </header>

      <ol className={s.asgStepper} aria-label="Assignment progress">
        {stepLabels.map(([name, hint], i) => (
          <li key={name} className={`${s.asgStepItem} ${s[`asgStep_${stepState[i]}`]}`} aria-current={stepState[i] === 'active' || stepState[i] === 'warn' ? 'step' : undefined}>
            <span className={s.asgStepDot} aria-hidden="true">{stepState[i] === 'done' ? '✓' : stepState[i] === 'warn' ? '!' : i + 1}</span>
            <span className={s.asgStepText}><strong>{name}</strong><small>{hint}</small></span>
          </li>
        ))}
      </ol>

      {/* ── Status ── */}
      {isDone && (
        <div className={s.assignComplete} role="status">
          <strong>Assignment complete</strong>
          <span>
            {reviewStatus === 'approved'
              ? `Your instructor approved this assignment — this ${continueLabel === 'Continue' ? 'topic' : 'chapter'} is now complete.`
              : 'This assignment is complete.'}
          </span>
          {reviewStatus === 'approved' && record.review.note && <span className={s.assignCompleteNote}>“{record.review.note}”{record.review.reviewerName ? ` — ${record.review.reviewerName}` : ''}</span>}
        </div>
      )}
      {waiting && (
        <div className={s.assignWaiting} role="status">
          <strong>Waiting for review</strong>
          <span>Your {videos.length === 1 ? 'video has' : `${videos.length} videos have`} been sent. The chapter will be completed once your instructor marks the assignment as complete{atLimit ? '.' : ' — you can still upload more videos below.'}</span>
        </div>
      )}
      {needsReupload && (
        <div className={s.reuploadNote} role="alert">
          <strong>Re-upload requested — please upload your video again</strong>
          {lastRejection?.note ? <span>“{lastRejection.note}”</span> : <span>Your reviewer asked for a new video of this assignment. Check the comments on your earlier videos below.</span>}
          {lastRejection?.reviewerName && (
            <small>
              — {lastRejection.reviewerName}{reviewerRoleLabel(lastRejection.reviewerRole) ? ` (${reviewerRoleLabel(lastRejection.reviewerRole)})` : ''}
              {lastRejection.reviewedAt ? `, ${fmtShortDate(lastRejection.reviewedAt)}` : ''}
            </small>
          )}
          <small>Upload a new video below — this will be attempt {attempt}.</small>
        </div>
      )}

      <div className={`${s.asgGrid} ${isDone ? s.asgGridSingle : ''}`}>
      {/* ── Download the assignment: text left, button right ── */}
      <div className={s.dlCard}>
        <span className={s.dlIcon} aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" /><path strokeLinecap="round" strokeLinejoin="round" d="M12 11v6m0 0l-3-3m3 3l3-3" /></svg>
        </span>
        <div className={s.dlText}>
          <span className={s.dlTitle}>Download the assignment</span>
          <span className={s.dlFile} title={fileUrl ? fileName : ''}>{fileUrl ? fileName : 'Your instructor has not added the assignment file yet.'}</span>
        </div>
        <button type="button" className={`${s.dlBtn}${(!fileUrl || downloading) ? ` ${s.panelBtnDisabled}` : ''}`} onClick={handleDownload} disabled={!fileUrl || downloading}>
          <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" /></svg>
          {downloading ? 'Downloading…' : 'Download'}
        </button>
      </div>

      {/* ── Upload Assignment Videos: one video per row; "+ Add More" for the next ── */}
      {!isDone && (
        <section className={s.asgSection} aria-labelledby={`up-h-${topic._id}`}>
          <h4 id={`up-h-${topic._id}`} className={s.asgHeading}>Upload Assignment Videos</h4>
          {!atLimit && (
            <p className={s.asgHint}>
              Choose one video ({SUBMISSION_UPLOAD_NOTE}, max size <strong>{MAX_SUBMISSION_LABEL}</strong> per video) and click Upload.
              {limit > 1 ? ' Use “+ Add More” to upload the next one.' : ''}
              {' '}You can upload <strong>{limit} video{limit === 1 ? '' : 's'}</strong> {attempt > 1 ? `for this attempt (attempt ${attempt})` : 'for this assignment'}{left < limit ? ` — ${left} left` : ''}.
            </p>
          )}
          {atLimit ? (
            <p className={s.panelNote}>
              You have uploaded {limit === 1 ? 'the video' : `all ${limit} videos`} allowed for this attempt. Your instructor will review {limit === 1 ? 'it' : 'them'} soon.
            </p>
          ) : (
            <>
              <ul className={s.upList}>
                {rows.map(r => (
                  <UploadRow key={r.id} courseId={courseId} topicId={String(topic._id)} onUploaded={saved => rowUploaded(r.id, saved)} />
                ))}
              </ul>
              {left > 1 && (
                <button type="button" className={s.addMoreBtn} onClick={addRow} disabled={!allRowsUploaded}
                  title={allRowsUploaded ? 'Add another video' : 'Upload the chosen video first'}>
                  + Add More
                </button>
              )}
            </>
          )}
        </section>
      )}

      </div>

      {/* ── Section 2: the videos already uploaded (two columns) ── */}
      {videos.length > 0 && (
        <section className={`${s.vidSection} ${s.asgSection}`} aria-labelledby={`vid-h-${topic._id}`}>
          <h4 id={`vid-h-${topic._id}`} className={`${s.asgHeading} ${s.vidSectionTitle}`}>
            {history.length > 0 ? `Attempt ${attempt} — your videos` : 'Your uploaded videos'} <span className={s.vidCount}>{videos.length}</span>
          </h4>
          <ul className={s.vidGrid}>
            {[...videos].reverse().map(v => (
              <SubmittedVideoTile key={`${v.n}-${v.uploadedAt}`} recordId={String(record._id)} video={v} latest={v.n === videos[videos.length - 1]?.n}
                courseId={courseId} topicId={String(topic._id)} canDelete={!isDone && !needsReupload}
                onDeleted={saved => onSubmitted?.(String(topic._id), saved)} />
            ))}
          </ul>
        </section>
      )}

      {/* ── Earlier attempts: their videos, comments and the reviewer's decision (read-only) ── */}
      {history.length > 0 && (
        <AttemptHistory recordId={String(record._id)} topicId={String(topic._id)} courseId={courseId} attempts={history} />
      )}

      {isDone && continueLabel && (
        <div className={s.assignBtnRow}>
          <button type="button" className={s.panelBtn} onClick={onContinue}>{continueLabel}</button>
        </div>
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function CourseDetailPage({ params }) {
  const { courseId } = use(params);
  const router   = useRouter();

  const [course,       setCourse]       = useState(null);
  useLearnerCrumb(course?.title); // top bar: "<learner> / <course title>"
  const [courseDeleted, setCourseDeleted] = useState(false); // deleted by the super admin: can't be opened
  const [accessEnded,  setAccessEnded]  = useState(''); // the server's "Your access … ended on <date>." (403)
  const [access,       setAccess]       = useState(() => accessStatus(null)); // validity shown in the header
  const [chapters,     setChapters]     = useState([]);
  const [topics,       setTopics]       = useState([]);
  const [reviewStats,  setReviewStats]  = useState({ avgRating: 0, total: 0 });
  const [activeChId,   setActiveChId]   = useState(null);
  const [activeTopId,  setActiveTopId]  = useState(null);
  const [expanded,     setExpanded]     = useState({});
  const [activeTab,    setActiveTab]    = useState('overview');
  const [playing,      setPlaying]      = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [loading,      setLoading]      = useState(true);
  const [notes,           setNotes]           = useState([]);
  const [progressMap,     setProgressMap]     = useState({}); // topicId -> progress record
  const [coursePercent,   setCoursePercent]   = useState(0);  // course progress % — the server's figure
  const [quizPassedMap,   setQuizPassedMap]   = useState({}); // topicId -> true if any attempt passed
  const [quizAttemptCounts, setQuizAttemptCounts] = useState({}); // topicId -> number of attempts made
  // After a quiz is passed the learner gets ONE more attempt to improve the score; the
  // better of the two counts and the quiz then closes (server: quiz_attempts/quiz_rules.js).
  const [quizAfterPassCounts, setQuizAfterPassCounts] = useState({}); // topicId -> attempts submitted after the first pass
  const [quizBestScores, setQuizBestScores] = useState({}); // topicId -> best score (%)
  const [assignDoneMap,   setAssignDoneMap]   = useState({}); // topicId -> submission record once the homework is done
  const [pendingAdvanceFrom, setPendingAdvanceFrom] = useState(null); // topicId just completed
  const [completion, setCompletion] = useState(null); // permanent certificate record (server), or null
  const [returnToQuiz, setReturnToQuiz] = useState(null); // { chIdx, chId, topId } — quiz to reopen after "Watch Lesson"
  const [playCommand, setPlayCommand] = useState({ n: 0, topicId: null, toggle: false }); // sidebar play-icon requests
  const [quizInProgress, setQuizInProgress] = useState(false); // a quiz is being taken — course is read-only
  const [remoteQuizActive, setRemoteQuizActive] = useState(false); // ...in another tab or device
  const [videoResetSignal, setVideoResetSignal] = useState(0); // bumped when a quiz starts elsewhere — rewinds the lesson
  const [remoteVideoActive, setRemoteVideoActive] = useState(false); // a lesson video plays in another tab/device — quizzes blocked
  const ownQuizActiveRef = useRef(false);
  const [videoDurMap,     setVideoDurMap]     = useState({}); // topicId -> actual duration seconds
  const [enrolledCount,   setEnrolledCount]   = useState(0); // distinct learners assigned this course, across all orgs

  const user = useSelector(selectUser);
  // Lesson videos need a short-lived media token (server/middleware/mediaAuth.js).
  const [mediaToken, refreshMediaToken] = useMediaToken();
  // The video URL is fixed per lesson so the background token refresh never
  // reloads a playing video; it only changes if the server rejects the token.
  const videoUrlRef = useRef({ key: '', url: null });
  const [videoUrlNonce, setVideoUrlNonce] = useState(0);
  const videoRetryRef = useRef('');
  const watermarkText = [user?.name, user?.email].filter(Boolean).join(' · ');
  // Course builder → Autoplay Next Lesson (on unless the super admin set the course to "normal").
  const autoplayNext = course?.autoplay_next !== false;
  async function handleVideoSourceError(rawVid) {
    // One retry per lesson + token: fetch a fresh token and rebuild the URL.
    const k = `${rawVid}|${videoUrlNonce}`;
    if (videoRetryRef.current === k) return;
    videoRetryRef.current = k;
    await refreshMediaToken();
    setVideoUrlNonce(n => n + 1);
  }
  const userId = user ? String(user._id || user.id || '') : '';

  useEffect(() => {
    clearGetCache();
    if (!courseId) return;
    let cancelled = false;

    async function load() {
      try {
        // Everything the player needs on open comes in one request (server/learner_bundle):
        // course, chapters, topics, review stats, my progress / quiz attempts / homework /
        // certificate, the enrolled count, the quiz & video locks and — for a course with an
        // aptitude test — my aptitude attempts. Timestamp defeats apiServiceHandler's 60s cache.
        let bundleError = null;
        const bundleRes = await apiServiceHandler('GET', `learner-bundle/course/${courseId}?t=${Date.now()}`).catch((err) => { bundleError = err; return null; });
        if (cancelled) return;
        // Access to this course has ended: the page shows the server's message instead.
        if (isAccessEndedError(bundleError)) setAccessEnded(accessErrorMessage(bundleError));
        const bundle = bundleRes?.data;
        setAccess(accessStatus(bundle?.access?.expiresAt));
        const [courseRes, chRes, topRes, statsRes, progRes, quizRes, assignRes, activityRes, attemptRes] = coursePlayerResponses(bundle);
        const completionRec = bundle?.completion?._id ? bundle.completion : null;
        if (isCourseDeletedError(bundlePieceError(bundle, 'course'))) setCourseDeleted(true);

        // The first lock check rides on the bundle; the poll (below) takes over from there.
        // Without it (bundle failed) ask the lock endpoint, as the poll used to on open.
        const locks = bundle?.locks ? otherTabLocks(bundle.locks) : await fetchCourseLocks(courseId).catch(() => null);
        if (cancelled) return;
        if (locks && !ownQuizActiveRef.current) {
          setRemoteQuizActive(locks.quiz);
          setRemoteVideoActive(locks.video);
        }

        const courseData  = courseRes?.data ?? courseRes;

        // Safety net: if this course requires an aptitude test and the learner
        // hasn't taken it yet (e.g. they navigated here directly by URL, bypassing
        // the course list's "Resume" gating), send them there first.
        const aptitudeSelectedIds = Array.isArray(courseData?.aptitudeSelectedQuestionIds)
          ? courseData.aptitudeSelectedQuestionIds
          : [];
        if (courseData?.aptitudeEnabled && aptitudeSelectedIds.length > 0) {
          const priorAttempts = toArr(attemptRes);
          if (priorAttempts.length === 0) {
            router.replace(`/learner/courses/${courseId}/aptitude-test`);
            return;
          }
        }

        const chapterList = toArr(chRes);
        const topicList   = toArr(topRes);
        const stats       = statsRes?.data ?? statsRes;

        setEnrolledCount(Number(assignRes?.data?.learners) || 0);
        const progData    = progRes?.data ?? progRes;

        setCourse(courseData);
        setCompletion(completionRec);
        setChapters(chapterList);
        setTopics(topicList);
        if (stats?.total !== undefined) setReviewStats(stats);
        if (Array.isArray(progData?.topics)) {
          const map = {};
          progData.topics.forEach(p => { map[String(p.topicId)] = p; });
          setProgressMap(map);
        }
        setCoursePercent(Number(progData?.overallPercent) || 0);

        // Build quiz-passed map from historical attempts
        const attempts = toArr(quizRes);
        if (attempts.length > 0) {
          const qmap = {};
          const counts = {};
          const afterPass = {};
          const best = {};
          // Oldest first, so attempts made after the first pass can be counted.
          [...attempts]
            .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
            .forEach(a => {
              const tid = String(a.topicId?._id || a.topicId || '');
              if (!tid) return;
              counts[tid] = (counts[tid] || 0) + 1;
              if (qmap[tid]) afterPass[tid] = (afterPass[tid] || 0) + 1;
              if (a.passed) qmap[tid] = true;
              best[tid] = Math.max(best[tid] ?? 0, Number(a.totalScore) || 0);
            });
          setQuizPassedMap(qmap);
          setQuizAttemptCounts(counts);
          setQuizAfterPassCounts(afterPass);
          setQuizBestScores(best);
        }

        // Homework is done once the server has the learner's submission (a video; older records may have none)
        setAssignDoneMap(Object.fromEntries((activityRes?.data || [])
          .filter(a => a.type === 'assignment_done').map(a => [String(a.topicId), a])));

        if (chapterList.length > 0) {
          // Always start on the first chapter (it is always unlocked)
          const firstId     = String(chapterList[0]._id || '');
          setActiveChId(firstId);
          setExpanded({ [firstId]: true });
          const firstTopics = topicList
            .filter(t => String(t.chapterId?._id || t.chapterId || '') === firstId)
            .sort(compareTopics);
          if (firstTopics.length > 0) setActiveTopId(String(firstTopics[0]._id || ''));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [courseId]);

  async function handleVideoProgress({ topicId, courseId: cid, watchedSeconds, durationSeconds, lastPosition }) {
    try {
      const res = await apiServiceHandler('POST', 'progress/update', {
        topicId, courseId: cid, watchedSeconds, durationSeconds, lastPosition,
      });
      const record = res?.data ?? res;
      if (record?.topicId) {
        setProgressMap(prev => ({ ...prev, [String(record.topicId)]: record }));
      }
    } catch { /* silent */ }
  }

  // Fetch notes whenever the active topic changes — runs independently of which tab is open
  useEffect(() => {
    if (!courseId || !activeTopId) return;
    let cancelled = false;
    async function loadNotes() {
      try {
        const params = [`courseId=${courseId}`];
        if (activeChId)  params.push(`chapterId=${activeChId}`);
        if (activeTopId) params.push(`topicId=${activeTopId}`);
        const res = await apiServiceHandler('GET', `note/list?${params.join('&')}`);
        if (!cancelled) setNotes(toArr(res));
      } catch { /* silent */ }
    }
    loadNotes();
    return () => { cancelled = true; };
  }, [courseId, activeChId, activeTopId]);

  // Group topics by chapterId, in the order the admin course builder shows them
  const topicsByChapter = {};
  for (const t of topics) {
    const cid = String(t.chapterId?._id || t.chapterId || '');
    if (!topicsByChapter[cid]) topicsByChapter[cid] = [];
    topicsByChapter[cid].push(t);
  }
  for (const cid of Object.keys(topicsByChapter)) topicsByChapter[cid].sort(compareTopics);

  const activeTopic   = topics.find(t => String(t._id) === activeTopId);
  const activeChapter = chapters.find(c => String(c._id) === activeChId);

  // ── Chapter gating ────────────────────────────────────────────────────────
  // Chapters open in order. Inside an open chapter the lesson videos come first: the
  // quiz and assignments unlock once every lesson video is watched to 100%. A chapter
  // is complete — and the next one opens — only when its lessons are watched, its quiz
  // is passed and its assignments are approved by the store owner / super admin.
  // Finished chapters stay open, later ones stay locked. Once the certificate is
  // earned every chapter is open, for good.
  function isChapterComplete(chIdx) {
    // A chapter that was never unlocked can't be "complete" — without this, a
    // later locked chapter with no quiz of its own would still count as done
    // (nothing to gate on) and incorrectly cascade to unlock the chapter after
    // it, even though the learner never actually reached it.
    if (!isChapterUnlocked(chIdx)) return false;
    const ch = chapters[chIdx];
    if (!ch) return false;
    return chapterTodo(chIdx).length === 0;
  }
  // What is still left before this chapter is complete, in plain words (empty = complete).
  function chapterTodo(chIdx) {
    const ch = chapters[chIdx];
    if (!ch) return [];
    const left = (topicsByChapter[String(ch._id)] || []).filter(t => !isTopicDone(t));
    const has = (type) => left.some(t => getTopicType(t) === type);
    const assignments = left.filter(t => getTopicType(t) === 'assignment');
    const sent = assignments.filter(t => { const r = assignDoneMap[String(t._id)]; return Boolean(r?.submission || r?.videos?.length) && r?.review?.status !== 'reupload'; });
    const todo = [];
    if (has('lesson')) todo.push('watch the lesson video to 100%');
    if (has('quiz')) todo.push('pass the quiz');
    if (sent.length < assignments.length) todo.push('upload your assignment');
    if (sent.length > 0) todo.push('wait for your assignment to be approved');
    return todo;
  }
  // The first chapter before `chIdx` that is not complete yet (what blocks `chIdx`).
  function firstIncompleteChapter(chIdx) {
    for (let i = 0; i < chIdx; i += 1) if (!isChapterComplete(i)) return i;
    return Math.max(0, chIdx - 1);
  }
  // "Finish Chapter 1 first: watch …, pass the quiz and upload your assignment."
  function chapterTodoMessage(chIdx) {
    const todo = chapterTodo(chIdx);
    if (todo.length === 0) return '';
    const list = todo.length === 1 ? todo[0] : `${todo.slice(0, -1).join(', ')} and ${todo[todo.length - 1]}`;
    return `Complete ${chapters[chIdx]?.title || `Chapter ${chIdx + 1}`} first — ${list}.`;
  }
  function isChapterUnlocked(chIdx) {
    // `completion` (the server's certificate record), not courseFullyComplete:
    // that is derived from isChapterComplete, which calls back into this function.
    if (completion) return chIdx >= 0 && chIdx < chapters.length;
    return chIdx === 0 || isChapterComplete(chIdx - 1);
  }

  // Once every chapter is complete the certificate is earned. The certificate is
  // permanent: once the server holds a completion record the course stays complete
  // and every chapter stays open, including chapters the admin added afterwards.
  const allChaptersDone = chapters.length > 0
    && chapters.some(ch => (topicsByChapter[String(ch._id)] || []).length > 0)
    && chapters.every((_, i) => isChapterComplete(i));
  const courseFullyComplete = !!completion || allChaptersDone;
  const completedChapterIds = completedChapterIdSet(completion);
  // A chapter the admin added after this learner earned the certificate.
  const isChapterAddedAfterCompletion = (ch) => !!completion && !completedChapterIds.has(String(ch._id));

  // First time every chapter is done: record the certificate on the server.
  const recordingCompletionRef = useRef(false);
  useEffect(() => {
    if (!allChaptersDone || completion || recordingCompletionRef.current || !courseId) return;
    recordingCompletionRef.current = true;
    recordCourseCompletion(courseId).then(rec => {
      if (rec) setCompletion(rec);
      else recordingCompletionRef.current = false; // retry on the next change
    });
  }, [allChaptersDone, completion, courseId]);

  // "My Progress" is the server's course progress % (server/progress/course_progress.js) —
  // the same figure My Courses, reports and certificates show — not a sum worked out here.
  // Ask for it again whenever a lesson, quiz or assignment of this course is saved as done.
  const savedDoneCount = topics.filter(t => isTopicDone(t) && !progressMap[String(t._id)]?.optimistic).length;
  const savedDoneCountRef = useRef(null);
  useEffect(() => {
    if (loading || !courseId) return;
    const previous = savedDoneCountRef.current;
    savedDoneCountRef.current = savedDoneCount;
    if (previous === null || previous === savedDoneCount) return; // first count: the bundle's figure is current
    let cancelled = false;
    fetchCourseProgressPercent(courseId).then(pct => { if (!cancelled && pct !== null) setCoursePercent(pct); });
    return () => { cancelled = true; };
  }, [savedDoneCount, loading, courseId]);

  // Whether the learner can open this chapter and use its topics right now: any
  // unlocked chapter (finished ones included), except while a quiz is in progress.
  function isChapterInteractive(chIdx) {
    return !quizInProgress && !remoteQuizActive && isChapterUnlocked(chIdx);
  }

  function handleDurationLoad(topicId, secs) {
    if (topicId && secs > 0) setVideoDurMap(prev => ({ ...prev, [topicId]: secs }));
  }

  // ── Topics ────────────────────────────────────────────────────────────────
  // A topic is "done" when: a lesson's video is watched (a lesson without a video has
  // nothing to watch), a quiz is passed, an assignment is approved; a zoom session has
  // no completion signal, so it counts as done.
  function isTopicDone(topic) {
    const topId = String(topic._id);
    const tType = getTopicType(topic);
    if (tType === 'zoom')       return true;
    if (tType === 'quiz')       return quizPassedMap[topId] === true;
    if (tType === 'assignment') return isAssignmentDone(assignDoneMap[topId]);
    if (!topic.videoUrl)        return true;
    return progressMap[topId]?.completed === true;
  }
  // Every topic of an unlocked chapter is available — no order inside a chapter.
  function isTopicUnlocked(chIdx, topId) {
    if (!isChapterUnlocked(chIdx)) return false;
    const ch = chapters[chIdx];
    if (!ch) return false;
    const chTopics = topicsByChapter[String(ch._id)] || [];
    return chTopics.some(t => String(t._id) === String(topId));
  }

  function handleQuizPass(topicId) {
    setQuizPassedMap(prev => ({ ...prev, [topicId]: true }));
  }

  // A submitted quiz (onQuizPass follows for a pass, so quizPassedMap still shows whether
  // it was passed BEFORE this attempt — i.e. whether this was the extra attempt).
  function handleQuizAttempt(topicId, result) {
    setQuizAttemptCounts(prev => ({ ...prev, [topicId]: (prev[topicId] || 0) + 1 }));
    if (quizPassedMap[topicId] === true) {
      setQuizAfterPassCounts(prev => ({ ...prev, [topicId]: (prev[topicId] || 0) + 1 }));
    }
    // A failed attempt: the server made this chapter's lesson videos unwatched again, so the
    // learner watches the complete lesson video once more before the next attempt.
    if (result?.rewatchRequired) {
      const ch = chapters.find(c => (topicsByChapter[String(c._id)] || []).some(t => String(t._id) === String(topicId)));
      const lessons = (topicsByChapter[String(ch?._id)] || []).filter(t => getTopicType(t) === 'lesson' && t.videoUrl);
      setProgressMap(prev => {
        const next = { ...prev };
        lessons.forEach(t => { next[String(t._id)] = { ...(prev[String(t._id)] || {}), topicId: String(t._id), completed: false, percentage: 0, watchedSeconds: 0, lastPosition: 0 }; });
        return next;
      });
    }
    const score = Number(result?.totalScore);
    if (Number.isFinite(score)) setQuizBestScores(prev => ({ ...prev, [topicId]: Math.max(prev[topicId] ?? 0, score) }));
  }

  // A chapter's quiz and assignments open only once every lesson video of that chapter has been
  // watched to 100% (lessons without a video have nothing to watch). Always true once the
  // course is complete.
  function chapterLessonsWatched(quizTopId) {
    return chapterLessonsLeft(quizTopId).length === 0;
  }
  // The chapter's lesson videos not yet watched to the end (none once the course is complete).
  function chapterLessonsLeft(quizTopId) {
    if (courseFullyComplete) return [];
    const ch = chapters.find(c => (topicsByChapter[String(c._id)] || []).some(t => String(t._id) === String(quizTopId)));
    if (!ch) return [];
    return (topicsByChapter[String(ch._id)] || [])
      .filter(t => getTopicType(t) === 'lesson' && t.videoUrl && !isTopicDone(t));
  }
  // How far the learner has watched the first lesson still to finish (0–99), for the quiz screen.
  function chapterLessonWatchedPct(quizTopId) {
    const left = chapterLessonsLeft(quizTopId);
    if (left.length === 0) return 100;
    return Math.min(99, Math.floor(Number(progressMap[String(left[0]._id)]?.percentage) || 0));
  }

  // After the learner's video upload: it now waits for review — nothing completes or moves on yet.
  function handleAssignmentSubmitted(topicId, saved) {
    setAssignDoneMap(prev => ({ ...prev, [topicId]: saved || prev[topicId] || { topicId } }));
  }

  // What comes after this topic: another topic in the chapter, the next chapter, or nothing.
  function nextStepLabel(topicId) {
    const chIdx = chapters.findIndex(c => String(c._id) === activeChId);
    if (chIdx === -1) return null;
    const chTopics = topicsByChapter[String(chapters[chIdx]._id)] || [];
    const idx = chTopics.findIndex(t => String(t._id) === String(topicId));
    if (idx !== -1 && idx + 1 < chTopics.length) return 'Continue';
    return chIdx + 1 < chapters.length ? 'Continue Next Chapter' : null;
  }

  // While the open assignment waits for review, check back for the reviewer's decision
  // (every 20 s and when the learner returns to the tab) so it updates without a reload.
  const openAssignRec = activeTopic && getTopicType(activeTopic) === 'assignment' ? assignDoneMap[String(activeTopic._id)] : null;
  const awaitingReview = Boolean(openAssignRec?.submission || openAssignRec?.videos?.length) && !isAssignmentDone(openAssignRec) && openAssignRec?.review?.status !== 'reupload';
  useEffect(() => {
    if (!awaitingReview || !courseId) return undefined;
    let stopped = false;
    const refresh = () => apiServiceHandler('GET', `topic-activity/mine?courseId=${courseId}&t=${Date.now()}`)
      .then(res => {
        if (stopped || !Array.isArray(res?.data)) return;
        setAssignDoneMap(Object.fromEntries(res.data.filter(a => a.type === 'assignment_done').map(a => [String(a.topicId), a])));
      })
      .catch(() => {});
    const timer = setInterval(refresh, 20000);
    window.addEventListener('focus', refresh);
    return () => { stopped = true; clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [awaitingReview, courseId]);

  function handleVideoEnded(topicId) {
    // Mark the lesson done locally right away so the next topic unlocks
    // without waiting for the progress request to round-trip. `optimistic` marks it as not
    // saved yet: the course % is refreshed from the server once the saved record comes back.
    setProgressMap(prev => ({
      ...prev,
      [topicId]: { ...(prev[topicId] || {}), topicId, completed: true, percentage: 100, optimistic: true },
    }));
    // Autoplay: move on to the next lesson (effect below). Normal: stay; the "Up next" card shows.
    if (autoplayNext) setPendingAdvanceFrom(topicId);
  }

  function toggleChapter(chIdx, chId) {
    if (!isChapterInteractive(chIdx)) {
      // A locked chapter opens to show what is in it (videos, quiz, assignments), every item
      // disabled until the chapter before it is complete.
      if (!quizInProgress && !remoteQuizActive && !isChapterUnlocked(chIdx)) {
        setExpanded(prev => ({ ...prev, [chId]: !prev[chId] }));
        return;
      }
      // Otherwise (a quiz is running): say what is left in the chapter before it.
      if (!quizInProgress && !remoteQuizActive && chIdx > 0) {
        const msg = chapterTodoMessage(firstIncompleteChapter(chIdx));
        if (msg) toast.info(msg, { id: 'chapter-locked' });
      }
      return;
    }
    setExpanded(prev => ({ ...prev, [chId]: !prev[chId] }));
  }

  // Sidebar play icon: plays the lesson (toggles if it's already the current one).
  // Everything in the open chapter is clickable. The only exceptions keep a quiz honest:
  // while a quiz is actually running (here or in another tab/device) lessons can't be
  // opened, and while a lesson video plays in another tab/device the quiz can't be.
  // Moving on via Continue / auto-advance goes through selectTopic and isn't affected.
  function sidebarBlockReason(topic) {
    if (String(topic._id) === activeTopId) return null;
    const tType = getTopicType(topic);
    if (tType === 'lesson' && (quizInProgress || remoteQuizActive)) {
      return 'A quiz is in progress — lesson videos are disabled until it ends';
    }
    if (tType === 'quiz' && remoteVideoActive) {
      return 'A lesson video is playing in another tab — the quiz is disabled';
    }
    return null;
  }

  function handleSidebarTopicClick(chIdx, chId, topic) {
    if (sidebarBlockReason(topic)) return;
    if (!isTopicUnlocked(chIdx, String(topic._id))) return; // a locked chapter's items only preview
    if (String(topic._id) !== activeTopId) setReturnToQuiz(null);
    selectTopic(chIdx, chId, String(topic._id));
  }

  function handleTopicPlayClick(e, chIdx, chId, topic) {
    e.stopPropagation();
    const topId = String(topic._id);
    if (sidebarBlockReason(topic)) return;
    if (!isChapterInteractive(chIdx) || !isTopicUnlocked(chIdx, topId)) return;
    const isCurrent = topId === activeTopId;
    if (!isCurrent) { setReturnToQuiz(null); selectTopic(chIdx, chId, topId); }
    if (getTopicType(topic) === 'lesson') {
      setPlayCommand(c => ({ n: c.n + 1, topicId: topId, toggle: isCurrent, at: Date.now() }));
    }
  }

  function selectTopic(chIdx, chId, topId) {
    if (!isChapterInteractive(chIdx)) return;
    if (!isTopicUnlocked(chIdx, topId)) return;
    setActiveChId(chId);
    setActiveTopId(topId);
    setPlaying(false);
    setVideoPlaying(false);
    setExpanded(prev => ({ ...prev, [chId]: true }));
  }

  // Moves to the next topic in the current chapter, or to the first topic of
  // the next chapter once this one runs out (selectTopic still enforces the
  // chapter lock, so a not-yet-passed quiz blocks crossing into it).
  // The lesson a quiz tests: the nearest lesson before it in its chapter,
  // else the chapter's first lesson. null when the chapter has no lesson.
  function lessonForQuiz(quizTopId) {
    const chIdx = chapters.findIndex(c => (topicsByChapter[String(c._id)] || []).some(t => String(t._id) === quizTopId));
    if (chIdx === -1) return null;
    const chId     = String(chapters[chIdx]._id);
    const chTopics = topicsByChapter[chId] || [];
    const qIdx     = chTopics.findIndex(t => String(t._id) === quizTopId);
    const before   = chTopics.slice(0, qIdx).reverse().find(t => getTopicType(t) === 'lesson');
    const lesson   = before || chTopics.find(t => getTopicType(t) === 'lesson');
    return lesson ? { chIdx, chId, lessonId: String(lesson._id) } : null;
  }

  // "Watch Lesson" on a quiz: open and play its lesson; when the video ends
  // the pending-advance effect brings the learner back to the quiz.
  function watchLessonForQuiz(quizTopId) {
    // Prefer the first lesson of the chapter still to be watched to 100%.
    const unwatched = chapterLessonsLeft(quizTopId)[0];
    const near = lessonForQuiz(quizTopId);
    const target = unwatched && near ? { ...near, lessonId: String(unwatched._id) } : near;
    if (!target) return;
    setReturnToQuiz({ chIdx: target.chIdx, chId: target.chId, topId: quizTopId });
    selectTopic(target.chIdx, target.chId, target.lessonId);
    setPlayCommand(c => ({ n: c.n + 1, topicId: target.lessonId, toggle: false, at: Date.now() }));
  }

  function advanceToNextTopic(fromTopicId) {
    const chIdx = chapters.findIndex(c => String(c._id) === activeChId);
    if (chIdx === -1) return;
    const chId = String(chapters[chIdx]._id);
    const chTopics = topicsByChapter[chId] || [];
    const idx = chTopics.findIndex(t => String(t._id) === String(fromTopicId));

    if (idx !== -1 && idx + 1 < chTopics.length) {
      selectTopic(chIdx, chId, String(chTopics[idx + 1]._id));
      return;
    }

    const nextChIdx = chIdx + 1;
    if (nextChIdx >= chapters.length) return;
    if (!isChapterUnlocked(nextChIdx)) {
      // This chapter isn't finished: open what is left in it and say what to do.
      const pending = chTopics.find(t => !isTopicDone(t));
      if (pending && String(pending._id) !== String(fromTopicId)) selectTopic(chIdx, chId, String(pending._id));
      const msg = chapterTodoMessage(chIdx);
      if (msg) toast.info(msg, { id: 'chapter-locked' });
      return;
    }
    const nextChId = String(chapters[nextChIdx]._id);
    const nextChTopics = topicsByChapter[nextChId] || [];
    if (nextChTopics.length > 0) {
      selectTopic(nextChIdx, nextChId, String(nextChTopics[0]._id));
    }
  }

  /**
   * "Normal" courses: what the finished lesson's "Up next" card offers — back to the quiz it
   * was opened from, the chapter's next lesson (opened and played), or the next topic /
   * chapter (advanceToNextTopic, which still enforces the chapter lock). null when nothing follows.
   */
  function lessonUpNext(topicId) {
    const titleOf = (chId, topId) => (topicsByChapter[chId] || []).find(t => String(t._id) === topId)?.title || '';
    if (returnToQuiz) {
      const rq = returnToQuiz;
      return {
        kicker: 'Lesson complete', title: titleOf(rq.chId, rq.topId), label: 'Back to Quiz',
        onGo: () => { selectTopic(rq.chIdx, rq.chId, rq.topId); setReturnToQuiz(null); },
      };
    }
    const nextLesson = nextLessonInChapter(topicId);
    if (nextLesson) {
      return {
        kicker: 'Up next', title: titleOf(nextLesson.chId, nextLesson.topId), label: 'Play Next Lesson',
        onGo: () => {
          selectTopic(nextLesson.chIdx, nextLesson.chId, nextLesson.topId);
          setPlayCommand(c => ({ n: c.n + 1, topicId: nextLesson.topId, toggle: false, at: Date.now() }));
        },
      };
    }
    const step = nextStepLabel(topicId);
    if (!step) return null;
    const chIdx = chapters.findIndex(c => String(c._id) === activeChId);
    const chTopics = topicsByChapter[activeChId] || [];
    const idx = chTopics.findIndex(t => String(t._id) === String(topicId));
    const title = idx !== -1 && idx + 1 < chTopics.length ? chTopics[idx + 1].title : chapters[chIdx + 1]?.title;
    return { kicker: 'Up next', title: title || '', label: step, onGo: () => advanceToNextTopic(topicId) };
  }

  // The next lesson with a video after `fromTopicId` in the same chapter, or null.
  function nextLessonInChapter(fromTopicId) {
    const chIdx = chapters.findIndex(c => String(c._id) === activeChId);
    if (chIdx === -1) return null;
    const chId = String(chapters[chIdx]._id);
    const chTopics = topicsByChapter[chId] || [];
    const idx = chTopics.findIndex(t => String(t._id) === String(fromTopicId));
    if (idx === -1) return null;
    const next = chTopics.slice(idx + 1).find(t => getTopicType(t) === 'lesson' && t.videoUrl);
    return next ? { chIdx, chId, topId: String(next._id) } : null;
  }

  // Completing a topic updates the maps that gate the next one; advancing in the
  // same handler would read the pre-update state and find the next topic still
  // locked, so the move happens here, after the update has rendered.
  // A finished lesson moves straight to the next lesson of the chapter and starts
  // playing it; after the chapter's last lesson it moves to the next topic (the quiz).
  // A course set to "normal" (course builder → Autoplay Next Lesson off) never gets here
  // (handleVideoEnded): the lesson stays open and its "Up next" card (lessonUpNext) moves on.
  useEffect(() => {
    if (!pendingAdvanceFrom) return;
    if (returnToQuiz) {
      // The lesson was opened from a quiz's "Watch Lesson" — go back to that quiz.
      selectTopic(returnToQuiz.chIdx, returnToQuiz.chId, returnToQuiz.topId);
      setReturnToQuiz(null);
    } else {
      const nextLesson = nextLessonInChapter(pendingAdvanceFrom);
      if (nextLesson) {
        selectTopic(nextLesson.chIdx, nextLesson.chId, nextLesson.topId);
        setPlayCommand(c => ({ n: c.n + 1, topicId: nextLesson.topId, toggle: false, at: Date.now() }));
      } else {
        advanceToNextTopic(pendingAdvanceFrom);
      }
    }
    setPendingAdvanceFrom(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAdvanceFrom]);

  // A quiz running in this tab: the lock reported by the server/other tabs is
  // our own, so ignore it while the quiz runs and clear it the moment it ends
  // (otherwise "Continue" would stay blocked until the next poll).
  // A quiz starting in another tab/device rewinds this tab's lesson video.
  const prevRemoteQuizRef = useRef(false);
  useEffect(() => {
    if (remoteQuizActive && !prevRemoteQuizRef.current) setVideoResetSignal(n => n + 1);
    prevRemoteQuizRef.current = remoteQuizActive;
  }, [remoteQuizActive]);

  function handleQuizActiveChange(active) {
    ownQuizActiveRef.current = active;
    setQuizInProgress(active);
    if (!active) setRemoteQuizActive(false);
  }

  // While a lesson video plays here, hold the video lock so this course's
  // quizzes can't be started in another tab or on another device.
  const lessonPlaying = videoPlaying && !!activeTopId && getTopicType(activeTopic) === 'lesson';
  useEffect(() => {
    if (!lessonPlaying || !courseId) return;
    const beat = () => apiServiceHandler('POST', 'quiz-attempt/video-lock', { courseId, topicId: activeTopId, ownerId: TAB_ID })
      .catch(() => { /* next heartbeat retries */ });
    beat();
    broadcastLock('video', courseId, true);
    const iv = setInterval(beat, QUIZ_LOCK_HEARTBEAT_MS);
    return () => {
      clearInterval(iv);
      apiServiceHandler('POST', 'quiz-attempt/video-unlock', { courseId, ownerId: TAB_ID })
        .catch(() => { /* the lock lapses on its own without heartbeats */ });
      broadcastLock('video', courseId, false);
    };
  }, [lessonPlaying, courseId, activeTopId]);

  // Watch for a quiz / a lesson video running in another tab or on another device.
  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    async function check() {
      if (cancelled || ownQuizActiveRef.current) return;
      try {
        const { quiz, video } = await fetchCourseLocks(courseId);
        if (cancelled || ownQuizActiveRef.current) return;
        setRemoteQuizActive(quiz);
        setRemoteVideoActive(video);
      } catch (err) {
        // 404: not one of this learner's courses (the page shows "Course not found."); 403: the
        // access ended. Either way stop asking. Anything else: keep the last known state and try again next time.
        if (err?.statusCode === 404 || err?.statusCode === 403) { cancelled = true; clearInterval(iv); }
      }
    }
    // No check on open: the page's initial load reads the locks from the course bundle.
    const iv = setInterval(check, QUIZ_LOCK_POLL_MS);
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    let ch = null;
    try {
      ch = new BroadcastChannel(QUIZ_LOCK_CHANNEL);
      ch.onmessage = e => {
        const msg = e.data || {};
        if (String(msg.courseId) !== String(courseId) || msg.ownerId === TAB_ID) return;
        if (msg.kind === 'video') {
          setRemoteVideoActive(!!msg.active);
        } else if (!ownQuizActiveRef.current) {
          setRemoteQuizActive(!!msg.active);
        }
      };
    } catch { /* unsupported — polling covers it */ }

    return () => {
      cancelled = true;
      clearInterval(iv);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      ch?.close();
    };
  }, [courseId]);

  // On first load, open the learner's current chapter (the first unfinished
  // one) at its first unfinished topic, so a returning learner resumes where
  // they left off (earlier chapters stay open in the sidebar).
  const placedOnCurrentRef = useRef(false);
  useEffect(() => {
    if (loading || placedOnCurrentRef.current || chapters.length === 0) return;
    placedOnCurrentRef.current = true;
    if (completion) return; // certificate earned — nothing left to resume
    const chIdx = chapters.findIndex((_, i) => !isChapterComplete(i));
    if (chIdx <= 0) return; // chapter 1 is already selected, or the course is complete
    const chId = String(chapters[chIdx]._id);
    const chTopics = topicsByChapter[chId] || [];
    const target = chTopics.find(t => !isTopicDone(t)) || chTopics[0];
    setActiveChId(chId);
    setExpanded({ [chId]: true });
    if (target) setActiveTopId(String(target._id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, chapters]);

  if (loading) {
    return <div className={s.loadingWrap}><div className={s.spinner}/></div>;
  }
  if (!course) {
    const note = accessEnded || (courseDeleted ? COURSE_DELETED_NOTE : 'Course not found.');
    return (
      <div className={s.errorWrap}>
        <p role={courseDeleted || accessEnded ? 'alert' : undefined}>{note}</p>
        {accessEnded && <p className={s.accessEndedHint}>Certificates you earned in this course are still available.</p>}
        <button className={s.backBtn} onClick={() => router.push('/learner/courses')}>
          {BackArrow} Back to Courses
        </button>
        {accessEnded && (
          <button className={s.backBtn} onClick={() => router.push(`/learner/certificate?courseId=${courseId}`)}>
            View Certificate
          </button>
        )}
      </div>
    );
  }

  const imgSrc    = course.course_image ? `${API_URL}${course.course_image}` : null;
  const totalDur  = `${course.duration_hr || 0}h ${course.duration_min || 0}m`;

  // Lessons, quizzes and assignments all count toward "My Progress" (not watch time alone);
  // the bar shows once the course has any. A completed course always shows 100%.
  const hasProgressItems = topics.some(t => getTopicType(t) === 'quiz' || getTopicType(t) === 'assignment' || (getTopicType(t) === 'lesson' && t.videoUrl));
  // My Progress = completed chapters ÷ all chapters (10 chapters: one done = 10%, two = 20%). A
  // chapter is complete when its lessons are watched, its quiz passed and its assignments approved.
  const completedChapterCount = chapters.filter((_, i) => isChapterComplete(i)).length;
  const overallPercent = chapters.length > 0 ? Math.round((completedChapterCount / chapters.length) * 100) : 0;
  const topicType = getTopicType(activeTopic);
  const watchTitle = activeTopic ? activeTopic.title : course.title;
  const watchKind = topicType === 'quiz' ? 'Quiz' : topicType === 'lesson' ? 'Lesson' : activeTopic ? 'Topic' : 'Course';
  return (
    <div className={s.page}>
      <button className={s.backBtn} onClick={() => router.push('/learner/courses')}>
        {BackArrow} Back to Courses
      </button>

      {/* Breadcrumb */}
      <div className={s.breadcrumb}>
        <span className={s.breadItem}>My Courses</span>
        <span className={s.breadSep}>/</span>
        <span className={s.breadItem}>{course.title}</span>
        {activeTopic && (
          <>
            <span className={s.breadSep}>/</span>
            <span className={s.breadCurrent}>{activeTopic.title}</span>
          </>
        )}
      </div>

      {courseFullyComplete && (
        <div className={s.certBanner}>
          <span className={s.certBannerText}>
            🎉 Congratulations! You&apos;ve completed every chapter and quiz in this course.
          </span>
          <button
            className={s.certBannerBtn}
            onClick={() => router.push(`/learner/certificate?courseId=${courseId}`)}
          >
            View Certificate
          </button>
        </div>
      )}

      <div className={s.layout}>
        {/* ── Left: header (bare) → stats (bare) → content card → tabs card ── */}
        <div className={s.mainCol}>

          {/* Header — no background div */}
          <div className={s.watchHead}>
            <span className={s.watchKind}>{watchKind}{activeChapter?.title ? ` · ${activeChapter.title}` : ''}</span>
            <h1 className={s.watchTitle}>{watchTitle}</h1>
            {access.label && (
              <span className={`${s.accessBadge} ${s[`access_${access.state}`] || ''}`} title={access.date ? `Access until ${access.date}` : undefined}>
                {access.label}
              </span>
            )}
          </div>

          {/* Stats — no outer background div; individual stat items keep their own boxes */}
          <div className={s.statsRow}>
            {reviewStats.total > 0 && (
              <div className={s.stat}>
                <span className={s.statStarIcon}>{Icon.star}</span>
                <span className={s.statVal}>{reviewStats.avgRating}</span>
                <span className={s.statLbl}>{reviewStats.total} {reviewStats.total === 1 ? 'Rating' : 'Ratings'}</span>
              </div>
            )}
            <div className={s.stat}>
              <span className={s.statIcon}>{Icon.users}</span>
              <span className={s.statVal}>{enrolledCount.toLocaleString()}</span>
              <span className={s.statLbl}>Students Enrolled</span>
            </div>
            <div className={s.stat}>
              <span className={s.statIcon}>{Icon.clock}</span>
              <span className={s.statVal}>{totalDur}</span>
              <span className={s.statLbl}>Total Duration</span>
            </div>
            <div className={s.stat}>
              <span className={s.statIcon}>{Icon.calendar}</span>
              <span className={s.statVal}>{timeAgo(course.updatedAt)}</span>
              <span className={s.statLbl}>Last Updated</span>
            </div>
          </div>

          {/* Content — video / zoom / quiz / assignment — its own background card */}
          <div className={s.contentCard}>
            {topicType === 'zoom'       && activeTopic && (
              <ZoomPanel topic={activeTopic} courseId={courseId} onContinue={() => advanceToNextTopic(activeTopId)}/>
            )}
            {topicType === 'quiz'       && activeTopic && (
              <QuizPanel
                key={activeTopId}
                topic={activeTopic}
                chapterTitle={activeChapter?.title}
                chapterNo={chapters.findIndex(c => String(c._id) === activeChId) + 1}
                onQuizPass={handleQuizPass}
                onQuizAttempt={handleQuizAttempt}
                attemptCount={quizAttemptCounts[activeTopId] || 0}
                isPassed={quizPassedMap[activeTopId] === true}
                extraAttemptUsed={(quizAfterPassCounts[activeTopId] || 0) >= 1}
                bestScore={quizBestScores[activeTopId] ?? null}
                lessonsWatched={chapterLessonsWatched(activeTopId)}
                lessonWatchedPct={chapterLessonWatchedPct(activeTopId)}
                onContinue={() => advanceToNextTopic(activeTopId)}
                onActiveChange={handleQuizActiveChange}
                videoBlocked={remoteVideoActive}
                onWatchLesson={lessonForQuiz(activeTopId) ? () => watchLessonForQuiz(activeTopId) : undefined}
                onVideoConflict={() => setRemoteVideoActive(true)}
              />
            )}
            {topicType === 'assignment' && activeTopic && (
              <AssignmentPanel
                key={String(activeTopic._id)}
                topic={activeTopic}
                courseId={courseId}
                record={assignDoneMap[String(activeTopic._id)] || null}
                onSubmitted={handleAssignmentSubmitted}
                continueLabel={nextStepLabel(activeTopic._id)}
                onContinue={() => advanceToNextTopic(String(activeTopic._id))}
                lessonsWatched={chapterLessonsWatched(activeTopId)}
                lessonWatchedPct={chapterLessonWatchedPct(activeTopId)}
                onWatchLesson={lessonForQuiz(activeTopId) ? () => watchLessonForQuiz(activeTopId) : undefined}
              />
            )}
            {topicType === 'lesson' && activeTopic?.videoStatus === 'processing' && (
              // The uploaded video is being converted to a format every browser plays.
              <div className={s.videoPreparing} role="status">
                <span className={s.videoPreparingTitle}>This video is being prepared</span>
                <span className={s.videoPreparingText}>
                  It will be ready to watch in a few minutes. Please refresh the page later.
                </span>
              </div>
            )}
            {topicType === 'lesson' && activeTopic?.videoStatus === 'failed' && (
              // Conversion failed: the stored file may not play in this browser.
              <div className={s.videoPreparing} role="alert">
                <span className={s.videoPreparingTitle}>This video is not available right now</span>
                <span className={s.videoPreparingText}>
                  Please check back later, or contact your instructor if this continues.
                </span>
              </div>
            )}
            {(topicType === 'lesson' || !activeTopic) && !['processing', 'failed'].includes(activeTopic?.videoStatus) && (() => {
              const rawVid   = activeTopic?.videoUrl || '';
              const urlKey   = `${rawVid}|${videoUrlNonce}`;
              if (videoUrlRef.current.key !== urlKey || !videoUrlRef.current.url) {
                videoUrlRef.current = { key: urlKey, url: secureMediaUrl(rawVid, mediaToken) };
              }
              const videoSrc = rawVid ? videoUrlRef.current.url : null;
              const topProg  = progressMap[activeTopId];
              return (
                <VideoPlayer
                  videoSrc={videoSrc}
                  imgSrc={imgSrc}
                  isPlaying={playing}
                  onToggle={() => setPlaying(p => !p)}
                  onPlayStateChange={setVideoPlaying}
                  topicId={activeTopId}
                  courseId={courseId}
                  savedPosition={topProg?.lastPosition}
                  onProgress={handleVideoProgress}
                  onDurationLoad={handleDurationLoad}
                  isCompleted={topProg?.completed === true}
                  serverPct={topProg?.percentage ?? 0}
                  onVideoEnded={() => handleVideoEnded(activeTopId)}
                  playCommand={playCommand}
                  courseCompleted={courseFullyComplete}
                  resetSignal={videoResetSignal}
                  watermark={watermarkText}
                  onSourceError={() => handleVideoSourceError(rawVid)}
                  upNext={!autoplayNext && activeTopId ? lessonUpNext(activeTopId) : null}
                />
              );
            })()}
          </div>

          {/* Tabs — its own background card. Only beside the lesson video (or the course intro): hidden for quiz, assignment and live-session topics. */}
          {(topicType === 'lesson' || !activeTopic) && (
            <div className={s.tabsPanel}>
              <div className={s.tabBar}>
                {['overview', 'note', 'reviews'].map(tab => (
                  <button key={tab}
                    className={`${s.tabBtn} ${activeTab === tab ? s.tabActive : ''}`}
                    onClick={() => setActiveTab(tab)}>
                    {tab.charAt(0).toUpperCase() + tab.slice(1)}
                  </button>
                ))}
              </div>
              <div className={s.tabContent}>
                {activeTab === 'overview' && <OverviewTab course={course} chapter={activeChapter} mediaToken={mediaToken} refreshMediaToken={refreshMediaToken}/>}
                {activeTab === 'note'     && <NoteTab courseId={courseId} chapterId={activeChId} topicId={activeTopId} topicTitle={activeTopic?.title} notes={notes} setNotes={setNotes}/>}
                {activeTab === 'reviews'  && <ReviewsTab enableReview={course?.enable_review !== false} courseId={courseId} chapterId={activeChId}/>}
              </div>
            </div>
          )}
        </div>

        {/* ── Right: chapters ── */}
        <aside className={s.aside}>
          <div className={s.progressLabel}>
            My Progress
            {(hasProgressItems || courseFullyComplete) && (
              <span className={s.progressPct} style={{ color: overallPercent >= 80 ? '#16a34a' : '#6b7280' }}>
                {overallPercent}%
              </span>
            )}
          </div>
          {(hasProgressItems || courseFullyComplete) && (
            <div className={s.progressBarWrap}>
              <div className={s.progressBarTrack}>
                <div className={s.progressBarFill} style={{ width: `${overallPercent}%` }}/>
              </div>
            </div>
          )}
          <h2 className={s.chaptersHeading}>Course Chapters</h2>
          <div className={s.chapterList}>
            {chapters.length > 0 ? chapters.map((ch, idx) => {
              const chId      = String(ch._id || '');
              const isActive  = chId === activeChId;
              const chTopics  = topicsByChapter[chId] || [];
              // Shown beside the length: the lesson videos only (quizzes / assignments aren't counted),
              // and the length is the sum of those same lessons (chapterLengthText).
              const lessonCount = chTopics.filter(t => t?.videoUrl && getTopicType(t) === 'lesson').length;
              const topCount  = chTopics.length ? lessonCount : Number(ch.totalTopics || 0);
              const dur       = chapterLengthText(chTopics, videoDurMap);
              const unlocked  = isChapterUnlocked(idx);
              const chDone    = isChapterComplete(idx);
              // Shown locked and collapsed only until the learner reaches it.
              const chLocked  = !unlocked;
              // Still listed, but nothing can be clicked while a quiz is running.
              const chReadOnly = !chLocked && (quizInProgress || remoteQuizActive);
              const isOpen    = !!expanded[chId]; // a locked chapter can be opened to look inside (items disabled)
              const addedLater = isChapterAddedAfterCompletion(ch);
              const lockTitle = chLocked ? (chapterTodoMessage(firstIncompleteChapter(idx)) || 'Complete the previous chapter to unlock')
                              : chDone ? 'Chapter completed' : undefined;

              return (
                <div key={chId || idx}
                  className={`${s.chapterCard} ${isActive && !chLocked ? s.chapterActive : ''} ${chLocked ? s.chapterLocked : ''} ${chReadOnly ? s.readOnly : ''}`}
                  title={lockTitle}>
                  <div className={s.chapterHeader} onClick={() => toggleChapter(idx, chId)}>
                    {chLocked && (
                      <span className={s.chLeadLockIcon}>{Icon.lock}</span>
                    )}
                    <div className={s.chInfo}>
                      <span className={s.chTitle}>
                        {ch.title || `Chapter ${idx + 1}`}
                      </span>
                      {addedLater && <span className={s.chAddedLaterTag}>Added after completion</span>}
                      {(topCount > 0 || dur) && (
                        <span className={s.chMeta}>
                          {topCount > 0 ? `${topCount} ${chTopics.length ? (topCount === 1 ? 'lesson' : 'lessons') : 'topics'}` : ''}
                          {topCount > 0 && dur ? ' · ' : ''}
                          {dur || ''}
                        </span>
                      )}
                    </div>
                    {chLocked ? (
                      <>
                        <button className={s.chActiveBtn} disabled onClick={e => e.stopPropagation()}>
                          Locked
                        </button>
                        <span className={s.chevronBox} aria-hidden="true">
                          <span style={{ display:'flex', width:14, height:14, transition:'transform 0.2s', transform: isOpen ? 'rotate(180deg)' : 'none' }}>
                            {Icon.chevDown}
                          </span>
                        </span>
                      </>
                    ) : (
                      <span className={s.chevronBox}>
                        {chDone ? (
                          <span className={s.chDoneIcon}>{Icon.check}</span>
                        ) : (
                          <span style={{ display:'flex', width:14, height:14, transition:'transform 0.2s', transform: isOpen ? 'rotate(180deg)' : 'none' }}>
                            {Icon.chevDown}
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {isOpen && (
                    <div className={s.topicList}>
                      {chLocked && (
                        <p className={s.lockedPreviewNote}>{lockTitle} These items open once the chapter is unlocked.</p>
                      )}
                      {chTopics.length === 0 && (
                        <p className={s.noTopicsNote}>No topics in this chapter yet.</p>
                      )}
                      {chTopics.map(topic => {
                        const topId  = String(topic._id || '');
                        const isCurr = topId === activeTopId;
                        const tType  = getTopicType(topic);
                        const topDur = fmtSecs(videoDurMap[topId]) || fmtDur(topic.duration_hr, topic.duration_min, topic.duration_sec);
                        const prog   = progressMap[topId];
                        const pct    = prog?.percentage ?? 0;
                        const topicDone   = isTopicDone(topic);
                        const topicLocked = !isTopicUnlocked(idx, topId);
                        const blockReason = topicLocked ? null : sidebarBlockReason(topic);
                        const playable    = tType === 'lesson' && !topicLocked && !blockReason;
                        return (
                          <div key={topId}
                            className={`${s.topicRow} ${isCurr ? s.topicActive : ''} ${topicLocked ? s.topicLocked : ''} ${blockReason ? s.topicBlocked : ''}`}
                            title={topicLocked ? 'Complete the previous chapter to unlock'
                                 : blockReason || undefined}
                            aria-disabled={topicLocked || !!blockReason || undefined}
                            onClick={() => handleSidebarTopicClick(idx, chId, topic)}>
                            <span
                              className={`${s.topicPlayIcon} ${s['topicIcon__' + tType] || ''} ${playable ? s.topicPlayClickable : ''}`}
                              onClick={e => handleTopicPlayClick(e, idx, chId, topic)}
                              title={playable ? (isCurr && videoPlaying ? 'Pause' : 'Play') : undefined}>
                              {topicLocked
                                ? <span className={s.topicLockIcon}>{Icon.lock}</span>
                                : topicDone && tType !== 'lesson'
                                  ? <span className={s.topicDoneCheck}>{Icon.check}</span>
                                  : getTopicIcon(topic, isCurr && videoPlaying)
                              }
                            </span>
                            <div className={s.topicInfo}>
                              <span className={s.topicName}>{tType === 'quiz' ? 'QUIZ' : topic.title}</span>
                              {topDur && <span className={s.topicDur}>{topDur}</span>}
                              {tType === 'lesson' && pct > 0 && !topicDone && (
                                <div className={s.topicProgressMini}>
                                  <div className={s.topicProgressFill} style={{ width: `${pct}%` }}/>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }) : (
              /* No chapters yet — show course details instead */
              <div className={s.courseInfoFallback}>
                {course.desc && (
                  <div className={s.fallbackBlock}>
                    <p className={s.fallbackLabel}>About This Course</p>
                    <p className={s.fallbackText}>{course.desc}</p>
                  </div>
                )}
                {course.what_will_learn && (
                  <div className={s.fallbackBlock}>
                    <p className={s.fallbackLabel}>What You&apos;ll Learn</p>
                    <p className={s.fallbackText}>{course.what_will_learn}</p>
                  </div>
                )}
                <div className={s.fallbackStats}>
                  <div className={s.fallbackStatRow}>
                    <span className={s.fallbackStatIcon}>{Icon.clock}</span>
                    <span className={s.fallbackStatTxt}>{totalDur} total duration</span>
                  </div>
                  {Number(course.max_students || 0) > 0 && (
                    <div className={s.fallbackStatRow}>
                      <span className={s.fallbackStatIcon}>{Icon.users}</span>
                      <span className={s.fallbackStatTxt}>{Number(course.max_students).toLocaleString()} students enrolled</span>
                    </div>
                  )}
                  <div className={s.fallbackStatRow}>
                    <span className={s.fallbackStatIcon}>{Icon.calendar}</span>
                    <span className={s.fallbackStatTxt}>Last updated {timeAgo(course.updatedAt)}</span>
                  </div>
                </div>
                <p className={s.noChaptersNote}>Chapters will appear here once added by your instructor.</p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
