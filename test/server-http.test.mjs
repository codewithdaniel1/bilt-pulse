import assert from 'node:assert/strict';
import test from 'node:test';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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

test('Bilt stays connected for the same browser after restart until explicitly disconnected', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-member-session-'));
  const database = join(dir, 'pulse.sqlite');
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const config = readConfig({ PULSE_DB_PATH: database });
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    access_token: 'fixture-access-token', refresh_token: 'fixture-refresh-token', expires_in: 3600,
  }));
  const start = () => createPulseServer(config, {
    skipDemoOrders: true,
    checkBiltHqMerchants: async () => ({ biltStatus: 'ok', merchants: [] }),
  });
  let server = start();
  t.after(() => server.emit('close'));
  const state = await send(server, '/api/state');
  const cookie = state.headers['set-cookie'].split(';')[0];
  const auth = await send(server, '/api/member/connect', { method: 'POST', cookie, body: {} });
  const stateParam = new URL(auth.data().redirect).searchParams.get('state');
  await send(server, `/callback?state=${stateParam}&code=fixture`, { cookie });
  const authenticated = (await send(server, '/api/state', { cookie })).data();
  assert.equal(authenticated.memberConnected, true);
  const db = new DatabaseSync(database);
  const encrypted = db.prepare('SELECT member_session FROM visitors').get().member_session;
  db.close();
  assert.ok(encrypted.byteLength > 28);
  assert.doesNotMatch(Buffer.from(encrypted).toString(), /fixture-(access|refresh)-token/);
  server.emit('close');
  server = start();
  assert.equal((await send(server, '/api/state', { cookie })).data().memberRevision, authenticated.memberRevision);
  assert.equal((await send(server, '/api/state')).data().memberConnected, false);
  await send(server, '/api/member/disconnect', { method: 'POST', cookie, body: {} });
  server.emit('close');
  server = start();
  assert.equal((await send(server, '/api/state', { cookie })).data().memberConnected, false);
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

test('the favicon is a same-origin file, so the strict img-src policy allows it', async (t) => {
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:' }), { skipDemoOrders: true });
  t.after(() => server.emit('close'));
  const response = await send(server, '/favicon.svg');
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-type'], 'image/svg+xml');
  assert.match(response.bytes.toString('utf8'), /^<svg /);
  assert.match(response.headers['content-security-policy'], /img-src 'self'/);
});

test('a multi-item cart reaches merchant alerts and creates one receipt', async (t) => {
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:' }), { skipDemoOrders: true });
  t.after(() => server.emit('close'));
  const merchantId = '11th-street-cafe';
  const suffix = `?merchant=${merchantId}`;
  const merchantState = await send(server, `/api/state${suffix}`);
  const merchantCookie = merchantState.headers['set-cookie'].split(';')[0];
  await send(server, `/api/merchant/access${suffix}`, { method: 'POST', body: {}, cookie: merchantCookie });
  const menu = (await send(server, `/api/state${suffix}`, { cookie: merchantCookie })).data().menu;
  for (const item of menu.slice(0, 2)) {
    const published = await send(server, `/api/merchant/publish${suffix}`, { method: 'POST', cookie: merchantCookie,
      body: { sku: item.sku, trigger: 'Extra inventory', discount: 20, quantity: 3, minutes: 60, radius: 0.35 } });
    assert.equal(published.status, 200);
  }
  const customerState = await send(server, `/api/state${suffix}`);
  const customerCookie = customerState.headers['set-cookie'].split(';')[0];
  await send(server, `/api/discovery${suffix}`, { method: 'POST', cookie: customerCookie, body: { source: 'hq', radius: 1 } });
  const offers = (await send(server, `/api/state${suffix}`, { cookie: customerCookie })).data().customerOffers;
  assert.equal(offers.length, 2);
  const items = offers.map((offer, index) => ({ id: offer.id, quantity: index + 1 }));
  const reserve = (items) => send(server, `/api/claims/cart${suffix}`, { method: 'POST', cookie: customerCookie, body: { items } });
  assert.equal((await reserve([{ ...items[0] }, { ...items[1], quantity: 4 }])).status, 409);
  const reserved = await reserve(items);
  assert.equal(reserved.status, 200);
  const { id, order } = reserved.data().claim;
  assert.equal((await reserve(items)).data().claim.id, id);
  assert.equal(order.total, offers[0].price + 2 * offers[1].price);
  assert.equal((await send(server, `/api/claims/nearby${suffix}`, { method: 'POST', cookie: customerCookie, body: { id } })).status, 200);
  assert.equal((await send(server, `/api/claims/demo-complete${suffix}`, { method: 'POST', cookie: customerCookie, body: { id } })).status, 200);
  const events = (await send(server, `/api/merchant/events?since=0&merchant=${merchantId}`, { cookie: merchantCookie })).data().events;
  assert.deepEqual(events.map((event) => event.type).sort(), ['nearby', 'paid']);
  const sales = (await send(server, `/api/merchant/transactions${suffix}`, { cookie: merchantCookie })).data().transactions;
  assert.equal(sales[0].source, 'pulse');
  assert.equal(sales.length, 1);
  assert.equal(sales[0].total, order.total / 100);
  assert.deepEqual(sales[0].items.map((item) => item.quantity).sort(), [1, 2]);
  assert.deepEqual(events.find((event) => event.type === 'paid').items.map((item) => item.quantity).sort(), [1, 2]);
  const merchant = (await send(server, `/api/state${suffix}`, { cookie: merchantCookie })).data();
  assert.equal(merchant.merchantAnalytics.completed, 1);
  assert.equal(merchant.merchantAnalytics.sales, order.total);
  assert.deepEqual(merchant.merchantOffers.map((offer) => offer.completed).sort(), [1, 2]);
  const edit = (items) => send(server, `/api/merchant/edit-discount${suffix}`, { method: 'POST', cookie: merchantCookie,
    body: { replaces: offers.map(({ id }) => id), items } });
  const revised = menu.slice(0, 2).map(({ sku }) => ({ sku, trigger: 'Extra inventory', discount: 15, quantity: 2, minutes: 30, radius: 0.4 }));
  assert.equal((await edit([revised[0], { ...revised[1], radius: 5 }])).status, 422);
  assert.equal((await send(server, `/api/state${suffix}`, { cookie: merchantCookie })).data().merchantOffers.filter(({ status }) => status === 'live').length, 2);
  const updated = await edit(revised);
  assert.equal(updated.status, 200);
  const live = updated.data().merchantOffers.filter(({ status }) => status === 'live');
  assert.deepEqual(live.map(({ radius }) => radius), [0.4, 0.4]);
});

