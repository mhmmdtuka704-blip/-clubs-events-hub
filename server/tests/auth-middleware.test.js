import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SignJWT } from 'jose';
import { HttpError } from '../src/errors.js';
import { createAuthMiddleware } from '../src/auth/middleware.js';
import {
  signToken,
  TOKEN_AUDIENCE,
  TOKEN_ISSUER,
  TOKEN_TTL_SECONDS,
  verifyToken,
} from '../src/auth/tokens.js';

const config = { jwtSecret: 'unit-test-secret-of-at-least-32-bytes!' };
const hour = 60 * 60 * 1000;
const alice = { id: 'user-alice', name: 'Alice Doe', email: 'alice@campus.test' };

// A stand-in pool that only knows the public columns, like the real findUserById query.
function poolWith(users) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: users.filter((user) => user.id === params[0]) };
    },
  };
}

async function run(handler, authorization) {
  const req = {
    get: (name) => (name.toLowerCase() === 'authorization' ? authorization : undefined),
  };
  const headers = {};
  const res = {
    set(name, value) {
      headers[name] = value;
      return this;
    },
  };
  let nextCalled = false;
  try {
    await handler(req, res, () => {
      nextCalled = true;
    });
  } catch (error) {
    return { error, req, headers, nextCalled };
  }
  return { req, headers, nextCalled };
}

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const secretKey = new TextEncoder().encode(config.jwtSecret);
const claims = (builder) =>
  builder.setSubject(alice.id).setIssuer(TOKEN_ISSUER).setAudience(TOKEN_AUDIENCE);

test('a signed token carries the subject, issuer, audience and a 12-hour expiry', async () => {
  const token = await signToken(alice.id, config);
  const [header, payload] = token
    .split('.')
    .slice(0, 2)
    .map((part) => JSON.parse(Buffer.from(part, 'base64url')));
  assert.equal(header.alg, 'HS256');
  assert.equal(payload.sub, alice.id);
  assert.equal(payload.iss, TOKEN_ISSUER);
  assert.equal(payload.aud, TOKEN_AUDIENCE);
  assert.equal(payload.exp - payload.iat, TOKEN_TTL_SECONDS);
  assert.equal(TOKEN_TTL_SECONDS, 12 * 60 * 60);
  assert.equal(await verifyToken(token, config), alice.id);
});

test('tokens are accepted until they expire and rejected afterwards', async () => {
  const issuedAt = Date.parse('2026-11-01T08:00:00Z');
  const token = await signToken(alice.id, config, { now: issuedAt });
  assert.equal(await verifyToken(token, config, { now: issuedAt + 11 * hour }), alice.id);
  await assert.rejects(verifyToken(token, config, { now: issuedAt + 13 * hour }), (error) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 401);
    assert.equal(error.code, 'INVALID_TOKEN');
    return true;
  });
});

test('forged, tampered and mismatched tokens are all rejected the same way', async () => {
  const good = await signToken(alice.id, config);
  const [header, payload, signature] = good.split('.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url'));
  const issuedAt = Math.floor(Date.now() / 1000);
  const forged = [
    'not-a-token',
    '',
    `${header}.${encode({ ...decoded, sub: 'someone-else' })}.${signature}`,
    `${encode({ alg: 'none', typ: 'JWT' })}.${payload}.`,
    await signToken(alice.id, { jwtSecret: 'a-different-secret-of-32-bytes-or-more!!' }),
    // Right secret, but another algorithm, issuer, audience, or a missing claim.
    await claims(new SignJWT({}).setProtectedHeader({ alg: 'HS512' }))
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(secretKey),
    await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(alice.id)
      .setIssuer('someone-else')
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(secretKey),
    await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(alice.id)
      .setIssuer(TOKEN_ISSUER)
      .setAudience('another-service')
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(secretKey),
    await claims(new SignJWT({}).setProtectedHeader({ alg: 'HS256' }))
      .setIssuedAt(issuedAt)
      .sign(secretKey),
    await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(secretKey),
  ];
  for (const token of forged)
    await assert.rejects(verifyToken(token, config), (error) => error.code === 'INVALID_TOKEN');
});

test('requireAuth resolves the current user from the database and exposes no secrets', async () => {
  const pool = poolWith([alice]);
  const { requireAuth } = createAuthMiddleware({ pool, config });
  const token = await signToken(alice.id, config);
  const result = await run(requireAuth, `Bearer ${token}`);
  assert.equal(result.error, undefined);
  assert.equal(result.nextCalled, true);
  assert.deepEqual(result.req.user, alice);
  // The lookup is parameterized and selects no password column.
  assert.equal(pool.queries.length, 1);
  assert.match(pool.queries[0].sql, /WHERE id = \$1/);
  assert.doesNotMatch(pool.queries[0].sql, /password/i);
  assert.deepEqual(pool.queries[0].params, [alice.id]);
});

test('requireAuth distinguishes a missing token from an invalid one, and sets the challenge header', async () => {
  const { requireAuth } = createAuthMiddleware({ pool: poolWith([alice]), config });
  const missing = await run(requireAuth, undefined);
  assert.equal(missing.error.status, 401);
  assert.equal(missing.error.code, 'UNAUTHENTICATED');
  assert.equal(missing.headers['WWW-Authenticate'], 'Bearer');
  assert.equal(missing.nextCalled, false);

  const expired = await signToken(alice.id, config, { now: Date.now() - 13 * hour });
  for (const header of [
    `Bearer ${expired}`,
    'Bearer garbage',
    'Bearer',
    'Bearer ',
    `Basic ${Buffer.from('alice:secret').toString('base64')}`,
    `Bearer ${'a'.repeat(5000)}`,
    `Bearer a b`,
  ]) {
    const result = await run(requireAuth, header);
    assert.equal(result.error.status, 401, header.slice(0, 20));
    assert.equal(result.error.code, 'INVALID_TOKEN', header.slice(0, 20));
    assert.equal(result.headers['WWW-Authenticate'], 'Bearer');
    assert.equal(result.nextCalled, false);
  }
});

test('a valid token for a deleted account is rejected', async () => {
  const { requireAuth } = createAuthMiddleware({ pool: poolWith([]), config });
  const result = await run(requireAuth, `Bearer ${await signToken(alice.id, config)}`);
  assert.equal(result.error.code, 'INVALID_TOKEN');
});

test('optionalAuth lets guests through but never treats a bad token as a guest', async () => {
  const { optionalAuth } = createAuthMiddleware({ pool: poolWith([alice]), config });
  const guest = await run(optionalAuth, undefined);
  assert.equal(guest.nextCalled, true);
  assert.equal(guest.req.user, null);

  const member = await run(optionalAuth, `Bearer ${await signToken(alice.id, config)}`);
  assert.deepEqual(member.req.user, alice);

  const expired = await signToken(alice.id, config, { now: Date.now() - 13 * hour });
  const stale = await run(optionalAuth, `Bearer ${expired}`);
  assert.equal(stale.error.code, 'INVALID_TOKEN');
  assert.equal(stale.nextCalled, false);
});

test('a database failure is not reported as an authentication failure', async () => {
  const pool = {
    async query() {
      throw new Error('private pool detail');
    },
  };
  const { requireAuth } = createAuthMiddleware({ pool, config });
  const result = await run(requireAuth, `Bearer ${await signToken(alice.id, config)}`);
  assert.ok(!(result.error instanceof HttpError));
  assert.equal(result.headers['WWW-Authenticate'], undefined);
});
