import OpenAI from 'openai';

// Scores one spoken / typed answer of a chapter quiz or the aptitude test (QA C19/D12).
// The model judges the meaning against the question and its expected answer. An answer that
// is off the topic of the question scores 0 — never a "partial credit" for a sentence that
// just mentions something — and so does a token rating (1/10). Temperature 0 so the same
// answer gets the same score.

// The judge needs real comprehension of Hindi and of what a statement means (does it agree with or
// contradict the expected answer), so it uses the stronger model; override with ANSWER_JUDGE_MODEL.
const MODEL = process.env.ANSWER_JUDGE_MODEL || 'gpt-4o';
let client = null;
const openai = () => (client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY }));

const ROLE = {
  quiz: 'You are a quiz evaluator.',
  aptitude: 'You are an aptitude test evaluator.',
};

const POINT_CREDIT = { covered: 1, partial: 0.5, missing: 0, contradicted: -0.5 };

/**
 * Rating 0-10 from the key-point check: each key point of the expected answer is covered (1),
 * partly covered (0.5), missing (0) or contradicted by the student (-0.5). null when the
 * judgement has no usable points.
 * @param {{ status?: string }[]} points
 */
export function ratingFromPoints(points) {
  const list = Array.isArray(points) ? points.filter(p => p && p.status in POINT_CREDIT) : [];
  if (!list.length) return null;
  const sum = list.reduce((acc, p) => acc + POINT_CREDIT[p.status], 0);
  return Math.min(10, Math.max(0, Math.round((sum / list.length) * 100) / 10));
}

/**
 * The score for a judgement { on_topic, points, rating 0-10 }: 0 when the answer is off-topic,
 * contradicts the expected answer as a whole, or rates 0-1 (a token mark is not partial credit).
 * The rating comes from the key points when there are any (so the same coverage always gives the
 * same marks), else from the model's own rating. Marks are rating/10 of the maximum, to one decimal.
 * @param {{ on_topic?: boolean|string, rating?: number|string, points?: {status?: string}[], contradicts_expected?: boolean|string }} judgement
 * @param {number} maxScore
 */
export function scoreFromJudgement(judgement, maxScore) {
  const fromPoints = ratingFromPoints(judgement?.points);
  const rating = fromPoints ?? Math.min(10, Math.max(0, Number(judgement?.rating) || 0));
  const isFalse = v => v === false || String(v).toLowerCase() === 'false';
  const isTrue = v => v === true || String(v).toLowerCase() === 'true';
  if (isFalse(judgement?.on_topic) || isTrue(judgement?.contradicts_expected) || rating <= 1) return 0;
  return Math.round((rating / 10) * maxScore * 10) / 10;
}

/** The prompt asking for a judgement of one answer. */
export function judgementPrompt({ questionText, expectedAnswer, userAnswer }) {
  return `Judge the student's answer to the question by MEANING, comparing it with the expected answer.\n\nQuestion: ${questionText}\nExpected Answer: ${expectedAnswer || '(no reference answer provided — judge from the question)'}\nStudent Answer: ${userAnswer}\n\n`
    + 'Method — follow it in order:\n'
    + '1. on_topic: true only if the answer actually addresses this question; false if it is about something else, random words, small talk, or only repeats the question.\n'
    + '2. points: split the expected answer into its 1-4 key ideas (what a correct answer must say). For EACH key idea decide what the student said about it, by meaning not by shared words:\n'
    + '   "covered" = the student states this idea (any wording, any language);\n'
    + '   "partial" = the student states only part of it, or is vague;\n'
    + '   "missing" = the student does not mention it;\n'
    + '   "contradicted" = the student says the opposite or something that cannot be true together with it (for example the expected answer says yes and the student says no, or the student claims the reverse effect).\n'
    + '   Words that merely overlap with the expected answer are NOT coverage; the claim must agree in meaning. A yes/no question is answered correctly only when the student\'s yes/no agrees with the expected answer.\n'
    + '3. contradicts_expected: true when the student\'s main conclusion is opposite to the expected answer.\n'
    + '4. feedback: ONE or two short sentences in Hindi that match your points: say what was right, and exactly what was missing or wrong. Never praise an answer you marked contradicted.\n\n'
    + 'Return JSON: {"on_topic": <true|false>, "points": [{"point": "<key idea>", "status": "covered|partial|missing|contradicted"}], "contradicts_expected": <true|false>, "feedback": "<Hindi>"}';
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
          content: `${ROLE[kind] || ROLE.quiz} Return JSON only. You judge whether the student's answer MEANS the same as the expected answer — never reward a sentence only because it shares words or the topic. Be lenient with grammar and spelling — answers are voice-transcribed or typed. Questions are in Hindi; the student may answer in Hindi or English — judge the meaning, not the language or script. Be strict and consistent: the same answer must always get the same verdict.`,
        },
        { role: 'user', content: judgementPrompt({ questionText, expectedAnswer, userAnswer }) },
      ],
    });
    const parsed = JSON.parse(res.choices[0].message.content);
    return { score: scoreFromJudgement(parsed, maxScore), feedback: String(parsed.feedback || '').slice(0, 300) };
  } catch {
    return { score: 0, feedback: 'Evaluation unavailable.' };
  }
}
