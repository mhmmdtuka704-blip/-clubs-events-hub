import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { seedClubs } from '../seeds/clubs.js';
import { seedEvents } from '../seeds/events.js';
import { createApp } from '../src/app.js';
import { createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

// Wednesday 2026-12-02 10:00 UTC -> 12:00 noon on campus in Asia/Beirut (UTC+2).
const fixedNow = new Date('2026-12-02T10:00:00.000Z');

test(
  'events CRUD, multi-word filters, FK rules and row-locked capacity checks in PostgreSQL',
  { skip: databaseUrl ? false : 'Set TEST_DATABASE_URL to run events PostgreSQL tests.' },
  async (t) => {
    const schema = `events_test_${randomUUID().replaceAll('-', '')}`;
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

    const config = {
      allowedOrigins: [],
      jwtSecret: 'events-integration-secret-at-least-32-bytes',
      bcryptRounds: 4,
      timeZone: 'Asia/Beirut',
      now: () => fixedNow,
    };
    server = createApp({
      pool,
      config,
      logger: { info() {}, error() {} },
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}/api`;

    async function call(method, path, { token, body } = {}) {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      return { status: response.status, data: text ? JSON.parse(text) : null };
    }

    async function register(name, email) {
      const password = 'A1' + randomUUID();
      const res = await call('POST', '/auth/register', {
        body: { name, email, password, confirmPassword: password },
      });
      assert.equal(res.status, 201);
      return { ...res.data, password };
    }

    const alex = await register('Alex Morgan', 'alex@campus.example');
    const maya = await register('Maya Haddad', 'maya@campus.example');
    const guest = await register('Samir Darwish', 'samir@campus.example');

    await seedClubs(pool, alex.user.id);
    assert.deepEqual(await call('GET', '/events'), { status: 200, data: { items: [] } });

    await t.test(
      'seeds the nine demo events idempotently and orders public reads by startsAt',
      async () => {
        const firstRun = await seedEvents(pool, [alex.user.id, maya.user.id], {
          now: fixedNow,
          timeZone: 'Asia/Beirut',
        });
        assert.equal(firstRun.rowCount, 9);

        const secondRun = await seedEvents(pool, [guest.user.id], {
          now: fixedNow,
          timeZone: 'Asia/Beirut',
        });
        assert.equal(secondRun.rowCount, 0);

        const list = await call('GET', '/events');
        assert.equal(list.status, 200);
        assert.equal(list.data.items.length, 9);

        for (let i = 1; i < list.data.items.length; i += 1) {
          assert.ok(list.data.items[i - 1].startsAt <= list.data.items[i].startsAt);
        }
        for (const item of list.data.items) {
          assert.equal(item.viewerCanManage, false);
          assert.equal(item.viewerHasRsvp, false);
          assert.equal(item.rsvpCount, 0);
        }

        const detailGuest = await call('GET', '/events/web-workshop');
        assert.equal(detailGuest.status, 200);
        assert.equal(detailGuest.data.creatorId, alex.user.id);
        assert.equal(detailGuest.data.viewerCanManage, false);

        const detailOwner = await call('GET', '/events/web-workshop', { token: alex.token });
        assert.equal(detailOwner.data.viewerCanManage, true);

        assert.equal((await call('GET', '/events/missing-event')).status, 404);
        assert.equal((await call('GET', '/events', { token: 'bad-token' })).status, 401);
        assert.equal(
          (await call('GET', '/events/web-workshop', { token: 'bad-token' })).status,
          401,
        );
      },
    );

    await t.test(
      'combines multi-word cross-field search, club, category, date, period and mine=true',
      async () => {
        // Words span location ("innovation"), summary ("website"), and title ("first") in reverse order.
        const crossField = await call('GET', '/events?q=innovation+website+first');
        assert.deepEqual(
          crossField.data.items.map((item) => item.id),
          ['web-workshop'],
        );

        // SQL wildcard characters in `q` are escaped rather than matching every event.
        const literalPercent = await call('GET', `/events?q=${encodeURIComponent('100%')}`);
        assert.deepEqual(literalPercent.data.items, []);

        // Fixed Wednesday 2026-12-02 falls in week 2026-11-30..2026-12-07 (offsets 1..4 match; offset 5 is Monday 2026-12-07).
        const thisWeek = await call('GET', '/events?period=week');
        assert.deepEqual(
          thisWeek.data.items.map((item) => item.id),
          ['web-workshop', 'film-evening', 'sunset-walk', 'pitch-night', 'open-mic'],
        );

        const combined = await call(
          'GET',
          '/events?club=tech-collective&category=Technology&period=week',
        );
        assert.deepEqual(
          combined.data.items.map((item) => item.id),
          ['web-workshop'],
        );

        const exactDate = await call('GET', '/events?date=2026-12-06');
        assert.deepEqual(
          exactDate.data.items.map((item) => item.id),
          ['pitch-night', 'open-mic'],
        );

        // Protected ?mine=true requires a valid token and scopes results to that creator.
        assert.equal((await call('GET', '/events?mine=true')).status, 401);
        const mayaEvents = await call('GET', '/events?mine=true', { token: maya.token });
        assert.equal(mayaEvents.status, 200);
        assert.equal(mayaEvents.data.items.length, 4);
        assert.ok(mayaEvents.data.items.every((item) => item.creatorId === maya.user.id));
      },
    );

    await t.test(
      'RSVP admission serializes the final seat and keeps reservations private',
      async () => {
        const id = 'web-workshop';
        const eventPath = '/events/' + id;
        const joinPath = eventPath + '/rsvps';
        const ownList = '/users/me/rsvps';
        for (const [method, path] of [
          ['GET', ownList],
          ['POST', joinPath],
          ['DELETE', joinPath + '/me'],
        ]) {
          assert.equal((await call(method, path)).status, 401);
        }
        assert.equal(
          (await call('POST', '/events/missing/rsvps', { token: guest.token })).status,
          404,
        );
        assert.equal(
          (await call('POST', joinPath, { token: guest.token, body: { userId: alex.user.id } }))
            .status,
          400,
        );
        await pool.query('UPDATE events SET capacity = 1 WHERE id = $1', [id]);
        const contenders = [maya, guest];
        const results = await Promise.all(
          contenders.map(({ token }) => call('POST', joinPath, { token })),
        );
        assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
        const winnerIndex = results.findIndex((r) => r.status === 201);
        const winner = contenders[winnerIndex];
        const loser = contenders[1 - winnerIndex];
        assert.equal(results[1 - winnerIndex].data.error.code, 'EVENT_FULL');
        const booking = results[winnerIndex].data;
        assert.deepEqual(booking, { id: booking.id, eventId: id });
        assert.equal(typeof booking.id, 'string');
        const duplicate = await call('POST', joinPath, { token: winner.token });
        assert.equal(duplicate.status, 409);
        assert.equal(duplicate.data.error.code, 'ALREADY_RSVPED');
        assert.deepEqual((await call('GET', ownList, { token: loser.token })).data, { items: [] });
        assert.equal((await call('DELETE', joinPath + '/me', { token: loser.token })).status, 204);
        assert.deepEqual((await call('GET', ownList, { token: winner.token })).data, {
          items: [booking],
        });
        for (const token of [undefined, loser.token, winner.token]) {
          const detail = (await call('GET', eventPath, { token })).data;
          assert.equal(detail.rsvpCount, 1);
          assert.equal(detail.viewerHasRsvp, token === winner.token);
          assert.ok(!JSON.stringify(detail).includes(booking.id));
        }
        for (let i = 0; i < 2; i++) {
          assert.deepEqual(await call('DELETE', joinPath + '/me', { token: winner.token }), {
            status: 204,
            data: null,
          });
        }
        assert.equal((await call('POST', joinPath, { token: loser.token })).status, 201);
        await pool.query('UPDATE events SET starts_at = $2 WHERE id = $1', [id, fixedNow]);
        const started = await call('POST', joinPath, { token: winner.token });
        assert.equal(started.status, 409);
        assert.equal(started.data.error.code, 'EVENT_STARTED');
        const creatorId = (await call('GET', eventPath)).data.creatorId;
        const creator = [alex, maya].find((account) => account.user.id === creatorId);
        assert.equal((await call('DELETE', eventPath, { token: creator.token })).status, 204);
        assert.deepEqual((await call('GET', ownList, { token: loser.token })).data, { items: [] });
      },
    );

    let createdId;
    await t.test(
      'creates, validates, enforces creator-only edits and honors user/club FKs',
      async () => {
        const validPayload = {
          title: 'Tonight Acoustic Jam',
          summary: 'Unplugged evening music session in the courtyard.',
          description:
            'Bring an instrument or pull up a chair for an informal acoustic music session tonight.',
          clubId: 'sound-society',
          category: 'Music',
          location: 'Courtyard Stage',
          date: '2026-12-02',
          time: '20:00',
          capacity: 5,
          bring: ['Acoustic guitar optional', 'Warm jacket'],
        };

        assert.equal((await call('POST', '/events', { body: validPayload })).status, 401);

        for (const badBody of [
          { ...validPayload, clubId: 'nonexistent-club' },
          { ...validPayload, date: '2026-12-02', time: '09:00' },
          { ...validPayload, creatorId: alex.user.id },
        ]) {
          const invalid = await call('POST', '/events', { token: maya.token, body: badBody });
          assert.equal(invalid.status, 400);
          assert.equal(invalid.data.error.code, 'VALIDATION_ERROR');
        }

        const created = await call('POST', '/events', { token: maya.token, body: validPayload });
        assert.equal(created.status, 201);
        createdId = created.data.id;
        assert.equal(created.data.creatorId, maya.user.id);
        assert.equal(created.data.startsAt, '2026-12-02T18:00:00.000Z');
        assert.equal(created.data.viewerCanManage, true);

        // Today's filter picks up the newly published evening event on 2026-12-02.
        const todayList = await call('GET', '/events?period=today');
        assert.deepEqual(
          todayList.data.items.map((item) => item.id),
          [createdId],
        );

        // Non-creator cannot PATCH or DELETE Maya's event.
        const deniedPatch = await call('PATCH', `/events/${createdId}`, {
          token: alex.token,
          body: { location: 'hijacked' },
        });
        assert.equal(deniedPatch.status, 403);
        assert.equal(deniedPatch.data.error.code, 'NOT_EVENT_CREATOR');

        const deniedDelete = await call('DELETE', `/events/${createdId}`, { token: alex.token });
        assert.equal(deniedDelete.status, 403);
        assert.equal(deniedDelete.data.error.code, 'NOT_EVENT_CREATOR');

        // Creator can update fields and reschedule to a future time.
        const updated = await call('PATCH', `/events/${createdId}`, {
          token: maya.token,
          body: { location: 'Main Amphitheatre', time: '21:00' },
        });
        assert.equal(updated.status, 200);
        assert.equal(updated.data.location, 'Main Amphitheatre');
        assert.equal(updated.data.startsAt, '2026-12-02T19:00:00.000Z');

        // Foreign keys prevent deleting an account or club that still has events.
        const deleteCreator = await call('DELETE', '/users/me', {
          token: maya.token,
          body: { password: maya.password },
        });
        assert.equal(deleteCreator.status, 409);
        assert.equal(deleteCreator.data.error.code, 'ACCOUNT_HAS_DEPENDENCIES');

        const deleteClub = await call('DELETE', '/clubs/sound-society', { token: alex.token });
        assert.equal(deleteClub.status, 409);
        assert.equal(deleteClub.data.error.code, 'CLUB_HAS_EVENTS');
      },
    );

    await t.test(
      'coordinates RSVP counts, FOR UPDATE row locking and cascade cleanup on delete',
      async () => {
        await pool.query('INSERT INTO rsvps (user_id, event_id) VALUES ($1, $2), ($3, $2)', [
          alex.user.id,
          createdId,
          maya.user.id,
        ]);

        // Public detail exposes aggregate count without leaking private attendee rows.
        const publicDetail = await call('GET', `/events/${createdId}`);
        assert.equal(publicDetail.data.rsvpCount, 2);
        assert.equal(publicDetail.data.viewerHasRsvp, false);
        assert.ok(!JSON.stringify(publicDetail.data).includes(alex.user.id));

        const alexDetail = await call('GET', `/events/${createdId}`, { token: alex.token });
        assert.equal(alexDetail.data.rsvpCount, 2);
        assert.equal(alexDetail.data.viewerHasRsvp, true);
        assert.equal(alexDetail.data.viewerCanManage, false);

        // Hold a FOR UPDATE lock on the event row while admitting a 3rd attendee, proving a
        // concurrent PATCH capacity=2 waits on the lock and rejects with 409 instead of overbooking.
        const rsvpTx = await pool.connect();
        try {
          await rsvpTx.query('BEGIN');
          await rsvpTx.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [createdId]);

          const concurrentPatch = call('PATCH', `/events/${createdId}`, {
            token: maya.token,
            body: { capacity: 2 },
          });
          await new Promise((resolve) => setTimeout(resolve, 40));

          await rsvpTx.query('INSERT INTO rsvps (user_id, event_id) VALUES ($1, $2)', [
            guest.user.id,
            createdId,
          ]);
          await rsvpTx.query('COMMIT');

          const patchResult = await concurrentPatch;
          assert.equal(patchResult.status, 409);
          assert.equal(patchResult.data.error.code, 'CAPACITY_BELOW_RSVPS');
        } finally {
          rsvpTx.release();
        }

        // Capacity >= 3 succeeds cleanly.
        const allowedPatch = await call('PATCH', `/events/${createdId}`, {
          token: maya.token,
          body: { capacity: 3 },
        });
        assert.equal(allowedPatch.status, 200);
        assert.equal(allowedPatch.data.capacity, 3);
        assert.equal(allowedPatch.data.rsvpCount, 3);

        // Deleting the event returns 204 and cascades cleanup to all three RSVP rows.
        const deleted = await call('DELETE', `/events/${createdId}`, { token: maya.token });
        assert.deepEqual(deleted, { status: 204, data: null });
        assert.equal((await call('GET', `/events/${createdId}`)).status, 404);

        const remaining = await pool.query(
          'SELECT COUNT(*)::int AS count FROM rsvps WHERE event_id = $1',
          [createdId],
        );
        assert.equal(remaining.rows[0].count, 0);
      },
    );
  },
);
