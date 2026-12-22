import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateCostUsd, purposeOf } from '../openai_usage/openai_usage.service.js';

test('estimates the cost from tokens by model, longest model name first', () => {
  assert.equal(estimateCostUsd({ model: 'gpt-4o-mini-2024-07-18', inputTokens: 1_000_000, outputTokens: 1_000_000 }), 0.75);
  assert.equal(estimateCostUsd({ model: 'gpt-4o-2024-08-06', inputTokens: 1_000_000, outputTokens: 0 }), 2.5);
});

test('prices whisper by audio seconds, and gives null when it cannot be priced', () => {
  assert.equal(estimateCostUsd({ model: 'whisper-1', audioSeconds: 600 }), 0.06);
  assert.equal(estimateCostUsd({ model: 'whisper-1' }), null);
  assert.equal(estimateCostUsd({ model: 'some-new-model', inputTokens: 10, outputTokens: 10 }), null);
});

test('names what a call was for from its address', () => {
  assert.equal(purposeOf('https://api.openai.com/v1/chat/completions'), 'Text (questions, answer marking)');
  assert.equal(purposeOf('https://api.openai.com/v1/audio/transcriptions'), 'Speech to text');
  assert.equal(purposeOf('https://api.openai.com/v1/audio/speech'), 'Text to speech');
});

import { shapeCosts, shapeUsage } from '../openai_usage/openai_admin.js';

test('shapes OpenAI cost buckets into totals by day and line item', () => {
  const r = shapeCosts([
    { start_time: 1766275200, results: [{ amount: { value: 1.25 }, line_item: 'gpt-4o, input' }, { amount: { value: 0.75 }, line_item: 'gpt-4o, output' }] },
    { start_time: 1766361600, results: [{ amount: { value: 0.5 }, line_item: 'gpt-4o, input' }] },
  ]);
  assert.equal(r.totalUsd, 2.5);
  assert.equal(r.byDay.length, 2);
  assert.deepEqual(r.byItem[0], { item: 'gpt-4o, input', usd: 1.75 });
});

test('shapes usage buckets from the three endpoints and drops empty rows', () => {
  const rows = shapeUsage({
    completions: [{ start_time: 1766275200, results: [{ model: 'gpt-4o', num_model_requests: 3, input_tokens: 900, output_tokens: 120 }, { model: 'idle', num_model_requests: 0 }] }],
    speeches: [{ start_time: 1766275200, results: [{ model: 'gpt-4o-mini-tts', num_model_requests: 2, characters: 500 }] }],
    transcriptions: [],
  });
  assert.equal(rows.length, 2);
  assert.ok(rows.some(r => r.kind === 'Text' && r.inputTokens === 900));
  assert.ok(rows.some(r => r.kind === 'Text to speech' && r.quantity === '500 characters'));
});

import { allocateSpend, cleanCreditInput } from '../openai_usage/openai_credits.service.js';

test('spend is used against the oldest credit first, leaving each credit a balance', () => {
  const r = allocateSpend([{ amountUsd: 10 }, { amountUsd: 20 }, { amountUsd: 5 }], 14);
  assert.deepEqual(r.rows.map(x => [x.usedUsd, x.balanceUsd]), [[10, 0], [4, 16], [0, 5]]);
  assert.equal(r.addedUsd, 35);
  assert.equal(r.remainingUsd, 21);
  assert.equal(r.overspentUsd, 0);
});

test('spend beyond the credits added leaves 0 and reports the overspend', () => {
  const r = allocateSpend([{ amountUsd: 10 }], 12.5);
  assert.equal(r.remainingUsd, 0);
  assert.equal(r.overspentUsd, 2.5);
  assert.equal(allocateSpend([], 5).remainingUsd, 0);
});

test('credit form: amount must be above 0 and the date a real day that is not in the future', () => {
  assert.equal(cleanCreditInput({ amountUsd: '25.50', addedOn: '2026-12-01', note: ' top up ' }).amountUsd, 25.5);
  assert.equal(cleanCreditInput({ amountUsd: 5, addedOn: '2026-12-01', note: ' top up ' }).note, 'top up');
  for (const bad of [{ amountUsd: 0, addedOn: '2026-12-01' }, { amountUsd: '', addedOn: '2026-12-01' }, { amountUsd: 5, addedOn: '2999-01-01' }, { amountUsd: 5, addedOn: 'x' }, { amountUsd: 'abc', addedOn: '2026-12-01' }]) {
    assert.throws(() => cleanCreditInput(bad), /Enter|Choose/);
  }
});
