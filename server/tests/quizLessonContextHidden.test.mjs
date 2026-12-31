import test, { mock, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import CourseAssignment from '../course_assignments/course_assignment.model.js';
import QuizQuestion from '../quiz_questions/quiz_question.model.js';
import QuizAttempt from '../quiz_attempts/quiz_attempt.model.js';
import router from '../quiz_questions/quiz_question.controller.js';

// What the teacher explained gives the answer away, so it is hidden together with the answer.

const id = n => String(n).padStart(24, '0');
const QUESTION = { _id: id(1), courseId: id(91), question: 'Question', answer: 'SECRET ANSWER', explanation: 'SECRET WHY', lessonContext: 'SECRET LESSON', difficulty: 'beginner' };
let userType;
const app = express();
app.use((req, res, next) => { req.account = { _id: id(90), user_type: userType }; req.user = { _id: id(90) }; next(); });
app.use('/', router);
const server = app.listen(0);
after(() => server.close());
const read = async () => (await fetch(`http://127.0.0.1:${server.address().port}/edit/${id(1)}`)).json();

beforeEach(() => {
  mock.method(CourseAssignment, 'distinct', async () => [id(91)]);
  mock.method(QuizQuestion, 'findOne', () => ({ lean: async () => ({ ...QUESTION }) }));
  mock.method(QuizAttempt, 'distinct', async () => []); // no quiz passed
});
afterEach(() => mock.restoreAll());

test('a learner who has not passed gets neither the answer nor what the teacher explained', async () => {
  userType = 'employee';
  const { data } = await read();
  assert.equal(data.question, 'Question');
  assert.ok(!JSON.stringify(data).includes('SECRET'));
});

test('a super admin gets both', async () => {
  userType = 'superadmin';
  const { data } = await read();
  assert.equal(data.answer, 'SECRET ANSWER');
  assert.equal(data.lessonContext, 'SECRET LESSON');
});
