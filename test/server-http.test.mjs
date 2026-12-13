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

test('merchant analytics sign-in returns to the dashboard with callback diagnostics intact', async (t) => {
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:', BILT_MEMBER_ENABLED: '1' }), { skipDemoOrders: true });
  t.after(() => server.emit('close'));
  const state = await send(server, '/api/state');
  const cookie = state.headers['set-cookie'].split(';')[0];
  await send(server, '/api/merchant/access', { method: 'POST', body: {}, cookie });
  await send(server, '/api/member/connect', { method: 'POST', body: { returnTo: 'merchant-analytics' }, cookie });
  const callback = await send(server, '/callback?state=invalid&code=invalid', { cookie });
  const redirect = new URL(callback.headers.location, 'http://localhost:45454');
  assert.equal(redirect.searchParams.get('view'), 'merchant');
  assert.equal(redirect.searchParams.get('panel'), 'analytics');
  assert.equal(redirect.searchParams.get('bilt_reason'), 'expired');
});

test('first Bilt research publishes all shop details in one response', async (t) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/token$/);
    return Response.json({ access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600 });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const release = new Map();
  const shops = [0, 1].map((id) => ({ id: `shop-${id}`, name: `Shop ${id}`, source: 'bilt_mcp',
    address: `${id} Main St, New York, NY`, website: `https://shop${id}.example` }));
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:', BILT_MEMBER_ENABLED: '1', STRING_API_KEY: 'test-key' }), {
    skipDemoOrders: true,
    checkBiltHqMerchants: async () => ({ biltStatus: 'ok', merchants: shops }),
    fetch: async (url, options) => {
      if (url.endsWith('/search')) return Response.json({ places: [] });
      const website = JSON.parse(options.body).url;
      return new Promise((resolve) => release.set(website, () => resolve(Response.json({ markdown: 'Latte $4.50' }))));
    },
  });
  t.after(() => server.emit('close'));
  const state = await send(server, '/api/state');
  const cookie = state.headers['set-cookie'].split(';')[0];
  const connect = await send(server, '/api/member/connect', { method: 'POST', body: {}, cookie });
  const oauthState = new URL(connect.data().redirect).searchParams.get('state');
  assert.equal((await send(server, `/callback?state=${oauthState}&code=test-code`, { cookie })).status, 303);
  assert.equal((await send(server, '/api/merchants/research', { method: 'POST', body: {}, cookie })).status, 202);
  await new Promise(setImmediate);
  assert.equal(release.size, 2);
  assert.deepEqual((await send(server, '/api/merchants/research', { cookie })).data().shops, []);
  release.get('https://shop0.example/')();
  await new Promise(setImmediate);
  const midway = (await send(server, '/api/merchants/research', { cookie })).data();
  assert.equal(midway.completed, 1);
  assert.deepEqual(midway.shops, []);
  release.get('https://shop1.example/')();
  await new Promise(setImmediate);
  const done = (await send(server, '/api/merchants/research', { cookie })).data();
  assert.equal(done.status, 'complete');
  assert.deepEqual(done.shops.map((shop) => shop.id), ['shop-0', 'shop-1']);
});

test('changing the discovery radius preserves a selected browser location', async (t) => {
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:' }), { skipDemoOrders: true });
  t.after(() => server.emit('close'));
  const state = await send(server, '/api/state');
  const cookie = state.headers['set-cookie'].split(';')[0];
  const selected = await send(server, '/api/discovery', { method: 'POST', cookie,
    body: { source: 'gps', lat: 40.74, lng: -74.006, accuracy: 10, timestamp: Date.now(), radius: 0.5 } });
  assert.equal(selected.status, 200);
  assert.equal(selected.data().discovery.source, 'gps');
  const resized = await send(server, '/api/discovery/radius', { method: 'POST', cookie, body: { radius: 1 } });
  assert.equal(resized.status, 200);
  assert.equal(resized.data().discovery.source, 'gps');
  assert.equal(resized.data().discovery.radius, 1);
});

