import test, { mock, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import CourseAssignment from '../course_assignments/course_assignment.model.js';
import AptitudeQuestion from '../aptitude_questions/aptitude_question.model.js';
import AptitudeAttempt from '../aptitude_attempts/aptitude_attempt.model.js';
import questionRouter from '../aptitude_questions/aptitude_question.controller.js';
import attemptRouter from '../aptitude_attempts/aptitude_attempt.controller.js';

// Before answering, a learner must never receive an aptitude question's expected answer: it
// could be copied into the answer box. Admins write and check those answers, so they get them.

const id = n => String(n).padStart(24, '0');
const QUESTION = { _id: id(1), courseId: id(91), question: 'Question', answer: 'SECRET ANSWER', explanation: 'SECRET WHY', lessonContext: 'SECRET LESSON', difficulty: 'beginner' };
const ATTEMPT = { _id: id(5), totalScore: 40, answers: [{ questionText: 'Question', originalAnswer: 'SECRET ANSWER', userAnswer: 'mine', aiScore: 40 }] };

let userType;
const app = express();
app.use((req, res, next) => {
  req.account = { _id: id(90), user_type: userType };
  req.user = { _id: id(90) };
  next();
});
app.use('/questions', questionRouter);
app.use('/attempts', attemptRouter);
const server = app.listen(0);
after(() => server.close());

const get = async path => (await fetch(`http://127.0.0.1:${server.address().port}${path}`)).json();

beforeEach(() => {
  mock.method(CourseAssignment, 'distinct', async () => [id(91)]);
  mock.method(AptitudeQuestion, 'find', () => ({ sort: () => ({ lean: async () => [{ ...QUESTION }] }) }));
  mock.method(AptitudeAttempt, 'find', () => ({ populate: () => ({ sort: () => ({ lean: async () => [structuredClone(ATTEMPT)] }) }) }));
});
afterEach(() => mock.restoreAll());

test('a learner gets the questions without the expected answer or explanation', async () => {
  userType = 'employee';
  const { data } = await get(`/questions/list?courseId=${id(91)}`);
  assert.equal(data[0].question, 'Question');
  assert.equal(data[0].difficulty, 'beginner');
  assert.ok(!JSON.stringify(data).includes('SECRET'));
});

test('a super admin and a store owner still get the answers', async () => {
  for (const type of ['superadmin', 'organization']) {
    userType = type;
    const { data } = await get(`/questions/list?courseId=${id(91)}`);
    assert.equal(data[0].answer, 'SECRET ANSWER', type);
  }
});

// The results of a test already taken show the answers on purpose: it can't be retaken.
test('a learner still sees the answers in the results of a test they have taken', async () => {
  userType = 'employee';
  const { data } = await get('/attempts/list');
  assert.equal(data[0].answers[0].originalAnswer, 'SECRET ANSWER');
});
