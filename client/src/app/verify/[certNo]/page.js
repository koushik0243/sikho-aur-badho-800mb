import VerifyCertificate from './VerifyCertificate';

export const metadata = {
  title: 'Verify a certificate',
  description: 'Check that a SikhoAurBadho course certificate is genuine.',
  robots: { index: false, follow: false },
};

// Public page (no sign-in): anyone can check the certificate number printed on a certificate (QA D4).
export default async function VerifyCertificatePage({ params }) {
  const { certNo } = await params;
  return <VerifyCertificate certNo={decodeURIComponent(certNo || '')} />;
}
