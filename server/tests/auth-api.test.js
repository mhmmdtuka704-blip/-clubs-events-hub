import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, describe, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { SignJWT } from 'jose';
import { signToken, TOKEN_AUDIENCE, TOKEN_ISSUER } from '../src/auth/tokens.js';

const testUrl = process.env.TEST_DATABASE_URL;
const logger = { info() {}, error() {} };
const config = {
  allowedOrigins: [],
  jwtSecret: 'integration-test-secret-of-at-least-32-bytes',
  // Cost 4 is bcrypt's minimum. Production uses 12.
  bcryptRounds: 4,
};
const hour = 60 * 60 * 1000;
const password = 'Sample-pass-1';

// Exact keys only: a leaked hash or password column would add a key or a "$2b$..." value.
function assertPublicUser(user) {
  assert.deepEqual(Object.keys(user).sort(), ['email', 'id', 'name']);
  assert.equal(typeof user.id, 'string');
}
const assertNoSecrets = (value) =>
  assert.doesNotMatch(JSON.stringify(value), /\$2[aby]\$|passwordHash|password_hash/);

describe(
  'accounts and sessions over HTTP with PostgreSQL',
  { skip: testUrl ? false : 'Set TEST_DATABASE_URL to test against PostgreSQL.' },
  () => {
    const schema = `campus_test_${randomUUID().replaceAll('-', '')}`;
    let control;
    let pool;
    let server;
    let base;

    before(async () => {
      control = createPool(testUrl);
      await control.query(`CREATE SCHEMA ${schema}`);
      const isolated = new URL(testUrl);
      isolated.searchParams.set('options', `-c search_path=${schema}`);
      pool = createPool(isolated.toString());
      await runMigrations(pool);
      // Stand-ins for the clubs and RSVPs migrations, declared with the documented FK actions.
      await pool.query(`
        CREATE TABLE fixture_clubs (
          id text PRIMARY KEY,
          owner_id text NOT NULL REFERENCES users (id) ON DELETE RESTRICT
        );
        CREATE TABLE fixture_rsvps (
          id text PRIMARY KEY,
          user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE
        )
      `);
      server = createApp({ pool, config, logger }).listen(0, '127.0.0.1');
      await once(server, 'listening');
      base = `http://127.0.0.1:${server.address().port}/api`;
    });

    after(async () => {
      await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
      await pool?.end();
      try {
        await control?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      } finally {
        await control?.end();
      }
    });

    async function call(method, path, { token, body, headers = {} } = {}) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: `Bearer ${token}` }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return {
        status: response.status,
        headers: response.headers,
        body: text ? JSON.parse(text) : undefined,
      };
    }

    const register = (email, extra = {}) =>
      call('POST', '/auth/register', {
        body: { name: 'Test Person', email, password, confirmPassword: password, ...extra },
      });
    const signUp = async (email, extra) => {
      const result = await register(email, extra);
      assert.equal(result.status, 201);
      return result.body;
    };
    const rowFor = async (email) =>
      (await pool.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email])).rows[0];

    test('registration returns 201 with a token and the public user, and stores only a bcrypt hash', async () => {
      const result = await register('  Maya@Campus.Test ', { name: ' Maya Haddad ' });
      assert.equal(result.status, 201);
      assertPublicUser(result.body.user);
      assertNoSecrets(result.body);
      assert.deepEqual(
        { name: result.body.user.name, email: result.body.user.email },
        { name: 'Maya Haddad', email: 'maya@campus.test' },
      );
      assert.match(result.body.token, /^[\w-]+\.[\w-]+\.[\w-]+$/);

      const row = await rowFor('maya@campus.test');
      assert.equal(row.id, result.body.user.id);
      assert.equal(row.email, 'maya@campus.test');
      assert.match(row.password_hash, /^\$2[aby]\$04\$/);
      assert.equal(row.password_hash.length, 60);
      assert.ok(!row.password_hash.includes(password));
      // The returned token works straight away.
      const me = await call('GET', '/users/me', { token: result.body.token });
      assert.deepEqual(me.body, result.body.user);
    });

    test('registration rejects invalid input with field errors and creates nothing', async () => {
      const usersBefore = (await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n;
      const bad = await call('POST', '/auth/register', {
        body: { name: 'A', email: 'nope', password: 'short', confirmPassword: 'other' },
      });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.error.code, 'VALIDATION_ERROR');
      assert.deepEqual(Object.keys(bad.body.error.fields).sort(), [
        'confirmPassword',
        'email',
        'name',
        'password',
      ]);
      assert.equal(
        (await register('mismatch@campus.test', { confirmPassword: 'Other-pass-1' })).status,
        400,
      );
      // 73 bytes is over bcrypt's limit, even though it is only 73 characters.
      const long = `Aa1${'x'.repeat(70)}`;
      const tooLong = await register('long@campus.test', { password: long, confirmPassword: long });
      assert.equal(tooLong.status, 400);
      assert.match(tooLong.body.error.fields.password, /72 bytes/);
      // 40 characters but 80 bytes.
      const wide = `1${'é'.repeat(39)}`;
      assert.equal(
        (await register('wide@campus.test', { password: wide, confirmPassword: wide })).status,
        400,
      );
      assert.equal((await register('emoji@campus.test', { name: '\u{1F600}' })).status, 400);
      assert.equal((await register('nul@campus.test', { name: 'Bad\u0000Name' })).status, 400);
      const malformed = await call('POST', '/auth/register', {
        headers: { 'Content-Type': 'application/json' },
        body: undefined,
      });
      assert.equal(malformed.status, 400);
      assert.equal(
        (await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n,
        usersBefore,
      );
    });

    test('duplicate emails are rejected whatever the letter case, even when sent at the same time', async () => {
      await signUp('Dupe@Campus.Test');
      for (const variant of ['dupe@campus.test', 'DUPE@CAMPUS.TEST', '  dUpE@campus.test  ']) {
        const result = await register(variant);
        assert.equal(result.status, 409);
        assert.equal(result.body.error.code, 'EMAIL_TAKEN');
        assert.ok(result.body.error.fields.email);
      }
      const race = await Promise.all(
        ['Race@Campus.Test', 'race@campus.test', 'RACE@campus.test'].map((email) =>
          register(email),
        ),
      );
      assert.deepEqual(race.map((result) => result.status).sort(), [201, 409, 409]);
      const count = await pool.query(
        "SELECT count(*)::int AS n FROM users WHERE lower(email) = 'race@campus.test'",
      );
      assert.equal(count.rows[0].n, 1);
    });

    test('login accepts valid credentials in any email case and returns a working token', async () => {
      const { user } = await signUp('login@campus.test');
      const result = await call('POST', '/auth/login', {
        body: { email: ' LOGIN@Campus.Test ', password },
      });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body.user, user);
      assertPublicUser(result.body.user);
      assertNoSecrets(result.body);
      const me = await call('GET', '/users/me', { token: result.body.token });
      assert.equal(me.status, 200);
      assert.equal(me.body.id, user.id);
    });

    test('login failures are identical for unknown emails and wrong passwords', async () => {
      await signUp('known@campus.test');
      const wrong = await call('POST', '/auth/login', {
        body: { email: 'known@campus.test', password: 'Wrong-pass-1' },
      });
      const unknown = await call('POST', '/auth/login', {
        body: { email: 'nobody@campus.test', password: 'Wrong-pass-1' },
      });
      assert.equal(wrong.status, 401);
      assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
      assert.deepEqual(unknown.status, wrong.status);
      assert.deepEqual(unknown.body, wrong.body);
      assert.equal(wrong.headers.get('content-length'), unknown.headers.get('content-length'));
      assert.equal(wrong.body.error.fields, undefined);

      const blank = await call('POST', '/auth/login', { body: { email: 'bad', password: '' } });
      assert.equal(blank.status, 400);
      assert.equal(blank.body.error.code, 'VALIDATION_ERROR');
    });

    test('a longer password cannot log in by matching the first 72 bytes of a real one', async () => {
      const exact = `Aa1${'x'.repeat(69)}`;
      assert.equal(Buffer.byteLength(exact), 72);
      await signUp('exact72@campus.test', { password: exact, confirmPassword: exact });
      const ok = await call('POST', '/auth/login', {
        body: { email: 'exact72@campus.test', password: exact },
      });
      assert.equal(ok.status, 200);
      const extended = await call('POST', '/auth/login', {
        body: { email: 'exact72@campus.test', password: `${exact}extra` },
      });
      assert.equal(extended.status, 401);
    });

    test('protected routes need a valid, unexpired token', async () => {
      const { user, token } = await signUp('tokens@campus.test');
      const ok = await call('GET', '/users/me', { token });
      assert.equal(ok.status, 200);
      assert.deepEqual(ok.body, user);
      assertNoSecrets(ok.body);

      const none = await call('GET', '/users/me');
      assert.equal(none.status, 401);
      assert.equal(none.body.error.code, 'UNAUTHENTICATED');
      assert.equal(none.headers.get('www-authenticate'), 'Bearer');

      const key = new TextEncoder().encode(config.jwtSecret);
      const [header, payload, signature] = token.split('.');
      const claims = JSON.parse(Buffer.from(payload, 'base64url'));
      const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
      const other = await signUp('other-token@campus.test');
      const bad = [
        'garbage',
        await signToken(user.id, config, { now: Date.now() - 13 * hour }),
        await signToken(user.id, { jwtSecret: 'a-different-secret-of-32-bytes-or-more!!' }),
        `${header}.${encode({ ...claims, sub: other.user.id })}.${signature}`,
        `${encode({ alg: 'none', typ: 'JWT' })}.${payload}.`,
        await new SignJWT({})
          .setProtectedHeader({ alg: 'HS256' })
          .setSubject(user.id)
          .setIssuer('someone-else')
          .setAudience(TOKEN_AUDIENCE)
          .setIssuedAt()
          .setExpirationTime('1h')
          .sign(key),
        await new SignJWT({})
          .setProtectedHeader({ alg: 'HS256' })
          .setSubject(user.id)
          .setIssuer(TOKEN_ISSUER)
          .setAudience('another-service')
          .setIssuedAt()
          .setExpirationTime('1h')
          .sign(key),
      ];
      for (const candidate of bad) {
        const result = await call('GET', '/users/me', { token: candidate });
        assert.equal(result.status, 401, candidate.slice(0, 20));
        assert.equal(result.body.error.code, 'INVALID_TOKEN');
      }
      const basic = await call('GET', '/users/me', { headers: { Authorization: 'Basic abc' } });
      assert.equal(basic.status, 401);
      for (const method of ['PATCH', 'DELETE'])
        assert.equal(
          (await call(method, '/users/me', { body: { name: 'Nope Nope' } })).status,
          401,
        );
    });

    test('profile reads and updates only ever touch the signed-in user', async () => {
      const alice = await signUp('alice@campus.test', { name: 'Alice Doe' });
      const bob = await signUp('bob@campus.test', { name: 'Bob Roe' });

      assert.equal((await call('GET', '/users/me', { token: alice.token })).body.id, alice.user.id);
      assert.equal((await call('GET', '/users/me', { token: bob.token })).body.id, bob.user.id);
      // No route addresses another user by id.
      assert.equal(
        (await call('GET', `/users/${bob.user.id}`, { token: alice.token })).status,
        404,
      );
      assert.equal(
        (
          await call('PATCH', `/users/${bob.user.id}`, {
            token: alice.token,
            body: { name: 'Hacked Bob' },
          })
        ).status,
        404,
      );

      // An id in the body is ignored: Alice's update lands on Alice.
      const updated = await call('PATCH', '/users/me', {
        token: alice.token,
        body: { id: bob.user.id, name: ' Alice Two ' },
      });
      assert.equal(updated.status, 200);
      assert.deepEqual(updated.body, {
        id: alice.user.id,
        name: 'Alice Two',
        email: 'alice@campus.test',
      });
      assertNoSecrets(updated.body);
      assert.equal((await rowFor('bob@campus.test')).name, 'Bob Roe');

      // Changing the email keeps the session and moves the login to the new address.
      const moved = await call('PATCH', '/users/me', {
        token: alice.token,
        body: { email: 'Alice.New@Campus.Test' },
      });
      assert.equal(moved.status, 200);
      assert.equal(moved.body.email, 'alice.new@campus.test');
      assert.equal(moved.body.name, 'Alice Two');
      assert.equal((await call('GET', '/users/me', { token: alice.token })).status, 200);
      assert.equal(
        (await call('POST', '/auth/login', { body: { email: 'alice.new@campus.test', password } }))
          .status,
        200,
      );
      assert.equal(
        (await call('POST', '/auth/login', { body: { email: 'alice@campus.test', password } }))
          .status,
        401,
      );

      // Taking someone else's email, in any case, is a conflict and changes nothing.
      const taken = await call('PATCH', '/users/me', {
        token: alice.token,
        body: { email: 'BOB@campus.test' },
      });
      assert.equal(taken.status, 409);
      assert.equal(taken.body.error.code, 'EMAIL_TAKEN');
      assert.equal(
        (await call('GET', '/users/me', { token: alice.token })).body.email,
        'alice.new@campus.test',
      );

      for (const body of [{}, { id: bob.user.id }, { name: 'A' }, { email: 'nope' }, []]) {
        const result = await call('PATCH', '/users/me', { token: alice.token, body });
        assert.equal(result.status, 400, JSON.stringify(body));
        assert.equal(result.body.error.code, 'VALIDATION_ERROR');
      }
    });

    test('deleting an account needs the password and removes only that account', async () => {
      const carol = await signUp('carol@campus.test');
      const dave = await signUp('dave@campus.test', {
        password: 'Dave-pass-1',
        confirmPassword: 'Dave-pass-1',
      });

      const missing = await call('DELETE', '/users/me', { token: carol.token, body: {} });
      assert.equal(missing.status, 400);
      const wrong = await call('DELETE', '/users/me', {
        token: carol.token,
        body: { password: 'Wrong-pass-1' },
      });
      assert.equal(wrong.status, 403);
      assert.equal(wrong.body.error.code, 'INCORRECT_PASSWORD');
      assert.ok(await rowFor('carol@campus.test'));
      // Another user's valid password does not help: the token decides whose account this is.
      assert.equal(
        (
          await call('DELETE', '/users/me', {
            token: carol.token,
            body: { password: 'Dave-pass-1' },
          })
        ).status,
        403,
      );

      await pool.query('INSERT INTO fixture_rsvps (id, user_id) VALUES ($1, $2), ($3, $4)', [
        'carol-rsvp',
        carol.user.id,
        'dave-rsvp',
        dave.user.id,
      ]);
      const removed = await call('DELETE', '/users/me', { token: carol.token, body: { password } });
      assert.equal(removed.status, 204);
      assert.equal(removed.body, undefined);
      assert.equal(await rowFor('carol@campus.test'), undefined);
      // The RSVP cascades with the account, and Dave's data is untouched.
      const rsvps = await pool.query('SELECT id FROM fixture_rsvps ORDER BY id');
      assert.deepEqual(rsvps.rows, [{ id: 'dave-rsvp' }]);
      assert.ok(await rowFor('dave@campus.test'));
      assert.equal((await call('GET', '/users/me', { token: dave.token })).status, 200);

      // Carol's token is useless now, and her address can register again.
      const afterwards = await call('GET', '/users/me', { token: carol.token });
      assert.equal(afterwards.status, 401);
      assert.equal(afterwards.body.error.code, 'INVALID_TOKEN');
      assert.equal(
        (await call('POST', '/auth/login', { body: { email: 'carol@campus.test', password } }))
          .status,
        401,
      );
      assert.equal((await register('carol@campus.test')).status, 201);
    });

    test('an account that still owns clubs or events cannot be deleted', async () => {
      const owner = await signUp('owner@campus.test');
      await pool.query('INSERT INTO fixture_clubs (id, owner_id) VALUES ($1, $2)', [
        'club-1',
        owner.user.id,
      ]);

      const blocked = await call('DELETE', '/users/me', { token: owner.token, body: { password } });
      assert.equal(blocked.status, 409);
      assert.equal(blocked.body.error.code, 'ACCOUNT_HAS_DEPENDENCIES');
      assert.doesNotMatch(JSON.stringify(blocked.body), /fixture_clubs|constraint|SQL/i);
      assert.ok(await rowFor('owner@campus.test'));
      assert.equal((await call('GET', '/users/me', { token: owner.token })).status, 200);

      await pool.query('DELETE FROM fixture_clubs WHERE id = $1', ['club-1']);
      assert.equal(
        (await call('DELETE', '/users/me', { token: owner.token, body: { password } })).status,
        204,
      );
      assert.equal(await rowFor('owner@campus.test'), undefined);
    });

    test('the OpenAPI document describes every auth route and marks the protected ones', async () => {
      const spec = (await call('GET', '/openapi.json')).body;
      for (const [path, method] of [
        ['/auth/register', 'post'],
        ['/auth/login', 'post'],
        ['/users/me', 'get'],
        ['/users/me', 'patch'],
        ['/users/me', 'delete'],
      ]) {
        const operation = spec.paths[path]?.[method];
        assert.ok(operation, `${method} ${path} is documented`);
        const protectedRoute = path === '/users/me';
        assert.equal(
          Boolean(operation.security?.some((entry) => 'bearerAuth' in entry)),
          protectedRoute,
        );
        if (protectedRoute) assert.ok(operation.responses[401]);
      }
      assert.deepEqual(Object.keys(spec.components.schemas.User.properties).sort(), [
        'email',
        'id',
        'name',
      ]);
    });
  },
);
