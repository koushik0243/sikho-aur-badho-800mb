import test from 'node:test';
import assert from 'node:assert/strict';
import { CERTIFICATE_NO_RE, newCertificateNo } from '../course_completions/certificate_number.js';

// QA D4: every certificate gets its own number (before, every learner on a template got the same one).

test('a certificate number is CERT-XXXX-XXXX in upper-case hex', () => {
  for (let i = 0; i < 50; i += 1) assert.match(newCertificateNo(), CERTIFICATE_NO_RE);
});

test('certificate numbers differ from one certificate to the next', () => {
  const seen = new Set(Array.from({ length: 500 }, () => newCertificateNo()));
  assert.ok(seen.size >= 499, `only ${seen.size} different numbers in 500`);
});

test('only the exact format is accepted for a public check', () => {
  assert.ok(CERTIFICATE_NO_RE.test('CERT-6A3B-BD96'));
  for (const bad of ['CERT-6A3B-BD9', 'cert-6a3b-bd96', 'CERT-6A3B-BD96 ', 'CERT-XXXX-YYYY', '{"$ne":1}']) {
    assert.ok(!CERTIFICATE_NO_RE.test(bad), bad);
  }
});
