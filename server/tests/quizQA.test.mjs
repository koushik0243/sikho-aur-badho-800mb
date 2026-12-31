import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateQuizQASet, lessonContentSection, QUIZ_TOTAL } from '../_helpers/quizQA.js';
import { parseQuestions } from '../_helpers/qaHindi.js';

const TOPICS = ['जीएसटी', 'इनवॉइस', 'बैंकिंग', 'बीमा', 'निवेश', 'बजट', 'लेखा', 'कर', 'ऋण', 'लाभ', 'हानि', 'पूंजी', 'शेयर', 'बॉन्ड', 'मुद्रा', 'आयात', 'निर्यात', 'वेतन', 'पेंशन', 'ऑडिट'];
const answer = 'यह एक पूरा उत्तर है। इसका कारण यह है कि विषय महत्वपूर्ण है।';
const hindiQ = (topic) => ({ question: `${topic} ${topic}नियम समझाइए?`, answer, difficulty: 'beginner', explanation: '' });

// The second request, which checks the answers against the lesson: here it changes nothing.
const isCheck = messages => messages[0].content.startsWith('You check quiz answers');
const nothingChanged = messages => {
  const batch = JSON.parse(messages[1].content.split('\n').find(line => line.startsWith('[{"id":0')));
  return { choices: [{ message: { content: JSON.stringify({ results: batch }) } }] };
};

function fakeClient(questions) {
  const requests = [];
  return {
    requests,
    chat: { completions: { create: async (request) => {
      requests.push(request);
      if (isCheck(request.messages)) return nothingChanged(request.messages);
      const content = JSON.stringify({ main_topic: 'विषय', key_points: ['पहला', 'दूसरा'], questions });
      return { choices: [{ message: { content } }] };
    } } },
  };
}

test('quiz generation is one gpt-4o request, then checks, and returns the questions, not the key points', async () => {
  const client = fakeClient(TOPICS.map(hindiQ));
  const { questions, warning } = await generateQuizQASet({ client, contentSection: 'x' });
  const [writing, ...checks] = client.requests;
  assert.equal(checks.length, Math.ceil(QUIZ_TOTAL / 6)); // 6 questions to a check
  assert.ok(checks.every(r => isCheck(r.messages)));
  assert.ok(!isCheck(writing.messages));
  assert.ok(client.requests.every(r => r.model === 'gpt-4o'));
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
