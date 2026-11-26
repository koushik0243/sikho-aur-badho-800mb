// Makes the small "AI copy" of a lesson video.
//
// A lesson video (up to 800 MB) is what learners watch. QA generation sends a video to
// OpenAI, which accepts at most 25 MB per file, so every lesson video also gets a
// compressed copy of at most 24 MB (COMPRESSED_MAX_BYTES): H.264/AAC MP4 at 360p (or 240p
// for long videos), with the bitrate worked out from the video's length. Learners never
// see this copy; only the QA generation (topics/topic.transcript.js) uses it.
//
// The copy lives in public/uploads/lesson-videos/compressed/, so it is a protected upload
// (middleware/mediaAuth.js) that super admins and store owners can open and learners can't
// (no learner-facing record points at it — _helpers/learnerCourseAccess.js).
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { runFfmpeg } from './videoConvert.js';
import { createJobQueue } from './jobQueue.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export const COMPRESSED_MAX_BYTES = 24 * 1024 * 1024;
export const COMPRESSED_MAX_LABEL = '24 MB';
export const COMPRESSED_DIR_URL = '/uploads/lesson-videos/compressed';
const COMPRESSED_DIR = path.join(PUBLIC_DIR, 'uploads', 'lesson-videos', 'compressed');

// Aim below the cap: the encoder's average bitrate drifts a little, and the MP4 container
// adds a few percent on top of the audio + video streams.
const TARGET_FILL = 0.9;
const CONTAINER_OVERHEAD = 0.03;
const MAX_ATTEMPTS = 3;           // each retry lowers the bitrate by how far the last one overshot
const PROBE_TIMEOUT_MS = 60 * 1000;
const COMPRESS_TIMEOUT_MS = 4 * 60 * 60 * 1000;

// Audio carries what OpenAI transcribes, so it gets its share first (mono AAC).
const AUDIO = { maxKbps: 64, minKbps: 16, share: 0.35 };
// 360p when there are enough bits for it, otherwise 240p; frame rate drops for long videos.
const HIGH_RES = { height: 360, minKbps: 220 };
const LOW_RES = { height: 240 };
const MIN_VIDEO_KBPS = 8;
const FPS_STEPS = [
  { minKbps: 300, fps: 24 },
  { minKbps: 120, fps: 15 },
  { minKbps: 40, fps: 10 },
  { minKbps: 0, fps: 5 },
];

// One compression at a time: an x264 encode already uses every CPU core.
const runCompression = createJobQueue(1);
const inFlight = new Set();
// While a compression is queued or running, onHeartbeat() is called this often, so other
// cluster workers can tell a live job from one whose worker died (topic.transcript.js).
export const COMPRESSION_HEARTBEAT_MS = 60 * 1000;

// A failure that trying again can't fix (unreadable file, too long for 24 MB): the video
// has to be uploaded again. Any other failure (ffmpeg killed, timeout, …) is retried.
const permanent = (message) => Object.assign(new Error(message), { permanent: true });

