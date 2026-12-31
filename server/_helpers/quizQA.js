// Chapter-quiz generation from a lesson: its own model, size and prompt. It uses the shared
// Hindi QA checks (qaHindi.js); the aptitude test does not use any of this.
import {
  generateHindiQuestions, nothingNewError, reviewAgainstLesson, splitRepeats, uncheckedWarning, avoidSection,
  ANSWER_SOURCE_RULES, FINAL_CHECK, HINDI_ONLY_RULE, QA_COMPLETION_OPTIONS, QA_JSON_FORMAT,
} from './qaHindi.js';

export const QUIZ_COMPLETION_OPTIONS = Object.freeze({ ...QA_COMPLETION_OPTIONS, model: 'gpt-4o' });

// 20 questions per generation: a single lesson rarely supports more without repeating itself.
export const QUIZ_COUNTS = Object.freeze({ beginner: 8, intermediate: 8, advanced: 4 });
export const QUIZ_TOTAL = Object.values(QUIZ_COUNTS).reduce((sum, n) => sum + n, 0);

// Without these rules the model asks about the teacher's examples (a cricket match used to
// explain a store briefing) instead of the topic itself.
const SUBJECT_RULES = `Write a quiz that checks whether a learner understood the SUBJECT of this lesson.

Teachers explain ideas using stories, sports, films, personal experiences and other examples. These help explain the subject. They are not the subject.

Step 1: Identify the main topic, using the titles and what the teacher keeps returning to.
Step 2: List the key points the teacher teaches about that topic. If a point is explained through an example, write the point itself without the example.
Step 3: Write questions only from that list.

Check every question: it must ask about the subject, not about the example used to explain it. Do not mention the examples, or the people, teams or events in them, anywhere in a question, answer or explanation.`;

const sizeRules = (expected) => `Write up to ${QUIZ_TOTAL} questions: up to ${QUIZ_COUNTS.beginner} beginner (recall what the teacher explained), ${QUIZ_COUNTS.intermediate} intermediate (use what the teacher explained in a situation the teacher talked about) and ${QUIZ_COUNTS.advanced} advanced (connect or compare points the teacher explained). What the teacher said must be enough to answer every one of them. No two questions may test the same idea, even in different words.
First take notes. Go through the whole lesson from start to end and write in "key_points" everything the teacher explained, one note for each step, rule, check, mistake, reason, policy and piece of advice. Each note is one or two full sentences in simple Hindi holding what the teacher said about it, with the reason or number if one was given. A lesson of this length usually gives ${expected} or more notes.
Then write the questions from the notes, in the same order, up to ${QUIZ_TOTAL}. Use every note, joining two short neighbouring notes in one question where needed. Never repeat a note or invent one to reach the number.
When the teacher gives a list, ask about the whole list once, and ask separately about each item the teacher explained further.
Every answer has 2 or 3 short, complete sentences.`;

// About how many questions a lesson can carry: a short video holds only a few points, and asked
// for more the model invents them; asked for no number, it stops after a handful.
const CHARS_PER_QUESTION = 200;
const MIN_EXPECTED = 5;
export const expectedQuestions = (content) =>
  Math.min(QUIZ_TOTAL, Math.max(MIN_EXPECTED, Math.round(content.length / CHARS_PER_QUESTION)));

// The key points come first so the model lists them before it writes any question.
const JSON_FORMAT = QA_JSON_FORMAT.replace(
  '{\n  "questions": [',
  '{\n  "main_topic": "...",\n  "key_points": ["...", "..."],\n  "questions": [',
);

/** The lesson block of the prompt: titles with the transcript, or the description without one. */
export function lessonContentSection({ transcript, courseTitle, chapterTitle, lessonTitle, lessonDesc }) {
  if (transcript) {
    const titles = [
      `COURSE: ${courseTitle}`,
      `CHAPTER: ${chapterTitle}`,
      lessonTitle ? `LESSON: ${lessonTitle}` : '',
    ].filter(Boolean).join('\n');
    return `${titles}\n\nLESSON TRANSCRIPT:\n"""\n${transcript}\n"""`;
  }
  const lines = [
    `Course: ${courseTitle}`,
    `Chapter: ${chapterTitle}`,
    lessonTitle ? `Lesson: ${lessonTitle}` : '',
    lessonDesc ? `Description:\n${lessonDesc}` : '',
  ].filter(Boolean).join('\n');
  return `LESSON CONTENT:\n"""\n${lines}\n"""`;
}

/**
 * The quiz's QA set for one lesson. All difficulty levels are asked for in ONE request: asked
 * separately, the levels repeated each other. Questions that repeat one the quiz already has
 * are dropped.
 * @returns {Promise<{ questions: object[], warning: string|null }>}
 */
export async function generateQuizQASet({ client, contentSection, existing = [] }) {
  const prompt = `${contentSection}
${avoidSection(existing)}
${SUBJECT_RULES}

${sizeRules(expectedQuestions(contentSection))}

${ANSWER_SOURCE_RULES}

${HINDI_ONLY_RULE}

${JSON_FORMAT}

${FINAL_CHECK}`;

  const asked = await generateHindiQuestions({
    client,
    systemText: 'You are an expert educator who writes assessments for a learning management system. Return ONLY a valid JSON object, no markdown.',
    prompt,
    options: QUIZ_COMPLETION_OPTIONS,
  });
  const { questions: checked, unchecked, removed } = await reviewAgainstLesson({ client, contentSection, questions: asked, options: QUIZ_COMPLETION_OPTIONS });
  const { fresh, repeats } = splitRepeats(checked, existing);
  if (!fresh.length) {
    throw nothingNewError(removed && !checked.length);
  }
  const questions = fresh.slice(0, QUIZ_TOTAL);
  // A short set is always reported; repeats are named only when some were actually dropped.
  const shortWarning = questions.length < QUIZ_TOTAL
    ? `Only ${questions.length} of ${QUIZ_TOTAL} questions were generated this time${repeats.length ? ': the others repeated questions already asked' : ''}.`
    : null;
  return { questions, warning: [shortWarning, uncheckedWarning(unchecked)].filter(Boolean).join(' ') || null };
}
