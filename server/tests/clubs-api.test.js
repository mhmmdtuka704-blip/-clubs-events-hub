import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { clubs } from '../../src/data/seed.js';
import { seedClubs } from '../seeds/clubs.js';
import { createApp } from '../src/app.js';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

test(
  'club profiles over HTTP with registered owners and PostgreSQL foreign keys',
  { skip: databaseUrl ? false : 'Set TEST_DATABASE_URL to run club integration tests.' },
  async (t) => {
    const schema = `clubs_test_${randomUUID().replaceAll('-', '')}`;
    const control = createPool(databaseUrl);
    let pool;
    let server;
    t.after(async () => {
      if (server) await new Promise((resolve) => server.close(resolve));
      await pool?.end();
      try {
        await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      } finally {
        await control.end();
      }
    });
    await control.query(`CREATE SCHEMA ${schema}`);
    const isolated = new URL(databaseUrl);
    isolated.searchParams.set('options', `-c search_path=${schema}`);
    pool = createPool(isolated.toString());
    await runMigrations(pool);
    const config = { allowedOrigins: [], jwtSecret: randomUUID(), bcryptRounds: 4 };
    server = createApp({ pool, config, logger: { info() {}, error() {} } }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;

    async function call(method, path, { token, body } = {}) {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, data: text ? JSON.parse(text) : null };
    }
    async function register(email) {
      const password = 'A1' + randomUUID();
      const result = await call('POST', '/auth/register', {
        body: { name: 'Demo Owner', email, password, confirmPassword: password },
      });
      assert.equal(result.status, 201);
      return { ...result.data, password };
    }
    const owner = await register('club-owner@campus.example');
    const other = await register('club-visitor@campus.example');
    const { id: seedId, ...profile } = clubs[0];
    assert.deepEqual(await call('GET', '/clubs'), { status: 200, data: { items: [] } });

    await t.test('validates creates and permits an ordinary account to create a club', async () => {
      for (const body of [{ name: 'Incomplete' }, { ...profile, ownerId: other.user.id }]) {
        const result = await call('POST', '/clubs', { token: owner.token, body });
        assert.equal(result.status, 400);
        assert.equal(result.data.error.code, 'VALIDATION_ERROR');
      }
      assert.deepEqual((await call('GET', '/clubs')).data.items, []);
    });

    const created = await call('POST', '/clubs', { token: owner.token, body: profile });
    assert.equal(created.status, 201);
    const id = created.data.id;
    assert.equal(typeof id, 'string');
    assert.notEqual(id, seedId);
    const club = { id, ownerId: owner.user.id, ...profile };
    const path = '/clubs/' + id;
    assert.deepEqual(created.data, club);

    await t.test('public reads expose only the contracted profile', async () => {
      assert.deepEqual(await call('GET', path), { status: 200, data: club });
      assert.deepEqual((await call('GET', '/clubs')).data, { items: [club] });
      assert.equal((await call('GET', '/clubs/no-such-club')).status, 404);
    });

    await t.test('requires authentication and restricts mutations to the owner', async () => {
      for (const [method, url, body] of [
        ['POST', '/clubs', profile],
        ['PATCH', path, { members: 1 }],
        ['DELETE', path, undefined],
      ]) {
        assert.equal((await call(method, url, { body })).status, 401);
        assert.equal((await call(method, url, { token: 'invalid', body })).status, 401);
        if (method !== 'POST') {
          const denied = await call(method, url, { token: other.token, body });
          assert.equal(denied.status, 403);
          assert.equal(denied.data.error.code, 'NOT_CLUB_OWNER');
          assert.equal(
            (await call(method, '/clubs/missing', { token: owner.token, body })).status,
            404,
          );
        }
      }
      const ownership = await call('PATCH', path, {
        token: owner.token,
        body: { ownerId: other.user.id },
      });
      assert.equal(ownership.status, 400);
      assert.deepEqual((await call('GET', path)).data, club);
      const update = await call('PATCH', path, { token: owner.token, body: { members: 0 } });
      assert.deepEqual(update, { status: 200, data: { ...club, members: 0 } });
    });

    await t.test(
      'foreign keys protect the account and reject deleting a referenced club',
      async () => {
        const account = await call('DELETE', '/users/me', {
          token: owner.token,
          body: { password: owner.password },
        });
        assert.equal(account.status, 409);
        assert.equal(account.data.error.code, 'ACCOUNT_HAS_DEPENDENCIES');
        // Exercise Zeid’s FK contract without requiring the future events migration.
        await pool.query(
          'CREATE TABLE fixture_club_events (club_id text REFERENCES clubs (id) ON DELETE RESTRICT)',
        );
        await pool.query('INSERT INTO fixture_club_events (club_id) VALUES ($1)', [id]);
        const conflict = await call('DELETE', path, { token: owner.token });
        assert.equal(conflict.status, 409);
        assert.equal(conflict.data.error.code, 'CLUB_HAS_EVENTS');
        assert.equal((await call('GET', path)).status, 200);
        await pool.query('DELETE FROM fixture_club_events WHERE club_id = $1', [id]);
        assert.deepEqual(await call('DELETE', path, { token: owner.token }), {
          status: 204,
          data: null,
        });
        assert.equal((await call('GET', path)).status, 404);
      },
    );

    await t.test(
      'the optional seed keeps deep links, ownership and subsequent profile edits',
      async () => {
        assert.equal((await seedClubs(pool, owner.user.id)).rowCount, 6);
        for (const profile of clubs) {
          assert.deepEqual((await call('GET', '/clubs/' + profile.id)).data, {
            ...profile,
            ownerId: owner.user.id,
          });
        }
        const seedPath = '/clubs/' + seedId;
        await call('PATCH', seedPath, { token: owner.token, body: { members: 1 } });
        assert.equal((await seedClubs(pool, other.user.id)).rowCount, 0);
        const saved = (await call('GET', seedPath)).data;
        assert.equal(saved.members, 1);
        assert.equal(saved.ownerId, owner.user.id);
      },
    );
  },
);
