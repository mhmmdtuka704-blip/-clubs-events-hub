import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clubs } from '../../src/data/seed.js';
import { validateProfile } from '../src/clubs/profile.js';
import { openApi } from '../src/openapi.js';

test('all Phase 1 club profiles meet the create contract', () => {
  for (const { id, ...profile } of clubs) {
    assert.deepEqual(validateProfile(profile), profile);
    assert.ok(id);
  }
});

test('patch trims text, accepts zero members and rejects invalid or immutable fields', () => {
  assert.deepEqual(validateProfile({ name: ' Chess ', members: 0 }, { partial: true }), {
    name: 'Chess',
    members: 0,
  });
  const invalid = {
    id: 'chosen',
    ownerId: 'someone',
    name: ' ',
    category: 'x'.repeat(61),
    initials: [],
    members: -1,
    tagline: 'a\0b',
    description: '\ud800',
    contact: 'invalid',
    founded: 2020.5,
  };
  assert.throws(
    () => validateProfile(invalid, { partial: true }),
    (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.code, 'VALIDATION_ERROR');
      assert.deepEqual(Object.keys(err.fields).sort(), Object.keys(invalid).sort());
      return true;
    },
  );
  for (const body of [undefined, null, [], {}, { members: '0' }, { members: 2147483648 }]) {
    assert.throws(() => validateProfile(body, { partial: true }), { code: 'VALIDATION_ERROR' });
  }
  assert.throws(() => validateProfile({ name: 'Chess' }), { code: 'VALIDATION_ERROR' });
});

test('Swagger publishes both public reads and all three protected club writes', () => {
  const list = openApi.paths['/clubs'];
  const detail = openApi.paths['/clubs/{id}'];
  for (const operation of [list.get, detail.get]) assert.deepEqual(operation.security, []);
  for (const operation of [list.post, detail.patch, detail.delete]) {
    assert.deepEqual(operation.security, [{ bearerAuth: [] }]);
  }
  assert.ok(detail.delete.responses[409]);
  assert.equal(detail.delete.responses[204].content, undefined);
  assert.deepEqual(Object.keys(openApi.components.schemas.Club.properties).sort(), [
    'category',
    'contact',
    'description',
    'founded',
    'id',
    'initials',
    'members',
    'name',
    'ownerId',
    'tagline',
  ]);
});
