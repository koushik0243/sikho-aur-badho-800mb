import { makeOpenAI } from '../openai_usage/openai_client.js';

// Scores one spoken / typed answer of a chapter quiz or the aptitude test (QA C19/D12).
// The model judges the learner's OWN thinking against the question: the expected answer is one
// example of a good answer, not a checklist, so different words or different sensible ideas earn
// marks. An answer that is off the topic, only repeats the question or is wrong scores 0 — and so
// does a token rating (1/10). Temperature 0 so the same answer gets the same score.

// The judge needs real comprehension of Hindi and of what a statement means (does it agree with or
// contradict the expected answer), so it uses the stronger model; override with ANSWER_JUDGE_MODEL.
const MODEL = process.env.ANSWER_JUDGE_MODEL || 'gpt-4o';
let client = null;
const openai = () => (client ??= makeOpenAI());

const ROLE = {
  quiz: 'You are a quiz evaluator.',
  aptitude: 'You are an aptitude test evaluator.',
};

/**
 * The score for a judgement { on_topic, is_wrong, rating 0-10 }: 0 when the answer is off-topic,
 * wrong (the opposite of a correct answer, or harmful), or rates 0-1 (a token mark is not partial
 * credit). Otherwise rating/10 of the maximum, to one decimal.
 * @param {{ on_topic?: boolean|string, is_wrong?: boolean|string, rating?: number|string }} judgement
 * @param {number} maxScore
 */
export function scoreFromJudgement(judgement, maxScore) {
  const rating = Math.min(10, Math.max(0, Number(judgement?.rating) || 0));
  const isFalse = v => v === false || String(v).toLowerCase() === 'false';
  const isTrue = v => v === true || String(v).toLowerCase() === 'true';
  if (isFalse(judgement?.on_topic) || isTrue(judgement?.is_wrong) || rating <= 1) return 0;
  return Math.round((rating / 10) * maxScore * 10) / 10;
}

/** The prompt asking for a judgement of one answer. */
export function judgementPrompt({ questionText, expectedAnswer, userAnswer }) {
  return `Question: ${questionText}\nReference Answer (ONE example of a good answer): ${expectedAnswer || '(none provided — judge from the question)'}\nStudent Answer: ${userAnswer}\n\n`
    + 'Judge how well the student\'s OWN answer responds to the QUESTION.\n'
    + '- The reference answer only shows what kind of answer is expected. It is NOT a checklist. NEVER lower the rating because the student used different words, gave different but sensible ideas, or left out some points of the reference.\n'
    + '- Judge the thought behind the words, the way an experienced trainer would: would this response work in the real situation the question describes?\n'
    + '- on_topic: false when the answer is about something else, is random words or small talk, or only repeats the question without answering it.\n'
    + '- is_wrong: true only when the main idea is the opposite of a correct answer (for example "yes" where the right answer is "no"), is factually false, or would harm the customer or the business. A question with a single right fact, number or yes/no must get that right.\n'
    + '- rating (0-10):\n'
    + '   9-10 = answers the question well, with two or more sensible, relevant actions or ideas (or the one correct fact the question asks for);\n'
    + '   7-8 = correct and relevant, but thin: only one useful idea, or an important part of the question is not addressed;\n'
    + '   5-6 = on the right track but vague or only partly useful;\n'
    + '   2-4 = barely answers the question;\n'
    + '   0-1 = no real answer ("I don\'t know"), off topic, or wrong.\n'
    + '- feedback: ONE or two short sentences in Hindi: first what the student did well, then at most one suggestion to improve. Do not list reference points as mistakes.\n\n'
    + 'Return JSON: {"on_topic": <true|false>, "is_wrong": <true|false>, "rating": <0-10>, "feedback": "<Hindi>"}';
}

