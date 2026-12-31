import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateQuizQASet, expectedQuestions, QUIZ_TOTAL } from '../_helpers/quizQA.js';
import { generateHindiQASet, reviewAgainstLesson, lessonContextAfterEdit, lessonContextOf } from '../_helpers/qaHindi.js';

// Answers hold only what the teacher said: the prompts ask for it, and a second request checks it.

const q = (n, extra = {}) => ({ question: `सवाल नंबर ${n} क्या है?`, answer: 'पहला वाक्य यह है। दूसरा वाक्य यह है।', difficulty: 'beginner', explanation: '', ...extra });
const reply = body => ({ choices: [{ message: { content: JSON.stringify(body) } }] });
const clientOf = create => ({ chat: { completions: { create } } });
const review = (questions, create) => reviewAgainstLesson({ client: clientOf(create), contentSection: 'LESSON', questions, options: { model: 'm', temperature: 0.7 } });

beforeEach(() => mock.method(console, 'error', () => {}));
afterEach(() => mock.restoreAll());

test('a checked answer replaces the written one, with the teacher\'s facts', async () => {
  const { questions: [r], unchecked } = await review([q(1, { difficulty: 'advanced' })], async () => reply({ results: [{
    id: 0, answer: 'स्टॉक सोमवार को गिनना है।', question: 'स्टॉक कब गिनना है?',
    facts: [{ evidence: 'सोमवार को गिनो', fact: 'स्टॉक सोमवार को गिनना है।' }, { evidence: '', fact: 'इससे फायदा होता है।' }],
  }] }));
  assert.equal(unchecked, 0);
  assert.equal(r.answer, 'स्टॉक सोमवार को गिनना है।');
  assert.equal(r.question, 'स्टॉक कब गिनना है?');
  assert.equal(r.difficulty, 'advanced');
  assert.equal(lessonContextOf(r), 'स्टॉक सोमवार को गिनना है।'); // a fact without the teacher's words is left out
});

test('a question the lesson does not support is dropped; one missing from the reply is kept', async () => {
  const { questions: out, unchecked } = await review([q(1), q(2)], async () => reply({ results: [{ id: 0, answer: '' }] }));
  assert.deepEqual(out.map(x => x.question), [q(2).question]);
  assert.equal(unchecked, 1);
});

test('a check that fails, or replies with nonsense, keeps the questions as written', async () => {
  const questions = [q(1), q(2)];
  assert.deepEqual(await review(questions, async () => { throw new Error('rate limited'); }), { questions, unchecked: 2 });
  assert.deepEqual(await review(questions, async () => reply({ hello: 1 })), { questions, unchecked: 2 });
  assert.deepEqual(await review([q(1)], async () => reply({ results: [{ id: 0 }] })), { questions: [q(1)], unchecked: 1 });
  assert.deepEqual(await review([q(1)], async () => reply({ results: [{ id: 0, answer: 'In English only.' }] })), { questions: [q(1)], unchecked: 1 });
});

test('the check reads the lesson and does not improvise', async () => {
  const seen = [];
  await review([q(1)], async (r) => { seen.push(r); return reply({ results: [] }); });
  assert.equal(seen[0].temperature, 0);
  assert.match(seen[0].messages[1].content, /^LESSON/);
});

test('lessonContextOf joins a list, accepts text and ignores anything else', () => {
  assert.equal(lessonContextOf({ teacher_explained: ['एक', ' ', 'दो', 3] }), 'एक दो');
  assert.equal(lessonContextOf({ teacher_explained: 'एक' }), 'एक');
  assert.equal(lessonContextOf({}), '');
});

test('both prompts take answers from the teacher only, in everyday Hindi', async () => {
  const prompts = [];
  const client = clientOf(async ({ messages }) => { prompts.push(messages[1].content); return reply({ questions: [q(prompts.length)], results: [] }); });
  await generateQuizQASet({ client, contentSection: 'x' });
  await generateHindiQASet({ client, role: 'a teacher', basis: 'content', contentSection: 'x' });
  const writing = prompts.filter(p => !p.includes('Below are quiz questions made from this lesson'));
  assert.ok(writing.length >= 4);
  for (const p of writing) {
    assert.match(p, /WHERE ANSWERS COME FROM/);
    assert.match(p, /कस्टमर \(not ग्राहक\)/);
    assert.match(p, /BEFORE YOU REPLY/);
    assert.match(p, /up to \d+/i);
  }
});

test('an admin is told when answers could not be checked', async () => {
  const client = clientOf(async ({ messages }) => {
    if (messages[0].content.startsWith('You check quiz answers')) throw new Error('rate limited');
    return reply({ questions: [q(1)] });
  });
  assert.match((await generateQuizQASet({ client, contentSection: 'x' })).warning, /1 answer could not be checked/);
});

test('an answer an admin corrects replaces what was taken from the video', () => {
  const stored = { answer: 'दस मिनट।', lessonContext: 'दस मिनट की ब्रीफिंग।' };
  assert.equal(lessonContextAfterEdit(stored, 'पंद्रह मिनट।'), 'पंद्रह मिनट।');
  assert.equal(lessonContextAfterEdit(stored, 'दस मिनट। '), undefined); // saved without a change
  assert.equal(lessonContextAfterEdit(stored, undefined), undefined);
  assert.equal(lessonContextAfterEdit({ answer: 'a' }, 'b'), undefined); // written by hand: marked as before
});

test('a short video is not asked for a full set', () => {
  assert.equal(expectedQuestions('x'.repeat(200)), 5);
  assert.equal(expectedQuestions('x'.repeat(2000)), 10);
  assert.equal(expectedQuestions('x'.repeat(90000)), QUIZ_TOTAL);
});
