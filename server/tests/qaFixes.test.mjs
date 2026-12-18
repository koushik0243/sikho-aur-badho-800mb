import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { creditedWatchSeconds, completionThreshold, MAX_PLAYBACK_RATE, GRACE_SECS, MAX_GAP_SECS } from '../progress/watch_credit.js';
import { passwordProblemFor, PASSWORD_MIN, PASSWORD_RULE } from '../_helpers/passwordPolicy.js';
import { trustProxySetting, clientIp } from '../_helpers/clientIp.js';
import { browserHoldsSession, newImpersonationSlot } from '../_helpers/loginSession.js';
import { plannedChanges, fieldChanges, displayValue, nameOf } from '../audit_log/audit_changes.js';
import { newAuditContext, runWithAudit, currentAudit, setAuditTarget } from '../audit_log/audit_context.js';

process.env.JWT_SECRET ||= 'test-secret-for-qa-fixes';

// ── C5: watched time can't grow faster than the player's fastest speed ─────────────────────
test('a first report counts only a few seconds, whatever it claims', () => {
  const got = creditedWatchSeconds({ reportedSeconds: 600, durationSeconds: 600, prevWatched: 0, sinceMs: null, nowMs: 0 });
  assert.equal(got, GRACE_SECS);
});

test('reports every 10 s at 2x speed are counted in full', () => {
  let watched = 0;
  let at = 0;
  for (let i = 0; i < 30; i += 1) {
    const now = at + 10_000;
    watched = creditedWatchSeconds({ reportedSeconds: watched + 20, durationSeconds: 3600, prevWatched: watched, sinceMs: at, nowMs: now });
    at = now;
  }
  assert.equal(watched, 600);
});

test('16x playback is counted at no more than the maximum player speed', () => {
  const got = creditedWatchSeconds({ reportedSeconds: 260, durationSeconds: 3600, prevWatched: 100, sinceMs: 0, nowMs: 10_000 });
  assert.equal(got, 100 + 10 * MAX_PLAYBACK_RATE + GRACE_SECS);
});

test('a long pause banks at most MAX_GAP_SECS of watching', () => {
  const day = 24 * 60 * 60 * 1000;
  const got = creditedWatchSeconds({ reportedSeconds: 3600, durationSeconds: 3600, prevWatched: 0, sinceMs: 0, nowMs: day });
  assert.equal(got, MAX_GAP_SECS * MAX_PLAYBACK_RATE + GRACE_SECS);
});

test('watched time never goes down and never passes the real length', () => {
  assert.equal(creditedWatchSeconds({ reportedSeconds: 5, durationSeconds: 100, prevWatched: 80, sinceMs: 0, nowMs: 10_000 }), 80);
  assert.equal(creditedWatchSeconds({ reportedSeconds: 500, durationSeconds: 100, prevWatched: 95, sinceMs: 0, nowMs: 60_000 }), 100);
  assert.equal(creditedWatchSeconds({ reportedSeconds: 'junk', durationSeconds: 100, prevWatched: 0, sinceMs: null, nowMs: 0 }), 0);
});

test('a video is complete within END_TOLERANCE of its end', () => {
  assert.equal(completionThreshold(120.4), 118.4);
  assert.equal(completionThreshold(1), 0);
});

// ── B16: 8-character minimum; super admins keep their own rules ────────────────────────────
test('every account but a super admin needs 8 characters', () => {
  assert.equal(PASSWORD_MIN, 8);
  for (const type of ['organization', 'employee', 'creator', undefined]) {
    assert.equal(passwordProblemFor(type, '1234567'), PASSWORD_RULE, String(type));
    assert.equal(passwordProblemFor(type, '12345678'), null, String(type));
  }
  assert.equal(passwordProblemFor('employee', undefined), PASSWORD_RULE);
  assert.notEqual(passwordProblemFor('superadmin', '12345678'), null);
});

// ── S5 / A21: real client IP ───────────────────────────────────────────────────────────────
test('trust proxy believes only a local proxy unless TRUST_PROXY says otherwise', () => {
  assert.equal(trustProxySetting(undefined), 'loopback');
  assert.equal(trustProxySetting(''), 'loopback');
  assert.equal(trustProxySetting('1'), 1);
  assert.equal(trustProxySetting('0'), false);
  assert.equal(trustProxySetting('off'), false);
  assert.equal(trustProxySetting('10.0.0.0/8'), '10.0.0.0/8');
});

