import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  topicKind, countedItems, completionPercent, courseProgress, nothingDone, chapterCertified,
} from '../progress/course_progress.js';
import {
  attemptPct, bestQuizScores, averageScore, certificateScore,
} from '../course_completions/certificate_score.js';

// ── progress/course_progress.js: what "complete" means ──────────────────────

const topic = (id, video_type, videoUrl = null) => ({ _id: id, video_type, videoUrl });
const COURSE = [
  topic('L1', 'lesson', '/v/1.mp4'),
  topic('L2', 'file', '/v/2.mp4'),   // any other type with a video is a lesson
  topic('D1', 'document'),           // a lesson without a video: nothing to watch
  topic('Q1', 'quiz'),
  topic('A1', 'assignment'),
  topic('Z1', 'zoom_link', 'https://zoom.us/j/1'), // no completion signal
];
const done = (watched = [], passed = [], approved = []) => ({
  watched: new Set(watched), passed: new Set(passed), approved: new Set(approved),
});

test('topicKind reads topics like the learner player', () => {
  assert.equal(topicKind({ video_type: 'zoom_link' }), 'zoom');
  assert.equal(topicKind({ video_type: ' Quiz ' }), 'quiz');
  assert.equal(topicKind({ video_type: 'assignment' }), 'assignment');
  assert.equal(topicKind({ video_type: 'lesson' }), 'lesson');
  assert.equal(topicKind({}), 'lesson');
});

test('counted items: lessons with a video, quizzes and assignments — not Zoom or video-less lessons', () => {
  assert.deepEqual(countedItems(COURSE), { lessons: ['L1', 'L2'], quizzes: ['Q1'], assignments: ['A1'] });
  assert.deepEqual(countedItems([]), { lessons: [], quizzes: [], assignments: [] });
});

test('completionPercent: whole %, 100 only when all done, 0 only when none done', () => {
  assert.equal(completionPercent(0, 0), 0);
  assert.equal(completionPercent(0, 4), 0);
  assert.equal(completionPercent(1, 4), 25);
  assert.equal(completionPercent(1, 3), 33);
  assert.equal(completionPercent(2, 3), 67);
  assert.equal(completionPercent(199, 200), 99); // 99.5 would round to 100 — not complete yet
  assert.equal(completionPercent(1, 300), 1);    // 0.33 would round to 0 — something is done
  assert.equal(completionPercent(4, 4), 100);
});

test('courseProgress counts lessons watched, quizzes passed and assignments approved', () => {
  const items = countedItems(COURSE);
  assert.deepEqual(courseProgress(items, nothingDone()), { itemsDone: 0, itemsTotal: 4, percent: 0, allDone: false, completed: false });
  assert.deepEqual(courseProgress(items, done(['L1'], ['Q1'])), { itemsDone: 2, itemsTotal: 4, percent: 50, allDone: false, completed: false });
  assert.deepEqual(courseProgress(items, done(['L1', 'L2'], ['Q1'], ['A1'])), { itemsDone: 4, itemsTotal: 4, percent: 100, allDone: true, completed: true });
});

test('a pending assignment keeps the course below 100% and not complete', () => {
  const items = countedItems(COURSE);
  const p = courseProgress(items, done(['L1', 'L2'], ['Q1'], [])); // assignment uploaded, waiting for review
  assert.equal(p.percent, 75);
  assert.equal(p.completed, false);
});

test('ids from other courses (or deleted topics) do not count', () => {
  const items = countedItems(COURSE);
  assert.equal(courseProgress(items, done(['OLD-LESSON', 'L1'], ['OLD-QUIZ'])).itemsDone, 1);
});

test('the certificate record means complete at 100%, even with content added later', () => {
  const items = countedItems([...COURSE, topic('L9', 'lesson', '/v/9.mp4')]);
  assert.deepEqual(courseProgress(items, done(['L1', 'L2'], ['Q1'], ['A1']), true),
    { itemsDone: 4, itemsTotal: 5, percent: 100, allDone: false, completed: true });
});

test('a course with nothing to count is complete only through the record', () => {
  const items = countedItems([topic('Z1', 'zoom_link', 'x'), topic('D1', 'document')]);
  assert.deepEqual(courseProgress(items, nothingDone()), { itemsDone: 0, itemsTotal: 0, percent: 0, allDone: false, completed: false });
  assert.equal(courseProgress(items, nothingDone(), true).percent, 100);
});

test('chapterCertified: only the chapters the certificate snapshot holds', () => {
  const record = { chapterIds: ['C1', 'C2'] };
  assert.equal(chapterCertified(record, 'C1'), true);
  assert.equal(chapterCertified(record, 'C3'), false); // added after completion
  assert.equal(chapterCertified(null, 'C1'), false);
});

// ── course_completions/certificate_score.js: the score on a certificate ─────

const attempt = (topicId, totalScore, maxScores = [50, 50]) => ({ topicId, totalScore, answers: maxScores.map(maxScore => ({ maxScore })) });

test('attemptPct: totalScore out of the answers\' max marks', () => {
  assert.equal(attemptPct(attempt('Q', 72)), 72);
  assert.equal(attemptPct(attempt('Q', 15, [10, 10])), 75);
  assert.equal(attemptPct({ totalScore: 64 }), 64); // no answers saved: totalScore is already %
  assert.equal(attemptPct(attempt('Q', 120)), 100);
});

test('bestQuizScores keeps the best attempt per quiz, rounded to a whole %', () => {
  const best = bestQuizScores([attempt('Q1', 56), attempt('Q1', 82), attempt('Q2', 60), attempt('Q2', 41)]);
  assert.deepEqual([...best.entries()], [['Q1', 82], ['Q2', 60]]);
  assert.deepEqual([...bestQuizScores([attempt('Q1', 2, [3])]).values()], [67]);
});

test('bestQuizScores can be limited to the certificate\'s quizzes', () => {
  const best = bestQuizScores([attempt('Q1', 70), attempt('DELETED', 10)], ['Q1']);
  assert.deepEqual([...best.keys()], ['Q1']);
});

test('averageScore rounds the average of whole-% scores; null with none', () => {
  assert.equal(averageScore([82, 60]), 71);
  assert.equal(averageScore([70, 71]), 71); // 70.5 rounds up
  assert.equal(averageScore([]), null);
});

test('certificateScore = average of each quiz\'s best score', () => {
  // The improvement attempt after passing counts when it is better, not the latest attempt.
  const attempts = [attempt('Q1', 64), attempt('Q1', 90), attempt('Q2', 75), attempt('Q2', 70)];
  assert.equal(certificateScore(attempts), 83); // (90 + 75) / 2 = 82.5
  assert.equal(certificateScore([], ['Q1']), null); // a course without quiz attempts has no score
});
