// Quiz and Aptitude QA are always written in Hindi (Devanagari script), whatever
// language the lesson video was spoken in.
//
// Every QA prompt carries HINDI_ONLY_RULE, the reply is checked for Devanagari, a reply
// that isn't fully Hindi is generated once more, and anything still not Hindi is dropped.
// Common technical terms (e.g. "software", "GST") may stay in English inside Hindi text,
// so a question counts as Hindi when most of its letters are Devanagari.

const DEVANAGARI_LETTER = /[ऀ-ॿ]/g;
const LATIN_LETTER = /[A-Za-z]/g;
// Share of letters that must be Devanagari (the rest may be English technical terms).
const MIN_HINDI_SHARE = 0.6;

export const HINDI_ONLY_RULE = `- LANGUAGE: Write every question, answer and explanation in Hindi, in Devanagari script (हिंदी). The content may be in English, Hinglish or another language — translate it and write in clear, simple Hindi. Never write Hindi in Roman letters (Hinglish). A common technical term (for example a product or software name) may stay in English when there is no usual Hindi word for it.`;

const HINDI_SYSTEM_RULE = 'Always write the questions, answers and explanations in Hindi (Devanagari script), even when the source content is in English or another language. Every answer is 2 to 3 complete sentences.';
const HINDI_RETRY_NOTE = 'Your previous reply contained questions that were not in Hindi. Write ALL questions, answers and explanations in Hindi (Devanagari script) only — translate any English or other-language content.';
const LENGTH_RETRY_NOTE = 'Your previous reply had answers of only one sentence. Write EVERY answer as 2 to 3 complete sentences: the direct answer, then why or how, then (if useful) an example from the content.';

// Answers are 2–3 sentences. A reply where more than this share of the answers is a single
// sentence is generated once more.
export const ANSWER_MIN_SENTENCES = 2;
const ANSWER_WORDS = '30 to 60';
const MAX_SHORT_SHARE = 0.25;

/** Sentences in a text: ends at । ? ! or a full stop followed by a space / the end (not "2.5"). */
export function sentenceCount(text) {
  return String(text || '').split(/[।॥?!]|\.(?=\s|$)/).filter(part => /[\p{L}\p{N}]/u.test(part)).length;
}

/** True when the answer has at least 2 sentences. */
export const isFullAnswer = (q) => sentenceCount(q?.answer) >= ANSWER_MIN_SENTENCES;

// Hindi takes several times more tokens than English, and asked for 50 Hindi QA in one
// reply the model stops early (about half). So each difficulty tier is its own request
// (generateHindiQASet), run in parallel. JSON mode keeps every reply parseable.
export const QA_COMPLETION_OPTIONS = Object.freeze({
  model: 'gpt-4o-mini',
  temperature: 0.7,
  max_tokens: 12000,
  response_format: { type: 'json_object' },
});

// 50 questions per generation: 20 beginner, 20 intermediate, 10 advanced.
export const QA_TIERS = Object.freeze([
  { difficulty: 'beginner', count: 20, focus: 'fundamental concepts, basic recall from the content' },
  { difficulty: 'intermediate', count: 20, focus: 'application and understanding of the content' },
  { difficulty: 'advanced', count: 10, focus: 'analysis, synthesis, and deeper understanding' },
]);

/** The reply format asked for in every QA prompt (matches QA_COMPLETION_OPTIONS' JSON mode). */
export const QA_JSON_FORMAT = `Return ONLY a valid JSON object (no markdown fences, no extra text) in this exact format:
{
  "questions": [
    {
      "question": "हिंदी में प्रश्न?",
      "answer": "पहला वाक्य: प्रश्न का सीधा उत्तर। दूसरा वाक्य: यह क्यों या कैसे होता है, सामग्री के आधार पर। तीसरा वाक्य (वैकल्पिक): सामग्री से एक उदाहरण या उपयोग।",
      "difficulty": "beginner",
      "explanation": "हिंदी में अतिरिक्त व्याख्या (वैकल्पिक)।"
    }
  ]
}
The "difficulty" value stays in English: "beginner", "intermediate" or "advanced".`;

const countMatches = (text, re) => (String(text || '').match(re) || []).length;

/** True when the text is written mostly in Devanagari (empty text counts as Hindi). */
export function isHindiText(text) {
  const hindi = countMatches(text, DEVANAGARI_LETTER);
  const latin = countMatches(text, LATIN_LETTER);
  if (hindi + latin === 0) return true;
  return hindi / (hindi + latin) >= MIN_HINDI_SHARE;
}

/** True when the question and answer are Hindi (and the explanation, when there is one). */
export const isHindiQA = (q) =>
  !!String(q?.question || '').trim() && !!String(q?.answer || '').trim()
  && countMatches(q.question, DEVANAGARI_LETTER) > 0
  && isHindiText(q.question) && isHindiText(q.answer) && isHindiText(q.explanation);

/**
 * The questions array from a model reply: a JSON array, or an object holding one
 * (e.g. { "questions": [...] }). A reply cut off at the token limit keeps every question
 * that was complete.
 */
