import { test, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import QuizStart from '../quiz_attempts/quiz_start.model.js';
import Course from '../courses/course.model.js';
import { questionsForAttempt, claimAttempt, SUBMIT_STALE_MS } from '../quiz_attempts/quiz_draw.service.js';

const query = value => ({ select: () => query(value), sort: () => query(value), lean: async () => value });
const pool = Array.from({ length: 6 }, (_, i) => ({ _id: `q${i}`, difficulty: 'beginner' }));
const topic = { _id: 't1', courseId: 'c1' };
const ask = count => questionsForAttempt({ userId: 'u1', topic, pool, count });
const ids = list => list.map(q => q._id).sort();

function stored(doc) {
  const writes = [];
  mock.method(QuizStart, 'createIndexes', async () => {});
  mock.method(Course, 'findById', () => query({ aptitudeEnabled: false }));
  mock.method(QuizStart, 'findOne', () => query(doc.current));
  mock.method(QuizStart, 'updateOne', async (filter, update) => {
    writes.push(update);
    doc.current = update.$set ? { ...doc.current, ...update.$set } : (doc.current || update.$setOnInsert);
  });
  return writes;
}
afterEach(() => mock.restoreAll());

test('a running draw that still fits is asked again, without a write', async () => {
  const writes = stored({ current: { _id: 's', level: null, questionIds: ['q1', 'q2'] } });
  assert.deepEqual(ids(await ask(2)), ['q1', 'q2']);
  assert.equal(writes.length, 0);
});

test('a draw that no longer fits is replaced', async () => {
  const writes = stored({ current: { _id: 's', level: null, questionIds: ['q1', 'q2'] } });
  assert.equal((await ask(3)).length, 3);
  assert.equal(writes.length, 1);
});

test('nothing new is drawn while the answers are being marked', async () => {
  const writes = stored({ current: { _id: 's', level: null, questionIds: ['q1', 'q2'], submittingAt: new Date() } });
  assert.deepEqual(ids(await ask(3)), ['q1', 'q2']);
  assert.equal(writes.length, 0);
});

test('a submit that never finished stops blocking after a while', async () => {
  const old = new Date(Date.now() - SUBMIT_STALE_MS - 1000);
  const writes = stored({ current: { _id: 's', level: null, questionIds: ['q1'], submittingAt: old } });
  assert.equal((await ask(3)).length, 3);
  assert.equal(writes.length, 1);
});

test('the first draw returns what was stored, so two tabs get the same questions', async () => {
  const other = { _id: 's', level: null, questionIds: ['q4', 'q5'] };
  const doc = { current: null };
  stored(doc);
  mock.method(QuizStart, 'updateOne', async () => { doc.current = other; }); // another tab got there first
  assert.deepEqual(ids(await ask(2)), ['q4', 'q5']);
});

test('only an attempt not already being submitted can be claimed', async () => {
  let filter;
  mock.method(QuizStart, 'findOneAndUpdate', (f) => { filter = f; return query(null); });
  assert.equal(await claimAttempt({ _id: 's' }), false);
  assert.equal(filter._id, 's');
  assert.equal(filter.$or[0].submittingAt, null);
  assert.ok(filter.$or[1].submittingAt.$lt instanceof Date);
});
