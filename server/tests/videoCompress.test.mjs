import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCompression, COMPRESSED_MAX_BYTES, encodedFraction, estimateSecondsLeft } from '../_helpers/videoCompress.js';

const fitsBudget = ({ audioKbps, videoKbps }, durationSec) =>
  ((audioKbps + videoKbps) * 1000 / 8) * durationSec <= COMPRESSED_MAX_BYTES;

test('a 5-minute video gets 360p with good audio', () => {
  const plan = planCompression({ durationSec: 300, hasAudio: true, sourceFps: 30 });
  assert.equal(plan.height, 360);
  assert.equal(plan.audioKbps, 64);
  assert.equal(plan.fps, 24);
  assert.ok(fitsBudget(plan, 300));
});

test('a 1-hour video drops to 240p and a lower frame rate but still fits 24 MB', () => {
  const plan = planCompression({ durationSec: 3600, hasAudio: true, sourceFps: 25 });
  assert.equal(plan.height, 240);
  assert.ok(plan.fps <= 15);
  assert.ok(plan.audioKbps >= 16);
  assert.ok(fitsBudget(plan, 3600));
});

test('never raises the frame rate above the source', () => {
  const plan = planCompression({ durationSec: 120, hasAudio: true, sourceFps: 12 });
  assert.equal(plan.fps, 12);
});

test('a video without audio spends every bit on the picture', () => {
  const plan = planCompression({ durationSec: 600, hasAudio: false });
  assert.equal(plan.audioKbps, 0);
  assert.ok(plan.videoKbps > 250);
});

test('rejects a video whose length cannot be read', () => {
  assert.throws(() => planCompression({ durationSec: 0 }), /length/);
});

test('reads how far the encode is from the latest ffmpeg progress block', () => {
  const out = 'frame=10\nout_time_us=30000000\nprogress=continue\nframe=20\nout_time_us=60000000\nprogress=continue\n';
  assert.equal(encodedFraction(out, 600), 0.1);
});

test('encode progress is capped at 1 and is null when it cannot be read', () => {
  assert.equal(encodedFraction('out_time_us=900000000\n', 600), 1);
  assert.equal(encodedFraction('out_time_us=N/A\n', 600), null);
  assert.equal(encodedFraction('frame=1\n', 600), null);
  assert.equal(encodedFraction('out_time_us=1000000\n', 0), null);
});

test('ignores a progress line that has not fully arrived yet', () => {
  assert.equal(encodedFraction('out_time_us=60000000\nout_time_us=12', 600), 0.1);
});

test('time left grows with the work still to do', () => {
  // 25 % done in 60 s → 180 s left at the same speed.
  assert.equal(estimateSecondsLeft({ fraction: 0.25, elapsedMs: 60000 }), 180);
  assert.equal(estimateSecondsLeft({ fraction: 1, elapsedMs: 60000 }), 0);
});

test('no time estimate until the encode has run long enough to measure', () => {
  assert.equal(estimateSecondsLeft({ fraction: 0, elapsedMs: 60000 }), null);
  assert.equal(estimateSecondsLeft({ fraction: 0.5, elapsedMs: 1000 }), null);
  assert.equal(estimateSecondsLeft({ fraction: null, elapsedMs: 60000 }), null);
});