export function parseQuestions(raw) {
  const cleaned = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  const fromParsed = (parsed) => {
    if (Array.isArray(parsed)) return parsed;
    // A reply may hold other lists too (the quiz's key_points): "questions" wins.
    if (Array.isArray(parsed?.questions)) return parsed.questions;
    const list = parsed && typeof parsed === 'object' ? Object.values(parsed).find(Array.isArray) : null;
    return list || [];
  };
  try {
    return fromParsed(JSON.parse(cleaned || '[]'));
  } catch {
    // Truncated: keep the questions up to the last complete object.
    const start = cleaned.indexOf('[', Math.max(cleaned.indexOf('"questions"'), 0));
    const lastClose = cleaned.lastIndexOf('}');
    if (start !== -1 && lastClose > start) {
      try {
        return fromParsed(JSON.parse(`${cleaned.slice(start, lastClose + 1)}]`));
      } catch { /* fall through */ }
    }
    throw new Error('Failed to parse AI response as JSON.');
  }
}

/**
 * Asks the model for QA and returns only Hindi questions.
 *   client      — an OpenAI client
 *   systemText  — the system message (the Hindi rule is appended)
 *   prompt      — the user prompt (should include HINDI_ONLY_RULE)
 *   options     — extra chat.completions options (model, temperature, max_tokens)
 */
export async function generateHindiQuestions({ client, systemText, prompt, options }) {
  const ask = async (extraNote) => {
    const completion = await client.chat.completions.create({
      ...options,
      messages: [
        { role: 'system', content: `${systemText} ${HINDI_SYSTEM_RULE}` },
        { role: 'user', content: extraNote ? `${prompt}\n\n${extraNote}` : prompt },
      ],
    });
    return parseQuestions(completion.choices[0]?.message?.content);
  };

  let questions = await ask();
  if (questions.length === 0) throw new Error('AI returned no questions.');
  // Usable: in Hindi, with a 2–3 sentence answer.
  const usable = (qs) => qs.filter(q => isHindiQA(q) && isFullAnswer(q)).length;
  const notHindi = !questions.every(isHindiQA);
  const tooShort = questions.filter(q => !isFullAnswer(q)).length > questions.length * MAX_SHORT_SHARE;
  if (notHindi || tooShort) {
    // Generate once more with a firmer instruction; keep whichever reply has more usable questions.
    const note = [notHindi && HINDI_RETRY_NOTE, tooShort && LENGTH_RETRY_NOTE].filter(Boolean).join('\n');
    const retry = await ask(note).catch(() => []);
    if (usable(retry) > usable(questions)) questions = retry;
  }

  const hindi = questions.filter(isHindiQA);
  if (hindi.length === 0) {
    throw new Error('The AI could not write the questions in Hindi. Please try Generate again.');
  }
  return hindi;
}

// ── Re-generation never repeats (QA: every Generate / Re-Generate gives new questions) ────
//
// The questions the quiz (or the aptitude test) already holds — written by hand or generated,
// selected or not — are given to the model as "do not repeat", and every new question is also
// compared with them here: one that asks the same thing (most of its words are the same) is
// dropped, and the missing ones are asked for again (up to MAX_TOP_UP_ROUNDS times).

const SIMILAR_AT = 0.5;       // share of shared words (Jaccard) from which two questions are "the same"
const MAX_TOP_UP_ROUNDS = 2;  // extra requests for a tier that lost questions to repeats
const MAX_AVOID_LISTED = 80;  // existing questions named in a prompt (the newest ones)
const AVOID_TEXT_MAX = 160;   // characters of each listed question
// Hindi and English words that carry no meaning of their own, so they don't make two questions alike.
const FILLER_WORDS = new Set(['का', 'की', 'के', 'है', 'हैं', 'था', 'थी', 'थे', 'में', 'से', 'को', 'पर', 'और', 'या', 'क्या', 'कौन', 'कौनसा', 'कैसे', 'क्यों', 'कब', 'कहाँ', 'कि', 'यह', 'वह', 'एक', 'जो', 'ने', 'तो', 'भी', 'होता', 'होती', 'होते', 'किया', 'करता', 'करते', 'जाता', 'जाती', 'जाते', 'the', 'a', 'an', 'is', 'are', 'of', 'in', 'to', 'and', 'what', 'which', 'how', 'why']);

