import { isInLesson, wordsOf } from './lessonQuotes.js';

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

export const HINDI_ONLY_RULE = `- LANGUAGE: Write every question, answer and explanation in Hindi, in Devanagari script (हिंदी), whatever language the content is in. Never write Hindi in Roman letters (Hinglish).
- EVERYDAY WORDS: Write the spoken Hindi people use at work every day, in short sentences. Keep the English words people normally say, written in Devanagari: कस्टमर (not ग्राहक), टारगेट (not लक्ष्य), स्टोर, टीम, प्रॉब्लम (not समस्या), स्टाफ (not कर्मचारी). Never use bookish Hindi. Write फायदा not लाभ, ज़रूरी not आवश्यक or महत्वपूर्ण, मदद not सहायता, असर not प्रभाव, तरीका not प्रक्रिया, खुश not संतुष्ट, ध्यान रखना not सुनिश्चित करना, देना not प्रदान करना. If a word would sound odd said aloud to a colleague, choose a simpler one.`;

// Answers used to be general knowledge with an invented benefit added. Learners are marked against
// the answer, so it has to be what this teacher explained.
export const ANSWER_SOURCE_RULES = `WHERE ANSWERS COME FROM
For each question, first fill "teacher_explained": a list of 2 to 4 separate things the teacher said about this point, in simple Hindi, close to what the teacher said. Each item is a different fact: what to do, how, when, how many, the reason the teacher gave, what not to do, what happens otherwise. Never put your own conclusion in the list. If the teacher said only one thing about a point, join it with a closely related point; when nothing related exists, one item and a one-sentence answer are enough. Never join points that have nothing to do with each other.
Then write the answer by turning those items, and nothing else, into 2 or 3 short sentences: the main idea first, then the key details the teacher stressed (such as a time, a number, a step or the reason).
- Every sentence of the answer must come from an item in the list. Never add a benefit, result or reason of your own, even if it is true: learners are marked against this answer. No endings like "इससे कस्टमर खुश होता है", "इससे काम बेहतर होता है" or "इससे टीम को मदद मिलती है" unless the teacher said exactly that about this point.
- Write the question last, looking at the finished answer. It must ask for everything the answer gives, because a learner loses marks for each part left out: a time and a reason need "कब, और क्यों"; a rule and what not to do need "क्या करना चाहिए, और क्या नहीं". Ask "क्यों" only when the answer holds a reason the teacher gave; otherwise ask क्या, कैसे, कब, कौन-सा or कितना.
- Leave out small details the teacher only mentioned in passing.
- If the teacher used a story or comparison, use the point it makes, not the story.
- If the teacher did not explain a point, do not ask about it.
- A transcript is speech-to-text: work out garbled words from the context, and skip a part you cannot understand.
Example. The teacher says: "स्टॉक हर सोमवार सुबह गिनो, क्योंकि रविवार को सबसे ज़्यादा माल बिकता है।"
  Good: teacher_explained ["स्टॉक हर सोमवार सुबह गिनना है", "रविवार को सबसे ज़्यादा माल बिकता है, इसलिए"] / answer "स्टॉक हर सोमवार सुबह गिनना चाहिए। क्योंकि रविवार को सबसे ज़्यादा माल बिकता है।" / question "स्टॉक कब गिनना चाहिए, और क्यों?"
  Bad: answer "स्टॉक समय पर गिनना चाहिए। इससे काम बेहतर होता है और कस्टमर खुश रहता है।" / question "स्टॉक गिनना क्यों ज़रूरी है?" (सोमवार and the teacher's reason are lost, and a benefit is invented)`;

// Last in the prompt: the invented sentence is nearly always the second one of an answer.
export const FINAL_CHECK = `BEFORE YOU REPLY, check the last sentence of every answer. Can you point to the words where the teacher says it? If it only says why the point is good (it helps, it improves, it ensures, the customer is happy, the team knows what to do) and the teacher did not say that about this point, replace it with another fact the teacher gave: a step, a number, a condition, what not to do. Then read each question again: does it ask for every part of its answer? If not, add the missing part to the question.`;

