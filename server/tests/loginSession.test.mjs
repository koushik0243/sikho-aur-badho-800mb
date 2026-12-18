import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  durationMs, slotOf, publicSession, sessionEndsAt, newImpersonationSlot, readLogin, heldSlots,
  NO_LOGIN_MESSAGE, SLOT_HEADER,
} from '../_helpers/loginSession.js';
import { signedInBeforePasswordChange, SESSION_ENDED_MESSAGE } from '../_helpers/session.js';

process.env.JWT_SECRET ||= 'test-secret-for-login-session';
const SECRET = () => process.env.JWT_SECRET;

/** A request as Express + cookie-parser give it, for the cookie / header helpers. */
const fakeReq = ({ cookies = {}, headers = {} } = {}) => ({
  cookies,
  headers,
  get: (name) => headers[name.toLowerCase()],
});

const nowSeconds = () => Math.floor(Date.now() / 1000);
const accessToken = (extra = {}) => jwt.sign(
  { _id: 'u1', email: 'a@b.c', user_type: 'employee', sid: 'sid-1', st: nowSeconds(), se: nowSeconds() + 3600, ...extra },
  SECRET(),
  { expiresIn: 60 },
);

test('durations are read with a unit, or as seconds without one', () => {
  assert.equal(durationMs('15m', 1), 15 * 60 * 1000);
  assert.equal(durationMs('10h', 1), 10 * 60 * 60 * 1000);
  assert.equal(durationMs('2d', 1), 2 * 24 * 60 * 60 * 1000);
  assert.equal(durationMs('900', 1), 900 * 1000);
  assert.equal(durationMs('20s', 1), 20 * 1000);
  for (const bad of [undefined, '', 'soon', '0', '-5m', '1.5h']) assert.equal(durationMs(bad, 42), 42, String(bad));
});

test('the slot header picks a "Log in as" sign-in; a malformed one is refused', () => {
  assert.equal(slotOf(fakeReq()), '');
  const slot = newImpersonationSlot();
  assert.match(slot, /^imp-[A-Za-z0-9_-]{16,64}$/);
  assert.equal(slotOf(fakeReq({ headers: { [SLOT_HEADER.toLowerCase()]: slot } })), slot);
  for (const bad of ['imp-short', 'sab_at', 'imp-../../etc/passwd-xxxxxxxx', 'imp-' + 'a'.repeat(80)]) {
    assert.equal(slotOf(fakeReq({ headers: { 'x-auth-slot': bad } })), null, bad);
  }
});

test('the public session info has no secret and keeps the same id for one sign-in', () => {
  const end = new Date(Date.now() + 1000);
  const a = publicSession('sid-1', end);
  const b = publicSession('sid-1', end, 'imp-abcdefghijklmnopqr');
  assert.equal(a.id, b.id);
  assert.match(a.id, /^[0-9a-f]{24}$/);
  assert.notEqual(a.id, publicSession('sid-2', end).id);
  assert.ok(!a.id.includes('sid-1'));
  assert.equal(a.expiresAt, end.getTime());
  assert.equal(a.slot, undefined);
  assert.equal(b.slot, 'imp-abcdefghijklmnopqr');
});

test('the sign-in end comes from the access token, not its short expiry', () => {
  assert.equal(sessionEndsAt({ se: 1000, exp: 10 }), 1000 * 1000);
  assert.equal(sessionEndsAt({ exp: 10 }), null);
});

test('a valid access cookie signs the request in without the database', async () => {
  const req = fakeReq({ cookies: { sab_at: accessToken() } });
  const login = await readLogin(req, {});
  assert.equal(login.claims?._id, 'u1');
  assert.equal(req.authSlot, '');
});

