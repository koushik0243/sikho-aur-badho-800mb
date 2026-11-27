// Lesson video → compressed copy (≤ 24 MB) → OpenAI → transcript ("script") used to
// generate Quiz and Aptitude QA.
//
// Learners watch the uploaded lesson video (up to 800 MB). After upload (and after any
// conversion to a browser-safe MP4, _helpers/videoConvert.js) a compressed 360p/240p copy
// of at most 24 MB is made (_helpers/videoCompress.js). That copy — not the full video —
// is the file sent to OpenAI's transcription API, which accepts files up to 25 MB. The
// transcript is cached on the lesson (Topic.transcript), so each video is sent only once.
import fs from 'fs';
import fsp from 'fs/promises';
import OpenAI from 'openai';
import Topic from './topic.model.js';
import Chapter from '../chapters/chapter.model.js';
import { createJobQueue } from '../_helpers/jobQueue.js';
import { resolveUploadPath } from '../_helpers/videoConvert.js';
import {
  COMPRESSED_MAX_BYTES, COMPRESSED_MAX_LABEL, COMPRESSION_HEARTBEAT_MS, queueCompression,
} from '../_helpers/videoCompress.js';

const TRANSCRIPTION_MODEL = 'whisper-1';
// OpenAI's own per-file limit; the compressed copy is made to stay under COMPRESSED_MAX_BYTES.
const OPENAI_MAX_FILE_BYTES = 25 * 1024 * 1024;
const OPENAI_TIMEOUT_MS = 10 * 60 * 1000;
// At most this many lesson videos are sent to OpenAI at once.
const MAX_CONCURRENT_JOBS = 2;
// A compression whose heartbeat (compressedVideoStartedAt, refreshed every
// COMPRESSION_HEARTBEAT_MS while queued or running) is older than this is assumed lost —
// the worker running it died — and may be started again by any worker.
const STALE_COMPRESSION_MS = 5 * COMPRESSION_HEARTBEAT_MS;
// Upper bound on transcript text sent in one prompt (~50k tokens). Hindi (Devanagari)
// takes several times more tokens per character, so a mostly-Hindi transcript gets less.
export const MAX_TRANSCRIPT_CHARS = 200_000;
const MAX_HINDI_TRANSCRIPT_CHARS = 60_000;

export const TRANSCRIPT_STATUSES = ['processing', 'ready', 'failed'];

/** Absolute path of an uploaded lesson video, or null if it isn't a local, existing upload. */
export const resolveLocalVideoPath = resolveUploadPath;

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// The lesson's video is still being converted to a browser-safe MP4 (videoConvert.js);
// its path changes when that finishes, so it is compressed and transcribed afterwards.
const isVideoConverting = (topic) => topic?.videoStatus === 'processing';

const isMostlyDevanagari = (text) => {
  const sample = String(text).slice(0, 20_000);
  const hindi = (sample.match(/[ऀ-ॿ]/g) || []).length;
  const latin = (sample.match(/[A-Za-z]/g) || []).length;
  return hindi > latin;
};

/** Cuts text to the prompt budget without splitting a word. */
export function limitTranscript(text, maxChars) {
  if (!text) return '';
  maxChars ??= isMostlyDevanagari(text) ? MAX_HINDI_TRANSCRIPT_CHARS : MAX_TRANSCRIPT_CHARS;
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  return lastSpace > 0 ? cut.slice(0, lastSpace) : cut;
}

// ── Compressed copy ────────────────────────────────────────────────────────────────

/** True when the lesson has a ready compressed copy of its current video. */
export function hasReadyCompressedVideo(topic) {
  return topic?.compressedVideoStatus === 'ready' && !!topic.videoUrl && !!topic.compressedVideoUrl
    && topic.compressedSourceUrl === topic.videoUrl;
}

const isCompressionRunning = (topic) => topic?.compressedVideoStatus === 'processing'
  && !!topic.videoUrl && topic.compressedSourceUrl === topic.videoUrl
  && Date.now() - new Date(topic.compressedVideoStartedAt || 0).getTime() < STALE_COMPRESSION_MS;

// 'failed' is only stored for failures that need a new upload (unreadable, too long).
// A failure that may pass on a retry (ffmpeg killed, timeout, …) leaves the status empty
// with the error noted, so the next QA generation simply starts it again.
const hasFailedCompression = (topic) => topic?.compressedVideoStatus === 'failed'
  && !!topic.videoUrl && topic.compressedSourceUrl === topic.videoUrl;

