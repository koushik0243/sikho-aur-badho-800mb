import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreFromJudgement, judgementPrompt } from '../_helpers/answerScoring.js';
import { collapseRepeats } from '../speech/speech.service.js';

// QA C19/D12: off-topic answers get no partial credit; a sentence repeated in the transcript is kept once.

test('an off-topic answer scores 0, whatever rating comes with it', () => {
  assert.equal(scoreFromJudgement({ on_topic: false, rating: 4 }, 10), 0);
  assert.equal(scoreFromJudgement({ on_topic: 'false', rating: 6 }, 10), 0);
});

test('a token rating (0-1) is not partial credit', () => {
  assert.equal(scoreFromJudgement({ on_topic: true, rating: 1 }, 10), 0);
  assert.equal(scoreFromJudgement({ on_topic: true, rating: 0 }, 10), 0);
});

test('an on-topic answer scores its share of the marks', () => {
  assert.equal(scoreFromJudgement({ on_topic: true, rating: 7 }, 10), 7);
  assert.equal(scoreFromJudgement({ on_topic: true, rating: 10 }, 4), 4);
  assert.equal(scoreFromJudgement({ on_topic: true, rating: 5 }, 3), 1.5);
  assert.equal(scoreFromJudgement({ on_topic: true, rating: 15 }, 10), 10); // clamped
});

test('the prompt carries the expected answer and asks whether it is on topic', () => {
  const p = judgementPrompt({ questionText: 'What is inventory?', expectedAnswer: 'Goods held for sale', userAnswer: 'I like cricket' });
  assert.match(p, /Expected Answer: Goods held for sale/);
  assert.match(p, /on_topic/);
  assert.match(judgementPrompt({ questionText: 'Q', userAnswer: 'A' }), /no reference answer provided/);
});

test('a sentence said again right after itself is kept once (English and Hindi)', () => {
  assert.equal(collapseRepeats('I like teamwork. I like teamwork. I like teamwork. We finish on time.'), 'I like teamwork. We finish on time.');
  assert.equal(collapseRepeats('टीम वर्क ज़रूरी है। टीम वर्क ज़रूरी है। हम समय पर काम करते हैं।'), 'टीम वर्क ज़रूरी है। हम समय पर काम करते हैं।');
});

test('a sentence that comes back later in the answer stays', () => {
  assert.equal(collapseRepeats('Yes. No. Yes.'), 'Yes. No. Yes.');
  assert.equal(collapseRepeats(''), '');
});

// Meaning-based marking: the score follows how many key ideas of the expected answer the student
// really states, and an answer that says the opposite earns nothing.

test('the marks follow the key points covered', async () => {
  const { ratingFromPoints } = await import('../_helpers/answerScoring.js');
  const pts = s => s.map(status => ({ point: 'x', status }));
  assert.equal(ratingFromPoints(pts(['covered', 'covered'])), 10);
  assert.equal(ratingFromPoints(pts(['covered', 'missing'])), 5);
  assert.equal(ratingFromPoints(pts(['covered', 'partial'])), 7.5);
  assert.equal(ratingFromPoints(pts(['contradicted'])), 0);
  assert.equal(ratingFromPoints([]), null);
  assert.equal(scoreFromJudgement({ on_topic: true, points: pts(['covered', 'missing']), rating: 10 }, 10), 5);
});

test('an answer that contradicts the expected answer scores 0', () => {
  const pts = [{ status: 'covered' }, { status: 'contradicted' }];
  assert.equal(scoreFromJudgement({ on_topic: true, contradicts_expected: true, points: pts }, 10), 0);
  assert.equal(scoreFromJudgement({ on_topic: true, points: [{ status: 'contradicted' }, { status: 'contradicted' }] }, 10), 0);
});

test('the prompt asks for a meaning check, key by key, and for a contradiction verdict', () => {
  const p = judgementPrompt({ questionText: 'Q', expectedAnswer: 'A', userAnswer: 'B' });
  assert.match(p, /contradicted/);
  assert.match(p, /contradicts_expected/);
  assert.match(p, /MEANING/);
});
