import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError, createApiClient } from '../src/lib/api.js';

test('API client joins the configured base, posts JSON and forwards bearer auth and abort signals', async () => {
  const signal = new AbortController().signal;
  const request = createApiClient('https://campus.example/api/', async (url, init) => {
    assert.equal(url, 'https://campus.example/api/events');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer test-token');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.equal(init.signal, signal);
    assert.deepEqual(JSON.parse(init.body), { title: 'Workshop' });
    return Response.json({ id: 'new-event' }, { status: 201 });
  });
  assert.deepEqual(
    await request('/events', {
      method: 'POST',
      token: 'test-token',
      signal,
      body: { title: 'Workshop' },
    }),
    { id: 'new-event' },
  );
  await assert.rejects(request('//bad.example/path'), /Use an API path/);
});

test('API client supports empty deletes and preserves field errors', async () => {
  const remove = createApiClient('/api', async () => new Response(null, { status: 204 }));
  assert.equal(await remove('/events/workshop', { method: 'DELETE' }), undefined);

  const invalid = createApiClient('/api', async () =>
    Response.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Fix the form.',
          fields: { title: 'Required.' },
        },
      },
      { status: 400 },
    ),
  );
  await assert.rejects(invalid('/events'), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 400);
    assert.equal(error.code, 'VALIDATION_ERROR');
    assert.deepEqual(error.fields, { title: 'Required.' });
    return true;
  });
});

test('API client distinguishes an unavailable service from cancelled and malformed responses', async () => {
  const offline = createApiClient('/api', async () => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(offline('/events'), { code: 'NETWORK_ERROR', status: 0 });

  const cancelled = createApiClient('/api', async () => {
    throw new DOMException('Cancelled', 'AbortError');
  });
  await assert.rejects(cancelled('/events'), { name: 'AbortError' });

  const html = createApiClient('/api', async () => new Response('<html/>'));
  await assert.rejects(html('/events'), { code: 'INVALID_RESPONSE', status: 200 });
});
