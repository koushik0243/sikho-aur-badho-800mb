import { marksFor } from '../quiz_attempts/quiz_minimum.js';

// Which questions an aptitude submit is marked over. The request only supplies answers: the
// questions come from the test itself, so leaving some out can't make the rest worth more.

/**
 * One entry per question of the test, each with its share of the 100 marks. Answers come in the
 * order the learner sent them (first one per question), then the questions not sent, as skipped.
 * Answers to anything outside the test are ignored.
 * @param {{ _id: unknown, question?: string, answer?: string }[]} pool the test's questions
 * @param {({ questionId?: unknown, userAnswer?: string, status?: string }|null)[]} answers
 */
export function testEntries(pool, answers) {
  const questionOf = new Map(pool.map(q => [String(q._id), q]));
  const sent = new Map();
  for (const a of answers) {
    const id = String(a?.questionId);
    if (questionOf.has(id) && !sent.has(id)) sent.set(id, a);
  }
  const ids = [...sent.keys(), ...[...questionOf.keys()].filter(id => !sent.has(id))];
  const marks = marksFor(ids.length); // equal shares, so the order sent can't matter

  return ids.map((id, i) => ({
    questionId: id,
    questionText: questionOf.get(id).question || '',
    originalAnswer: questionOf.get(id).answer || '',
    userAnswer: String(sent.get(id)?.userAnswer || ''),
    status: sent.get(id)?.status || 'skipped',
    maxScore: marks[i],
  }));
}
