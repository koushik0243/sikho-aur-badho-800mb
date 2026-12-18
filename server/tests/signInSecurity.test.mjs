import test from 'node:test';
import assert from 'node:assert/strict';
import { superAdminPasswordProblem, passwordProblemFor, SUPERADMIN_PASSWORD_RULE } from '../_helpers/passwordPolicy.js';
import { sessionKey, accountProblem, requestAccount, signedInBeforePasswordChange } from '../_helpers/session.js';
import { maskEmail } from '../users/login_otp.js';

test('a super admin password needs 12+ characters with upper, lower, number and symbol', () => {
  for (const weak of ['Short1!', 'alllowercase123!', 'ALLUPPERCASE123!', 'NoNumbersHere!!', 'NoSymbols12345A', '']) {
    assert.equal(superAdminPasswordProblem(weak, 'boss@example.com'), SUPERADMIN_PASSWORD_RULE, weak);
  }
  assert.equal(superAdminPasswordProblem('Tr4vel-Mango-Sky', 'boss@example.com'), null);
});

test('common starts and the email name are refused even when the rules are met', () => {
  assert.match(superAdminPasswordProblem('Password123!xyz', 'boss@example.com'), /too easy/);
  assert.match(superAdminPasswordProblem('Admin@2026Secure', 'boss@example.com'), /too easy/);
  assert.match(superAdminPasswordProblem('Xy9!rajeshkumarQ', 'rajeshkumar@example.com'), /email/);
});

test('only super admin passwords get the extra rules', () => {
  assert.equal(passwordProblemFor('employee', 'abc12345'), null);
  assert.equal(passwordProblemFor('organization', 'abc12345'), null);
  assert.equal(passwordProblemFor('superadmin', 'abc12345'), SUPERADMIN_PASSWORD_RULE);
});

test('a token is revoked by its session id, or by its own hash when it has none', () => {
  assert.equal(sessionKey('any.token', { sid: 'abc' }), 's:abc');
  const a = sessionKey('token-one', {});
  const b = sessionKey('token-two', {});
  assert.match(a, /^t:[0-9a-f]{64}$/);
  assert.notEqual(a, b);
  assert.equal(a, sessionKey('token-one', null)); // same token, same key
});

test('only an account whose status is exactly active may use the app', () => {
  assert.equal(accountProblem({ status: 'active', deletedAt: null }), null);
  assert.equal(accountProblem({ status: 'suspended' }), 'suspended');
  assert.equal(accountProblem({ status: 'inactive' }), 'inactive');
  assert.equal(accountProblem({ status: undefined }), 'inactive');
  assert.equal(accountProblem({ status: 'active', deletedAt: new Date() }), 'deleted');
  assert.equal(accountProblem(null), 'deleted');
});

test('the request account has the shape accountAccess.requester() returns', () => {
  const doc = { _id: { toString: () => 'u1' }, user_type: 'organization', orgId: { toString: () => 'o1' }, orgRole: 'owner', status: 'active' };
  assert.deepEqual(requestAccount(doc), { _id: 'u1', user_type: 'organization', orgId: 'o1', orgRole: 'owner' });
  assert.deepEqual(requestAccount({ _id: 'u2' }), { _id: 'u2', user_type: null, orgId: null, orgRole: null });
});

test('the sign-in code email is shown masked', () => {
  assert.equal(maskEmail('koushik@example.com'), 'ko*****@example.com');
  assert.equal(maskEmail('ab@x.io'), 'ab***@x.io');
  assert.equal(maskEmail('not-an-email'), '');
});

test('a password change ends sign-ins from before it, except the session it was made from', () => {
  const changedAt = new Date('2026-12-16T12:00:00.000Z');
  const sec = (iso) => Math.floor(new Date(iso).getTime() / 1000);
  const account = { passwordChangedAt: changedAt, passwordChangeSid: 'mine' };
  assert.equal(signedInBeforePasswordChange(account, { iat: sec('2026-12-16T11:00:00Z'), sid: 'stolen' }), true);
  assert.equal(signedInBeforePasswordChange(account, { iat: sec('2026-12-16T11:00:00Z'), sid: 'mine' }), false);
  assert.equal(signedInBeforePasswordChange(account, { iat: sec('2026-12-16T12:00:05Z'), sid: 'new' }), false);
  // same second as the change: allowed (iat has whole seconds only)
  assert.equal(signedInBeforePasswordChange(account, { iat: sec('2026-12-16T12:00:00Z'), sid: 'x' }), false);
  // after a reset nobody keeps a session
  assert.equal(signedInBeforePasswordChange({ passwordChangedAt: changedAt, passwordChangeSid: null }, { iat: sec('2026-12-16T11:59:00Z') }), true);
  assert.equal(signedInBeforePasswordChange({ passwordChangedAt: null }, { iat: 1 }), false);
});
