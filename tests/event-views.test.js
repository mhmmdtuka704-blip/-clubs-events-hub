import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApiClient } from '../src/lib/api.js';
import {
  buildEventsPath,
  cancelEventRsvp,
  createEventRecord,
  deleteEventRecord,
  fetchEventDetailView,
  fetchEventsCatalog,
  isAbortError,
  joinEventRsvp,
  normalizeEventPayload,
  readEventFilters,
  updateEventRecord,
} from '../src/lib/eventApi.js';
import { createSession } from '../src/lib/session.js';

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
}

test('readEventFilters and buildEventsPath preserve URL search/filter keys and reset cleanly', () => {
  const params = new URLSearchParams(
    'q=  web+workshop  &club=tech-collective&category=Technology&period=week&date=2026-12-05&ignored=1',
  );
  const filters = readEventFilters(params);
  assert.deepEqual(filters, {
    q: '  web workshop  ',
    club: 'tech-collective',
    category: 'Technology',
    period: 'week',
    date: '2026-12-05',
  });

  assert.equal(
    buildEventsPath(filters),
    '/events?q=web+workshop&club=tech-collective&category=Technology&period=week&date=2026-12-05',
  );
  assert.equal(buildEventsPath({ mine: true }), '/events?mine=true');
  assert.equal(buildEventsPath(readEventFilters(new URLSearchParams())), '/events');
});

test('fetchEventsCatalog caches clubs across filter changes and propagates AbortController cancellation', async () => {
  const calls = [];
  const client = createApiClient('https://campus.example/api', async (url, init) => {
    calls.push(url);
    if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (url.endsWith('/clubs')) {
      return Response.json({ items: [{ id: 'tech-collective', name: 'Tech Collective' }] });
    }
    return Response.json({ items: [{ id: 'web-workshop', clubId: 'tech-collective' }] });
  });

  const first = await fetchEventsCatalog(
    { q: 'web' },
    { request: client, fallbackRequest: client },
  );
  assert.equal(first.clubs.length, 1);
  assert.equal(first.events.length, 1);
  assert.deepEqual(calls, [
    'https://campus.example/api/events?q=web',
    'https://campus.example/api/clubs',
  ]);

  // Passing cached clubs skips re-fetching `/clubs` when filters change.
  calls.length = 0;
  await fetchEventsCatalog(
    { q: 'web', period: 'week' },
    { request: client, fallbackRequest: client, clubs: first.clubs },
  );
  assert.deepEqual(calls, ['https://campus.example/api/events?q=web&period=week']);

  // Superseded fetches aborted via AbortController are recognized cleanly.
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    fetchEventsCatalog({}, { request: client, fallbackRequest: client, signal: controller.signal }),
    (error) => {
      assert.equal(isAbortError(error, controller.signal), true);
      return true;
    },
  );
});