test('guest staging checkout only completes the sale after Bilt confirms the matching paid subtotal', async (t) => {
  const location = readConfig({}).merchantLocation;
  const config = readConfig({ PULSE_MODE: 'staging', PULSE_DB_PATH: ':memory:', MERCHANT_ACCESS_CODE: 'fixture-access-code',
    BILT_CHECKOUT_CLIENT_SECRET: 'fixture-only', BILT_CHECKOUT_ITEM_SKU: 'sku-fixture', MERCHANT_NAME: 'Staging Test Store',
    OFFER_ITEM_NAME: 'Test Item', MERCHANT_LAT: String(location.lat), MERCHANT_LNG: String(location.lng),
    OFFER_PRICE_CENTS: '2900', OFFER_COST_CENTS: '1200', MIN_CONTRIBUTION_CENTS: '0', OFFER_INVENTORY: '10' });
  const sessionId = 'b9d4d324-d7d6-4e74-88ea-f56d9524fe90';
  let opened;
  let providerStatus;
  const now = Date.now.bind(Date);
  let offset = 0;
  t.mock.method(Date, 'now', () => now() + offset);
  const server = createPulseServer(config, {
    skipDemoOrders: true,
    checkout: {
      async open(id, payload) {
        opened = payload;
        const subtotalCents = opened.lineItems.reduce((total, item) => total + item.amountCents, 0);
        providerStatus = { sessionId, mode: 'hosted', orderId: id, amounts: { currency: 'USD', subtotalCents }, status: 'OPEN' };
        return { data: providerStatus, link: 'https://staging.biltrewards.com/checkout/fixture' };
      },
      async status(id) {
        assert.equal(id, sessionId);
        return providerStatus;
      },
    },
  });
  t.after(() => server.emit('close'));
  const merchant = await send(server, '/api/state');
  const customer = await send(server, '/api/state');
  assert.equal(customer.data().memberConnected, false);
  const merchantCookie = merchant.headers['set-cookie'].split(';')[0];
  const cookie = customer.headers['set-cookie'].split(';')[0];
  const post = (path, body = {}, sessionCookie = cookie) => send(server, '/api/' + path, { method: 'POST', cookie: sessionCookie, body });
  assert.equal((await post('merchant/access', { code: config.merchantCode }, merchantCookie)).status, 200);
  const { sku, lat, lng } = config.product;
  assert.equal((await post('merchant/publish', { sku, trigger: 'Extra inventory', discount: 0, quantity: 3, minutes: 60, radius: 0.35 }, merchantCookie)).status, 200);
  const nearby = await post('discovery', { source: 'gps', lat, lng, accuracy: 10, timestamp: Date.now(), radius: 0.5 });
  const items = nearby.data().customerOffers.map(({ id }, i) => ({ id, quantity: i + 1 }));
  const reserved = await post('claims/cart', { items });
  const { id, order } = reserved.data().claim;
  assert.equal(opened, undefined);
  assert.notEqual((await post('checkout/open', { id }, merchantCookie)).status, 200);
  const session = await post('checkout/open', { id });
  assert.equal(session.status, 200);
  assert.equal(session.data().checkoutStatus, 'checkout');
  assert.equal(session.data().redirect, 'https://staging.biltrewards.com/checkout/fixture');
  assert.deepEqual(opened.lineItems.map(({ integratorSkuId, quantity }) => [integratorSkuId, quantity]), [[sku, 1]]);
  assert.equal(providerStatus.amounts.subtotalCents, order.total);
  providerStatus = { ...providerStatus, status: 'COMPLETED', checkoutPaymentId: 'test-payment',
    amounts: { currency: 'USD', subtotalCents: order.total + 1 } };
  assert.equal((await post('checkout/status', { id })).status, 502);
  assert.equal((await send(server, '/api/merchant/transactions', { cookie: merchantCookie })).data().transactions.length, 0);
  offset = 3000;
  providerStatus.amounts.subtotalCents = order.total;
  const callback = new URL(opened.redirectOverrides.paymentSuccess);
  const returnPath = `${callback.pathname}${callback.search}`;
  const other = await send(server, returnPath, { cookie: merchantCookie });
  assert.equal(other.headers.location, '/?view=customer&checkout=missing');
  assert.equal(other.headers['set-cookie'], undefined);
  const returned = await send(server, returnPath, { cookie });
  assert.equal(returned.headers.location, '/?view=customer&checkout=completed');
  assert.equal((await send(server, '/api/customer/transactions', { cookie })).data().transactions.length, 1);
  const sales = (await send(server, '/api/merchant/transactions', { cookie: merchantCookie })).data().transactions;
  assert.equal(sales.length, 1);
  assert.equal(sales[0].total, order.total / 100);
});

