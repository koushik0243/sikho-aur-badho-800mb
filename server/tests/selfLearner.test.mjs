import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selfEmailFor, retiredSelfEmailFor, ownerIdFromSelfEmail, isSelfEmail,
  resolveRecipients, ownerIdsInRecipients, switchProblem, switchedClaims,
  sharedNumberExclusions, cleanLearnerName,
} from '../_helpers/selfLearner.js';

const OWNER = '6a2a77c35a1c02a618ff8ad3';
const OTHER = '6a2a77c35a1c02a618ff8ad4';
const LEARNER = '6a3e8ebf414e02c2dcfbb9f1';
const owner = { _id: OWNER, user_type: 'organization', status: 'active', email: 'owner@shop.in', name: 'Owner' };
const learner = { _id: LEARNER, user_type: 'employee', status: 'active', selfOf: OWNER, email: selfEmailFor(OWNER), name: 'Asha Rao' };

test('internal email: built from the owner id and read back', () => {
  assert.equal(selfEmailFor(OWNER), `self-${OWNER}@self-learner.invalid`);
  assert.equal(ownerIdFromSelfEmail(selfEmailFor(OWNER)), OWNER);
  assert.equal(ownerIdFromSelfEmail(retiredSelfEmailFor(OWNER, new Date('2026-01-01'))), OWNER);
  assert.notEqual(retiredSelfEmailFor(OWNER), selfEmailFor(OWNER));
});

test('internal email: real addresses are not mistaken for it', () => {
  for (const a of ['owner@shop.in', `self-${OWNER}@example.com`, `self-${OWNER}@self-learner.invalid.com`, 'self-xyz@self-learner.invalid', '', null]) {
    assert.equal(isSelfEmail(a), false, String(a));
  }
});

test('recipients: an internal address becomes the owner email, repeats dropped', () => {
  const emails = new Map([[OWNER, 'owner@shop.in']]);
  assert.deepEqual(resolveRecipients(selfEmailFor(OWNER), emails), ['owner@shop.in']);
  assert.deepEqual(resolveRecipients(`a@x.in, ${selfEmailFor(OWNER)}, Owner@Shop.in`, emails), ['a@x.in', 'owner@shop.in']);
  assert.deepEqual(resolveRecipients([selfEmailFor(OWNER), 'b@x.in'], emails), ['owner@shop.in', 'b@x.in']);
  assert.deepEqual(ownerIdsInRecipients(`a@x.in,${selfEmailFor(OWNER)}`), [OWNER]);
});

test('recipients: an owner that is gone means no one to send to', () => {
  assert.deepEqual(resolveRecipients(selfEmailFor(OTHER), new Map()), []);
  assert.deepEqual(resolveRecipients('a@x.in', new Map()), ['a@x.in']);
});

test('switch to learner: only the owner, into their own active profile', () => {
  assert.equal(switchProblem('toLearner', { claims: { _id: OWNER }, owner, learner }), null);
  assert.equal(switchProblem('toLearner', { claims: {}, owner, learner: null })[0], 404);
  assert.equal(switchProblem('toLearner', { claims: {}, owner: { ...owner, user_type: 'employee' }, learner })[0], 403);
  assert.equal(switchProblem('toLearner', { claims: {}, owner, learner: { ...learner, selfOf: OTHER } })[0], 403);
  assert.equal(switchProblem('toLearner', { claims: {}, owner, learner: { ...learner, status: 'inactive' } })[0], 400);
  assert.equal(switchProblem('toLearner', { claims: {}, owner: { ...owner, status: 'inactive' }, learner })[0], 403);
  assert.equal(switchProblem('toLearner', { claims: { viewAsOwner: OWNER }, owner, learner })[0], 400);
});

test('switch back: only a session its owner opened, while the owner is active', () => {
  const claims = { _id: LEARNER, viewAsOwner: OWNER };
  assert.equal(switchProblem('toOwner', { claims, owner, learner }), null);
  assert.equal(switchProblem('toOwner', { claims: { _id: LEARNER }, owner, learner })[0], 400);
  assert.equal(switchProblem('toOwner', { claims: { ...claims, viewAsOwner: OTHER }, owner, learner })[0], 403);
  assert.equal(switchProblem('toOwner', { claims, owner: { ...owner, status: 'inactive' }, learner })[0], 401);
  assert.equal(switchProblem('toOwner', { claims, owner: { ...owner, deletedAt: new Date() }, learner })[0], 401);
  assert.equal(switchProblem('toOwner', { claims, owner, learner: { ...learner, selfOf: null } })[0], 403);
});

test('switched token: same end time, marks the learner view, keeps a super admin log-in', () => {
  const claims = { _id: OWNER, exp: 1900000000, impersonatedBy: 'sa1' };
  const toLearner = switchedClaims('toLearner', { claims, owner, learner });
  assert.deepEqual(toLearner, { _id: LEARNER, email: learner.email, name: 'Asha Rao', user_type: 'employee', viewAsOwner: OWNER, impersonatedBy: 'sa1', exp: 1900000000 });
  const back = switchedClaims('toOwner', { claims: toLearner, owner, learner });
  assert.deepEqual(back, { _id: OWNER, email: 'owner@shop.in', name: 'Owner', user_type: 'organization', impersonatedBy: 'sa1', exp: 1900000000 });
  assert.equal('exp' in switchedClaims('toOwner', { claims: { viewAsOwner: OWNER }, owner, learner }), false);
});

test('shared number: editing the linked learner ignores its owner, nothing else', () => {
  assert.deepEqual(sharedNumberExclusions({ _id: LEARNER, selfOf: OWNER }), [LEARNER, OWNER]);
  assert.deepEqual(sharedNumberExclusions({ _id: OTHER }), [OTHER]);
  assert.deepEqual(sharedNumberExclusions(null), []);
});

test('learner name: trimmed, 2–80 characters, no markup', () => {
  assert.deepEqual(cleanLearnerName('  Asha   Rao '), { name: 'Asha Rao' });
  assert.ok(cleanLearnerName('A').error);
  assert.ok(cleanLearnerName('x'.repeat(81)).error);
  assert.ok(cleanLearnerName('<b>Asha</b>').error);
  assert.ok(cleanLearnerName(undefined).error);
});
