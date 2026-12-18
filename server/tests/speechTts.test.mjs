import test from 'node:test';
import assert from 'node:assert/strict';
import { ttsInput, speakText, allowTts, TTS_MAX_CHARS } from '../speech/speech_tts.js';

test('the text to read is trimmed and must be present and short', () => {
  assert.equal(ttsInput('  Hello   there \n friend '), 'Hello there friend');
  assert.throws(() => ttsInput('   '), /no text/);
  assert.throws(() => ttsInput('x'.repeat(TTS_MAX_CHARS + 1)), /too long/);
});

test('speaking sends the text and a human-style instruction, and returns base64 mp3', async () => {
  let sent;
  const client = { audio: { speech: { create: async (args) => { sent = args; return { arrayBuffer: async () => Uint8Array.from([1, 2, 3]).buffer }; } } } };
  const out = await speakText('नमस्ते दोस्तों', { client });
  assert.equal(out.mime, 'audio/mpeg');
  assert.equal(Buffer.from(out.audio, 'base64').length, 3);
  assert.equal(sent.input, 'नमस्ते दोस्तों');
  assert.equal(sent.response_format, 'mp3');
  assert.match(sent.instructions, /natural/i);
});

test('one user can only ask for so many pieces a minute', () => {
  const t0 = 1_000_000;
  let allowed = 0;
  for (let i = 0; i < 200; i += 1) if (allowTts('u-rate', t0 + i)) allowed += 1;
  assert.equal(allowed, 90);
  assert.equal(allowTts('u-rate', t0 + 61_000), true);   // a minute later it is allowed again
  assert.equal(allowTts('someone-else', t0), true);
});