test('an IPv4 address seen over IPv6 is shown as plain IPv4', () => {
  assert.equal(clientIp({ ip: '::ffff:203.0.113.7' }), '203.0.113.7');
  assert.equal(clientIp({ ip: '2001:db8::1' }), '2001:db8::1');
  assert.equal(clientIp({ ip: '' }), null);
});

// ── S4: a file link works only in the browser holding its sign-in ──────────────────────────
const access = (sid, extra = {}) => jwt.sign(
  { _id: 'u1', sid, st: 1, se: Math.floor(Date.now() / 1000) + 3600, ...extra },
  process.env.JWT_SECRET, { expiresIn: 60 },
);

test('the sign-in named by a media token must be in this browser\'s cookies', async () => {
  const slot = newImpersonationSlot();
  const withCookies = (cookies) => ({ cookies, headers: {}, get: () => undefined });
  assert.equal(await browserHoldsSession(withCookies({ sab_at: access('sid-a') }), 'sid-a'), true);
  // A "Log in as" tab's own cookies count too.
  assert.equal(await browserHoldsSession(withCookies({ sab_at: access('sid-a'), [`sab_at_${slot}`]: access('sid-b'), [`sab_rt_${slot}`]: 'sid-b.x' }), 'sid-b'), true);
  // Another sign-in, no cookies, or a non-login token: no.
  assert.equal(await browserHoldsSession(withCookies({ sab_at: access('sid-a') }), 'sid-z'), false);
  assert.equal(await browserHoldsSession(withCookies({}), 'sid-a'), false);
  assert.equal(await browserHoldsSession(withCookies({ sab_at: access('sid-a', { purpose: 'media' }) }), 'sid-a'), false);
  assert.equal(await browserHoldsSession(withCookies({ sab_at: access('sid-a') }), ''), false);
});

// ── S5: what changed, by name, old → new ───────────────────────────────────────────────────
test('the fields an update sets are read from any update shape', () => {
  const planned = plannedChanges({ $set: { status: 'suspended', updatedAt: new Date() }, name: 'Asha', $unset: { bio: 1 }, $inc: { seats: 2 }, $push: { tags: 'x' } });
  assert.deepEqual([...planned.keys()].sort(), ['bio', 'name', 'seats', 'status', 'tags']);
  assert.deepEqual(planned.get('tags'), { list: true });
});

test('old → new values: unchanged fields skipped, secrets hidden', () => {
  const before = { status: 'active', name: 'Asha', password: 'hash', seats: 3, bio: null };
  const planned = plannedChanges({ $set: { status: 'suspended', name: 'Asha', password: 'new' }, $inc: { seats: 2 } });
  const changes = fieldChanges(before, planned, null);
  assert.deepEqual(changes, [
    { field: 'status', from: 'active', to: 'suspended' },
    { field: 'password', from: '(hidden)', to: '(changed)' },
    { field: 'seats', from: '3', to: '5' },
  ]);
});

test('values are shown short and plain', () => {
  const id = new mongoose.Types.ObjectId();
  assert.equal(displayValue(id), String(id));
  assert.equal(displayValue(new Date('2026-01-02T03:04:05Z')), '2026-01-02T03:04:05.000Z');
  assert.equal(displayValue([1, 2]), '2 items');
  assert.equal(displayValue(''), null);
  assert.equal(displayValue('x'.repeat(200)).length, 80);
});

test('a record is named by its name, title or organization name', () => {
  assert.equal(nameOf({ org_name: 'Acme', email: 'a@b.c' }), 'Acme');
  assert.equal(nameOf({ title: 'Lesson 1' }), 'Lesson 1');
  assert.equal(nameOf({ email: 'a@b.c' }), 'a@b.c');
  assert.equal(nameOf({}), null);
});

test('a controller can name the target, only inside its own request', async () => {
  const ctx = newAuditContext();
  await runWithAudit(ctx, async () => {
    await Promise.resolve();
    setAuditTarget({ model: 'User', id: 'u1', name: 'Asha (learner, Acme)' });
    assert.equal(currentAudit(), ctx);
  });
  assert.deepEqual(ctx.target, { model: 'User', id: 'u1', name: 'Asha (learner, Acme)' });
  assert.equal(currentAudit(), null);
  ctx.closed = true;
  await runWithAudit(ctx, async () => assert.equal(currentAudit(), null));
});
