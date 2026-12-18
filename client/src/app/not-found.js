import Link from 'next/link';

export const metadata = { title: 'Page not found' };

// Shown for any address that doesn't exist (QA F12).
export default function NotFound() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f4f9f9', color: '#243535', textAlign: 'center' }}>
      <div style={{ maxWidth: 440 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="SikhoAurBadho" style={{ height: 56, width: 'auto', marginBottom: 24 }} />
        <p style={{ fontSize: 14, fontWeight: 700, letterSpacing: '0.08em', color: '#0f6b68', margin: 0 }}>ERROR 404</p>
        <h1 style={{ fontSize: 28, margin: '8px 0 12px' }}>This page doesn&apos;t exist</h1>
        <p style={{ fontSize: 15, lineHeight: 1.6, margin: '0 0 24px' }}>
          The address may be mistyped, or the page may have moved. Go back to sign in, or open the
          page you were looking for from the menu.
        </p>
        <Link href="/login" style={{ display: 'inline-block', padding: '10px 22px', borderRadius: 10, background: '#0b7b7b', color: '#fff', fontWeight: 600, textDecoration: 'none' }}>
          Back to sign in
        </Link>
      </div>
    </main>
  );
}
