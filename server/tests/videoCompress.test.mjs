import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCompression, COMPRESSED_MAX_BYTES } from '../_helpers/videoCompress.js';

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
