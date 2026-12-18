// Chapters on the assignment review screens: the course's own chapters are numbered in order
// (Ch 1, Ch 2, …); the Final Course Assignment is kept apart — it is not a numbered chapter.

/** True for the course's Final Course Assignment chapter. */
export const isFinalChapter = (chapter) => chapter?.isFinalAssignment === true;

/**
 * Numbers the course's own chapters (1, 2, …) and leaves the final assignment unnumbered.
 * @template {{ isFinalAssignment?: boolean }} T
 * @param {T[]} chapters in course order
 * @returns {(T & { n: number })[]}
 */
export function numberChapters(chapters) {
  let n = 0;
  return chapters.map(ch => (isFinalChapter(ch) ? { ...ch, n: 0 } : { ...ch, n: ++n }));
}

/** "Ch 2 – Safety basics", or "Final Course Assignment" for the final one. */
export const chapterLabel = (chapter) => (isFinalChapter(chapter)
  ? (chapter.title || 'Final Course Assignment')
  : `Ch ${chapter.n} – ${chapter.title || `Chapter ${chapter.n}`}`);