test('signed-out browsing, missing-event 404, expired-token fallback and authenticated RSVP/cancel journey', async () => {
  const clubs = [
    { id: 'tech-collective', name: 'Tech Collective', category: 'Technology', initials: 'TC' },
    { id: 'sound-society', name: 'Sound Society', category: 'Music', initials: 'SS' },
  ];
  const rsvps = new Set();
  const events = new Map([
    [
      'web-workshop',
      {
        id: 'web-workshop',
        creatorId: 'u-alex',
        clubId: 'tech-collective',
        title: 'Build your first web experience',
        summary: 'Bring an idea. Leave with a working website.',
        description: 'Practical web workshop for campus students.',
        category: 'Technology',
        location: 'Innovation Lab',
        date: '2026-12-10',
        time: '17:00',
        startsAt: '2026-12-10T15:00:00.000Z',
        capacity: 1,
        bring: ['Laptop'],
      },
    ],
    [
      'ai-discussion',
      {
        id: 'ai-discussion',
        creatorId: 'u-alex',
        clubId: 'tech-collective',
        title: 'Let’s talk about AI',
        summary: 'A thoughtful conversation about AI.',
        description: 'Bring your questions for a student-led discussion.',
        category: 'Technology',
        location: 'Innovation Lab',
        date: '2026-12-12',
        time: '16:00',
        startsAt: '2026-12-12T14:00:00.000Z',
        capacity: 30,
        bring: [],
      },
    ],
    [
      'open-mic',
      {
        id: 'open-mic',
        creatorId: 'u-maya',
        clubId: 'sound-society',
        title: 'Friday open mic',
        summary: 'Music and spoken word.',
        description: 'Sign up to perform when you arrive.',
        category: 'Music',
        location: 'Courtyard Stage',
        date: '2026-12-11',
        time: '18:00',
        startsAt: '2026-12-11T16:00:00.000Z',
        capacity: 50,
        bring: [],
      },
    ],
  ]);

  const usersByToken = new Map([
    ['token-maya', { id: 'u-maya', name: 'Maya Haddad', email: 'maya@campus.example' }],
    ['token-alex', { id: 'u-alex', name: 'Alex Morgan', email: 'alex@campus.example' }],
  ]);

  const formatEvent = (event, viewer) => ({
    ...event,
    rsvpCount: [...rsvps].filter((entry) => entry.endsWith(`:${event.id}`)).length,
    viewerHasRsvp: Boolean(viewer && rsvps.has(`${viewer.id}:${event.id}`)),
    viewerCanManage: Boolean(viewer && event.creatorId === viewer.id),
  });

  const apiClient = createApiClient('https://campus.example/api', async (rawUrl, init = {}) => {
    const url = new URL(rawUrl);
    const path = url.pathname.replace(/^\/api/, '');
    const authHeader = init.headers?.Authorization;
    let viewer = null;

    if (authHeader) {
      const token = authHeader.replace(/^Bearer\s+/i, '');
      viewer = usersByToken.get(token) ?? null;
      if (!viewer) {
        return Response.json(
          { error: { code: 'INVALID_TOKEN', message: 'Expired token.' } },
          { status: 401 },
        );
      }
    }

    if (path === '/users/me' && init.method === 'GET') {
      if (!viewer) {
        return Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Sign in.' } },
          { status: 401 },
        );
      }
      return Response.json(viewer);
    }

    if (path === '/auth/login' && init.method === 'POST') {
      return Response.json({ token: 'token-maya', user: usersByToken.get('token-maya') });
    }

    if (path === '/clubs' && init.method === 'GET') {
      return Response.json({ items: clubs });
    }

    if (path === '/events' && init.method === 'GET') {
      const clubFilter = url.searchParams.get('club');
      const items = [...events.values()]
        .filter((ev) => !clubFilter || ev.clubId === clubFilter)
        .map((ev) => formatEvent(ev, viewer));
      return Response.json({ items });
    }

    const rsvpJoinMatch = /^\/events\/([^/]+)\/rsvps$/.exec(path);
    if (rsvpJoinMatch && init.method === 'POST') {
      if (!viewer) {
        return Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Sign in.' } },
          { status: 401 },
        );
      }
      const event = events.get(decodeURIComponent(rsvpJoinMatch[1]));
      if (!event) {
        return Response.json(
          { error: { code: 'EVENT_NOT_FOUND', message: 'Event not found.' } },
          { status: 404 },
        );
      }
      const key = `${viewer.id}:${event.id}`;
      if (rsvps.has(key)) {
        return Response.json(
          { error: { code: 'ALREADY_RSVPED', message: 'You already have a place.' } },
          { status: 409 },
        );
      }
      const booked = [...rsvps].filter((entry) => entry.endsWith(`:${event.id}`)).length;
      if (booked >= event.capacity) {
        return Response.json(
          { error: { code: 'EVENT_FULL', message: 'This event is full.' } },
          { status: 409 },
        );
      }
      rsvps.add(key);
      return Response.json({ id: 'rsvp-1', eventId: event.id }, { status: 201 });
    }

    const rsvpCancelMatch = /^\/events\/([^/]+)\/rsvps\/me$/.exec(path);
    if (rsvpCancelMatch && init.method === 'DELETE') {
      if (!viewer) {
        return Response.json(
          { error: { code: 'UNAUTHENTICATED', message: 'Sign in.' } },
          { status: 401 },
        );
      }
      rsvps.delete(`${viewer.id}:${decodeURIComponent(rsvpCancelMatch[1])}`);
      return new Response(null, { status: 204 });
    }

    const detailMatch = /^\/events\/([^/]+)$/.exec(path);
    if (detailMatch && init.method === 'GET') {
      const event = events.get(decodeURIComponent(detailMatch[1]));
      if (!event) {
        return Response.json(
          { error: { code: 'EVENT_NOT_FOUND', message: 'Event not found.' } },
          { status: 404 },
        );
      }
      return Response.json(formatEvent(event, viewer));
    }

    throw new Error(`Unhandled route in test: ${init.method} ${path}`);
  });

  // 1. Visitor with an expired token stored in localStorage still loads public Event Details,
  //    and the session automatically transitions to signed-out ('expired').
  const storage = memoryStorage({ 'campus-session': 'expired-jwt' });
  const session = createSession({ request: apiClient, storage });
  const expiredGuestView = await fetchEventDetailView('web-workshop', {
    request: session.request,
    fallbackRequest: apiClient,
  });
  assert.equal(session.getState().status, 'anonymous');
  assert.equal(session.getState().reason, 'expired');
  assert.equal(expiredGuestView.event.viewerHasRsvp, false);
  assert.equal(expiredGuestView.event.viewerCanManage, false);
  assert.equal(expiredGuestView.club.name, 'Tech Collective');
  assert.deepEqual(
    expiredGuestView.related.map((item) => item.id),
    ['ai-discussion'],
  );

  // 2. Missing event ID rejects with 404 EVENT_NOT_FOUND for the NotFound page.
  await assert.rejects(
    fetchEventDetailView('no-such-event', {
      request: session.request,
      fallbackRequest: apiClient,
    }),
    { status: 404, code: 'EVENT_NOT_FOUND' },
  );

  // 3. Authenticated RSVP journey: login -> join -> refresh -> full check -> cancel -> refresh.
  const loginResult = await session.login({ email: 'maya@campus.example', password: 'secret' });
  assert.equal(loginResult.ok, true);

  await joinEventRsvp(session.request, 'web-workshop');

  // Simulate a full page reload with a brand-new session reading the persisted token.
  const reloadedSession = createSession({ request: apiClient, storage });
  await reloadedSession.bootstrap();
  const bookedView = await fetchEventDetailView('web-workshop', {
    request: reloadedSession.request,
    fallbackRequest: apiClient,
  });
  assert.equal(bookedView.event.rsvpCount, 1);
  assert.equal(bookedView.event.viewerHasRsvp, true);
  assert.equal(bookedView.event.viewerCanManage, false);

  // Capacity is 1, so another signed-in user sees EVENT_FULL (409) when trying to join.
  const alexSession = createSession({
    request: apiClient,
    storage: memoryStorage({ 'campus-session': 'token-alex' }),
  });
  await alexSession.bootstrap();
  await assert.rejects(joinEventRsvp(alexSession.request, 'web-workshop'), {
    status: 409,
    code: 'EVENT_FULL',
  });

  // Creator (`alex`) sees server-driven `viewerCanManage: true` on `web-workshop`.
  const creatorView = await fetchEventDetailView('web-workshop', {
    request: alexSession.request,
    fallbackRequest: apiClient,
  });
  assert.equal(creatorView.event.viewerCanManage, true);

  // Maya cancels her RSVP and the refreshed count returns to 0.
  await cancelEventRsvp(reloadedSession.request, 'web-workshop');
  const afterCancel = await fetchEventDetailView('web-workshop', {
    request: reloadedSession.request,
    fallbackRequest: apiClient,
  });
  assert.equal(afterCancel.event.rsvpCount, 0);
  assert.equal(afterCancel.event.viewerHasRsvp, false);
});

