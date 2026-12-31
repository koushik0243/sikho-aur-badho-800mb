import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  requiredAnswers, quizBlockMessage, selectedPool, countedAnswers, marksFor, marksScored, totalScoreOf,
} from '../quiz_attempts/quiz_minimum.js';

const q = id => ({ _id: id });
const answered = id => ({ questionId: id, status: 'answered', userAnswer: 'उत्तर' });
const open = id => ({ questionId: id, status: 'skipped', userAnswer: '' });

test('the number of questions is the quiz setting; 0 means every selected question', () => {
  assert.equal(requiredAnswers({ maxQuestions: 20 }, 30), 20);
  assert.equal(requiredAnswers({ maxQuestions: 0 }, 12), 12);
});

test('a quiz with no selected question cannot be started', () => {
  assert.match(quizBlockMessage({ available: 0, required: 20 }), /no questions/i);
  assert.match(quizBlockMessage({ available: 0, required: 0 }), /no questions/i);
});

test('a quiz with fewer selected questions than the minimum cannot be started', () => {
  const message = quizBlockMessage({ available: 10, required: 20 });
  assert.match(message, /asks 20/);
  assert.match(message, /only 10/);
});

test('a quiz with enough selected questions can be started', () => {
  assert.equal(quizBlockMessage({ available: 20, required: 20 }), '');
  assert.equal(quizBlockMessage({ available: 30, required: 20 }), '');
});

test('only selected questions reach the learner, and none when nothing is selected', () => {
  const all = [q('a'), q('b'), q('c')];
  assert.deepEqual(selectedPool(all, ['c', 'a', 'gone']), [q('a'), q('c')]);
  assert.deepEqual(selectedPool(all, []), []);
  assert.deepEqual(selectedPool(all, undefined), []);
});

const pool = ids => ids.map(id => ({ _id: id, question: `Q ${id}` }));
const ids = entries => entries.map(a => a.questionId);

test('unanswered questions beyond the minimum do not count', () => {
  const submitted = [answered('a'), open('b'), answered('c'), open('d')];
  assert.deepEqual(ids(countedAnswers(submitted, pool(['a', 'b', 'c', 'd']), 2)), ['a', 'c']);
});

test('answering more than the minimum counts every answer', () => {
  const submitted = [answered('a'), answered('b'), answered('c')];
  assert.equal(countedAnswers(submitted, pool(['a', 'b', 'c']), 2).length, 3);
});

test('when time runs out short of the minimum, the shortfall counts as unanswered', () => {
  const submitted = [open('a'), answered('b'), open('c'), open('d')];
  assert.deepEqual(ids(countedAnswers(submitted, pool(['a', 'b', 'c', 'd']), 3)), ['a', 'b', 'c']);
});

test('a request that leaves questions out cannot shrink what it is marked on', () => {
  const counted = countedAnswers([answered('b')], pool(['a', 'b', 'c', 'd']), 3);
  assert.equal(counted.length, 3);
  assert.equal(counted.filter(a => a.status === 'skipped').length, 2);
});

test('repeated and unselected questions are ignored', () => {
  const submitted = [answered('a'), answered('a'), answered('zz')];
  assert.deepEqual(ids(countedAnswers(submitted, pool(['a', 'b']), 1)), ['a']);
});

test('a blank "answered" entry is not an answer', () => {
  const submitted = [{ questionId: 'a', status: 'answered', userAnswer: '  ' }, answered('b')];
  assert.deepEqual(ids(countedAnswers(submitted, pool(['a', 'b']), 1)), ['b']);
});

test('the question text is the server\'s, and nothing else from the request is kept', () => {
  const [entry] = countedAnswers([{ ...answered('a'), questionText: 'forged', aiScore: 999 }], pool(['a']), 1);
  assert.deepEqual(entry, { questionId: 'a', questionText: 'Q a', userAnswer: 'उत्तर', status: 'answered' });
});

// Certificates and reports read totalScore / sum(maxScore), so the marks must always total 100.
test('every question has the same weight and the marks total exactly 100', () => {
  for (const n of [1, 3, 20, 21, 51, 60, 101, 120, 347]) {
    const marks = marksFor(n);
    assert.equal(marks.length, n);
    assert.equal(Math.round(marks.reduce((s, m) => s + m, 0) * 100), 10000, `total for ${n}`);
    assert.ok(Math.max(...marks) - Math.min(...marks) < 0.011, `weights for ${n}`);
  }
});

test('all right scores 100 and half right about 50, however many were answered', () => {
  for (const n of [3, 51, 120]) {
    const marks = marksFor(n);
    assert.equal(totalScoreOf(marks.map(m => ({ aiScore: marksScored(10, m) }))), 100);
    const half = totalScoreOf(marks.map((m, i) => ({ aiScore: marksScored(i % 2 ? 10 : 0, m) })));
    assert.ok(Math.abs(half - 50) <= 17, `half of ${n}: ${half}`);
  }
});
