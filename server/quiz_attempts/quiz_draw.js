// Which of a quiz's selected questions one attempt asks. The quiz's "Number of Questions to
// Answer" is how many; the learner's aptitude level decides the mix of difficulties.

// Percent of the questions per difficulty, for each aptitude level.
const LEVEL_SPLIT = {
  beginner:     { beginner: 80, intermediate: 10, advanced: 10 },
  intermediate: { beginner: 10, intermediate: 80, advanced: 10 },
  expert:       { beginner: 10, intermediate: 10, advanced: 80 },
};
// Each level's own difficulty first, then the order a shortfall is made up from.
const FILL_ORDER = {
  beginner:     ['beginner', 'intermediate', 'advanced'],
  intermediate: ['intermediate', 'beginner', 'advanced'],
  expert:       ['advanced', 'intermediate', 'beginner'],
};

export const isAptitudeLevel = level => Object.hasOwn(LEVEL_SPLIT, level);

/**
 * How many questions of each difficulty a level gets out of `count`. The parts always add up to
 * `count`: what rounding leaves over goes to the largest fractions, the level's own first.
 */
export function levelCounts(level, count) {
  const parts = FILL_ORDER[level].map((difficulty, order) => {
    const hundredths = count * LEVEL_SPLIT[level][difficulty];
    return { difficulty, order, n: Math.floor(hundredths / 100), rest: hundredths % 100 };
  });
  const left = count - parts.reduce((sum, p) => sum + p.n, 0);
  const extra = new Set([...parts].sort((a, b) => b.rest - a.rest || a.order - b.order).slice(0, left).map(p => p.difficulty));
  return Object.fromEntries(parts.map(p => [p.difficulty, p.n + (extra.has(p.difficulty) ? 1 : 0)]));
}

/** A shuffled copy (Fisher–Yates); the input is left as it is. */
export function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const tierOf = q => String(q.difficulty || '').toLowerCase();

/**
 * `count` questions of the pool, in random order. With an aptitude level they follow its mix; a
 * difficulty with too few questions is made up from the others, so the total stays `count`.
 * Without a level (the course has no aptitude test) it is a random pick from the whole pool.
 */
export function drawQuestions(pool, count, level) {
  const mixed = shuffled(pool);
  if (!isAptitudeLevel(level)) return mixed.slice(0, count);

  const wanted = levelCounts(level, Math.min(count, mixed.length));
  const picked = new Set(FILL_ORDER[level].flatMap(d => mixed.filter(q => tierOf(q) === d).slice(0, wanted[d])));
  const spare = FILL_ORDER[level].flatMap(d => mixed.filter(q => tierOf(q) === d && !picked.has(q)));
  const known = new Set(spare);
  const unrated = mixed.filter(q => !picked.has(q) && !known.has(q));
  const fill = [...spare, ...unrated].slice(0, Math.max(0, count - picked.size));
  return shuffled([...picked, ...fill]);
}
