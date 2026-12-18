// Security headers for every page (QA F14): no MIME sniffing, no framing by other sites
// (clickjacking), a limited referrer, only the browser features the app uses, and HTTPS
// only once served over HTTPS. The Content-Security-Policy is set per request with a nonce
// in src/proxy.js (QA S3).

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
const httpsOnly = API_URL.startsWith('https://');

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // The microphone is used for spoken quiz answers; payments open Razorpay's window.
  { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")' },
  ...(httpsOnly ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  /* config options here */
  reactCompiler: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
