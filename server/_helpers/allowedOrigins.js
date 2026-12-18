// The web addresses allowed to call this API from a browser (CORS, app.js). Sign-in cookies
// are sent with these calls (credentials), so this list is also what stops another site
// from using a signed-in visitor's login.

const BUILT_IN = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
  'https://staging1.sikhoaurbadho.com',
  'https://api1.sikhoaurbadho.com',
];

/** The allowed origins, plus any from EXTRA_CORS_ORIGINS (comma-separated, e.g. a test copy of the client). */
export function allowedOrigins() {
  const extra = String(process.env.EXTRA_CORS_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean);
  return [...BUILT_IN, ...extra];
}

/** True for a request without an Origin (same-origin or not a browser) or from an allowed origin. */
export function isAllowedOrigin(origin) {
  return !origin || allowedOrigins().includes(origin);
}