/** Deletes a compressed copy that no record uses any more. Never throws. */
export async function removeCompressedFile(url) {
  const file = resolveUploadPath(url);
  if (!file) return;
  const stillUsed = await Topic.exists({ compressedVideoUrl: url }).catch(() => true);
  if (!stillUsed) await fsp.rm(file, { force: true }).catch(() => {});
}

/**
 * Starts making the compressed copy of a lesson's current video (unless it exists, is
 * being made, or the video is still converting). Every write is filtered on the video
 * path, so a video replaced meanwhile is never given the old copy. A compression that is
 * already running somewhere (its heartbeat is fresh) is never started twice.
 * @returns {Promise<boolean>} true when a compression was started
 */
export async function startCompressedVideo(topic) {
  if (!topic?._id || topic.video_type !== 'lesson' || !topic.videoUrl) return false;
  if (isVideoConverting(topic) || hasReadyCompressedVideo(topic) || hasFailedCompression(topic)) return false;
  if (isCompressionRunning(topic)) return false;
  const src = resolveLocalVideoPath(topic.videoUrl);
  if (!src) return false; // external link (YouTube, …): nothing to compress

  const { _id: id, videoUrl } = topic;
  const current = { _id: id, videoUrl, deletedAt: null };
  // Claimed atomically: of several callers (e.g. cluster workers) only one starts it.
  const notStartedYet = [
    { compressedVideoStatus: { $in: ['ready', 'failed'] }, compressedSourceUrl: videoUrl },
    {
      compressedVideoStatus: 'processing', compressedSourceUrl: videoUrl,
      compressedVideoStartedAt: { $gte: new Date(Date.now() - STALE_COMPRESSION_MS) },
    },
  ];
  const started = await Topic.updateOne({ ...current, $nor: notStartedYet }, {
    $set: {
      compressedVideoStatus: 'processing', compressedSourceUrl: videoUrl, compressedVideoUrl: null,
      compressedVideoSize: null, compressedVideoError: null, compressedVideoStartedAt: new Date(),
      compressedVideoProgress: null, compressedVideoEtaSec: null, // null: waiting to start
    },
  });
  if (!started.matchedCount) return false;
  if (topic.compressedVideoUrl) await removeCompressedFile(topic.compressedVideoUrl); // copy of an older video

  const ours = { ...current, compressedSourceUrl: videoUrl, compressedVideoStatus: 'processing' };
  queueCompression({
    key: `${id}:${videoUrl}`,
    src,
    videoUrl,
    save: async ({ url, size }) => {
      const before = await Topic.findOneAndUpdate(ours, {
        $set: {
          compressedVideoUrl: url, compressedVideoSize: size, compressedVideoStatus: 'ready', compressedVideoError: null,
          compressedVideoProgress: null, compressedVideoEtaSec: null,
        },
      }, { returnDocument: 'before', projection: { compressedVideoUrl: 1 } }).lean();
      if (!before) return false;
      // A copy saved by a job this one replaced (its worker looked dead) is no longer used.
      if (before.compressedVideoUrl && before.compressedVideoUrl !== url) await removeCompressedFile(before.compressedVideoUrl);
      return true;
    },
    onReady: () => prepareTranscriptInBackgroundById(id),
    onFailed: (err) => Topic.updateOne(ours, {
      $set: {
        compressedVideoStatus: err.permanent ? 'failed' : null, compressedVideoError: err.message,
        compressedVideoProgress: null, compressedVideoEtaSec: null,
      },
    }),
    onHeartbeat: () => Topic.updateOne(ours, { $set: { compressedVideoStartedAt: new Date() } }),
    // Shown in the course builder's quiz popup ("… 40% — about 3 min left").
    onProgress: ({ percent, etaSec }) => Topic.updateOne(ours, {
      $set: { compressedVideoProgress: percent, compressedVideoEtaSec: etaSec },
    }),
  });
  return true;
}

// ── Transcript ─────────────────────────────────────────────────────────────────────