test('normalizeEventPayload and shared event mutation helpers send the contracted payloads', async () => {
  const captured = [];
  const fakeRequest = async (path, options) => {
    captured.push({ path, ...options });
    return options.method === 'DELETE' ? undefined : { id: 'ev-99', ...options.body };
  };

  const formValues = {
    title: '  Design Critique  ',
    summary: '  Share work in progress with peers.  ',
    description: '  Bring sketches or prototypes for friendly peer feedback over tea. ',
    clubId: 'creative-studio',
    category: 'Arts & Culture',
    location: '  Studio A ',
    date: '2026-12-15',
    time: '15:30',
    capacity: '25',
    bring: '  Sketchbook \n\n Pen or pencil  ',
  };

  assert.deepEqual(normalizeEventPayload(formValues), {
    title: 'Design Critique',
    summary: 'Share work in progress with peers.',
    description: 'Bring sketches or prototypes for friendly peer feedback over tea.',
    clubId: 'creative-studio',
    category: 'Arts & Culture',
    location: 'Studio A',
    date: '2026-12-15',
    time: '15:30',
    capacity: 25,
    bring: ['Sketchbook', 'Pen or pencil'],
  });

  await createEventRecord(fakeRequest, formValues);
  await updateEventRecord(fakeRequest, 'ev/special', { ...formValues, bring: ['Updated note'] });
  await deleteEventRecord(fakeRequest, 'ev/special');

  assert.equal(captured[0].method, 'POST');
  assert.equal(captured[0].path, '/events');
  assert.equal(captured[0].body.capacity, 25);
  assert.equal(captured[1].method, 'PATCH');
  assert.equal(captured[1].path, '/events/ev%2Fspecial');
  assert.deepEqual(captured[1].body.bring, ['Updated note']);
  assert.equal(captured[2].method, 'DELETE');
  assert.equal(captured[2].path, '/events/ev%2Fspecial');
});
