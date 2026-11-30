import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, createApiClient } from '../src/lib/api.js';
import { createSession, SESSION_STORAGE_KEY } from '../src/lib/session.js';

const ada = { id: 'u1', name: 'Ada Lovelace', email: 'ada@campus.test' };

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

// A fake API behind the real shared client, so the tests also cover how the client builds
// requests (bearer header, JSON body) and how it reports errors.
function fakeApi(handler) {
  const calls = [];
  const fetcher = async (url, init) => {
    const call = {
      method: init.method,
      path: url.replace(/^\/api/, ''),
      auth: init.headers.Authorization,
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const result = await handler(call);
    if (result === 'network') throw new TypeError('Failed to fetch');
    const [status, body] = result;
    return {
      status,
      ok: status < 400,
      json: async () => {
        if (body === undefined) throw new SyntaxError('no body');
        return body;
      },
    };
  };
  return { calls, request: createApiClient('/api', fetcher) };
}

const problem = (status, code, message, fields) => [
  status,
  { error: { code, message, ...(fields ? { fields } : {}) } },
];

test('without a stored token the session starts anonymous and makes no request', async () => {
  const api = fakeApi(() => assert.fail('no request expected'));
  const session = createSession({ request: api.request, storage: memoryStorage() });
  assert.equal(session.getState().status, 'anonymous');
  await session.bootstrap();
  assert.equal(api.calls.length, 0);
});

test('a stored token is checked with GET /users/me and restores the user after a reload', async () => {
  const api = fakeApi(() => [200, ada]);
  const session = createSession({
    request: api.request,
    storage: memoryStorage({ [SESSION_STORAGE_KEY]: 'saved-token' }),
  });
  assert.equal(session.getState().status, 'loading');
  await Promise.all([session.bootstrap(), session.bootstrap()]);
  assert.equal(api.calls.length, 1, 'concurrent bootstraps share one request');
  assert.deepEqual(api.calls[0], {
    method: 'GET',
    path: '/users/me',
    auth: 'Bearer saved-token',
    body: undefined,
  });
  assert.equal(session.getState().status, 'authenticated');
  assert.deepEqual(session.getState().user, ada);
});

test('a rejected or expired token is cleared and the reason is "expired"', async () => {
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: 'old-token' });
  const api = fakeApi(() => problem(401, 'INVALID_TOKEN', 'Your session is invalid.'));
  const session = createSession({ request: api.request, storage });
  await session.bootstrap();
  assert.deepEqual(
    { status: session.getState().status, reason: session.getState().reason },
    { status: 'anonymous', reason: 'expired' },
  );
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
});

test('an unreachable or failing API keeps the token and allows a retry', async () => {
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: 'saved-token' });
  let mode = 'network';
  const api = fakeApi(() =>
    mode === 'network' ? 'network' : mode === 'down' ? [503, {}] : [200, ada],
  );
  const session = createSession({ request: api.request, storage });
  await session.bootstrap();
  assert.equal(session.getState().status, 'unavailable');
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), 'saved-token');

  mode = 'down';
  await session.retry();
  assert.equal(session.getState().status, 'unavailable', 'a 5xx is not proof the token is bad');
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), 'saved-token');

  mode = 'up';
  await session.retry();
  assert.equal(session.getState().status, 'authenticated');
});

test('register sends the form fields, stores the token and signs the user in', async () => {
  const storage = memoryStorage();
  const api = fakeApi(() => [201, { token: 'new-token', user: ada }]);
  const session = createSession({ request: api.request, storage });
  const result = await session.register({
    name: 'Ada Lovelace',
    email: 'ada@campus.test',
    password: 'Secret123',
    confirmPassword: 'Secret123',
    unrelated: 'ignored',
  });
  assert.deepEqual(result, { ok: true, user: ada });
  assert.deepEqual(api.calls[0].body, {
    name: 'Ada Lovelace',
    email: 'ada@campus.test',
    password: 'Secret123',
    confirmPassword: 'Secret123',
  });
  assert.equal(api.calls[0].auth, undefined);
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), 'new-token');
  assert.equal(session.getState().status, 'authenticated');
});

test('duplicate email and validation errors come back with per-field messages', async () => {
  const api = fakeApi(() =>
    problem(409, 'EMAIL_TAKEN', 'An account with this email already exists.', {
      email: 'An account with this email already exists.',
    }),
  );
  const session = createSession({ request: api.request, storage: memoryStorage() });
  const result = await session.register({ name: 'Ada', email: ada.email, password: 'x' });
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  assert.equal(result.code, 'EMAIL_TAKEN');
  assert.deepEqual(result.fields, { email: 'An account with this email already exists.' });
  assert.equal(session.getState().status, 'anonymous');
});

