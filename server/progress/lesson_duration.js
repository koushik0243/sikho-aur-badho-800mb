import fs from 'fs';
import Topic from '../topics/topic.model.js';
import { resolveUploadPath, videoLengthSec } from '../_helpers/videoConvert.js';

// A lesson video's real length, so a progress report can't make a video "complete" by
// claiming it is one second long (QA C5). Read from the uploaded file with ffmpeg once per
// file (cached for as long as the file is unchanged).

const cache = new Map(); // "<path>|<mtime>" → Promise<number|null>
const MAX_CACHE = 2000;

function probedSeconds(fullPath) {
  let key;
  try { key = `${fullPath}|${fs.statSync(fullPath).mtimeMs}`; } catch { return Promise.resolve(null); }
  if (!cache.has(key)) {
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    // From the header, else measured by reading the file (QA D3: a WebM without a length).
    cache.set(key, videoLengthSec(fullPath)
      .then(sec => (sec > 0 ? sec : null))
      .catch(() => { cache.delete(key); return null; }));
  }
  return cache.get(key);
}

const savedSeconds = (t) =>
  (Number(t.duration_hr) || 0) * 3600 + (Number(t.duration_min) || 0) * 60 + (Number(t.duration_sec) || 0);

/**
 * The length to judge a lesson's progress by, in seconds (0 when unknown).
 * An uploaded video: its real length. Otherwise the player's figure — a length typed on the
 * lesson may be off, and the learner must still be able to finish — but never under half of
 * that saved length, so a report can't shrink the video to nothing.
 * @param {string} topicId
 * @param {number} reportedDuration  the length the player reports
 */
export async function lessonDurationSec(topicId, reportedDuration) {
  // A browser reports "Infinity" for a video without a length in its header: not a length.
  const reported = Number.isFinite(Number(reportedDuration)) && Number(reportedDuration) > 0 ? Number(reportedDuration) : 0;
  const topic = await Topic.findById(topicId).select('videoUrl duration_hr duration_min duration_sec').lean();
  if (!topic) return reported;
  const fullPath = resolveUploadPath(topic.videoUrl);
  const probed = fullPath ? await probedSeconds(fullPath) : null;
  if (probed) return probed;
  return Math.max(reported, savedSeconds(topic) / 2);
}
