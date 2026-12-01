import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';

const allowedOrigin = 'http://localhost:5173';
const logger = { info() {}, error() {} };

async function serve(t, query = async () => {}) {
  const config = { allowedOrigins: [allowedOrigin] };
  const server = createApp({ pool: { query }, config, logger }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('configuration validates origins, ports, time zone and the signing secret', () => {
  const env = {
    DATABASE_URL: 'postgresql://example:dummy@localhost/campus',
    JWT_SECRET: 'test value only for config validation',
  };
  const config = readConfig(env);
  assert.equal(config.port, 3001);
  assert.equal(config.timeZone, 'Asia/Beirut');
  assert.throws(() => readConfig({ ...env, PORT: 'abc' }), /PORT/);
  assert.throws(() => readConfig({ ...env, CLIENT_ORIGINS: '*' }), /CLIENT_ORIGINS/);
  assert.throws(
    () => readConfig({ ...env, CLIENT_ORIGINS: 'https://example.com/path' }),
    /CLIENT_ORIGINS/,
  );
  assert.throws(() => readConfig({ ...env, APP_TIME_ZONE: 'nowhere' }), /APP_TIME_ZONE/);
  assert.throws(() => readConfig({ ...env, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(
    () => readConfig({ ...env, DATABASE_URL: 'postgresql://localhost' }),
    /DATABASE_URL/,
  );
});

test('health runs a database probe without disclosing its connection details', async (t) => {
  let shouldFail = false;
  const url = await serve(t, async (sql) => {
    assert.equal(sql, 'SELECT 1');
    if (shouldFail) throw new Error('private pool detail');
  });
  const ready = await fetch(`${url}/api/health`);
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { status: 'ok' });
  shouldFail = true;
  const unavailable = await fetch(`${url}/api/health`);
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), {
    error: { code: 'DATABASE_UNAVAILABLE', message: 'The database is unavailable.' },
  });
});

test('Swagger UI serves its OpenAPI document and describes bearer auth', async (t) => {
  const url = await serve(t);
  const ui = await fetch(`${url}/api/docs/`);
  assert.equal(ui.status, 200);
  assert.match(await ui.text(), /Swagger UI/);
  const initializer = await fetch(`${url}/api/docs/swagger-ui-init.js`);
  assert.equal(initializer.status, 200);
  assert.match(await initializer.text(), /\/api\/openapi\.json/);
  const response = await fetch(`${url}/api/openapi.json`);
  assert.equal(response.status, 200);
  const spec = await response.json();
  assert.equal(
    spec.paths['/health'].get.responses[503].description,
    'The API could not reach the database.',
  );
  assert.equal(spec.components.securitySchemes.bearerAuth.scheme, 'bearer');
});

test('CORS permits the configured frontend and its bearer token preflight', async (t) => {
  const url = await serve(t);
  const allowed = await fetch(`${url}/api/health`, {
    method: 'OPTIONS',
    headers: {
      Origin: allowedOrigin,
      'Access-Control-Request-Method': 'PATCH',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), allowedOrigin);
  assert.match(allowed.headers.get('access-control-allow-headers'), /authorization/i);
  const blocked = await fetch(`${url}/api/health`, {
    headers: { Origin: 'https://other.example' },
  });
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);
  await blocked.text();
});

test('invalid JSON, oversized bodies and unknown paths return the shared error shape', async (t) => {
  const url = await serve(t);
  const malformed = await fetch(`${url}/api/missing`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"broken"',
  });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, 'INVALID_JSON');

  const large = await fetch(`${url}/api/missing`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entry: 'x'.repeat(65536) }),
  });
  assert.equal(large.status, 413);
  assert.equal((await large.json()).error.code, 'BODY_TOO_LARGE');

  const missing = await fetch(`${url}/api/missing`);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error.code, 'NOT_FOUND');
});
