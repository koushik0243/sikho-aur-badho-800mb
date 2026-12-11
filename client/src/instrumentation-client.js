// Runs in the browser before the app loads and hydrates.
// 1) Per-tab store owner login (lib/tabSession.js) — must be in place before any app code
//    reads the login, so it runs first.
// 2) Drives the full-page loading overlay (lib/pageLoader.js).
import { installTabSession } from './lib/tabSession';
import { startPageLoad } from './lib/pageLoader';

installTabSession();

try {
  startPageLoad(); // the app's first page
} catch { /* the overlay is cosmetic — never block the app */ }

export function onRouterTransitionStart(url) {
  try {
    startPageLoad(url);
  } catch { /* cosmetic */ }
}