test('invalid credentials are reported without touching the session or the stored token', async () => {
  const api = fakeApi(() => problem(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.'));
  const session = createSession({ request: api.request, storage: memoryStorage() });
  const result = await session.login({ email: ada.email, password: 'wrong' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_CREDENTIALS');
  assert.equal(result.sessionLost, false);
  assert.equal(result.error, 'Email or password is incorrect.');
  assert.equal(session.getState().reason, null);
});

test('an unreachable API gives a plain message instead of throwing', async () => {
  const session = createSession({
    request: fakeApi(() => 'network').request,
    storage: memoryStorage(),
  });
  const result = await session.login({ email: ada.email, password: 'Secret123' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'NETWORK_ERROR');
  assert.match(result.error, /couldn’t reach the server/);
});

test('an invalid success response does not sign anyone in', async () => {
  const session = createSession({
    request: fakeApi(() => [200, { user: ada }]).request,
    storage: memoryStorage(),
  });
  const result = await session.login({ email: ada.email, password: 'Secret123' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_RESPONSE');
  assert.equal(session.getState().status, 'anonymous');
});

test('a double submit sends one request and both callers get the same result', async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const api = fakeApi(async () => {
    await gate;
    return [200, { token: 't', user: ada }];
  });
  const session = createSession({ request: api.request, storage: memoryStorage() });
  const first = session.login({ email: ada.email, password: 'Secret123' });
  const second = session.login({ email: ada.email, password: 'Secret123' });
  release();
  assert.strictEqual(await first, await second);
  assert.equal(api.calls.length, 1);
  // Once finished, a new attempt is allowed again.
  await session.login({ email: ada.email, password: 'Secret123' });
  assert.equal(api.calls.length, 2);
});

test('logout forgets the token and records why', async () => {
  const storage = memoryStorage();
  const session = createSession({
    request: fakeApi(() => [200, { token: 't', user: ada }]).request,
    storage,
  });
  await session.login({ email: ada.email, password: 'Secret123' });
  session.logout();
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
  assert.deepEqual(
    {
      status: session.getState().status,
      reason: session.getState().reason,
      user: session.getState().user,
    },
    { status: 'anonymous', reason: 'signed-out', user: null },
  );
});

test('updating the profile sends the bearer token and replaces the user', async () => {
  const api = fakeApi((call) =>
    call.path === '/auth/login'
      ? [200, { token: 't1', user: ada }]
      : [200, { ...ada, name: 'Ada King' }],
  );
  const session = createSession({ request: api.request, storage: memoryStorage() });
  await session.login({ email: ada.email, password: 'Secret123' });
  const result = await session.updateProfile({ name: 'Ada King', email: ada.email, extra: 1 });
  assert.equal(result.ok, true);
  assert.equal(api.calls[1].method, 'PATCH');
  assert.equal(api.calls[1].auth, 'Bearer t1');
  assert.deepEqual(api.calls[1].body, { name: 'Ada King', email: ada.email });
  assert.equal(session.getState().user.name, 'Ada King');
});

test('a profile update rejected by the server leaves the user unchanged', async () => {
  const api = fakeApi((call) =>
    call.path === '/auth/login'
      ? [200, { token: 't1', user: ada }]
      : problem(409, 'EMAIL_TAKEN', 'Taken.', { email: 'Taken.' }),
  );
  const session = createSession({ request: api.request, storage: memoryStorage() });
  await session.login({ email: ada.email, password: 'Secret123' });
  const result = await session.updateProfile({ name: 'Ada', email: 'other@campus.test' });
  assert.equal(result.code, 'EMAIL_TAKEN');
  assert.deepEqual(session.getState().user, ada);
  assert.equal(session.getState().status, 'authenticated');
});

test('a profile update with an expired token clears the credentials', async () => {
  const storage = memoryStorage();
  const api = fakeApi((call) =>
    call.path === '/auth/login'
      ? [200, { token: 't1', user: ada }]
      : problem(401, 'INVALID_TOKEN', 'Your session is invalid.'),
  );
  const session = createSession({ request: api.request, storage });
  await session.login({ email: ada.email, password: 'Secret123' });
  const result = await session.updateProfile({ name: 'Ada King' });
  assert.equal(result.sessionLost, true);
  assert.equal(session.getState().status, 'anonymous');
  assert.equal(session.getState().reason, 'expired');
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
});

test('deleting the account needs the password and ends the session only on success', async () => {
  const storage = memoryStorage();
  let attempt = 0;
  const api = fakeApi((call) => {
    if (call.path === '/auth/login') return [200, { token: 't1', user: ada }];
    attempt += 1;
    if (attempt === 1) return problem(403, 'INCORRECT_PASSWORD', 'The password is incorrect.');
    if (attempt === 2)
      return problem(409, 'ACCOUNT_HAS_DEPENDENCIES', 'Remove the clubs and events you manage.');
    return [204];
  });
  const session = createSession({ request: api.request, storage });
  await session.login({ email: ada.email, password: 'Secret123' });

  const wrong = await session.deleteAccount('nope');
  assert.equal(wrong.code, 'INCORRECT_PASSWORD');
  assert.equal(wrong.sessionLost, false, 'a wrong password must not sign the user out');
  assert.equal(session.getState().status, 'authenticated');

  const blocked = await session.deleteAccount('Secret123');
  assert.equal(blocked.code, 'ACCOUNT_HAS_DEPENDENCIES');
  assert.equal(session.getState().status, 'authenticated');

  const done = await session.deleteAccount('Secret123');
  assert.deepEqual(done, { ok: true });
  assert.deepEqual(api.calls.at(-1), {
    method: 'DELETE',
    path: '/users/me',
    auth: 'Bearer t1',
    body: { password: 'Secret123' },
  });
  assert.equal(session.getState().status, 'anonymous');
  assert.equal(session.getState().reason, 'deleted');
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
});

test('account actions while signed out fail locally without a request', async () => {
  const api = fakeApi(() => assert.fail('no request expected'));
  const session = createSession({ request: api.request, storage: memoryStorage() });
  assert.equal((await session.updateProfile({ name: 'Ada' })).sessionLost, true);
  assert.equal((await session.deleteAccount('x')).sessionLost, true);
  assert.equal(api.calls.length, 0);
});

test('session.request adds the token and clears an expired session for other features', async () => {
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: 'saved-token' });
  let expired = false;
  const api = fakeApi((call) => {
    if (call.path === '/users/me') return [200, ada];
    return expired ? problem(401, 'INVALID_TOKEN', 'Expired.') : [200, { ok: true }];
  });
  const session = createSession({ request: api.request, storage });
  await session.bootstrap();
  await session.request('/events', { method: 'POST', body: { title: 'x' } });
  assert.equal(api.calls.at(-1).auth, 'Bearer saved-token');

  expired = true;
  await assert.rejects(session.request('/events'), (error) => error instanceof ApiError);
  assert.equal(session.getState().status, 'anonymous');
  assert.equal(session.getState().reason, 'expired');
});

test('a slow bootstrap result cannot overwrite a login made in the meantime', async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const api = fakeApi(async (call) => {
    if (call.path === '/users/me') {
      await gate;
      return problem(401, 'INVALID_TOKEN', 'Your session is invalid.');
    }
    return [200, { token: 'fresh', user: ada }];
  });
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: 'stale' });
  const session = createSession({ request: api.request, storage });
  const booting = session.bootstrap();
  await session.login({ email: ada.email, password: 'Secret123' });
  release();
  await booting;
  assert.equal(session.getState().status, 'authenticated');
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), 'fresh');
});

