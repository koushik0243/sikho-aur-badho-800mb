import test from 'node:test';
import assert from 'node:assert/strict';
import { samePhonePattern, isSamePhone } from '../_helpers/phoneMatch.js';

test('an Indian number matches with or without +91 and spacing', () => {
  for (const stored of ['+91 9876543210', '9876543210', '98765 43210', '+919876543210', '91-98765-43210', ' 9876543210 ']) {
    assert.equal(isSamePhone('9876543210', stored), true, stored);
    assert.equal(isSamePhone('+91 9876543210', stored), true, stored);
  }
});

test('different numbers do not match', () => {
  assert.equal(isSamePhone('9876543210', '+91 9876543211'), false);
  assert.equal(isSamePhone('9876543210', '19876543210'), false);
  assert.equal(isSamePhone('+91 9876543210', '+44 9876543210'), false);
  assert.equal(isSamePhone('9876543210', ''), false);
  assert.equal(isSamePhone('9876543210', null), false);
});

test('other countries match on the same digits only', () => {
  assert.equal(isSamePhone('+44 7911123456', '+447911123456'), true);
  assert.equal(isSamePhone('+44 7911123456', '+44 7911 123 456'), true);
  assert.equal(isSamePhone('+44 7911123456', '7911123456'), false);
});

test('too short to compare: no pattern; exact text still matches', () => {
  assert.equal(samePhonePattern('12345'), null);
  assert.equal(samePhonePattern(''), null);
  assert.equal(isSamePhone('12345', '12345'), true);
  assert.equal(isSamePhone('', ''), false);
});

test('the pattern is anchored and safe for a Mongo $regex', () => {
  const re = samePhonePattern('9876543210');
  assert.equal(re.test('x9876543210'), false);
  assert.equal(re.test('98765432100'), false);
  assert.equal(samePhonePattern('.*9876543210').test('9876543210'), true); // only digits are used
});
