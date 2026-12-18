// Shared rules for the learner's quiz and aptitude test (answers are spoken or typed): after
// each answer the learner moves straight on to the next open question, and a test only
// submits once every question is answered or skipped. A question counts as answered only
// with some text; "Skip question" (QA C2) marks it skipped — it scores 0 and can still be
// answered later, until the test is submitted.

/** @param {Record<string, {status: string, transcript?: string}>} answers */
export function isQuestionAnswered(answers, question) {
  const a = answers[String(question._id)];
  return a?.status === 'answered' && !!String(a.transcript || '').trim();
}

/** Answered, or skipped by the learner: nothing more is needed before submitting. */
export function isQuestionResolved(answers, question) {
  return isQuestionAnswered(answers, question) || answers[String(question._id)]?.status === 'skipped';
}

/** Indexes of the questions still open (neither answered nor skipped). */
export function unansweredIndexes(questions, answers) {
  return questions.reduce((acc, q, i) => (isQuestionResolved(answers, q) ? acc : [...acc, i]), []);
}

// Time's up: the test submits as it stands. Only answers the learner actually
// submitted count; every pending question — never reached, skipped, or spoken
// but not submitted — goes in as "skipped".
export function answersForTimeUp(questions, answers) {
  return Object.fromEntries(questions.map(q => {
    const id = String(q._id);
    return [id, isQuestionAnswered(answers, q) ? answers[id] : { status: 'skipped', transcript: '' }];
  }));
}

/** The answers with question `id` skipped (any unsubmitted text is dropped). */
export function withSkipped(answers, id) {
  return { ...answers, [String(id)]: { status: 'skipped', transcript: '' } };
}

// Where to go after "Submit Answer" or "Skip question": the next open question, wrapping
// past the end. Returns -1 when no OTHER question is open. (The Previous / Next buttons
// step through every question in order instead.)
export function nextUnansweredCycling(questions, answers, fromIdx) {
  const n = questions.length;
  for (let step = 1; step < n; step++) {
    const i = (fromIdx + step) % n;
    if (!isQuestionResolved(answers, questions[i])) return i;
  }
  return -1;
}