/** The meaningful words of a question, lower-cased (Devanagari marks stay part of their word). */
export function questionWords(text) {
  const words = String(text || '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  return new Set(words.filter(w => w.length > 1 && !FILLER_WORDS.has(w)));
}

/** 0 (nothing in common) to 1 (the same words) between two questions. */
export function questionSimilarity(a, b) {
  const x = questionWords(a);
  const y = questionWords(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  x.forEach(w => { if (y.has(w)) shared += 1; });
  return shared / (x.size + y.size - shared);
}

/** True when `text` asks the same thing as one of `others`. */
export const repeatsAny = (text, others) => others.some(o => questionSimilarity(text, o) >= SIMILAR_AT);

/**
 * Splits new questions into those that are new and those that repeat an existing question (or
 * an earlier one of the same list).
 * @param {{ question: string }[]} questions
 * @param {string[]} existing the question texts already held
 * @returns {{ fresh: object[], repeats: object[] }}
 */
export function splitRepeats(questions, existing) {
  const seen = [...existing];
  const fresh = [];
  const repeats = [];
  for (const q of questions) {
    if (repeatsAny(q?.question, seen)) { repeats.push(q); continue; }
    fresh.push(q);
    seen.push(q.question);
  }
  return { fresh, repeats };
}

/** The prompt part naming the questions to stay away from ('' when there are none). */
export function avoidSection(existing) {
  const list = existing.filter(t => String(t || '').trim()).slice(-MAX_AVOID_LISTED)
    .map(t => `- ${String(t).replace(/\s+/g, ' ').trim().slice(0, AVOID_TEXT_MAX)}`);
  if (!list.length) return '';
  return `\nALREADY ASKED — do NOT repeat, rephrase or ask about the same fact as any of these. Write different questions on other parts of the content:\n${list.join('\n')}\n`;
}

function tierPrompt({ role, contentSection, basis, tier, avoid = [] }) {
  return `You are ${role}. Based on the following ${basis}, generate exactly ${tier.count} short-answer questions in Hindi, all of "${tier.difficulty}" difficulty (${tier.focus}).

${contentSection}
${avoidSection(avoid)}
Requirements:
- Exactly ${tier.count} questions, every one with "difficulty": "${tier.difficulty}"
- No two questions may ask the same thing
- Each question must have a clear text-based answer (no multiple-choice options)
- ANSWER LENGTH: every answer must be 2 to 3 complete sentences (about ${ANSWER_WORDS} words) — first the direct answer, then a sentence explaining why or how, and if useful a third sentence with an example from the content. Never answer with a single sentence, a phrase or a list of words
- A learner reading only the answer should fully understand the concept
- Keep each explanation to one short sentence
- Questions must be directly based on the provided ${basis}
${HINDI_ONLY_RULE}

${QA_JSON_FORMAT}`;
}

/**
 * The full Hindi QA set (QA_TIERS: 20 beginner, 20 intermediate, 10 advanced), one
 * request per tier, in parallel. A tier that fails is left out; only when every tier
 * fails is the first error thrown. `warning` says which tiers failed (null when all worked),
 * so the course builder can tell the super admin to generate again.
 *   role            — e.g. 'an expert educator'
 *   basis           — what the content is called in the prompt, e.g. 'lesson content'
 *   contentSection  — the content block (transcript / context)
 * @returns {Promise<{ questions: object[], warning: string|null }>}
 */
export async function generateHindiQASet({ client, role, basis, contentSection, existing = [], options = QA_COMPLETION_OPTIONS }) {
  const systemText = `You are ${role}. Return ONLY a valid JSON object, no markdown.`;
  // One tier: ask, drop what repeats an existing question, and ask again for what is missing.
  const oneTier = async (tier) => {
    const kept = [];
    const avoid = [...existing];
    for (let round = 0; round <= MAX_TOP_UP_ROUNDS && kept.length < tier.count; round += 1) {
      const need = tier.count - kept.length;
      let asked;
      try {
        asked = await generateHindiQuestions({ client, systemText, prompt: tierPrompt({ role, contentSection, basis, tier: { ...tier, count: need }, avoid }), options });
      } catch (err) {
        if (round === 0) throw err; // nothing yet: the tier failed
        break; // a top-up failed: keep what is new
      }
      const { fresh, repeats } = splitRepeats(asked.slice(0, need + 5), [...existing, ...kept.map(q => q.question)]);
      kept.push(...fresh.slice(0, need).map(q => ({ ...q, difficulty: tier.difficulty })));
      avoid.push(...repeats.map(q => q.question), ...fresh.map(q => q.question));
    }
    return kept;
  };
  const settled = await Promise.allSettled(QA_TIERS.map(oneTier));
  const questions = settled.filter(r => r.status === 'fulfilled').flatMap(r => r.value);
  if (!questions.length) {
    const failed = settled.find(r => r.status === 'rejected');
    if (failed) throw failed.reason;
    throw Object.assign(new Error('No new questions could be made: the lesson content is already covered by the questions you have. Add more content or write some by hand.'), { statusCode: 422 });
  }
  const failedTiers = QA_TIERS.filter((_, i) => settled[i].status === 'rejected').map(t => t.difficulty);
  const shortTiers = existing.length ? QA_TIERS.filter((t, i) => settled[i].status === 'fulfilled' && settled[i].value.length < t.count).map(t => t.difficulty) : [];
  const warning = [
    failedTiers.length ? `The ${failedTiers.join(' and ')} questions could not be generated this time. Click Re-Generate to add them.` : null,
    shortTiers.length ? `Fewer new ${shortTiers.join(' and ')} questions than usual: the rest would have repeated questions you already have.` : null,
  ].filter(Boolean).join(' ') || null;
  return { questions, warning };
}
