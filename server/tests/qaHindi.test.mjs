import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHindiQA, isHindiText, parseQuestions, generateHindiQuestions, generateHindiQASet, QA_TIERS, sentenceCount } from '../_helpers/qaHindi.js';

// The second request, which checks the answers against the lesson: here it changes nothing.
const isCheck = messages => messages[0].content.startsWith('You check quiz answers');
const nothingChanged = messages => {
  const batch = JSON.parse(messages[1].content.split('\n').find(line => line.startsWith('[{"id":0')));
  return { choices: [{ message: { content: JSON.stringify({ results: batch }) } }] };
};

const hindiQ = {
  question: 'GST का पूरा नाम क्या है?',
  answer: 'GST का पूरा नाम वस्तु एवं सेवा कर है। यह पूरे देश में वस्तुओं और सेवाओं पर लगने वाला एक ही अप्रत्यक्ष कर है।',
  difficulty: 'beginner', explanation: '',
};
const shortQ = { ...hindiQ, answer: 'वस्तु एवं सेवा कर।' }; // one sentence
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
    if (isCheck(messages)) return nothingChanged(messages);
    const prompt = messages[1].content;
    prompts.push(prompt);
    const count = Number(/up to (\d+) short-answer/.exec(prompt)[1]);
    // The model labels everything "beginner": the tier's own difficulty must win.
    // distinct questions (a reply that repeats itself is cut down, see qaRepeats.test.mjs)
    const letters = 'कखगघचछजझटठडढतथदधनपफबभमयरलवशषसह';
    const L = letters.length;
    const word = (n) => letters[n % L] + letters[Math.floor(n / L) % L] + letters[Math.floor(n / (L * L)) % L] + 'ा';
    const distinct = Array.from({ length: count + 3 }, (_, i) => ({ ...hindiQ, question: `${word(prompts.length * 1000 + 3 * i)} ${word(prompts.length * 1000 + 3 * i + 1)} ${word(prompts.length * 1000 + 3 * i + 2)} क्या है?` }));
    return { choices: [{ message: { content: JSON.stringify({ questions: distinct }) } }] };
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

test('counts the sentences of a Hindi or English answer', () => {
  assert.equal(sentenceCount('वस्तु एवं सेवा कर।'), 1);
  assert.equal(sentenceCount(hindiQ.answer), 2);
  assert.equal(sentenceCount('दर 2.5 प्रतिशत है। यह कम है! क्यों?'), 3); // "2.5" is not a sentence end
  assert.equal(sentenceCount('It is a tax. It applies across India.'), 2);
  assert.equal(sentenceCount(''), 0);
});

test('every prompt asks for 2 to 3 sentence answers', async () => {
  const prompts = [];
  const client = { chat: { completions: { create: async ({ messages }) => {
    if (isCheck(messages)) return nothingChanged(messages);
    prompts.push(messages.map(m => m.content).join('\n'));
    return { choices: [{ message: { content: JSON.stringify({ questions: [hindiQ] }) } }] };
  } } } };
  await generateHindiQASet({ client, role: 'a teacher', basis: 'content', contentSection: 'x' });
  for (const p of prompts) assert.match(p, /2 to 3 complete sentences/);
});

test('one-sentence answers are generated once more and the longer reply is kept', async () => {
  const replies = [{ questions: [shortQ, shortQ, shortQ, hindiQ] }, { questions: [hindiQ, hindiQ, hindiQ, hindiQ] }];
  const notes = [];
  let calls = 0;
  const client = { chat: { completions: { create: async ({ messages }) => {
    notes.push(messages[1].content);
    return { choices: [{ message: { content: JSON.stringify(replies[calls++]) } }] };
  } } } };
  const qs = await generateHindiQuestions({ client, systemText: 's', prompt: 'p', options: {} });
  assert.equal(calls, 2);
  assert.match(notes[1], /only one sentence/);
  assert.ok(qs.every(q => sentenceCount(q.answer) >= 2));
});

test('a few one-sentence answers do not cost another request, and are kept', async () => {
  let calls = 0;
  const client = { chat: { completions: { create: async () => {
    calls++;
    return { choices: [{ message: { content: JSON.stringify({ questions: [shortQ, hindiQ, hindiQ, hindiQ, hindiQ] }) } }] };
  } } } };
  const qs = await generateHindiQuestions({ client, systemText: 's', prompt: 'p', options: {} });
  assert.equal(calls, 1);
  assert.equal(qs.length, 5);
});

test('keeps the first reply when the retry is no better', async () => {
  let calls = 0;
  const client = { chat: { completions: { create: async () => {
    calls++;
    return { choices: [{ message: { content: JSON.stringify({ questions: calls === 1 ? [shortQ, shortQ] : [shortQ] }) } }] };
  } } } };
  const qs = await generateHindiQuestions({ client, systemText: 's', prompt: 'p', options: {} });
  assert.equal(calls, 2);
  assert.equal(qs.length, 2); // short answers are still better than no questions
});

test('fails clearly when the model never writes Hindi', async () => {
  const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content: JSON.stringify([englishQ]) } }] }) } } };
  await assert.rejects(generateHindiQuestions({ client, systemText: 's', prompt: 'p', options: {} }), /Hindi/);
});
