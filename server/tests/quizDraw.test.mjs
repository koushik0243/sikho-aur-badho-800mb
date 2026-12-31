import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelCounts, drawQuestions } from '../quiz_attempts/quiz_draw.js';

const tier = (difficulty, n) => Array.from({ length: n }, (_, i) => ({ _id: `${difficulty}${i}`, difficulty }));
const pool = (b, i, a) => [...tier('beginner', b), ...tier('intermediate', i), ...tier('advanced', a)];
const tally = list => list.reduce((t, q) => ({ ...t, [q.difficulty]: (t[q.difficulty] || 0) + 1 }),
  { beginner: 0, intermediate: 0, advanced: 0 });

test('each aptitude level takes 80 / 10 / 10 of the number of questions', () => {
  assert.deepEqual(levelCounts('beginner', 20), { beginner: 16, intermediate: 2, advanced: 2 });
  assert.deepEqual(levelCounts('intermediate', 20), { beginner: 2, intermediate: 16, advanced: 2 });
  assert.deepEqual(levelCounts('expert', 20), { beginner: 2, intermediate: 2, advanced: 16 });
});

test('the shares always add up to the number of questions', () => {
  for (const level of ['beginner', 'intermediate', 'expert']) {
    for (let n = 1; n <= 60; n += 1) {
      const c = levelCounts(level, n);
      assert.equal(c.beginner + c.intermediate + c.advanced, n, `${level} ${n}`);
    }
  }
});

test('20 of 60 selected questions, in the level\'s mix', () => {
  const all = pool(20, 20, 20);
  assert.deepEqual(tally(drawQuestions(all, 20, 'beginner')), { beginner: 16, intermediate: 2, advanced: 2 });
  assert.deepEqual(tally(drawQuestions(all, 20, 'intermediate')), { beginner: 2, intermediate: 16, advanced: 2 });
  assert.deepEqual(tally(drawQuestions(all, 20, 'expert')), { beginner: 2, intermediate: 2, advanced: 16 });
});

test('a short difficulty is filled from the others, so the total stays the same', () => {
  const drawn = drawQuestions(pool(5, 30, 1), 20, 'beginner');
  assert.equal(drawn.length, 20);
  assert.deepEqual(tally(drawn), { beginner: 5, intermediate: 14, advanced: 1 });
  assert.deepEqual(tally(drawQuestions(pool(30, 30, 3), 20, 'expert')), { beginner: 2, intermediate: 15, advanced: 3 });
});

test('no question is drawn twice, and the pool is left as it is', () => {
  const all = pool(20, 20, 20);
  const copy = [...all];
  const drawn = drawQuestions(all, 40, 'beginner');
  assert.equal(new Set(drawn.map(q => q._id)).size, 40);
  assert.deepEqual(all, copy);
});

test('without an aptitude level it is a random pick from every selected question', () => {
  const all = pool(20, 20, 20);
  assert.equal(drawQuestions(all, 20, null).length, 20);
  assert.notDeepEqual(drawQuestions(all, 20, null), drawQuestions(all, 20, null));
});

test('asking for more than there are gives all of them', () => {
  assert.equal(drawQuestions(pool(1, 1, 1), 20, 'expert').length, 3);
});
