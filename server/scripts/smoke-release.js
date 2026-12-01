import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const [url, frontend] = process.argv.slice(2);
if (!url || !frontend) {
  console.error('Usage: node server/scripts/smoke-release.js API_URL FRONTEND_URL');
  process.exit(1);
}

const api = url.replace(/\/$/, '');
assert.equal(new URL(api).pathname, '/api');
const origin = new URL(frontend).origin;
const id = randomUUID();
const password = 'Aa1!' + randomUUID();
const temporary = [];

async function call(method, path, expected, { token, body } = {}) {
  const response = await fetch(api + path, {
    method,
    headers: {
      Origin: origin,
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  assert.equal(response.status, expected, `${method} ${path}`);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  return response.status === 204 ? undefined : response;
}

async function json(...args) {
  return (await call(...args)).json();
}

async function register(role) {
  const credentials = { email: `${role}-${id}@campus.example`, password };
  const account = await json('POST', '/auth/register', 201, {
    body: { ...credentials, name: `Smoke ${role}`, confirmPassword: password },
  });
  temporary.unshift(() =>
    call('DELETE', '/users/me', 204, { token: account.token, body: { password } }),
  );
  const login = await json('POST', '/auth/login', 200, { body: credentials });
  assert.equal(login.user.id, account.user.id);
  return login.token;
}

try {
  const page = await fetch(frontend, { signal: AbortSignal.timeout(90_000) });
  assert.equal(page.status, 200);
  const html = await page.text();
  const module = html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/)?.[1];
  assert.ok(module, 'The published page should reference the built app.');
  const app = await fetch(new URL(module, page.url), { signal: AbortSignal.timeout(30_000) });
  assert.equal(app.status, 200);
  assert.ok((await app.text()).includes(api), 'The frontend must point to this API.');
  console.info('Frontend and configured API URL passed.');

  assert.equal((await json('GET', '/health', 200)).status, 'ok');
  const spec = await json('GET', '/openapi.json', 200);
  assert.ok(spec.paths['/events'] && spec.components.securitySchemes.bearerAuth);
  assert.match(await (await call('GET', '/docs/', 200)).text(), /Swagger UI/);
  console.info('Database health, OpenAPI and Swagger passed.');

  const owner = await register('owner');
  const attendee = await register('attendee');
  const club = await json('POST', '/clubs', 201, {
    token: owner,
    body: {
      name: 'Deployment smoke club',
      initials: 'SC',
      category: 'Technology',
      members: 2,
      tagline: 'Temporary release check',
      description: 'Temporary profile for the deployment smoke check.',
      contact: 'smoke@campus.example',
      founded: 2020,
    },
  });
  const clubPath = `/clubs/${club.id}`;
  temporary.unshift(() => call('DELETE', clubPath, 204, { token: owner }));
  assert.equal((await json('GET', clubPath, 200)).id, club.id);

  const date = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const event = await json('POST', '/events', 201, {
    token: owner,
    body: {
      title: 'Deployment smoke event',
      summary: 'Temporary release check',
      description: 'Temporary event for the deployment smoke check.',
      category: 'Technology',
      clubId: club.id,
      location: 'Campus Library',
      date,
      time: '16:00',
      capacity: 2,
      bring: [],
    },
  });
  const path = `/events/${event.id}`;
  temporary.unshift(() => call('DELETE', path, 204, { token: owner }));
  assert.equal((await json('GET', path, 200, { token: owner })).viewerCanManage, true);
  const denied = await json('PATCH', path, 403, { token: attendee, body: { title: 'Denied' } });
  assert.ok(denied.error.code);
  await call('PATCH', path, 200, { token: owner, body: { location: 'Campus Lab' } });
  assert.equal((await json('GET', path, 200)).location, 'Campus Lab');
  await call('POST', `${path}/rsvps`, 201, { token: attendee });
  const booked = await json('GET', path, 200, { token: attendee });
  assert.equal(booked.rsvpCount, 1);
  assert.equal(booked.viewerHasRsvp, true);
  const dashboard = await json('GET', '/users/me/rsvps', 200, { token: attendee });
  assert.ok(dashboard.items.some((rsvp) => rsvp.eventId === event.id));
  await call('DELETE', `${path}/rsvps/me`, 204, { token: attendee });
  assert.equal((await json('GET', path, 200)).rsvpCount, 0);
  console.info('Two-account login, club, event, creator check and RSVP persistence passed.');
} finally {
  for (const clean of temporary) {
    try {
      await clean();
    } catch (error) {
      process.exitCode = 1;
      console.error('Could not remove a temporary smoke-test record:', error.message);
    }
  }
  if (temporary.length && !process.exitCode) console.info('Temporary test records removed.');
}
