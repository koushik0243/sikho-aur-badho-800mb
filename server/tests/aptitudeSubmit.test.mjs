import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Course from '../courses/course.model.js';
import AptitudeQuestion from '../aptitude_questions/aptitude_question.model.js';
import AptitudeAttempt from '../aptitude_attempts/aptitude_attempt.model.js';
import AptitudeStart from '../aptitude_attempts/aptitude_start.model.js';
import { submitAttempt, startTest } from '../aptitude_attempts/aptitude_attempt.service.js';

// The aptitude test is marked over the course's selected questions, never over whatever the
// request lists: sending one answer must not make that answer worth all 100 marks.

// No key: the answer judge is skipped and word matching scores, so nothing leaves the machine.
delete process.env.OPENAI_API_KEY;

const id = n => String(n).padStart(24, '0');
const question = (n, extra = {}) => ({
  _id: id(n), courseId: id(91), deletedAt: null, question: `Question ${n}`, answer: `alpha${n} bravo${n} charlie${n}`, ...extra,
});
const POOL = [1, 2, 3, 4].map(n => question(n));
const right = n => ({ questionId: id(n), userAnswer: question(n).answer, status: 'answered' });
const selection = questions => ({ aptitudeEnabled: true, aptitudeSelectedQuestionIds: questions.map(q => q._id) });
const query = value => ({ select: () => ({ lean: async () => value }), lean: async () => value });

let course;
let bank;      // the questions in the database
let snapshot;  // the question ids recorded when the learner started
let released;

beforeEach(() => {
  course = selection(POOL);
  bank = POOL;
  snapshot = undefined;
  released = false;
  mock.method(console, 'error', () => {});
  mock.method(Course, 'findById', () => query(course));
  // Stands in for the database: the id, course and not-deleted filters are all applied.
  mock.method(AptitudeQuestion, 'find', filter => query(bank.filter(q => filter._id.$in.map(String).includes(q._id)
    && q.courseId === String(filter.courseId) && q.deletedAt === filter.deletedAt)));
  mock.method(AptitudeAttempt, 'exists', async () => null);
  mock.method(AptitudeAttempt, 'create', async doc => doc);
  mock.method(AptitudeStart, 'findOneAndUpdate', () => query({ startedAt: new Date(), questionIds: snapshot }));
  mock.method(AptitudeStart, 'updateOne', async () => { released = true; });
});
afterEach(() => mock.restoreAll());

const submit = answers => submitAttempt({ userId: id(90), courseId: id(91), answers });

test('one right answer out of four earns a quarter, not 100', async () => {
  const attempt = await submit([right(1)]);
  assert.equal(attempt.totalScore, 25);
  assert.equal(attempt.answers.length, 4);
  assert.deepEqual(attempt.answers.map(a => a.status), ['answered', 'skipped', 'skipped', 'skipped']);
});

test('the same question sent many times counts once', async () => {
  const attempt = await submit([right(1), right(1), right(1), right(1)]);
  assert.equal(attempt.totalScore, 25);
  assert.equal(attempt.answers.length, 4);
});

test('a question that is not part of the test is ignored', async () => {
  const attempt = await submit([{ questionId: id(77), userAnswer: 'anything', status: 'answered' }, null, right(2)]);
  assert.equal(attempt.totalScore, 25);
  assert.ok(!attempt.answers.some(a => String(a.questionId) === id(77)));
});

test('a full submission still shares 100 marks, in the order the learner saw them', async () => {
  const attempt = await submit([right(3), right(1), right(4), right(2)]);
  assert.equal(attempt.totalScore, 100);
  assert.deepEqual(attempt.answers.map(a => a.questionId), [id(3), id(1), id(4), id(2)]);
  assert.deepEqual(attempt.answers.map(a => a.maxScore), [25, 25, 25, 25]);
});

test('a course without an aptitude test refuses the submit and keeps the one attempt unused', async () => {
  course = { aptitudeEnabled: false, aptitudeSelectedQuestionIds: POOL.map(q => q._id) };
  await assert.rejects(submit([right(1)]), { statusCode: 400 });
  assert.equal(released, true);
  assert.equal(AptitudeAttempt.create.mock.callCount(), 0);
});

test('every share of the marks is equal, so no question is worth more for being sent last', async () => {
  for (const count of [30, 51, 120]) {
    bank = Array.from({ length: count }, (_, i) => question(i + 1));
    course = selection(bank);
    const blank = bank.slice(0, -1).map(q => ({ questionId: q._id, userAnswer: '', status: 'skipped' }));
    const one = await submit([...blank, right(count)]);
    assert.ok(one.totalScore <= Math.ceil(100 / count), `one of ${count} scored ${one.totalScore}`);
    const shares = one.answers.map(a => a.maxScore);
    assert.ok(Math.max(...shares) - Math.min(...shares) < 0.011, `uneven shares for ${count}`);
    assert.equal((await submit(bank.map((q, i) => right(i + 1)))).totalScore, 100);
  }
});

test('a deleted question and another course\'s question are not part of the test', async () => {
  bank = [...POOL, question(5, { deletedAt: new Date() }), question(6, { courseId: id(92) })];
  course = selection(bank);
  const attempt = await submit([right(1), right(5), right(6)]);
  assert.equal(attempt.answers.length, 4);
  assert.equal(attempt.totalScore, 25);
});

test('the questions a learner started with are marked, even after the admin changes the test', async () => {
  snapshot = [id(1), id(2)];
  for (const changed of [selection([question(3), question(4)]), { aptitudeEnabled: false, aptitudeSelectedQuestionIds: [] }]) {
    course = changed;
    const attempt = await submit([right(1), right(2)]);
    assert.equal(attempt.totalScore, 100);
    assert.deepEqual(attempt.answers.map(a => a.questionId), [id(1), id(2)]);
  }
});

test('starting the test records its questions', async () => {
  let inserted;
  mock.method(AptitudeStart, 'findOneAndUpdate', (filter, update) => {
    inserted = update.$setOnInsert;
    return query({ startedAt: inserted.startedAt, submittedAt: null, questionIds: inserted.questionIds });
  });
  const started = await startTest({ userId: id(90), courseId: id(91) });
  assert.deepEqual(inserted.questionIds, POOL.map(q => q._id));
  assert.deepEqual(started.questionIds, POOL.map(q => q._id));
});
