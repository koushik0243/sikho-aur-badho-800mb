import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDatabaseUnavailable, toClientError, SERVICE_UNAVAILABLE_MESSAGE } from '../_helpers/friendlyError.js';

test('a query that timed out waiting for the database becomes a plain 503 message', () => {
  const err = new Error('Operation `users.findOne()` buffering timed out after 10000ms');
  assert.equal(isDatabaseUnavailable(err), true);
  assert.deepEqual(toClientError(err), { statusCode: 503, message: SERVICE_UNAVAILABLE_MESSAGE, isTechnical: true });
});

test('driver connection errors are recognised by name', () => {
  for (const name of ['MongooseServerSelectionError', 'MongoNetworkError', 'MongoNotConnectedError']) {
    const err = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:27017'), { name });
    assert.equal(toClientError(err).statusCode, 503, name);
  }
});

test('ordinary errors keep their own status and message', () => {
  const err = Object.assign(new Error('Invalid email or password.'), { statusCode: 400 });
  assert.deepEqual(toClientError(err), { statusCode: 400, message: 'Invalid email or password.', isTechnical: false });
  assert.equal(toClientError(new Error('Something specific')).statusCode, 500);
  assert.equal(toClientError(undefined).message, 'Internal server error');
});