test('hosted checkout keeps local workspaces and opens Bilt for a server-priced cart', async (t) => {
  const config = readConfig({ PULSE_DB_PATH: ':memory:', BILT_HOSTED_CHECKOUT: '1', BILT_CHECKOUT_CLIENT_SECRET: 'fixture-only' });
  const sessionId = 'b9d4d324-d7d6-4e74-88ea-f56d9524fe90';
  const host = `https://staging.biltrewards.com/checkout/${sessionId}#launchCode=fixture`;
  const server = createPulseServer(config, { skipDemoOrders: true, checkout: {
    async open(id, payload) {
      assert.equal(payload.lineItems[0].integratorSkuId, config.product.sku);
      return { link: host, data: { sessionId, mode: 'hosted', orderId: id, status: 'OPEN', amounts: { currency: 'USD', subtotalCents: config.product.price } } };
    },
  } });
  t.after(() => server.emit('close'));
  const result = await send(server, '/api/state');
  const cookie = result.headers['set-cookie'].split(';')[0];
  const state = result.data();
  assert.equal(state.mode, 'demo');
  assert.equal(state.checkoutEnabled, true);
  assert.ok(state.merchants.length > 1);
  const post = (path, body = {}) => send(server, `/api/${path}`, { method: 'POST', body, cookie });
  assert.equal((await post('merchant/access')).status, 200);
  assert.equal((await post('merchant/publish', { sku: config.product.sku, trigger: 'Extra inventory', discount: 0, quantity: 1, minutes: 60, radius: 1 })).status, 200);
  const { customerOffers: [offer] } = (await post('discovery', { source: 'hq', radius: 1 })).data();
  const { claim } = (await post('claims/cart', { items: [{ id: offer.id, quantity: 1 }] })).data();
  assert.equal((await post('claims/demo-complete', { id: claim.id })).status, 404);
  assert.equal((await post('checkout/open', { id: claim.id })).data().redirect, host);
});

