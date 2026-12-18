import { headers } from 'next/headers';
import { allowsIndexing, PRIVATE_PATHS } from '../lib/searchIndexing';

// /robots.txt (QA F15). Reading the request's host makes this run per request, so one build
// answers "Disallow: /" on staging and the normal rules on the live site.
export default async function robots() {
  const host = (await headers()).get('host');
  if (!allowsIndexing(host)) {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return { rules: { userAgent: '*', allow: '/', disallow: PRIVATE_PATHS } };
}
