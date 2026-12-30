// The quiz's "minimum questions to answer" rule. The learner is shown every selected question,
// may submit once at least the minimum are answered, and may answer all of them. Saved as
// quizSettings.maxQuestions (the field's old meaning was a maximum); 0 = every selected question.

const MARKS_TOTAL = 100;
// Each answer is judged out of this and then scaled to the question's marks.
export const JUDGE_SCALE = 10;

/** How many questions must be answered, given how many the quiz has to offer. */
export function requiredAnswers(settings, available) {
  return settings.maxQuestions > 0 ? settings.maxQuestions : available;
}

/** Why the quiz cannot be started ('' when it can). */
export function quizBlockMessage({ available, required }) {
  if (available === 0) {
    return 'This quiz can\'t be started: no questions have been selected for it yet. Please contact your administrator.';
  }
  if (available < required) {
    return `This quiz can't be started: you need to answer at least ${required} questions, but only ${available} ${available === 1 ? 'is' : 'are'} available. Please contact your administrator.`;
  }
  return '';
}

/** The quiz's selected questions; none when nothing is selected. */
export function selectedPool(questions, selectedIds) {
  const selected = new Set((Array.isArray(selectedIds) ? selectedIds : []).map(String));
  return questions.filter(q => selected.has(String(q._id)));
}

export const isAnsweredEntry = a => a?.status === 'answered' && !!String(a.userAnswer || '').trim();

/**
 * The entries that are marked: every answer to a question of the quiz (once each), plus — only when
 * fewer than the minimum were answered (time ran out) — enough unanswered questions to make up the
 * minimum, whether or not the request listed them. Unanswered questions beyond that are optional and
 * do not count. Question text comes from the server's pool, never from the request.
 * @param {Array<{questionId: any, userAnswer?: string, status?: string}>} submitted
 * @param {Array<{_id: any, question: string}>} pool the quiz's selected questions
 * @param {number} required
 */
export function countedAnswers(submitted, pool, required) {
  const textOf = new Map(pool.map(q => [String(q._id), q.question]));
  const byQuestion = new Map();
  for (const a of submitted) {
    const id = String(a?.questionId);
    if (!textOf.has(id)) continue;
    const seen = byQuestion.get(id);
    if (!seen || (!isAnsweredEntry(seen) && isAnsweredEntry(a))) byQuestion.set(id, a);
  }
  const entry = (id, a) => (isAnsweredEntry(a)
    ? { questionId: id, questionText: textOf.get(id), userAnswer: String(a.userAnswer), status: 'answered' }
    : { questionId: id, questionText: textOf.get(id), userAnswer: '', status: 'skipped' });

  const listed = [...byQuestion].map(([id, a]) => entry(id, a));
  const unlisted = [...textOf.keys()].filter(id => !byQuestion.has(id)).map(id => entry(id));
  const shortfall = Math.max(0, required - listed.filter(isAnsweredEntry).length);
  const missing = new Set([...listed.filter(a => !isAnsweredEntry(a)), ...unlisted].slice(0, shortfall));
  return [...listed, ...unlisted].filter(a => isAnsweredEntry(a) || missing.has(a));
}

const round2 = n => Math.round(n * 100) / 100;

/**
 * The marks of each of `count` questions: equal shares of 100 (to two decimals, the odd hundredths
 * spread one each), always adding up to exactly 100 — certificates and reports rely on that.
 */
export function marksFor(count) {
  const units = MARKS_TOTAL * 100;
  const base = Math.floor(units / count);
  const extra = units - base * count;
  return Array.from({ length: count }, (_, i) => (base + (i < extra ? 1 : 0)) / 100);
}

/** Marks scored on a question worth `maxScore`, from a judgement out of JUDGE_SCALE. */
export const marksScored = (judged, maxScore) => round2((judged / JUDGE_SCALE) * maxScore);

/** The attempt's percentage: the marks scored out of 100. */
export function totalScoreOf(evaluated) {
  return Math.min(100, Math.round(evaluated.reduce((sum, a) => sum + a.aiScore, 0)));
}