// ── Fallback when the AI judge can't be reached (no credits, no key, network, bad reply) ──
// Compares the key words of the expected answer with the student's answer, so a right or
// partly right answer still gets marks instead of 0. It matches words, not meaning, so it is
// only a stand-in — the AI judgement is used whenever it is available.
const STOP_WORDS = new Set((
  'the a an is are was were be been of to in on at for and or but with by from as it this that these those you your i we they he she '
  + 'है हैं था थी थे हो होता होती होते का की के को में से पर और या कि जो यह वह ये वे एक भी तो ही नहीं करना करता करती करते कर रहा रही रहे जा सकता सकती सकते'
).split(/\s+/));

/** Lower-case words (letters, marks and digits in any script) without filler words. */
export function keyWords(text) {
  const words = String(text || '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  return [...new Set(words.filter(w => w.length >= 2 && !STOP_WORDS.has(w)))];
}

// Same word, or the same stem (so "shopping" matches "shop", "खरीदना" matches "खरीदने").
function sameWord(a, b) {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 4) return false;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i += 1;
  return i >= 4 && i >= Math.ceil(short.length * 0.75);
}

/**
 * Marks from word overlap: the share of the expected answer's key words found in the student's
 * answer, as a share of maxScore (one decimal). 85% or more counts as the full answer.
 * No expected answer to compare with → null (can't be judged this way).
 * @returns {{ score: number, matched: number, total: number } | null}
 */
export function scoreByOverlap({ expectedAnswer, userAnswer, maxScore }) {
  const expected = keyWords(expectedAnswer);
  if (!expected.length) return null;
  const given = keyWords(userAnswer);
  const matched = expected.filter(w => given.some(g => sameWord(w, g))).length;
  const share = matched / expected.length;
  const score = share >= 0.85 ? maxScore : Math.round(share * maxScore * 10) / 10;
  return { score, matched, total: expected.length };
}

function fallbackResult({ expectedAnswer, userAnswer, maxScore }) {
  const r = scoreByOverlap({ expectedAnswer, userAnswer, maxScore });
  if (!r) return { score: 0, feedback: 'Evaluation unavailable.' };
  const pct = Math.round((r.matched / r.total) * 100);
  const feedback = r.matched === 0
    ? 'स्वचालित जाँच: उत्तर में अपेक्षित उत्तर के मुख्य शब्द नहीं मिले।'
    : `स्वचालित जाँच: अपेक्षित उत्तर के मुख्य शब्दों में से ${pct}% आपके उत्तर में मिले।`;
  return { score: r.score, feedback };
}

/**
 * @param {{ kind: 'quiz'|'aptitude', questionText: string, expectedAnswer?: string, userAnswer: string, maxScore: number }} input
 * @returns {Promise<{ score: number, feedback: string }>}
 */
export async function scoreAnswer({ kind, questionText, expectedAnswer = '', userAnswer, maxScore }) {
  if (!String(userAnswer || '').trim()) return { score: 0, feedback: 'No answer provided.' };
  try {
    const res = await openai().chat.completions.create({
      model: MODEL,
      temperature: 0,
      seed: 7,
      max_tokens: 500,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: `${ROLE[kind] || ROLE.quiz} Return JSON only. You mark workplace learners fairly and encouragingly: what counts is whether their thinking answers the question, never whether it matches a model answer word for word or point for point. Answers are voice-transcribed or typed, so ignore grammar, spelling and transcription mistakes. Questions are in Hindi; the student may answer in Hindi, English or a mix. Be consistent: the same answer must always get the same verdict.`,
        },
        { role: 'user', content: judgementPrompt({ questionText, expectedAnswer, userAnswer }) },
      ],
    });
    const parsed = JSON.parse(res.choices[0].message.content);
    return { score: scoreFromJudgement(parsed, maxScore), feedback: String(parsed.feedback || '').slice(0, 300) };
  } catch (error) {
    // Never silent: the reason (e.g. 429 credit_balance_exhausted, 401 bad key) is what to fix.
    console.error(`[answerScoring] AI judge failed (${error?.status || ''} ${error?.code || error?.name || ''}): ${String(error?.message || '').slice(0, 200)} — using word-match fallback`);
    return fallbackResult({ expectedAnswer, userAnswer, maxScore });
  }
}
