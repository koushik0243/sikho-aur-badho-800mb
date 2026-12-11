// Shared by the learner dashboard and the My Courses page.

import { accessStatus } from '../../../lib/accessExpiry';

/** Course stages, in display order (in progress first). */
export const STAGES = [
  { key: 'in_progress', label: 'In progress' },
  { key: 'not_started', label: 'Not started' },
  { key: 'completed',   label: 'Completed' },
  // Access ended: the course as it was when it ended (an earlier run, or a current assignment
  // not bought again yet). Can't be opened.
  { key: 'expired',     label: 'Expired' },
];
export const STAGE_LABEL = Object.fromEntries(STAGES.map(st => [st.key, st.label]));
export const STAGE_RANK  = Object.fromEntries(STAGES.map((st, i) => [st.key, i]));

// Cover colours, picked from the title so a course always keeps its colour.
const COVERS = [
  ['#0b7b7b', '#14b8a6'], ['#0f766e', '#2dd4bf'], ['#115e59', '#0d9488'],
  ['#155e75', '#06b6d4'], ['#1e3a8a', '#3b82f6'], ['#3730a3', '#8b5cf6'],
];
export const coverOf = (title = '') => COVERS[[...title].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % COVERS.length];

/**
 * Thumbnail text: the first letter of every word ("My New Course Latest" → "MNCL");
 * a one-word name shows the whole word ("MERN"). Words that don't start with a
 * letter (numbers, dates like 24.09.2026) are left out.
 */
export const initialsOf = (title = '') => {
  const words = title.trim().split(/\s+/).filter(w => /^\p{L}/u.test(w));
  if (words.length === 0) return title.trim().slice(0, 4) || 'C';
  if (words.length === 1) return words[0];
  return words.map(w => [...w][0]).join('').toUpperCase();
};

/** Size class for the thumbnail text, so long names still fit. */
export const initialsSize = (text) => (text.length <= 3 ? 'init_l' : text.length <= 5 ? 'init_m' : text.length <= 8 ? 'init_s' : 'init_xs');

/**
 * A learner's progress on a course (from GET /my-report/progress) → what the card shows.
 * Started = any progress, or any step taken (aptitude test, a lesson, a quiz, homework / Zoom).
 */
export function courseState(mine) {
  const started = Boolean(mine && (mine.progress > 0 || ['in_progress', 'completed'].includes(mine.status)
    || Object.values(mine.phases || {}).some(ph => ph.status === 'done' || ph.status === 'in_progress')));
  return {
    started,
    stage: mine?.status === 'completed' ? 'completed' : started ? 'in_progress' : 'not_started',
    progress: mine ? mine.progress : 0,
    chapters: mine?.chapters ?? null,
    chaptersDone: mine?.chaptersDone ?? null,
    currentChapter: mine?.currentChapter?.title || null,
    certificate: Boolean(mine?.phases?.completion?.certificate),
  };
}

/**
 * A course card for an assignment: its progress (courseState) plus its access. A course whose
 * access ended is in the 'expired' stage — listed as an "Expired Course", not openable.
 * @param {object|undefined} mine  the course's row from GET /my-report/progress
 * @param {any} expiresAt          the assignment's access end (null = never)
 * @param {Date} now               read once when the data loads (not during render)
 */
export function assignedCardState(mine, expiresAt, now) {
  const state = courseState(mine);
  const access = accessStatus(expiresAt, now);
  return { ...state, stage: access.expired ? 'expired' : state.stage, access };
}

/**
 * A card for an earlier run of a course (GET /course-assignment/expired): what the run had
 * achieved when its access ended, shown as an "Expired Course".
 * @param {{ _id: string, expiresAt?: any, endedAt?: any, snapshot?: object, certificateAt?: any }} run
 * @param {Date} now
 */
export function expiredRunCardState(run, now) {
  const state = courseState(run?.snapshot);
  const ended = accessStatus(run?.expiresAt || run?.endedAt, now);
  // A run is only kept once its access ended; a missing end date still shows as ended.
  const access = ended.expired ? ended : { ...accessStatus(run?.endedAt, now), state: 'expired', expired: true };
  return { ...state, stage: 'expired', certificate: Boolean(run?.certificateAt), access, earlierRun: true };
}
