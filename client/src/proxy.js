import { NextResponse } from 'next/server';
import { allowsIndexing, NOINDEX_HEADER } from './lib/searchIndexing';

// Strict Content-Security-Policy for every page (QA S3 / F14), with a fresh nonce per request
// (Next.js 16 docs: 01-app/02-guides/content-security-policy.md). Only scripts carrying the
// nonce run — Next.js adds it to its own scripts (it reads it from this header) — and the
// scripts they add (e.g. Razorpay Checkout, lib/razorpayCheckout.js) through 'strict-dynamic'.
// A script injected into a page by a cross-site scripting bug has no nonce, so it is blocked;
// it also couldn't read the login, which is in httpOnly cookies (utils/authSession.js).
//
// The other places a page may load from: the API server (NEXT_PUBLIC_API_URL — data, lesson
// videos and images), Razorpay (store owner payments) and Google Fonts (certificate
// templates, which render in srcdoc iframes that follow this policy too).
// Styles keep 'unsafe-inline' (React style attributes, certificate templates); a nonce in
// style-src would switch that off, so styles get none.
// Pages must be rendered per request for the nonce: see app/layout.js (connection()).

const isDev = process.env.NODE_ENV === 'development';
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api1.sikhoaurbadho.com/';

function originOf(url) {
  try { return new URL(url).origin; } catch { return ''; }
}
const API_ORIGIN = originOf(API_URL);
const RAZORPAY = 'https://*.razorpay.com';
const httpsOnly = API_ORIGIN.startsWith('https://');

/** The policy for one response. */
export function contentSecurityPolicy(nonce) {
  return [
    "default-src 'self'",
    // 'self' and the Razorpay host only matter to old browsers without 'strict-dynamic'.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''} https://checkout.razorpay.com`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    // Certificate templates may show a logo or signature image from any https address.
    `img-src 'self' data: blob: https: ${API_ORIGIN}`,
    `media-src 'self' blob: ${API_ORIGIN}`,
    `connect-src 'self' ${API_ORIGIN} ${RAZORPAY}${isDev ? ' ws: wss:' : ''}`,
    // blob: the report PDF preview (Reports/ReportPdf.js); the API: PDFs from /uploads.
    `frame-src 'self' blob: ${API_ORIGIN} ${RAZORPAY}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${RAZORPAY}`,
    "frame-ancestors 'none'",
    ...(httpsOnly ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export function proxy(request) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = contentSecurityPolicy(nonce);

  // Next.js finds the nonce in the request's CSP header while rendering.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  // Staging, test and local sites are never indexed (QA F15, lib/searchIndexing.js).
  if (!allowsIndexing(request.headers.get('host'))) response.headers.set('X-Robots-Tag', NOINDEX_HEADER);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: not the build's static files, image optimisation, or files in public/.
      source: '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|mp4|webm|pdf|woff2?)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
