// Chapter-quiz generation from a lesson: its own model, size and prompt. It uses the shared
// Hindi QA checks (qaHindi.js); the aptitude test does not use any of this.
import {
  generateHindiQuestions, splitRepeats, avoidSection,
  HINDI_ONLY_RULE, QA_COMPLETION_OPTIONS, QA_JSON_FORMAT,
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

Check every question: could someone who learned this topic from a different teacher, with different examples, answer it? If not, rewrite it to ask about the underlying point, or drop it. Do not mention the examples, or the people, teams or events in them, anywhere in a question, answer or explanation.`;

const SIZE_RULES = `Write ${QUIZ_TOTAL} questions: ${QUIZ_COUNTS.beginner} beginner (recall the ideas), ${QUIZ_COUNTS.intermediate} intermediate (apply an idea to a realistic situation in the same field), ${QUIZ_COUNTS.advanced} advanced (compare, analyse or judge). No two questions may test the same idea, even in different words.
Every answer MUST contain 2 or 3 complete sentences. A one-sentence answer is not acceptable: add a sentence that gives the reason or says what to do. Use only what the teacher taught. If the lesson cannot support ${QUIZ_TOTAL} distinct questions, write fewer instead of repeating or inventing.`;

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

${SIZE_RULES}
${HINDI_ONLY_RULE}

${JSON_FORMAT}`;

  const asked = await generateHindiQuestions({
    client,
    systemText: 'You are an expert educator who writes assessments for a learning management system. Return ONLY a valid JSON object, no markdown.',
    prompt,
    options: QUIZ_COMPLETION_OPTIONS,
  });
  const { fresh, repeats } = splitRepeats(asked, existing);
  if (!fresh.length) {
    throw Object.assign(new Error('No new questions could be made: the lesson content is already covered by the questions you have. Add more content or write some by hand.'), { statusCode: 422 });
  }
  const questions = fresh.slice(0, QUIZ_TOTAL);
  // A short set is always reported; repeats are named only when some were actually dropped.
  const warning = questions.length < QUIZ_TOTAL
    ? `Only ${questions.length} of ${QUIZ_TOTAL} questions were generated this time${repeats.length ? ': the others repeated questions already asked' : ''}.`
    : null;
  return { questions, warning };
}