test('a "Log in as" tab uses only its own slot cookie', async () => {
  const slot = newImpersonationSlot();
  const cookies = { sab_at: accessToken({ _id: 'admin' }), [`sab_at_${slot}`]: accessToken({ _id: 'learner', impersonatedBy: 'admin' }) };
  const tab = await readLogin(fakeReq({ cookies, headers: { 'x-auth-slot': slot } }), {});
  assert.equal(tab.claims?._id, 'learner');
  const main = await readLogin(fakeReq({ cookies }), {});
  assert.equal(main.claims?._id, 'admin');
});

test('no cookies means not signed in; other tokens in the cookie are not a sign-in', async () => {
  assert.deepEqual(await readLogin(fakeReq(), {}), { problem: NO_LOGIN_MESSAGE });
  const notLogins = [
    jwt.sign({ _id: 'u1', purpose: 'media' }, SECRET(), { expiresIn: 60 }),
    jwt.sign({ _id: 'u1', purpose: 'login-otp', cid: 'c' }, SECRET(), { expiresIn: 60 }),
    // An older 10-hour login token (no sign-in start / end).
    jwt.sign({ _id: 'u1', email: 'a@b.c', user_type: 'employee', sid: 'old' }, SECRET(), { expiresIn: '10h' }),
    // An access token that has run out (and no refresh cookie to renew it).
    jwt.sign({ _id: 'u1', sid: 's', st: nowSeconds() - 120, se: nowSeconds() + 3600, exp: nowSeconds() - 5 }, SECRET()),
    jwt.sign({ _id: 'u1', sid: 's', st: 1, se: 2 }, 'another-secret'),
  ];
  for (const token of notLogins) {
    const login = await readLogin(fakeReq({ cookies: { sab_at: token } }), {});
    assert.deepEqual(login, { problem: SESSION_ENDED_MESSAGE, clear: true });
  }
});

test('heldSlots lists only well-formed "Log in as" refresh cookies', () => {
  const slot = newImpersonationSlot();
  const req = fakeReq({ cookies: { sab_rt: 'main.x', [`sab_rt_${slot}`]: 'sid9.secret', 'sab_rt_imp-bad': 'a.b', other: 'z' } });
  assert.deepEqual(heldSlots(req), [{ slot, sid: 'sid9', raw: 'sid9.secret' }]);
});

test('on https the cookies carry the __Host- prefix (and only those are read)', async () => {
  const before = process.env.AUTH_COOKIE_SECURE;
  process.env.AUTH_COOKIE_SECURE = 'true';
  try {
    const plain = await readLogin(fakeReq({ cookies: { sab_at: accessToken() } }), {});
    assert.deepEqual(plain, { problem: NO_LOGIN_MESSAGE });
    const prefixed = await readLogin(fakeReq({ cookies: { '__Host-sab_at': accessToken() } }), {});
    assert.equal(prefixed.claims?._id, 'u1');
    const slot = newImpersonationSlot();
    assert.deepEqual(heldSlots(fakeReq({ cookies: { [`__Host-sab_rt_${slot}`]: 's1.x', [`sab_rt_${slot}`]: 's2.y' } })), [{ slot, sid: 's1', raw: 's1.x' }]);
  } finally {
    if (before === undefined) delete process.env.AUTH_COOKIE_SECURE; else process.env.AUTH_COOKIE_SECURE = before;
  }
});

test('a password change ends sign-ins started before it, even after their access token was renewed', () => {
  const changedAt = new Date('2026-06-01T10:00:00Z');
  const account = { passwordChangedAt: changedAt, passwordChangeSid: 'kept' };
  const startedBefore = Math.floor(changedAt.getTime() / 1000) - 600;
  // Renewed after the change (iat later), but the sign-in itself (st) started before it.
  assert.equal(signedInBeforePasswordChange(account, { sid: 'other', st: startedBefore, iat: startedBefore + 1200 }), true);
  assert.equal(signedInBeforePasswordChange(account, { sid: 'kept', st: startedBefore }), false);
  assert.equal(signedInBeforePasswordChange(account, { sid: 'new', st: startedBefore + 1200 }), false);
});