/** Sends a compressed lesson video (≤ 25 MB) to OpenAI and returns its transcript. */
export async function transcribeVideoFile(videoPath) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OpenAI API key is not configured. Set OPENAI_API_KEY in .env');
  }
  const { size } = await fsp.stat(videoPath);
  if (size > OPENAI_MAX_FILE_BYTES) {
    throw new Error(`The compressed lesson video is larger than ${COMPRESSED_MAX_LABEL}, so it can't be sent to OpenAI.`);
  }
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: OPENAI_TIMEOUT_MS });
  const text = await client.audio.transcriptions.create({
    file: fs.createReadStream(videoPath),
    model: TRANSCRIPTION_MODEL,
    response_format: 'text',
  });
  return typeof text === 'string' ? text.trim() : '';
}

// ── Job queue: one transcription per compressed video, at most MAX_CONCURRENT_JOBS at once ──
const inFlight = new Map(); // `${topicId}:${compressedVideoUrl}` → Promise<string>
const withJobSlot = createJobQueue(MAX_CONCURRENT_JOBS);

export function hasReadyTranscript(topic) {
  return topic?.transcriptStatus === 'ready' && hasReadyCompressedVideo(topic)
    && topic.transcriptVideoUrl === topic.compressedVideoUrl;
}

function hasFailedTranscript(topic) {
  return topic?.transcriptStatus === 'failed' && hasReadyCompressedVideo(topic)
    && topic.transcriptVideoUrl === topic.compressedVideoUrl;
}

export function isTranscribing(topic) {
  return !!topic?._id && inFlight.has(`${topic._id}:${topic.compressedVideoUrl}`);
}

async function runTranscriptJob(topicId, compressedUrl, compressedPath) {
  // Filters include the compressed copy so a video replaced mid-job never gets the old transcript.
  const current = { _id: topicId, compressedVideoUrl: compressedUrl };
  await Topic.updateOne(current,
    { $set: { transcriptStatus: 'processing', transcriptVideoUrl: compressedUrl, transcriptError: null } });
  try {
    const transcript = await transcribeVideoFile(compressedPath);
    if (!transcript) throw new Error('No speech was found in the lesson video.');
    const saved = await Topic.updateOne(current, {
      $set: { transcript, transcriptStatus: 'ready', transcriptVideoUrl: compressedUrl, transcriptError: null, transcriptUpdatedAt: new Date() },
    });
    if (saved.matchedCount === 0) {
      // The lesson's video was replaced (or the lesson deleted) while this one was transcribed.
      const replaced = new Error('The lesson video was changed while it was being transcribed. Please try again.');
      replaced.isStale = true;
      throw replaced;
    }
    return transcript;
  } catch (err) {
    if (!err.isStale) {
      await Topic.updateOne(current,
        { $set: { transcriptStatus: 'failed', transcriptError: err.message } }).catch(() => {});
    }
    throw err;
  }
}

/**
 * Transcript of a lesson's video, made from its compressed copy. Uses the cached one when
 * it matches the current copy, joins a transcription already running, or starts one.
 * Throws a 409 while the video is still being converted or compressed (the compression is
 * started if needed). Resolves to null when the lesson has no local video.
 */
