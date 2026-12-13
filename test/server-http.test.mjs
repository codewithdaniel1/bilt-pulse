import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { createPulseServer, readConfig } from '../server.mjs';

function send(server, path, { host = 'localhost:45454', method = 'GET', cookie, body } = {}) {
  return new Promise((resolve) => {
    const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    request.url = path;
    request.method = method;
    request.headers = { host, origin: 'http://localhost:45454', ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }) };
    const headers = {};
    const response = {
      headersSent: false,
      setHeader(name, value) { headers[name.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.status = status; this.headersSent = true; for (const [name, value] of Object.entries(values)) this.setHeader(name, value); },
      end(bytes) { resolve({ status: this.status, headers, bytes, data: () => JSON.parse(bytes) }); },
    };
    server.emit('request', request, response);
  });
}

test('HTTP routes keep authentication private and canonicalize the loopback page', async (t) => {
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:', BILT_MEMBER_ENABLED: '1' }), { skipDemoOrders: true });
  t.after(() => server.emit('close'));
  const alias = await send(server, '/?view=customer', { host: '127.0.0.1:45454' });
  assert.equal(alias.status, 303);
  assert.equal(alias.headers.location, 'http://localhost:45454/?view=customer');
  assert.equal((await send(server, '/api/state', { host: '127.0.0.1:45454' })).status, 403);
  assert.equal((await send(server, '/api/merchants/research')).status, 401);
  const state = await send(server, '/api/state');
  assert.match(state.headers['set-cookie'], /HttpOnly; SameSite=Lax/);
  const cookie = state.headers['set-cookie'].split(';')[0];
  const connect = await send(server, '/api/member/connect', { method: 'POST', body: {}, cookie });
  assert.equal(connect.status, 200);
  const redirect = new URL(connect.data().redirect);
  assert.equal(redirect.hostname, 'www.bilt.com');
  assert.equal(redirect.searchParams.get('redirect_uri'), 'http://localhost:45454/callback');
  assert.doesNotMatch(JSON.stringify(connect.data()), /access_token|refresh_token|verifier/);
  const callback = await send(server, '/callback?state=invalid&code=invalid', { cookie });
  assert.equal(callback.status, 303);
  assert.match(callback.headers.location, /bilt_reason=expired/);
});

test('menu photo routes return same-origin image bytes with a restrictive policy', async (t) => {
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:' }), { skipDemoOrders: true });
  t.after(() => server.emit('close'));
  const response = await send(server, '/item-espresso.webp');
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-type'], 'image/webp');
  assert.equal(response.bytes.toString('ascii', 0, 4), 'RIFF');
  assert.match(response.headers['content-security-policy'], /img-src 'self'/);
  assert.equal((await send(server, '/unknown-photo.webp')).status, 404);
  assert.equal((await send(server, '/menu-images/invalid.svg')).status, 404);
});
