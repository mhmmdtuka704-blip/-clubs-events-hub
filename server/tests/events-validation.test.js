import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { buildSeedEvents } from '../seeds/events.js';
import { createApp } from '../src/app.js';
import { signToken } from '../src/auth/tokens.js';
import {
  campusToday,
  campusWeekRange,
  isValidCalendarDate,
  isValidWallTime,
  wallTimeToUtcIso,
} from '../src/events/time.js';
import { validateEventFilters, validateEventInput } from '../src/events/validation.js';
import { openApi } from '../src/openapi.js';

const fixedNow = new Date('2026-12-01T08:00:00.000Z');

test('campus time helpers convert wall clock times across winter/summer offsets and Monday–Sunday weeks', () => {
  // Asia/Beirut is UTC+2 in December and UTC+3 in July.
  assert.equal(wallTimeToUtcIso('2026-12-10', '17:00', 'Asia/Beirut'), '2026-12-10T15:00:00.000Z');
  assert.equal(wallTimeToUtcIso('2026-07-10', '17:00', 'Asia/Beirut'), '2026-07-10T14:00:00.000Z');

  // 22:30 UTC is already past midnight (00:30 next day) on campus in Beirut.
  const lateUtc = new Date('2026-12-10T22:30:00.000Z');
  assert.equal(campusToday(lateUtc, 'Asia/Beirut'), '2026-12-11');

  // Sunday 2026-12-06 belongs to the Monday 2026-11-30 .. 2026-12-07 week window.
  assert.deepEqual(campusWeekRange(new Date('2026-12-06T12:00:00.000Z'), 'Asia/Beirut'), {
    start: '2026-11-30',
    end: '2026-12-07',
  });

  assert.equal(isValidCalendarDate('2026-02-29'), false);
  assert.equal(isValidCalendarDate('2028-02-29'), true);
  assert.equal(isValidCalendarDate('2026-04-31'), false);
  assert.equal(isValidWallTime('23:59'), true);
  assert.equal(isValidWallTime('24:00'), false);
});

test('all nine Phase 1 demo seed events satisfy the create validation contract', () => {
  const seeded = buildSeedEvents(['user-alex', 'user-maya'], {
    now: fixedNow,
    timeZone: 'Asia/Beirut',
  });
  assert.equal(seeded.length, 9);
  assert.equal(seeded[0].creator_id, 'user-alex');
  assert.equal(seeded[1].creator_id, 'user-maya');

  for (const row of seeded) {
    const validated = validateEventInput(
      {
        title: row.title,
        summary: row.summary,
        description: row.description,
        clubId: row.club_id,
        category: row.category,
        location: row.location,
        date: row.event_date,
        time: row.event_time,
        capacity: row.capacity,
        bring: row.bring,
      },
      { now: fixedNow, timeZone: 'Asia/Beirut' },
    );
    assert.equal(validated.startsAt, row.starts_at);
  }
});

test('event validation trims strings, counts code points, defaults notes and rejects invalid or server-owned fields', () => {
  const created = validateEventInput(
    {
      title: '  Campus Web Jam 🎉  ',
      summary: '  Build accessible tools together in one afternoon. ',
      description:
        '  Bring an idea or join an existing group to prototype helpful campus web tools.  ',
      clubId: ' tech-collective ',
      category: 'Technology',
      location: '  Innovation Lab  ',
      date: '2026-12-05',
      time: '16:30',
      capacity: 30,
    },
    { now: fixedNow, timeZone: 'Asia/Beirut' },
  );
  assert.equal(created.title, 'Campus Web Jam 🎉');
  assert.deepEqual(created.bring, []);
  assert.equal(created.startsAt, '2026-12-05T14:30:00.000Z');

  assert.deepEqual(
    validateEventInput(
      { location: '  Auditorium B ', capacity: 60, bring: ['  Laptop ', '   '] },
      { partial: true, now: fixedNow },
    ),
    { location: 'Auditorium B', capacity: 60, bring: ['Laptop'] },
  );

  const invalid = {
    id: 'custom-slug',
    creatorId: 'spoofed-user',
    startsAt: '2026-12-05T00:00:00.000Z',
    title: 'Tiny',
    summary: 'Too short',
    description: 'Under twenty chars.',
    clubId: ' ',
    category: 'Unknown',
    location: 'AB',
    date: '2026-02-30',
    time: '25:00',
    capacity: 501,
    bring: Array.from({ length: 11 }, (_, i) => `Note ${i}`),
  };

  assert.throws(
    () => validateEventInput(invalid, { now: fixedNow, timeZone: 'Asia/Beirut' }),
    (err) => {
      assert.equal(err.status, 400);
      assert.equal(err.code, 'VALIDATION_ERROR');
      assert.deepEqual(Object.keys(err.fields).sort(), Object.keys(invalid).sort());
      return true;
    },
  );

  // Valid format date + time that is already in the past marks `fields.date`.
  assert.throws(
    () =>
      validateEventInput(
        {
          title: 'Morning Coffee Chat',
          summary: 'Catch up before classes start.',
          description: 'Stop by the courtyard tables for coffee and conversation before lectures.',
          clubId: 'tech-collective',
          category: 'Technology',
          location: 'Courtyard',
          date: '2026-12-01',
          time: '09:30',
          capacity: 20,
        },
        { now: fixedNow, timeZone: 'Asia/Beirut' },
      ),
    (err) => {
      assert.equal(err.code, 'VALIDATION_ERROR');
      assert.match(err.fields.date, /future/);
      return true;
    },
  );

  for (const badBody of [null, undefined, [], {}, { capacity: '30' }, { title: 'a\0bdef' }]) {
    assert.throws(() => validateEventInput(badBody, { partial: true, now: fixedNow }), {
      code: 'VALIDATION_ERROR',
    });
  }
});