test('sample carts hand off to Bilt and return a customer receipt without changing merchant sales', async (t) => {
  const config = readConfig({ PULSE_DB_PATH: ':memory:', BILT_HOSTED_CHECKOUT: '1', BILT_CHECKOUT_CLIENT_SECRET: 'fixture-only' });
  const sessionId = '84ec5836-5468-4e9f-9f4a-e962f5de394e';
  let payload, provider;
  const server = createPulseServer(config, { skipDemoOrders: true, checkout: {
    async open(id, request) {
      payload = request;
      provider = { sessionId, orderId: id, status: 'OPEN', mode: 'hosted', amounts: { currency: 'USD', subtotalCents: 1800 } };
      return { data: provider, link: `https://staging.biltrewards.com/checkout/${sessionId}#launchCode=fixture` };
    },
    async status(id) { assert.equal(id, sessionId); return provider; },
  } });
  t.after(() => server.emit('close'));
  const state = await send(server, '/api/state');
  const cookie = state.headers['set-cookie'].split(';')[0];
  assert.equal(state.data().sampleCheckoutEnabled, true);
  assert.equal(state.data().sampleOrder, null);
  const post = (path, body) => send(server, `/api/${path}`, { method: 'POST', cookie, body });
  const items = [{ name: 'Sample dumplings', price: 900, original: 1000, quantity: 2 }];
  assert.equal((await post('checkout/sample/open', { merchant: 'Sample cafe', items: [{ ...items[0], price: -1 }] })).status, 422);
  const started = await post('checkout/sample/open', { merchant: 'Sample cafe', items });
  assert.equal(started.status, 200);
  assert.equal(started.data().sampleOrder.order.total, 1800);
  assert.match(started.data().redirect, /^https:\/\/staging\.biltrewards\.com\/checkout\//);
  assert.equal(payload.lineItems[0].amountCents, 1800);
  const returnUrl = new URL(payload.redirectOverrides.paymentSuccess);
  const path = returnUrl.pathname + returnUrl.search;
  assert.equal((await send(server, path)).headers.location, '/?view=customer&checkout=missing');
  assert.equal((await send(server, path, { cookie })).headers.location, '/?view=customer&checkout=checkout');
  assert.equal((await send(server, '/api/customer/transactions', { cookie })).data().transactions.length, 0);
  provider = { ...provider, status: 'COMPLETED', checkoutPaymentId: 'fixture-payment' };
  assert.equal((await send(server, path, { cookie })).headers.location, '/?view=customer&checkout=completed');
  const transactions = (await send(server, '/api/customer/transactions', { cookie })).data().transactions;
  assert.equal(transactions[0].amount, 1800);
  assert.equal(transactions[0].merchant, 'Sample cafe');
  assert.equal((await post('merchant/access', {})).data().merchantAnalytics.completed, 0);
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

test('directory requests show available Bilt shops while the full refresh is pending and reuse the result', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    access_token: 'fixture-access', refresh_token: 'fixture-refresh', expires_in: 3600,
  }));
  const cafe = { id: 'nearby-cafe', name: 'Nearby Cafe', source: 'bilt_mcp' };
  let resolve;
  let reads = 0;
  const server = createPulseServer(readConfig({ PULSE_DB_PATH: ':memory:' }), {
    skipDemoOrders: true,
    checkBiltHqMerchants: async (_session, { onProgress }) => {
      reads++;
      onProgress({ biltStatus: 'loading', merchants: [cafe] });
      return await new Promise((done) => { resolve = done; });
    },
  });
  t.after(() => server.emit('close'));
  const first = await send(server, '/api/state');
  const cookie = first.headers['set-cookie'].split(';')[0];
  const auth = await send(server, '/api/member/connect', { method: 'POST', cookie, body: {} });
  const state = new URL(auth.data().redirect).searchParams.get('state');
  await send(server, `/callback?state=${state}&code=fixture`, { cookie });
  const url = '/api/merchants/bilt-hq?incremental=1';
  const partial = (await send(server, url, { cookie })).data();
  assert.equal(partial.loading, true);
  assert.deepEqual(partial.merchants, [cafe]);
  resolve({ biltStatus: 'ok', merchants: [cafe] });
  await new Promise(setImmediate);
  const final = (await send(server, url, { cookie })).data();
  assert.equal(final.biltStatus, 'ok');
  assert.deepEqual(final.merchants, [cafe]);
  assert.equal(reads, 1);
  const refreshing = (await send(server, url + '&refresh=1', { cookie })).data();
  assert.equal(refreshing.loading, true);
  assert.deepEqual(refreshing.merchants, [cafe]);
  resolve({ biltStatus: 'ok', merchants: [cafe] });
  await new Promise(setImmediate);
  assert.equal(reads, 2);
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