/** { durationSec, hasVideo, hasAudio, fps } of a media file, read from ffmpeg's stream list. */
export async function probeMedia(filePath) {
  const { stderr } = await runFfmpeg(['-hide_banner', '-nostdin', '-i', filePath], PROBE_TIMEOUT_MS);
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const durationSec = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
  const videoLine = stderr.split('\n').find(l => /Stream #\d+:\d+.*: Video: /.test(l) && !/attached pic/i.test(l)) || '';
  const fpsMatch = /([\d.]+)\s*fps/.exec(videoLine);
  return {
    durationSec,
    hasVideo: !!videoLine,
    hasAudio: /Stream #\d+:\d+.*: Audio: /.test(stderr),
    fps: fpsMatch ? Number(fpsMatch[1]) : 0,
  };
}

/**
 * Bitrates, height and frame rate that fit a video of this length into `targetBytes`.
 * Pure (no I/O), so it is easy to test.
 * @returns {{ audioKbps: number, videoKbps: number, height: number, fps: number }}
 */
export function planCompression({ durationSec, hasAudio = true, sourceFps = 0 }, targetBytes = COMPRESSED_MAX_BYTES * TARGET_FILL) {
  if (!(durationSec > 0)) throw permanent('Could not read the length of this video.');
  const totalKbps = (targetBytes * 8 * (1 - CONTAINER_OVERHEAD)) / 1000 / durationSec;
  const audioKbps = hasAudio
    ? Math.round(Math.min(AUDIO.maxKbps, Math.max(AUDIO.minKbps, totalKbps * AUDIO.share)))
    : 0;
  const videoKbps = Math.max(MIN_VIDEO_KBPS, Math.floor(totalKbps - audioKbps));
  const height = videoKbps >= HIGH_RES.minKbps ? HIGH_RES.height : LOW_RES.height;
  const stepFps = FPS_STEPS.find(s => videoKbps >= s.minKbps).fps;
  const fps = sourceFps > 0 ? Math.min(stepFps, Math.round(sourceFps)) : stepFps;
  return { audioKbps, videoKbps, height, fps };
}

function compressArgs(src, dest, plan, probe) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', src, '-sn', '-dn'];
  if (probe.hasVideo) {
    const v = plan.videoKbps;
    args.push(
      '-map', '0:V:0',
      // Never upscale; H.264 needs even dimensions.
      '-vf', `scale=-2:'trunc(min(${plan.height},ih)/2)*2',fps=${plan.fps}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-b:v', `${v}k`, '-maxrate', `${Math.round(v * 1.2)}k`, '-bufsize', `${v * 2}k`,
    );
  }
  if (probe.hasAudio) {
    args.push(
      '-map', '0:a:0',
      '-c:a', 'aac', '-ac', '1', '-ar', plan.audioKbps >= 32 ? '22050' : '16000', '-b:a', `${plan.audioKbps}k`,
    );
  }
  args.push('-movflags', '+faststart', '-f', 'mp4', dest);
  return args;
}

async function encode(src, dest, plan, probe) {
  const { code, signal, stderr } = await runFfmpeg(compressArgs(src, dest, plan, probe), COMPRESS_TIMEOUT_MS);
  if (code === 0) return;
  if (signal) throw new Error('Compressing the video took too long.');
  throw new Error(`Could not compress the video: ${stderr.trim().split('\n').pop() || `ffmpeg exited with code ${code}`}`);
}

/**
 * Compresses `src` into `dest` (an MP4 of at most COMPRESSED_MAX_BYTES). When an encode
 * overshoots, it is redone at a proportionally lower bitrate.
 * @returns {Promise<{ size: number, plan: object }>}
 */
export async function compressVideoFile(src, dest) {
  const probe = await probeMedia(src);
  if (!probe.hasVideo && !probe.hasAudio) throw permanent('This file could not be read as a video.');
  let targetBytes = COMPRESSED_MAX_BYTES * TARGET_FILL;
  const partial = `${dest}.part`;
  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const plan = planCompression({ durationSec: probe.durationSec, hasAudio: probe.hasAudio, sourceFps: probe.fps }, targetBytes);
      await encode(src, partial, plan, probe);
      const { size } = await fsp.stat(partial);
      if (size <= COMPRESSED_MAX_BYTES) {
        await fsp.rename(partial, dest);
        return { size, plan };
      }
      targetBytes *= (COMPRESSED_MAX_BYTES * TARGET_FILL) / size;
    }
    throw permanent(`This video is too long to fit a ${COMPRESSED_MAX_LABEL} copy for QA generation.`);
  } finally {
    await fsp.rm(partial, { force: true }).catch(() => {});
  }
}

/** Absolute path and stored URL for the compressed copy of an uploaded video URL. */
export function compressedTargetFor(videoUrl) {
  const base = path.basename(String(videoUrl), path.extname(String(videoUrl)));
  const name = `${base}-ai-${Date.now()}.mp4`;
  return { filePath: path.join(COMPRESSED_DIR, name), url: `${COMPRESSED_DIR_URL}/${name}` };
}

/**
 * Queues one compression (deduplicated by `key`, one at a time). Never throws.
 *   src            — absolute path of the lesson video
 *   videoUrl       — its stored URL (names the output file)
 *   save(result)   — stores { url, size } on the record; resolves to false when the record
 *                    no longer uses `src` (then the new copy is deleted)
 *   onReady()      — called once the record points at the copy
 *   onFailed(err)  — marks the record failed (err.permanent: uploading again is needed)
 *   onHeartbeat()  — called every COMPRESSION_HEARTBEAT_MS while queued or running
 */
export function queueCompression({ key, src, videoUrl, save, onReady, onFailed, onHeartbeat }) {
  if (!key || inFlight.has(key)) return;
  inFlight.add(key);
  const heartbeat = onHeartbeat
    ? setInterval(() => Promise.resolve(onHeartbeat()).catch(() => {}), COMPRESSION_HEARTBEAT_MS)
    : null;
  heartbeat?.unref?.();
  runCompression(async () => {
    if (!src || !fs.existsSync(src)) throw permanent('The uploaded video file is missing.');
    await fsp.mkdir(COMPRESSED_DIR, { recursive: true });
    const target = compressedTargetFor(videoUrl);
    const { size } = await compressVideoFile(src, target.filePath);
    let matched = false;
    try {
      matched = await save({ url: target.url, size });
    } finally {
      if (!matched) await fsp.rm(target.filePath, { force: true }).catch(() => {});
    }
    if (matched) onReady?.();
  })
    .catch(async (err) => {
      console.error(`[compress] ${key}: ${err.message}`);
      await Promise.resolve(onFailed?.(err)).catch(() => {});
    })
    .finally(() => {
      if (heartbeat) clearInterval(heartbeat);
      inFlight.delete(key);
    });
}

export const isCompressing = (key) => inFlight.has(key);
