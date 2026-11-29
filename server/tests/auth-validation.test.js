import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError } from '../src/errors.js';
import {
  normalizeEmail,
  parseLogin,
  parsePasswordConfirmation,
  parseProfileUpdate,
  parseRegistration,
} from '../src/auth/validation.js';

const valid = {
  name: 'Maya Haddad',
  email: '  Maya@Campus.Test ',
  password: 'Sample-pass-1',
  confirmPassword: 'Sample-pass-1',
};

function problem(run) {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof HttpError, 'expected an HttpError');
    return error;
  }
  assert.fail('expected the input to be rejected');
}

test('registration trims names, lower-cases emails and keeps the password untouched', () => {
  assert.deepEqual(parseRegistration({ ...valid, name: '  Maya Haddad ' }), {
    name: 'Maya Haddad',
    email: 'maya@campus.test',
    password: 'Sample-pass-1',
  });
  assert.equal(normalizeEmail(' A@B.CO '), 'a@b.co');
});

test('registration reports every invalid field at once with 400 VALIDATION_ERROR', () => {
  const error = problem(() => parseRegistration({}));
  assert.equal(error.status, 400);
  assert.equal(error.code, 'VALIDATION_ERROR');
  assert.deepEqual(Object.keys(error.fields).sort(), [
    'confirmPassword',
    'email',
    'name',
    'password',
  ]);
});

test('registration enforces name, email and password rules', () => {
  const rejected = (patch) => problem(() => parseRegistration({ ...valid, ...patch })).fields;
  assert.ok(rejected({ name: 'A' }).name);
  assert.ok(rejected({ name: 'x'.repeat(61) }).name);
  assert.ok(rejected({ name: 'Bad\u0000Name' }).name);
  assert.ok(rejected({ email: 'not-an-email' }).email);
  assert.ok(rejected({ email: `${'a'.repeat(250)}@b.co` }).email);
  const weak = { confirmPassword: 'short1' };
  assert.ok(rejected({ password: 'short1', ...weak }).password);
  assert.ok(rejected({ password: 'onlyletters', confirmPassword: 'onlyletters' }).password);
  assert.ok(rejected({ password: '12345678', confirmPassword: '12345678' }).password);
  assert.ok(rejected({ confirmPassword: 'Different-pass-1' }).confirmPassword);
});

test('names are counted in code points, as the database counts them', () => {
  // One emoji is two UTF-16 units but a single character, which PostgreSQL would reject.
  assert.ok(problem(() => parseRegistration({ ...valid, name: '\u{1F600}' })).fields.name);
  assert.equal(parseRegistration({ ...valid, name: 'A\u{1F600}' }).name, 'A\u{1F600}');
});

test('passwords above bcrypt’s 72-byte limit are rejected, counting bytes not characters', () => {
  const at72 = `${'a'.repeat(70)}1b`;
  assert.equal(
    parseRegistration({ ...valid, password: at72, confirmPassword: at72 }).password,
    at72,
  );
  const over = `${'a'.repeat(71)}12`;
  assert.match(
    problem(() => parseRegistration({ ...valid, password: over, confirmPassword: over })).fields
      .password,
    /72 bytes/,
  );
  // 40 characters, but 80 bytes.
  const wide = `1${'é'.repeat(39)}`;
  assert.ok(wide.length < 72);
  assert.match(
    problem(() => parseRegistration({ ...valid, password: wide, confirmPassword: wide })).fields
      .password,
    /72 bytes/,
  );
});

test('values that are not strings never become text', () => {
  const error = problem(() =>
    parseRegistration({
      name: { a: 1 },
      email: ['a@b.co'],
      password: 12345678,
      confirmPassword: 1,
    }),
  );
  assert.ok(error.fields.name && error.fields.email && error.fields.password);
  assert.equal(problem(() => parseRegistration([])).code, 'VALIDATION_ERROR');
  assert.equal(problem(() => parseRegistration('text')).code, 'VALIDATION_ERROR');
});

test('login normalizes the email and accepts any non-empty password', () => {
  assert.deepEqual(parseLogin({ email: ' Maya@Campus.Test', password: 'x' }), {
    email: 'maya@campus.test',
    password: 'x',
  });
  assert.ok(problem(() => parseLogin({ email: 'bad', password: '' })).fields.password);
  assert.ok(problem(() => parseLogin({ email: 'bad', password: 'x' })).fields.email);
  assert.ok(
    problem(() => parseLogin({ email: 'a@b.co', password: 'x'.repeat(2000) })).fields.password,
  );
});

test('profile updates accept a name, an email or both, and reject empty requests', () => {
  assert.deepEqual(parseProfileUpdate({ name: ' New Name ' }), { name: 'New Name' });
  assert.deepEqual(parseProfileUpdate({ email: 'NEW@campus.test' }), { email: 'new@campus.test' });
  assert.deepEqual(parseProfileUpdate({ name: 'Name Two', email: 'n@campus.test' }), {
    name: 'Name Two',
    email: 'n@campus.test',
  });
  // An id in the body is ignored, so a user cannot aim an update at someone else.
  assert.deepEqual(parseProfileUpdate({ id: 'someone-else', name: 'Name Two' }), {
    name: 'Name Two',
  });
  assert.equal(problem(() => parseProfileUpdate({})).status, 400);
  assert.equal(problem(() => parseProfileUpdate(undefined)).status, 400);
  assert.equal(problem(() => parseProfileUpdate({ id: 'x' })).status, 400);
  assert.ok(problem(() => parseProfileUpdate({ name: 'A' })).fields.name);
  assert.ok(problem(() => parseProfileUpdate({ email: null })).fields.email);
});

test('account deletion requires the password in the body', () => {
  assert.equal(parsePasswordConfirmation({ password: 'Sample-pass-1' }), 'Sample-pass-1');
  assert.ok(problem(() => parsePasswordConfirmation({})).fields.password);
  assert.ok(problem(() => parsePasswordConfirmation(undefined)).fields.password);
  assert.ok(problem(() => parsePasswordConfirmation({ password: 42 })).fields.password);
});
