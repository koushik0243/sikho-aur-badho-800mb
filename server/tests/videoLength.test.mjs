import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { measureDurationSec, planConversion, probeVideo, videoLengthSec } from '../_helpers/videoConvert.js';

// QA D3: a WebM recorded in a browser has no length in its header ("Duration: N/A"). Its
// length is measured from the file, and it is rewritten so browsers can read it too.

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-length-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A 4-second VP8 WebM written to a pipe, as a browser recorder streams it: no length in its header. */
function streamedWebm() {
  const file = path.join(dir, 'recorded.webm');
  const r = spawnSync(ffmpegPath, [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=4:size=160x120:rate=10',
    '-c:v', 'libvpx', '-b:v', '100k', '-f', 'webm', 'pipe:1',
  ], { maxBuffer: 50 * 1024 * 1024 });
  assert.equal(r.status, 0, String(r.stderr));
  fs.writeFileSync(file, r.stdout);
  return file;
}

test('a streamed WebM has no length in its header, but its measured length is right', async () => {
  const file = streamedWebm();
  const probe = await probeVideo(file);
  assert.equal(probe.durationSec, null);
  const measured = await measureDurationSec(file);
  assert.ok(measured > 3.5 && measured < 4.5, `measured ${measured}`);
  assert.ok(Math.abs((await videoLengthSec(file)) - measured) < 0.01);
});

test('a playable video without a header length is rewrapped; one with it is kept', () => {
  assert.equal(planConversion('.webm', { videoCodec: 'vp8', audioCodec: '', durationSec: null }), 'rewrap');
  assert.equal(planConversion('.webm', { videoCodec: 'vp8', audioCodec: '', durationSec: 4 }), 'none');
  assert.equal(planConversion('.mp4', { videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac', durationSec: null }), 'rewrap');
  assert.equal(planConversion('.mkv', { videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac', durationSec: null }), 'remux');
});

test('rewrapping with a stream copy writes the length into the header', async () => {
  const src = streamedWebm();
  const dest = path.join(dir, 'fixed.webm');
  const r = spawnSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-c', 'copy', '-f', 'webm', dest]);
  assert.equal(r.status, 0, String(r.stderr));
  const probe = await probeVideo(dest);
  assert.ok(probe.durationSec > 3.5 && probe.durationSec < 4.5, `header length ${probe.durationSec}`);
});

test('a file that is not a video has no measurable length', async () => {
  const file = path.join(dir, 'not-video.webm');
  fs.writeFileSync(file, 'not a video');
  assert.equal(await measureDurationSec(file), null);
});