const HINDI_SYSTEM_RULE = 'Always write the questions, answers and explanations in Hindi (Devanagari script), even when the source content is in English or another language. Use simple, everyday spoken Hindi. Every answer is 2 to 3 complete sentences.';
const HINDI_RETRY_NOTE = 'Your previous reply contained questions that were not in Hindi. Write ALL questions, answers and explanations in Hindi (Devanagari script) only — translate any English or other-language content.';
const LENGTH_RETRY_NOTE = 'Your previous reply had answers of only one sentence. Write EVERY answer as 2 to 3 complete sentences, using more of what the teacher said about that point. Never fill it up with a general reason or benefit of your own.';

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
      "teacher_explained": ["टीचर की कही पहली बात", "टीचर की कही दूसरी बात: वजह, तरीका, नंबर या क्या नहीं करना है"],
      "answer": "पहली बात से बना वाक्य। दूसरी बात से बना वाक्य।",
      "question": "आसान हिंदी में सवाल, जो जवाब की हर बात पूछे?",
      "difficulty": "beginner",
      "explanation": "टीचर की कही कोई और काम की बात (वैकल्पिक)।"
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
  return `You are ${role}. Based on the following ${basis}, generate up to ${tier.count} short-answer questions in Hindi, all of "${tier.difficulty}" difficulty (${tier.focus}).

${contentSection}
${avoidSection(avoid)}
Requirements:
- Up to ${tier.count} questions, every one with "difficulty": "${tier.difficulty}". If the content does not explain enough different points, write fewer: never invent or repeat to reach the number
- No two questions may ask the same thing
- Each question must have a clear text-based answer (no multiple-choice options)
- ANSWER LENGTH: every answer must be 2 to 3 complete sentences (about ${ANSWER_WORDS} words) — first the direct answer, then more of what the content says about it. Never answer with a single sentence, a phrase or a list of words
- Keep each explanation to one short sentence
- Questions must be directly based on the provided ${basis}
${HINDI_ONLY_RULE}

${ANSWER_SOURCE_RULES}

${QA_JSON_FORMAT}

${FINAL_CHECK}`;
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
  const written = settled.filter(r => r.status === 'fulfilled').flatMap(r => r.value);
  const { questions: checked, unchecked, removed } = await reviewAgainstLesson({ client, contentSection, questions: written, options });
  // Checking may reword a question into one the course already has.
  const questions = checked.filter(q => splitRepeats([q], existing).fresh.length > 0);
  if (!questions.length) {
    const failed = settled.find(r => r.status === 'rejected');
    if (failed) throw failed.reason;
    throw nothingNewError(removed && !checked.length);
  }
  const failedTiers = QA_TIERS.filter((_, i) => settled[i].status === 'rejected').map(t => t.difficulty);
  const shortTiers = existing.length ? QA_TIERS.filter((t, i) => settled[i].status === 'fulfilled' && settled[i].value.length < t.count).map(t => t.difficulty) : [];
  const warning = [
    failedTiers.length ? `The ${failedTiers.join(' and ')} questions could not be generated this time. Click Re-Generate to add them.` : null,
    shortTiers.length ? `Fewer new ${shortTiers.join(' and ')} questions than usual: the rest would have repeated questions you already have.` : null,
    uncheckedWarning(unchecked),
  ].filter(Boolean).join(' ') || null;
  return { questions, warning };
}

// ── Check against the lesson ─────────────────────────────────────────────────────────────
//
// Asked to write and to stay with the lesson at once, the model still slips in a general reason
// now and then. A second request does only the checking: it lists what the teacher said on each
// point, each fact with the teacher's own words, and picks the facts that answer the question. The
// quotes are then looked up in the lesson, and the answer is put together from the facts, so no
// sentence gets in without a quote that is really there.
const REVIEW_BATCH = 6;

const reviewPrompt = (contentSection, batch) => `${contentSection}

Below are quiz questions made from this lesson. Learners are marked against the answers, so an answer may hold only what the teacher said.
For each one:
1. "facts": search the whole lesson and collect everything the teacher said about this point, 1 to 5 facts. For each, first copy the teacher's words into "evidence": one unbroken piece of the lesson, 4 to 25 words, exactly as written there, including misspelt words. Never shorten, correct, translate or join pieces. The app looks every quote up in the lesson and throws the fact away when it is not there. Then write "fact": one complete, short sentence in simple Hindi that says what that quote says and no more: what to do, how, when, how many, the reason the teacher gave, what not to do, what goes wrong otherwise. Do not add why it is good, what it leads to or how it helps unless the quote itself says so. Leave out the teacher's stories and comparisons and the people in them.
2. "answer": the numbers of the 1 to 3 facts (counted from 1) that together answer the question: the main idea first, then the reason the teacher gave (if any) and the most important number, step or thing not to do. Their sentences, in this order, become the answer, so never pick two that say the same thing.
3. "question": the question for that answer. It must ask for every picked fact, so a learner knows what to say: "कितनी देर, और क्यों", "क्या करना चाहिए, और क्या नहीं", "कब और कैसे". Use "क्यों" or "क्या फायदा" only when a picked fact gives the teacher's reason. Never ask for something the picked facts do not say.
If the lesson does not support the question at all, return "answer": [].
${HINDI_ONLY_RULE} This is for "fact" and "question"; "evidence" stays exactly as in the lesson.

${JSON.stringify(batch.map((q, id) => ({ id, question: q.question, answer: q.answer })))}

Return ONLY valid JSON: {"results": [{"id": 0, "facts": [{"evidence": "...", "fact": "..."}], "answer": [1, 2], "question": "..."}]}`;