export async function getLessonTranscript(topic) {
  if (!topic?.videoUrl) return null;
  if (hasReadyTranscript(topic)) {
    if (typeof topic.transcript === 'string') return topic.transcript;
    const saved = await Topic.findById(topic._id).select('+transcript').lean();
    return saved?.transcript || '';
  }
  if (isVideoConverting(topic)) {
    throw httpError(409, 'The lesson video is still being prepared for playback. Please try again in a few minutes.');
  }
  if (!resolveLocalVideoPath(topic.videoUrl)) return null;

  if (!hasReadyCompressedVideo(topic)) {
    if (hasFailedCompression(topic)) {
      throw httpError(422, `The ${COMPRESSED_MAX_LABEL} copy of the lesson video could not be made (${topic.compressedVideoError || 'unknown error'}). Please upload the lesson video again.`);
    }
    await startCompressedVideo(topic);
    throw httpError(409, `The lesson video is being compressed to ${COMPRESSED_MAX_LABEL} for QA generation. Please try again in a few minutes.`);
  }
  const compressedPath = resolveUploadPath(topic.compressedVideoUrl);
  if (!compressedPath) {
    // The copy's file is gone: make it again.
    await Topic.updateOne({ _id: topic._id, compressedVideoUrl: topic.compressedVideoUrl },
      { $set: { compressedVideoStatus: null } });
    await startCompressedVideo({ ...topic, compressedVideoStatus: null, compressedVideoUrl: null });
    throw httpError(409, `The lesson video is being compressed to ${COMPRESSED_MAX_LABEL} for QA generation. Please try again in a few minutes.`);
  }

  const key = `${topic._id}:${topic.compressedVideoUrl}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const job = withJobSlot(() => runTranscriptJob(topic._id, topic.compressedVideoUrl, compressedPath))
    .finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

/**
 * Gets a lesson ready for QA in the background (after upload): makes the compressed copy,
 * then the transcript. Never throws.
 */
export function prepareTranscriptInBackground(topic) {
  if (!topic || topic.video_type !== 'lesson' || hasReadyTranscript(topic) || isVideoConverting(topic)) return;
  if (!hasReadyCompressedVideo(topic)) {
    // The transcript follows once the copy is ready (startCompressedVideo → onReady).
    startCompressedVideo(topic).catch(err => console.error(`[compress] lesson ${topic._id}: ${err.message}`));
    return;
  }
  getLessonTranscript(topic).catch((err) => {
    console.error(`[transcript] lesson ${topic._id}: ${err.message}`);
  });
}

/**
 * Ready transcripts of a course's lesson videos, in chapter then lesson order.
 * Lessons whose compressed copy or transcript isn't ready are queued (counted in
 * pendingCount) rather than awaited, so a course with many long videos never blocks.
 */
export async function getCourseTranscripts(courseId) {
  const lessons = await Topic.find({
    courseId, video_type: 'lesson', deletedAt: null, status: 'active', videoUrl: { $nin: [null, ''] },
  }).select('+transcript').lean();

  const chapters = await Chapter.find({ _id: { $in: [...new Set(lessons.map(l => String(l.chapterId)))] } })
    .select('order').lean();
  const chapterOrder = new Map(chapters.map(c => [String(c._id), c.order ?? 0]));
  lessons.sort((a, b) => (chapterOrder.get(String(a.chapterId)) ?? 0) - (chapterOrder.get(String(b.chapterId)) ?? 0)
    || (a.order ?? 0) - (b.order ?? 0));

  const transcripts = [];
  let pendingCount = 0;
  for (const lesson of lessons) {
    if (hasReadyTranscript(lesson)) {
      if (lesson.transcript?.trim()) transcripts.push({ title: lesson.title, transcript: lesson.transcript.trim() });
    } else if (hasFailedTranscript(lesson) || hasFailedCompression(lesson)) {
      // e.g. no audio track: not retried here (re-uploading the video or generating
      // that chapter's quiz retries it), and not reported as "still being prepared".
      continue;
    } else if (isVideoConverting(lesson)) {
      pendingCount += 1; // compressed and transcribed when its conversion finishes
    } else if (resolveLocalVideoPath(lesson.videoUrl)) {
      pendingCount += 1;
      prepareTranscriptInBackground(lesson);
    }
  }
  return { transcripts, pendingCount };
}

/** Same as prepareTranscriptInBackground, loading the lesson by id first. */
export function prepareTranscriptInBackgroundById(topicId) {
  if (!topicId) return;
  Topic.findOne({ _id: topicId, deletedAt: null }).lean()
    .then(prepareTranscriptInBackground)
    .catch((err) => console.error(`[transcript] lesson ${topicId}: ${err.message}`));
}

/**
 * Starts again every compression marked 'processing' whose worker is gone (its heartbeat
 * stopped, e.g. after a restart or crash). Live ones are left alone, so this is safe to run
 * from any worker at any time. Resolves to how many were started.
 */
export async function resumeCompressions() {
  const lessons = await Topic.find({
    video_type: 'lesson', deletedAt: null, compressedVideoStatus: 'processing', videoStatus: { $ne: 'processing' },
  }).lean();
  let started = 0;
  for (const lesson of lessons) {
    if (await startCompressedVideo(lesson).catch(err => {
      console.error(`[compress] lesson ${lesson._id}: ${err.message}`);
      return false;
    })) started += 1;
  }
  return started;
}

/** Runs resumeCompressions now and then every few minutes (call from one worker only). */
export function scheduleCompressionSweep() {
  const sweep = () => resumeCompressions()
    .then(n => { if (n) console.log(`[compress] resumed ${n} lesson video compression(s)`); })
    .catch(err => console.error(`[compress] could not resume compressions: ${err.message}`));
  sweep();
  setInterval(sweep, STALE_COMPRESSION_MS).unref();
}

export { COMPRESSED_MAX_BYTES };
