import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import Course from '../courses/course.model.js';
import AptitudeQuestion from '../aptitude_questions/aptitude_question.model.js';
import QuizQuestion from '../quiz_questions/quiz_question.model.js';
import AptitudeAttempt from '../aptitude_attempts/aptitude_attempt.model.js';
import AptitudeStart from '../aptitude_attempts/aptitude_start.model.js';
import { submitAttempt } from '../aptitude_attempts/aptitude_attempt.service.js';
import * as aptitudeQuestions from '../aptitude_questions/aptitude_question.service.js';
import * as quizQuestions from '../quiz_questions/quiz_question.service.js';

// A submit marks questions that carry what the teacher explained against it, and others as before.

process.env.OPENAI_API_KEY = 'test'; // never sent: fetch is replaced below

const id = n => String(n).padStart(24, '0');
const LESSON = { _id: id(1), question: 'नया सवाल?', answer: 'जवाब', lessonContext: 'TEACHER SAID THIS' };
const OLDER = { _id: id(2), question: 'पुराना सवाल?', answer: 'जवाब' };
const query = value => ({ select: () => query(value), lean: async () => value });

let prompts;
let isLessonJudgeBroken;
const judge = (prompt) => {
  if (prompt.includes('List the points a learner')) return { asks: 'one', points: [{ kind: 'main', point: 'P', asked_by: 'क्या' }] };
  if (prompt.includes('Points to mark:')) return isLessonJudgeBroken ? {} : { statuses: [{ id: 1, status: 'outside' }], on_topic: true, feedback: 'नया' };
  return { on_topic: true, points: [{ status: 'met' }], feedback: 'पुराना' };
};

beforeEach(() => {
  prompts = [];
  isLessonJudgeBroken = false;
  mock.method(console, 'error', () => {});
  mock.method(globalThis, 'fetch', async (url, init) => {
    const prompt = JSON.parse(init.body).messages[1].content;
    prompts.push(prompt);
    return Response.json({ choices: [{ message: { content: JSON.stringify(judge(prompt)) } }] });
  });
  mock.method(Course, 'findById', () => query({ aptitudeEnabled: true, aptitudeSelectedQuestionIds: [id(1), id(2)] }));
  mock.method(AptitudeQuestion, 'find', () => query([LESSON, OLDER]));
  mock.method(AptitudeAttempt, 'exists', async () => null);
  mock.method(AptitudeAttempt, 'create', async doc => doc);
  mock.method(AptitudeStart, 'findOneAndUpdate', () => query({ startedAt: new Date(), questionIds: [id(1), id(2)] }));
  mock.method(AptitudeStart, 'updateOne', async () => {});
});
afterEach(() => mock.restoreAll());

const submit = () => submitAttempt({
  userId: id(90), courseId: id(91), answers: [1, 2].map(n => ({ questionId: id(n), userAnswer: 'मेरा जवाब', status: 'answered' })),
});

test('an idea from outside the video earns nothing on a new question; an older question is judged as before', async () => {
  const { answers } = await submit();
  assert.deepEqual(answers.map(a => a.aiScore), [0, 50]);
  assert.deepEqual(answers.map(a => a.aiFeedback), ['नया', 'पुराना']);
  const older = prompts.filter(p => p.includes('पुराना सवाल'));
  assert.equal(older.length, 1);
  assert.match(older[0], /Expected Answer \(what the lesson teaches\): जवाब/);
  assert.ok(prompts.some(p => p.includes('नया सवाल') && p.includes('TEACHER SAID THIS')));
  assert.ok(!JSON.stringify(answers).includes('TEACHER SAID THIS'));
});

test('when marking against the lesson fails, the answer is judged as before, not by matching words', async () => {
  isLessonJudgeBroken = true;
  const { answers } = await submit();
  assert.deepEqual(answers.map(a => a.aiFeedback), ['पुराना', 'पुराना']);
});

test('correcting a generated answer updates what learners are marked against', async () => {
  for (const [Model, service] of [[QuizQuestion, quizQuestions], [AptitudeQuestion, aptitudeQuestions]]) {
    let saved;
    mock.method(Model, 'findOne', () => query({ answer: 'दस मिनट।', lessonContext: 'दस मिनट की।' }));
    mock.method(Model, 'findOneAndUpdate', (_, update) => { saved = update.$set; return query({}); });
    await service.updateQuestion(id(1), { answer: 'पंद्रह मिनट।' });
    assert.equal(saved.lessonContext, 'पंद्रह मिनट।');
    await service.updateQuestion(id(1), { question: 'सवाल?', answer: 'दस मिनट।' });
    assert.ok(!('lessonContext' in saved));
  }
});
