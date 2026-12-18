// Whether search engines may index this site (QA F15). Staging, test and local sites must
// never show up in search results: they get "X-Robots-Tag: noindex, nofollow" on every page
// (proxy.js) and a robots.txt that disallows everything (app/robots.js).
//
// SEARCH_INDEXING=on | off decides it outright. Unset, a host that looks like a staging,
// test or local site (staging1.example.com, dev-…, qa.…, localhost, an IP address) is not
// indexed and any other host is.

const NON_PUBLIC_HOST = /(^|[.-])(staging|stage|dev|test|qa|uat|preview)\d*([.-]|$)/i;
const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|\d+\.\d+\.\d+\.\d+)$/i;

/** The host name without its port, lower-cased. */
function hostName(host) {
  const h = String(host || '').trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  return h.split(':')[0];
}

/**
 * @param {string|null|undefined} host  the request's Host header, e.g. "staging1.sikhoaurbadho.com"
 * @param {string|undefined} [setting]  SEARCH_INDEXING (defaults to the environment's)
 * @returns {boolean} true when search engines may index this host
 */
export function allowsIndexing(host, setting = process.env.SEARCH_INDEXING) {
  const value = String(setting || '').trim().toLowerCase();
  if (['on', 'true', '1', 'yes'].includes(value)) return true;
  if (['off', 'false', '0', 'no'].includes(value)) return false;
  const name = hostName(host);
  if (!name) return false;
  return !(LOCAL_HOST.test(name) || NON_PUBLIC_HOST.test(name));
}

export const NOINDEX_HEADER = 'noindex, nofollow, noarchive';

// The signed-in portals are never useful in search results, even on the live site.
export const PRIVATE_PATHS = ['/superadmin/', '/storeowner/', '/learner/', '/creator/', '/impersonate'];