test('filter validation tokenizes multi-word queries and rejects malformed parameters', () => {
  assert.deepEqual(
    validateEventFilters({
      q: '  Workshop   Innovation ',
      club: 'tech-collective',
      category: 'Technology',
      date: '2026-12-05',
      period: 'week',
      mine: 'true',
    }),
    {
      words: ['workshop', 'innovation'],
      club: 'tech-collective',
      category: 'Technology',
      date: '2026-12-05',
      period: 'week',
      mine: true,
    },
  );

  for (const badQuery of [
    { period: 'month' },
    { date: '2026-02-30' },
    { mine: 'yes' },
    { unknown: '1' },
    { q: 'w '.repeat(13) },
  ]) {
    assert.throws(() => validateEventFilters(badQuery), { code: 'VALIDATION_ERROR' });
  }
});

test('OpenAPI documents public/optional-auth event reads, protected writes, filters and response shape', () => {
  const collection = openApi.paths['/events'];
  const item = openApi.paths['/events/{id}'];

  for (const op of [collection.get, item.get]) {
    assert.deepEqual(op.security, [{}, { bearerAuth: [] }]);
  }
  for (const op of [collection.post, item.patch, item.delete]) {
    assert.deepEqual(op.security, [{ bearerAuth: [] }]);
  }

  assert.deepEqual(
    collection.get.parameters.map((param) => param.name),
    ['q', 'club', 'category', 'date', 'period', 'mine'],
  );
  assert.ok(item.patch.responses[409]);
  assert.equal(item.delete.responses[204].content, undefined);
  assert.deepEqual(Object.keys(openApi.components.schemas.Event.properties).sort(), [
    'bring',
    'capacity',
    'category',
    'clubId',
    'creatorId',
    'date',
    'description',
    'id',
    'location',
    'rsvpCount',
    'startsAt',
    'summary',
    'time',
    'title',
    'viewerCanManage',
    'viewerHasRsvp',
  ]);
});

