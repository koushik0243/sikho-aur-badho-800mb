// Is a quote the AI gives really in the lesson? Made-up quotes share about half their words with
// it, real ones nearly all: a few may differ, because the model tidies a misheard word as it copies.
const MIN_SHARE = 0.75;

/** The words of a text as they are compared: no punctuation, and ज़ the same as ज. */
export const wordsOf = text => String(text ?? '')
  .normalize('NFD').replace(/\u093c/g, '').normalize('NFC').toLowerCase()
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

/** The largest share of the quote's words found together in one place of the lesson, 0 to 1. */
export function quoteShare(quote, lessonWords) {
  const words = wordsOf(quote);
  if (!words.length || words.length > lessonWords.length) return 0;
  const needed = new Map();
  for (const w of words) needed.set(w, (needed.get(w) || 0) + 1);
  // A window as long as the quote slides over the lesson; `found` counts the quote's words in it.
  const inWindow = new Map();
  let found = 0;
  let best = 0;
  lessonWords.forEach((word, i) => {
    if (needed.has(word)) {
      const count = (inWindow.get(word) || 0) + 1;
      inWindow.set(word, count);
      if (count <= needed.get(word)) found += 1;
    }
    const left = lessonWords[i - words.length];
    if (left !== undefined && needed.has(left)) {
      const count = inWindow.get(left);
      inWindow.set(left, count - 1);
      if (count <= needed.get(left)) found -= 1;
    }
    best = Math.max(best, found);
  });
  return best / words.length;
}

export const isInLesson = (quote, lessonWords) => quoteShare(quote, lessonWords) >= MIN_SHARE;
