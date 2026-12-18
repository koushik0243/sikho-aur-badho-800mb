import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shuffled } from '../quiz_questions/quiz_question.service.js';

test('shuffled keeps every item, leaves the input alone and changes the order', () => {
  const input = Array.from({ length: 30 }, (_, i) => i);
  const copy = [...input];
  const out = shuffled(input);
  assert.deepEqual(input, copy);
  assert.deepEqual([...out].sort((a, b) => a - b), input);
  assert.notDeepEqual(out, input); // 1 in 30! to fail by chance
});

test('two draws are not the same list', () => {
  const input = Array.from({ length: 30 }, (_, i) => i);
  assert.notDeepEqual(shuffled(input), shuffled(input));
});