test('HTTP routes enforce mine=true auth, creator permissions and row-locked capacity checks without a live DB', async (t) => {
  const users = new Map([
    ['u-creator', { id: 'u-creator', name: 'Zeid', email: 'zeid@campus.example' }],
    ['u-other', { id: 'u-other', name: 'Maya', email: 'maya@campus.example' }],
  ]);
  const clubsSet = new Set(['tech-collective']);
  const eventsMap = new Map([
    [
      'ev-1',
      {
        id: 'ev-1',
        creatorId: 'u-creator',
        clubId: 'tech-collective',
        title: 'Build your first web experience',
        summary: 'Bring an idea. Leave with a working website.',
        description:
          'Join a practical workshop on turning an idea into a small web experience on campus.',
        category: 'Technology',
        location: 'Innovation Lab',
        date: '2026-12-10',
        time: '17:00',
        startsAt: '2026-12-10T15:00:00.000Z',
        capacity: 10,
        bring: ['Laptop'],
      },
    ],
  ]);
  let bookedCount = 4;

  async function fakeQuery(sql, params = []) {
    if (sql.includes('FROM users WHERE id = $1')) {
      const user = users.get(params[0]);
      return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
    }
    if (sql.includes('to_regclass')) {
      return { rows: [{ exists: true }], rowCount: 1 };
    }
    if (sql.includes('SELECT 1 FROM clubs WHERE id = $1')) {
      return { rows: [], rowCount: clubsSet.has(params[0]) ? 1 : 0 };
    }
    if (sql.includes('FOR UPDATE')) {
      const ev = eventsMap.get(params[0]);
      return { rows: ev ? [{ ...ev }] : [], rowCount: ev ? 1 : 0 };
    }
    if (sql.includes('COUNT(*)::int AS "count" FROM rsvps')) {
      return { rows: [{ count: bookedCount }], rowCount: 1 };
    }
    if (sql.includes('SELECT 1 FROM rsvps WHERE event_id = $1')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('BEGIN') || sql.startsWith('COMMIT') || sql.startsWith('ROLLBACK')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('UPDATE events e')) {
      const current = eventsMap.get(params[0]);
      const updated = { ...current, capacity: params[2] };
      eventsMap.set(current.id, updated);
      return { rows: [updated], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO events')) {
      const created = {
        id: 'ev-2',
        creatorId: params[0],
        clubId: params[1],
        title: params[2],
        summary: params[3],
        description: params[4],
        category: params[5],
        location: params[6],
        date: params[7],
        time: params[8],
        startsAt: params[9],
        capacity: params[10],
        bring: params[11],
      };
      eventsMap.set(created.id, created);
      return { rows: [created], rowCount: 1 };
    }
    if (sql.includes('WHERE e.id = $1')) {
      const ev = eventsMap.get(params[0]);
      return {
        rows: ev ? [{ ...ev, rsvpCount: bookedCount, viewerHasRsvp: false }] : [],
        rowCount: ev ? 1 : 0,
      };
    }
    if (sql.includes('FROM events e')) {
      const list = [...eventsMap.values()]
        .filter((ev) => !sql.includes('e.creator_id =') || params.includes(ev.creatorId))
        .map((ev) => ({ ...ev, rsvpCount: bookedCount, viewerHasRsvp: false }));
      return { rows: list, rowCount: list.length };
    }
    if (sql.startsWith('DELETE FROM events')) {
      const ev = eventsMap.get(params[0]);
      if (ev && ev.creatorId === params[1]) {
        eventsMap.delete(params[0]);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('SELECT 1 FROM events WHERE id = $1')) {
      return { rows: [], rowCount: eventsMap.has(params[0]) ? 1 : 0 };
    }
    throw new Error(`Unexpected SQL in stub: ${sql}`);
  }

  const fakePool = {
    query: fakeQuery,
    connect: async () => ({ query: fakeQuery, release() {} }),
  };
  const config = {
    allowedOrigins: [],
    jwtSecret: 'unit-test-secret-with-at-least-32-bytes!!',
    timeZone: 'Asia/Beirut',
    now: () => fixedNow,
  };
  const creatorToken = await signToken('u-creator', config);
  const otherToken = await signToken('u-other', config);

  const server = createApp({
    pool: fakePool,
    config,
    logger: { info() {}, error() {} },
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const request = async (method, path, { token, body } = {}) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, data: text ? JSON.parse(text) : null };
  };

  // Guest read works; viewerCanManage is false for guests and true for the creator.
  const guestDetail = await request('GET', '/events/ev-1');
  assert.equal(guestDetail.status, 200);
  assert.equal(guestDetail.data.viewerCanManage, false);
  assert.equal(guestDetail.data.rsvpCount, 4);

  const ownerDetail = await request('GET', '/events/ev-1', { token: creatorToken });
  assert.equal(ownerDetail.data.viewerCanManage, true);

  // ?mine=true requires authentication and sets WWW-Authenticate on 401.
  const guestMine = await request('GET', '/events?mine=true');
  assert.equal(guestMine.status, 401);
  assert.equal(guestMine.data.error.code, 'UNAUTHENTICATED');
  assert.equal(guestMine.headers.get('www-authenticate'), 'Bearer');

  const ownerMine = await request('GET', '/events?mine=true', { token: creatorToken });
  assert.equal(ownerMine.status, 200);
  assert.equal(ownerMine.data.items.length, 1);

  // Unknown clubId on POST returns 400 VALIDATION_ERROR on clubId.
  const badClub = await request('POST', '/events', {
    token: creatorToken,
    body: {
      title: 'Evening Sketch Session',
      summary: 'Relaxed figure and architecture sketching.',
      description: 'Bring a sketchbook or pick up paper at the studio door for a guided session.',
      clubId: 'missing-club',
      category: 'Arts & Culture',
      location: 'Fine Arts Room 12',
      date: '2026-12-12',
      time: '18:00',
      capacity: 20,
    },
  });
  assert.equal(badClub.status, 400);
  assert.ok(badClub.data.error.fields.clubId);

  // Non-creator cannot PATCH or DELETE; creator cannot shrink capacity below bookedCount (4).
  const deniedPatch = await request('PATCH', '/events/ev-1', {
    token: otherToken,
    body: { capacity: 15 },
  });
  assert.equal(deniedPatch.status, 403);
  assert.equal(deniedPatch.data.error.code, 'NOT_EVENT_CREATOR');

  const tooSmall = await request('PATCH', '/events/ev-1', {
    token: creatorToken,
    body: { capacity: 3 },
  });
  assert.equal(tooSmall.status, 409);
  assert.equal(tooSmall.data.error.code, 'CAPACITY_BELOW_RSVPS');
  assert.ok(tooSmall.data.error.fields.capacity);

  const validPatch = await request('PATCH', '/events/ev-1', {
    token: creatorToken,
    body: { capacity: 4 },
  });
  assert.equal(validPatch.status, 200);
  assert.equal(validPatch.data.capacity, 4);

  const deniedDelete = await request('DELETE', '/events/ev-1', { token: otherToken });
  assert.equal(deniedDelete.status, 403);

  const deleted = await request('DELETE', '/events/ev-1', { token: creatorToken });
  assert.equal(deleted.status, 204);
  assert.equal((await request('GET', '/events/ev-1')).status, 404);
});
