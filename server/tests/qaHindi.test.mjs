import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHindiQA, isHindiText, parseQuestions, generateHindiQuestions, generateHindiQASet, QA_TIERS } from '../_helpers/qaHindi.js';

const hindiQ = { question: 'GST का पूरा नाम क्या है?', answer: 'वस्तु एवं सेवा कर।', difficulty: 'beginner', explanation: '' };
const englishQ = { question: 'What is GST?', answer: 'Goods and Services Tax.', difficulty: 'beginner' };
const hinglishQ = { question: 'GST ka full form kya hai?', answer: 'Goods and services tax hai.', difficulty: 'beginner' };

test('Hindi in Devanagari passes, English and Roman-script Hindi do not', () => {
  assert.equal(isHindiQA(hindiQ), true);
  assert.equal(isHindiQA(englishQ), false);
  assert.equal(isHindiQA(hinglishQ), false);
});

test('an English technical term inside Hindi text is allowed', () => {
  assert.equal(isHindiText('Excel में VLOOKUP फ़ंक्शन का उपयोग किस लिए किया जाता है?'), true);
});

test('a question without an answer is rejected', () => {
  assert.equal(isHindiQA({ question: 'प्रश्न?', answer: '' }), false);
});

test('parses an object reply, an array reply and fenced JSON', () => {
  assert.equal(parseQuestions(JSON.stringify({ questions: [hindiQ] })).length, 1);
  assert.equal(parseQuestions(JSON.stringify([hindiQ, hindiQ])).length, 2);
  assert.equal(parseQuestions('```json\n[{"question":"क?","answer":"ख"}]\n```').length, 1);
});

test('keeps the complete questions of a reply cut off at the token limit', () => {
  const full = JSON.stringify({ questions: [hindiQ, hindiQ, hindiQ] });
  const truncated = full.slice(0, full.length - 30);
  assert.equal(parseQuestions(truncated).length, 2);
});

test('retries once when the reply is not Hindi and keeps the Hindi reply', async () => {
  const replies = [{ questions: [englishQ] }, { questions: [hindiQ, hindiQ] }];
  let calls = 0;
  const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content: JSON.stringify(replies[calls++]) } }] }) } } };
  const qs = await generateHindiQuestions({ client, systemText: 's', prompt: 'p', options: {} });
  assert.equal(calls, 2);
  assert.equal(qs.length, 2);
});

test('builds the 50-question set with one request per difficulty tier', async () => {
  const prompts = [];
  const client = { chat: { completions: { create: async ({ messages }) => {
    const prompt = messages[1].content;
    prompts.push(prompt);
    const count = Number(/exactly (\d+) short-answer/.exec(prompt)[1]);
    // The model labels everything "beginner": the tier's own difficulty must win.
    return { choices: [{ message: { content: JSON.stringify({ questions: Array(count + 3).fill(hindiQ) }) } }] };
  } } } };
  const { questions: qs, warning } = await generateHindiQASet({ client, role: 'a teacher', basis: 'content', contentSection: 'x' });
  assert.equal(prompts.length, QA_TIERS.length);
  assert.equal(qs.length, 50);
  assert.equal(warning, null);
  assert.deepEqual(
    QA_TIERS.map(t => qs.filter(q => q.difficulty === t.difficulty).length),
    QA_TIERS.map(t => t.count),
  );
});

test('keeps the tiers that worked when one tier fails', async () => {
  const client = { chat: { completions: { create: async ({ messages }) => {
    if (messages[1].content.includes('all of "advanced" difficulty')) throw new Error('rate limited');
    return { choices: [{ message: { content: JSON.stringify({ questions: [hindiQ] }) } }] };
  } } } };
  const { questions: qs, warning } = await generateHindiQASet({ client, role: 'a teacher', basis: 'content', contentSection: 'x' });
  assert.deepEqual(qs.map(q => q.difficulty), ['beginner', 'intermediate']);
  assert.match(warning, /advanced/); // the builder tells the admin what is missing
});

test('fails clearly when the model never writes Hindi', async () => {
  const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content: JSON.stringify([englishQ]) } }] }) } } };
  await assert.rejects(generateHindiQuestions({ client, systemText: 's', prompt: 'p', options: {} }), /Hindi/);
});