test('location search uses the server Google key and returns only NYC coordinates', async (t) => {
  const config = readConfig({ PULSE_DB_PATH: ':memory:', GOOGLE_MAPS_API_KEY: 'test-server-only-key' });
  const server = createPulseServer(config, { skipDemoOrders: true, fetch: async (url, options) => {
    assert.equal(url, 'https://places.googleapis.com/v1/places:searchText');
    assert.equal(options.headers['X-Goog-Api-Key'], 'test-server-only-key');
    assert.equal(options.headers['X-Goog-FieldMask'], 'places.displayName,places.formattedAddress,places.location');
    assert.equal(JSON.parse(options.body).textQuery, 'Astoria');
    return Response.json({ places: [
      { displayName: { text: 'Astoria' }, formattedAddress: 'Astoria, Queens, NY, USA',
        location: { latitude: 40.7643574, longitude: -73.9234619 } },
      { displayName: { text: 'Astoria, Oregon' }, location: { latitude: 46.19, longitude: -123.83 } },
    ] });
  } });
  t.after(() => server.emit('close'));
  const result = await send(server, '/api/locations/search?q=Astoria');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data(), { locations: [
    { label: 'Astoria', detail: 'Astoria, Queens, NY', lat: 40.7643574, lng: -73.9234619 },
  ] });
  assert.doesNotMatch(JSON.stringify(result.data()), /test-server-only-key/);
});

test('advisor API supplies stock-limited launch choices and returns an editable offer plan', async (t) => {
  let sentFacts;
  const config = readConfig({ PULSE_DB_PATH: ':memory:', BILT_MEMBER_ENABLED: '1',
    LLM_BASE_URL: 'https://model.example/v1', LLM_MODEL: 'test-model', LLM_API_KEY: 'private-test-model-key' });
  const server = createPulseServer(config, { fetch: async (url, options) => {
    assert.equal(url, 'https://model.example/v1/chat/completions');
    const body = JSON.parse(options.body);
    assert.equal(body.temperature, undefined);
    sentFacts = JSON.parse(body.messages[1].content);
    assert.doesNotMatch(JSON.stringify(sentFacts), /access_token|refresh_token|private-test-model-key|pointsBalance|creditLimitCents/);
    const window = sentFacts.business.slowWindows[0];
    return Response.json({ choices: [{ message: { content: JSON.stringify({ recommendations: [{
      windowId: window.windowId, sku: window.topItems[0].sku, discount: 5,
      minutes: window.durationChoices[0], radius: 0.5, quantity: 1,
      headline: 'Bring back a favorite', reason: 'Offer a popular item during a quieter window.',
    }] }) } }] });
  } });
  t.after(() => server.emit('close'));
  const state = await send(server, '/api/state');
  const cookie = state.headers['set-cookie'].split(';')[0];
  await send(server, '/api/merchant/access', { method: 'POST', body: {}, cookie });
  const response = await send(server, '/api/merchant/insights', { method: 'POST', body: {}, cookie });
  assert.equal(response.status, 200);
  const data = response.data();
  assert.equal(data.source, 'model');
  assert.equal(data.recommendations.length, 1);
  assert.equal(data.recommendations[0].quantity, 1);
  assert.equal(data.recommendations[0].radius, 0.5);
  assert.ok([30, 60, 90, 120].includes(data.recommendations[0].minutes));
  assert.ok(sentFacts.business.items.every((item) => item.availableQuantity >= 1 && item.availableQuantity <= 50));
});

test('route comparisons use the same-origin server endpoint and do not expose the Google credential', async (t) => {
  let calls = 0;
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:', GOOGLE_MAPS_API_KEY: 'secret-routing-key' }), {
    skipDemoOrders: true,
    fetch: async (url) => {
      assert.match(url, /^https:\/\/routes.googleapis.com\//);
      calls++;
      return Response.json({ routes: [{ duration: '600s', distanceMeters: 750 }] });
    },
  });
  t.after(() => server.emit('close'));
  const body = { origin: { lat: 40.741, lng: -74.006 }, destination: { lat: 40.735, lng: -74.005 } };
  const result = await send(server, '/api/routes/compare', { method: 'POST', body });
  assert.equal(result.status, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.data().routes.length, 4);
  assert.equal(calls, 4);
  assert.doesNotMatch(result.bytes, /secret-routing-key/);
});
