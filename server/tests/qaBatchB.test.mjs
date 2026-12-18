import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, nameProblem, sameNamePattern } from '../_helpers/uniqueName.js';
import { normalizeEmail } from '../users/identity_uniqueness.js';

test('cleanName trims and collapses spaces', () => {
  assert.equal(cleanName('  Cotton   Industry '), 'Cotton Industry');
});

test('sameNamePattern ignores case and spacing but takes the name literally', () => {
  assert.ok(sameNamePattern('Cotton Industry').test('  cotton   INDUSTRY '));
  assert.ok(!sameNamePattern('Cotton Industry').test('Cotton Industry 2'));
  assert.ok(sameNamePattern('C++ (Basics)').test('c++ (basics)'));
  assert.ok(!sameNamePattern('a.c').test('abc'));
});

test('nameProblem rejects blank, symbol-only and too long names', () => {
  assert.match(nameProblem('   '), /required/);
  assert.match(nameProblem('---'), /letter or a number/);
  assert.match(nameProblem('x'.repeat(101)), /at most/);
  assert.equal(nameProblem('Basics'), '');
});

test('normalizeEmail lowercases and trims', () => {
  assert.equal(normalizeEmail('  QA-Org@Example.COM '), 'qa-org@example.com');
  assert.equal(normalizeEmail(null), '');
});