const asSentence = text => (/[।?!.]$/.test(text) ? text : `${text}।`);

/**
 * The question with the answer its confirmed facts give; null when the lesson does not support it
 * (nothing picked, or a picked fact whose quote is not in the lesson); undefined when the reply
 * can't be used.
 */
function confirmed(q, r, lessonWords) {
  if (!Array.isArray(r?.facts) || !Array.isArray(r.answer)) return undefined;
  const facts = r.facts.map(f => ({
    text: asSentence(String(f?.fact ?? '').trim()),
    isReal: Boolean(String(f?.fact ?? '').trim()) && isInLesson(f?.evidence, lessonWords),
  }));
  const picked = [...new Set(r.answer.map(Number))];
  if (!picked.length || !picked.every(n => facts[n - 1]?.isReal)) return null;
  const question = String(r.question || q.question);
  const fixed = {
    ...q, question,
    answer: picked.map(n => facts[n - 1].text).join(' '),
    teacher_explained: facts.filter(f => f.isReal).map(f => f.text),
  };
  return isHindiQA(fixed) ? fixed : undefined;
}

/**
 * The questions with their answers checked against the lesson. One that can't be checked stays as
 * it is and is counted in `unchecked`, so the admin can be told to read it; one the lesson does
 * not support is dropped and counted in `removed`.
 * @returns {Promise<{ questions: object[], unchecked: number, removed: number }>}
 */
export async function reviewAgainstLesson({ client, contentSection, questions, options }) {
  const batches = [];
  for (let i = 0; i < questions.length; i += REVIEW_BATCH) batches.push(questions.slice(i, i + REVIEW_BATCH));
  const lessonWords = wordsOf(contentSection);
  let unchecked = 0;
  let removed = 0;
  const reviewed = await Promise.all(batches.map(async (batch) => {
    try {
      const completion = await client.chat.completions.create({
        ...options, temperature: 0,
        messages: [
          { role: 'system', content: 'You check quiz answers against a lesson and correct them. Return ONLY a valid JSON object, no markdown.' },
          { role: 'user', content: reviewPrompt(contentSection, batch) },
        ],
      });
      const byId = new Map(JSON.parse(completion.choices[0].message.content).results.map(r => [Number(r.id), r]));
      return batch.map((q, id) => {
        const checked = confirmed(q, byId.get(id), lessonWords);
        if (checked === undefined) { unchecked += 1; return q; }
        if (checked === null) removed += 1;
        return checked;
      }).filter(Boolean);
    } catch (err) {
      console.error(`[qa] the answers could not be checked against the lesson: ${err.message}`);
      unchecked += batch.length;
      return batch;
    }
  }));
  return { questions: reviewed.flat(), unchecked, removed };
}

/** When no question is left: the check removed them, or they repeated what is there. */
export const nothingNewError = (removed) => Object.assign(new Error(removed
  ? 'No questions could be confirmed in the lesson. Try again, or write some by hand.'
  : 'No new questions could be made: the lesson content is already covered by the questions you have. Add more content or write some by hand.'), { statusCode: 422 });

/** What the admin is told when some answers could not be checked, or null. */
export const uncheckedWarning = (unchecked) => (unchecked
  ? `${unchecked} answer${unchecked === 1 ? '' : 's'} could not be checked against the lesson. Read the answers before you select the questions.`
  : null);

/**
 * The lessonContext to save when an admin edits a question's answer, or undefined to leave it as it
 * is. The admin has the last word: a corrected answer replaces what was taken from the video.
 */
export const lessonContextAfterEdit = (stored, answer) =>
  (stored?.lessonContext && answer !== undefined && String(answer).trim() !== String(stored.answer || '').trim()
    ? String(answer).trim()
    : undefined);

/** What the teacher explained about a question, as one text ('' when the model gave nothing). */
export const lessonContextOf = (q) => [].concat(q?.teacher_explained ?? [])
  .filter(t => typeof t === 'string').map(t => t.trim()).filter(Boolean).join(' ');
