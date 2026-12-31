import { test } from 'node:test';
import assert from 'node:assert/strict';
import { questionSimilarity, splitRepeats, avoidSection, generateHindiQASet, QA_TIERS } from '../_helpers/qaHindi.js';

const TOPICS = ['जीएसटी', 'इनवॉइस', 'बैंकिंग', 'बीमा', 'निवेश', 'बजट', 'लेखा', 'कर', 'ऋण', 'लाभ', 'हानि', 'पूंजी', 'शेयर', 'बॉन्ड', 'मुद्रा', 'आयात', 'निर्यात', 'वेतन', 'पेंशन', 'ऑडिट'];
const answer = 'यह एक पूरा उत्तर है। इसका कारण यह है कि विषय महत्वपूर्ण है। उदाहरण के लिए रोज़ के कामकाज में इसका उपयोग होता है।';
const hindiQ = (topic, tag = '') => ({ question: `विषय ${topic} ${tag} समझाइए?`, answer, difficulty: 'beginner', explanation: '' });

test('the same question is similar, an unrelated one is not', () => {
  assert.ok(questionSimilarity('GST का पूरा नाम क्या है?', 'GST का पूरा नाम क्या होता है?') >= 0.5);
  assert.ok(questionSimilarity('GST का पूरा नाम क्या है?', 'इनवॉइस में कौन सी जानकारी लिखी जाती है?') < 0.2);
});

test('splitRepeats drops a repeat of an existing question and a repeat inside the list', () => {
  const existing = ['GST का पूरा नाम क्या है?'];
  const { fresh, repeats } = splitRepeats([
    { question: 'GST का पूरा नाम क्या होता है?' },
    { question: 'इनवॉइस में कौन सी जानकारी लिखी जाती है?' },
    { question: 'इनवॉइस में कौन सी जानकारी लिखी जाती है भला?' },
  ], existing);
  assert.equal(fresh.length, 1);
  assert.equal(repeats.length, 2);
});

test('avoidSection names the existing questions and is empty without any', () => {
  assert.equal(avoidSection([]), '');
  assert.match(avoidSection(['GST का पूरा नाम क्या है?']), /ALREADY ASKED[\s\S]*GST का पूरा नाम/);
});

// The second request, which checks the answers against the lesson: here it changes nothing.
const isCheck = messages => messages[0].content.startsWith('You check quiz answers');
const nothingChanged = messages => {
  const batch = JSON.parse(messages[1].content.split('\n').find(line => line.startsWith('[{"id":0')));
  return { choices: [{ message: { content: JSON.stringify({ results: batch }) } }] };
};

// A fake model: first answers with the questions the quiz already has, then with new ones.
function fakeClient(existingTopics) {
  const prompts = [];
  let call = 0;
  return {
    prompts,
    chat: { completions: { create: async ({ messages }) => {
      if (isCheck(messages)) return nothingChanged(messages);
      const prompt = messages[1].content;
      prompts.push(prompt);
      const need = Number(/generate up to (\d+)/.exec(prompt)[1]);
      call += 1;
      // Round 1 of a tier: repeats of what exists; afterwards: questions on other topics.
      const questions = call <= QA_TIERS.length
        ? existingTopics.slice(0, need).map(t => hindiQ(t))
        : Array.from({ length: need }, (_, i) => hindiQ(TOPICS[(i + 5) % TOPICS.length], `नया${call}x${i}`));
      return { choices: [{ message: { content: JSON.stringify({ questions }) } }] };
    } } },
  };
}

test('Re-Generate: repeats of existing questions are dropped and asked for again', async () => {
  const existingTopics = TOPICS.slice(0, 5);
  const existing = existingTopics.map(t => hindiQ(t).question);
  const client = fakeClient(existingTopics);
  const { questions } = await generateHindiQASet({ client, role: 'an educator', basis: 'lesson content', contentSection: 'x', existing });
  assert.ok(questions.length > 0);
  assert.equal(questions.filter(q => existing.some(e => questionSimilarity(q.question, e) >= 0.5)).length, 0);
  // the model was told what to avoid
  assert.ok(client.prompts.every(p => p.includes('ALREADY ASKED')));
});

test('without existing questions nothing is filtered and no avoid list is sent', async () => {
  const client = fakeClient([]);
  client.chat.completions.create = async ({ messages }) => {
    if (isCheck(messages)) return nothingChanged(messages);
    const need = Number(/generate up to (\d+)/.exec(messages[1].content)[1]);
    assert.ok(!messages[1].content.includes('ALREADY ASKED'));
    return { choices: [{ message: { content: JSON.stringify({ questions: Array.from({ length: need }, (_, i) => hindiQ(TOPICS[i % TOPICS.length], `क${i}`)) }) } }] };
  };
  const { questions } = await generateHindiQASet({ client, role: 'an educator', basis: 'lesson content', contentSection: 'x', existing: [] });
  assert.equal(questions.length, QA_TIERS.reduce((n, t) => n + t.count, 0));
});
