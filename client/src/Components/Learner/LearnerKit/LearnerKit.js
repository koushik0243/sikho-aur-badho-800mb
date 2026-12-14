import lk from './LearnerKit.module.css';

/** Joins CSS modules: a class named in several of them gets every module's rules. */
function joinStyles(modules) {
  const merged = {};
  for (const mod of modules) {
    for (const [key, cls] of Object.entries(mod)) merged[key] = merged[key] ? `${merged[key]} ${cls}` : cls;
  }
  return merged;
}

/**
 * A learner page's own CSS module(s) with the shared learner look layered on top
 * (back link, header card, selects, cards). Kit classes sit next to the page's
 * class of the same name and win through doubled selectors.
 * Usage: `const s = withLearnerKit(pageStyles)`, or `withLearnerKit(baseStyles, extraStyles)`
 * for a page that builds on another page's styles.
 */
export function withLearnerKit(...styles) {
  return joinStyles([...styles, lk]);
}