test('storage that throws falls back to memory for the page lifetime', async () => {
  const broken = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
    removeItem() {
      throw new Error('blocked');
    },
  };
  const api = fakeApi((call) =>
    call.path === '/auth/login' ? [200, { token: 't1', user: ada }] : [200, ada],
  );
  const session = createSession({ request: api.request, storage: broken });
  assert.equal(session.getState().status, 'anonymous');
  await session.login({ email: ada.email, password: 'Secret123' });
  assert.equal(session.getState().status, 'authenticated');
  session.logout();
  assert.equal(session.getState().status, 'anonymous');
});

test('another tab signing out or in is picked up from storage', async () => {
  const storage = memoryStorage({ [SESSION_STORAGE_KEY]: 'tab-token' });
  const api = fakeApi(() => [200, ada]);
  const session = createSession({ request: api.request, storage });
  await session.bootstrap();

  storage.removeItem(SESSION_STORAGE_KEY);
  await session.syncFromStorage();
  assert.equal(session.getState().status, 'anonymous');

  storage.setItem(SESSION_STORAGE_KEY, 'other-token');
  await session.syncFromStorage();
  assert.equal(session.getState().status, 'authenticated');
  assert.equal(api.calls.at(-1).auth, 'Bearer other-token');
});

test('subscribers are notified of every change and can unsubscribe', async () => {
  const session = createSession({
    request: fakeApi(() => [200, { token: 't', user: ada }]).request,
    storage: memoryStorage(),
  });
  let notifications = 0;
  const stop = session.subscribe(() => (notifications += 1));
  await session.login({ email: ada.email, password: 'Secret123' });
  assert.ok(notifications >= 1);
  const before = notifications;
  stop();
  session.logout();
  assert.equal(notifications, before);
});
