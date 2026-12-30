import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateQuizQASet, lessonContentSection, QUIZ_TOTAL } from '../_helpers/quizQA.js';
import { parseQuestions } from '../_helpers/qaHindi.js';

const TOPICS = ['जीएसटी', 'इनवॉइस', 'बैंकिंग', 'बीमा', 'निवेश', 'बजट', 'लेखा', 'कर', 'ऋण', 'लाभ', 'हानि', 'पूंजी', 'शेयर', 'बॉन्ड', 'मुद्रा', 'आयात', 'निर्यात', 'वेतन', 'पेंशन', 'ऑडिट'];
const answer = 'यह एक पूरा उत्तर है। इसका कारण यह है कि विषय महत्वपूर्ण है।';
const hindiQ = (topic) => ({ question: `${topic} ${topic}नियम समझाइए?`, answer, difficulty: 'beginner', explanation: '' });

function fakeClient(questions) {
  const requests = [];
  return {
    requests,
    chat: { completions: { create: async (request) => {
      requests.push(request);
      const content = JSON.stringify({ main_topic: 'विषय', key_points: ['पहला', 'दूसरा'], questions });
      return { choices: [{ message: { content } }] };
    } } },
  };
}

test('quiz generation is one gpt-4o request and returns the questions, not the key points', async () => {
  const client = fakeClient(TOPICS.map(hindiQ));
  const { questions, warning } = await generateQuizQASet({ client, contentSection: 'x' });
  assert.equal(client.requests.length, 1);
  assert.equal(client.requests[0].model, 'gpt-4o');
  assert.equal(questions.length, QUIZ_TOTAL);
  assert.equal(questions[0].answer, answer);
  assert.equal(warning, null);
});

test('questions the quiz already has are dropped, with a warning', async () => {
  const existing = TOPICS.slice(0, 5).map(t => hindiQ(t).question);
  const client = fakeClient(TOPICS.map(hindiQ));
  const { questions, warning } = await generateQuizQASet({ client, contentSection: 'x', existing });
  assert.equal(questions.length, TOPICS.length - existing.length);
  assert.match(warning, /Only 15 of 20 .*repeated/);
  assert.match(client.requests[0].messages[1].content, /ALREADY ASKED/);
});

test('a short first generation is reported without blaming repeats', async () => {
  const { warning } = await generateQuizQASet({ client: fakeClient(TOPICS.slice(0, 5).map(hindiQ)), contentSection: 'x' });
  assert.equal(warning, 'Only 5 of 20 questions were generated this time.');
});

test('nothing new is a 422 error', async () => {
  const existing = TOPICS.map(t => hindiQ(t).question);
  await assert.rejects(
    generateQuizQASet({ client: fakeClient(TOPICS.map(hindiQ)), contentSection: 'x', existing }),
    { statusCode: 422 },
  );
});

test('the lesson block carries the titles with the transcript', () => {
  const block = lessonContentSection({ transcript: 'पाठ', courseTitle: 'Retail', chapterTitle: 'Briefing', lessonTitle: '' });
  assert.match(block, /COURSE: Retail\nCHAPTER: Briefing\n\nLESSON TRANSCRIPT:/);
});

test('a cut-off reply with key_points first still yields the complete questions', () => {
  const raw = `{"key_points": ["a", "b"], "questions": [${JSON.stringify(hindiQ('कर'))}, {"question": "अधू`;
  assert.deepEqual(parseQuestions(raw), [hindiQ('कर')]);
});
