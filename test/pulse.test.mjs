import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { buildStagingCheckoutRequest, checkBiltCardLimit, checkBiltOffers, checkBiltPoints, createCheckoutClient, startMemberConnect } from '../lib/bilt.mjs';
import { openStore } from '../lib/pulse.mjs';
import { readConfig } from '../server.mjs';

const product = {
  merchant: 'Fixture Cafe', name: 'Coffee & croissant', sku: 'fixture-coffee-croissant',
  lat: 40.73061, lng: -73.99118, price: 1200, cost: 450, minimumContribution: 200,
  inventory: 20, maxDiscount: 40,
};
const launch = { trigger: 'Extra inventory', discount: 25, quantity: 1, radius: 0.5, minutes: 15 };
const startTime = 1_800_000_000_000;
const open = (clock = () => startTime) => openStore(':memory:', product, 'demo', clock);
const site = { lat: product.lat, lng: product.lng, radius: 0.5, accuracy: 10, updated: startTime };

test('the cafe menu controls prices, selected items and per-item inventory', (t) => {
  const cafe = readConfig({});
  assert.equal(cafe.merchantLocation.address, '327 W 11th St, New York, NY 10014');
  assert.equal(cafe.product.lat, cafe.merchantLocation.lat);
  assert.equal(cafe.product.lng, cafe.merchantLocation.lng);
  const coffee = cafe.menu.find((item) => item.name === 'House Coffee - 8oz');
  assert.equal(cafe.product.merchant, '11th Street Cafe');
  assert.equal(coffee.price, 390);
  assert.equal(new Set(cafe.menu.map((item) => item.sku)).size, cafe.menu.length);
  const store = openStore(':memory:', cafe.product, 'demo', () => startTime, cafe.menu);
  t.after(() => store.close());
  assert.throws(() => store.publish({ ...launch, sku: 'unknown' }), /item on the menu/);
  const first = store.publish(launch);
  store.reserve(first, 'buyer', { ...site, lat: cafe.product.lat, lng: cafe.product.lng });
  store.publish({ ...launch, sku: coffee.sku, quantity: coffee.inventory, price: 1 }, first);
  const offer = store.merchantView();
  assert.equal(offer.product.sku, coffee.sku);
  assert.equal(offer.price, 292);
  assert.equal(offer.available, coffee.inventory);
});

test('the server validates contribution and inventory before publishing', (t) => {
  const store = openStore(':memory:', { ...product, minimumContribution: 500 }, 'demo');
  t.after(() => store.close());
  assert.throws(() => store.publish(launch), /minimum contribution/);
  assert.throws(() => store.publish({ ...launch, quantity: 21 }), /quantity/);
  store.publish({ ...launch, discount: 0 });
  assert.throws(() => store.publish({ ...launch, discount: 0, quantity: 20 }), /Only 19 items remain/);
});

test('an active offer requires opted-in, accurate, fresh proximity within both radii', (t) => {
  const store = open();
  t.after(() => store.close());
  const id = store.publish(launch);
  const near = { ...site, lat: site.lat + 0.005 };
  assert.equal(store.customerView('buyer', near).offer.id, id);
  assert.equal(store.customerView('buyer', null).offer, null);
  assert.equal(store.customerView('buyer', { ...near, radius: 0.25 }).offer, null);
  assert.equal(store.customerView('buyer', { ...site, lat: site.lat + 0.008, radius: 1 }).offer, null);
  assert.equal(store.customerView('buyer', { ...site, updated: startTime - 300_000 }).offer, null);
  assert.throws(() => store.reserve(id, 'buyer', null), /Enable discovery/);
});

test('one item yields one hold and one completion through retries', (t) => {
  const store = open();
  t.after(() => store.close());
  const id = store.publish(launch);
  const results = Array.from({ length: 20 }, (_, index) => {
    try { return store.reserve(id, String(index), site); }
    catch (error) { assert.equal(error.status, 409); return null; }
  });
  const claims = results.filter(Boolean);
  assert.equal(claims.length, 1);
  const [claim] = claims;
  assert.equal(store.reserve(id, '0', site).id, claim.id);
  assert.throws(() => store.completeDemo(claim.id, '1'), /Reservation not found/);
  store.end(id);
  store.completeDemo(claim.id, '0');
  store.completeDemo(claim.id, '0');
  assert.equal(store.merchantView().completed, 1);
});

test('nearby and paid alerts follow one customer order and produce one merchant sale', (t) => {
  const store = open();
  t.after(() => store.close());
  const offer = store.publish({ ...launch, radius: 0.35 });
  const claim = store.reserve(offer, 'buyer', site);
  assert.throws(() => store.nearby(claim.id, 'someone-else'), /Reservation not found/);
  store.nearby(claim.id, 'buyer');
  store.nearby(claim.id, 'buyer');
  store.completeDemo(claim.id, 'buyer');
  store.completeDemo(claim.id, 'buyer');
  assert.deepEqual(store.merchantEvents(0).map((event) => event.type).sort(), ['nearby', 'paid']);
  const sales = store.merchantTransactions();
  assert.equal(sales.length, 1);
  assert.equal(sales[0].source, 'pulse');
  assert.equal(sales[0].total, 9);
  store.resetDemo();
  assert.deepEqual(store.merchantEvents(0), []);
  assert.deepEqual(store.merchantTransactions(), []);
});

test('the same customer can complete two demo purchases on one offer without duplicating retries', (t) => {
  const store = open();
  t.after(() => store.close());
  const id = store.publish({ ...launch, quantity: 2 });
  const first = store.reserve(id, 'buyer', site);
  store.completeDemo(first.id, 'buyer');
  assert.equal(store.customerView('buyer', site, id).offers[0].id, id);
  assert.equal(store.reserve(id, 'buyer', site).id, first.id);
  assert.throws(() => store.reserve(id, 'buyer', null, first.id), /Enable discovery/);
  const second = store.reserve(id, 'buyer', site, first.id);
  assert.notEqual(second.id, first.id);
  assert.equal(store.reserve(id, 'buyer', site, first.id).id, second.id);
  store.completeDemo(second.id, 'buyer');
  assert.equal(store.reserve(id, 'buyer', site, first.id).id, second.id);
  assert.throws(() => store.reserve(id, 'buyer', site, second.id), /ended/);
  assert.equal(store.transactions('buyer').length, 2);
  assert.equal(store.merchantView().completed, 2);
  assert.equal(store.merchantView().available, 0);
});

test('transaction history keeps completed orders across offers and isolates customers', (t) => {
  let now = startTime;
  const store = open(() => now);
  t.after(() => store.close());
  const first = store.reserve(store.publish(launch), 'buyer', site);
  assert.deepEqual(store.transactions('buyer'), []);
  store.completeDemo(first.id, 'buyer');
  now += 1000;
  store.completeDemo(first.id, 'buyer');
  const second = store.reserve(store.publish({ ...launch, discount: 0 }), 'buyer', site);
  store.completeDemo(second.id, 'buyer');
  const paymentMethod = { brand: 'Mastercard', cardholderName: 'John Smith', last4: '1111', simulated: true };
  assert.deepEqual(store.transactions('buyer').map((row) => ({ ...row })), [
    { merchant: product.merchant, item: product.name, amount: 1200, savings: 0, completedAt: startTime + 1000, paymentMethod },
    { merchant: product.merchant, item: product.name, amount: 900, savings: 300, completedAt: startTime, paymentMethod },
  ]);
  assert.deepEqual(store.transactions('another-customer'), []);
});

test('existing completed orders migrate without inventing completion times', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-transactions-'));
  const path = join(dir, 'pulse.sqlite');
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const first = openStore(path, product, 'demo', () => startTime);
  const hold = first.reserve(first.publish({ ...launch, quantity: 2 }), 'buyer', site);
  first.completeDemo(hold.id, 'buyer');
  first.close();

  const legacy = new DatabaseSync(path);
  legacy.exec(`
    DROP TABLE claim_items;
    ALTER TABLE claims RENAME TO modern_claims;
    CREATE TABLE claims (
      id TEXT PRIMARY KEY, offer_id TEXT NOT NULL REFERENCES offers(id), customer TEXT NOT NULL,
      expires INTEGER NOT NULL, status TEXT NOT NULL, external_id TEXT UNIQUE, checkout_request TEXT,
      UNIQUE (offer_id, customer)
    );
    INSERT INTO claims SELECT id, offer_id, customer, expires, status, external_id, checkout_request FROM modern_claims;
    DROP TABLE modern_claims;
    ALTER TABLE offers DROP COLUMN discount;
    ALTER TABLE offers DROP COLUMN deleted_at;
  `);
  legacy.close();
  const reopened = openStore(path, product, 'demo', () => startTime);
  try {
    assert.deepEqual(reopened.transactions('buyer').map((row) => ({ ...row })), [
      { merchant: product.merchant, item: product.name, amount: 900, savings: 300, completedAt: null },
    ]);
    assert.equal(reopened.merchantView().discount, 25);
    assert.equal(reopened.merchantView().minutes, 15);
    assert.notEqual(reopened.reserve(hold.offer_id, 'buyer', site, hold.id).id, hold.id);
  } finally {
    reopened.close();
  }
});

test('relaunch preserves the original price for reservations and allocates remaining inventory', (t) => {
  const store = open();
  t.after(() => store.close());
  const first = store.publish(launch);
  const oldClaim = store.reserve(first, 'first-buyer', site);
  assert.throws(() => store.publish({ ...launch, quantity: 20 }, first), /Only 19 items remain/);
  assert.equal(store.merchantView().id, first);
  const changed = store.publish({ ...launch, discount: 10, minutes: 30 }, first);
  assert.notEqual(changed, first);
  assert.equal(store.merchantView().discount, 10);
  assert.equal(store.merchantView().minutes, 30);
  assert.throws(() => store.publish(launch, first), /offer changed/i);
  assert.throws(() => store.reserve(first, 'another-buyer', site), /no longer available/);
  assert.throws(() => store.reserve(changed, 'first-buyer', site), /existing reservation/);
  assert.equal(store.customerView('first-buyer', site).offer.price, 900);
  assert.equal(store.customerView('another-buyer', site).offer.price, 1080);
  store.completeDemo(oldClaim.id, 'first-buyer');
  assert.equal(store.transactions('first-buyer')[0].amount, 900);
});

test('deleting a launch hides it from new customers and keeps existing orders and reservations', (t) => {
  const store = open();
  t.after(() => store.close());
  const id = store.publish({ ...launch, quantity: 3 });
  const past = store.reserve(id, 'past', site);
  const reserved = store.reserve(id, 'reserved', site);
  store.completeDemo(past.id, 'past');
  store.deleteOffer(id);
  assert.equal(store.merchantView(), null);
  assert.equal(store.customerView('new', site).offer, null);
  assert.throws(() => store.reserve(id, 'new', site), /no longer available/);
  assert.throws(() => store.publish(launch, id), /offer changed/i);
  assert.equal(store.customerView('reserved', site).claim.id, reserved.id);
  store.completeDemo(reserved.id, 'reserved');
  assert.equal(store.transactions('past').length, 1);
  assert.equal(store.transactions('reserved').length, 1);
  assert.ok(store.publish(launch));
});

test('multiple active offers can be selected and managed independently within stock limits', (t) => {
  const store = open();
  t.after(() => store.close());
  const first = store.publish({ ...launch, quantity: 10 });
  const second = store.publish({ ...launch, quantity: 10, discount: 10 });
  assert.throws(() => store.publish(launch), /Only 0 items remain/);
  assert.deepEqual(store.customerView('buyer', site).offers.map((offer) => offer.id), [second, first]);
  assert.equal(store.customerView('buyer', site, first).offer.id, first);
  const hold = store.reserve(first, 'buyer', site);
  assert.equal(store.analytics().reserved, 1);
  assert.equal(store.analytics().sales, 0);
  const revised = store.publish({ ...launch, quantity: 9 }, first);
  assert.equal(store.customerView('buyer', site, second).claim.id, hold.id);
  assert.deepEqual(store.customerView('new-buyer', site).offers.map((offer) => offer.id), [revised, second]);
  store.deleteOffer(revised);
  assert.deepEqual(store.customerView('new-buyer', site).offers.map((offer) => offer.id), [second]);
  store.completeDemo(hold.id, 'buyer');
  assert.equal(store.customerView('buyer', site, first).claim.status, 'completed');
  const analytics = store.analytics();
  assert.equal(analytics.reserved, 0);
  assert.equal(analytics.completed, 1);
  assert.equal(analytics.sales, 900);
  assert.deepEqual(analytics.items.map((row) => ({ ...row })), [
    { name: product.name, orders: 1, sales: 900 },
  ]);
});

test('the customer catalog keeps live launches visible while checking reservation eligibility separately', (t) => {
  let now = startTime;
  const store = open(() => now);
  t.after(() => store.close());
  const near = store.publish(launch);
  const narrow = store.publish({ ...launch, radius: 0.25 });
  store.publish({ ...launch, minutes: 5 });
  const ended = store.publish(launch);
  store.end(ended);
  now += 6 * 60_000;
  const noDiscovery = store.customerView('viewer', null);
  assert.deepEqual(noDiscovery.launches.map(({ offer, availability }) => [offer.id, availability]),
    [[narrow, 'discovery_off'], [near, 'discovery_off']]);
  assert.deepEqual(noDiscovery.offers, []);
  const inRange = { ...site, lat: site.lat + 0.005, updated: now };
  const discovery = store.customerView('viewer', inRange);
  assert.deepEqual(discovery.offers.map((offer) => offer.id), [near]);
  assert.deepEqual(discovery.launches.map(({ offer, availability }) => [offer.id, availability]),
    [[narrow, 'out_of_range'], [near, 'available']]);
  const hold = store.reserve(near, 'buyer', inRange);
  assert.equal(store.customerView('viewer', inRange).launches[1].availability, 'fully_reserved');
  store.completeDemo(hold.id, 'buyer');
  assert.deepEqual(store.customerView('viewer', inRange).launches.map(({ offer }) => offer.id), [narrow]);
});

test('reset clears demo offers, holds, and transactions and restores inventory without modifying staging', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-reset-'));
  const path = join(dir, 'pulse.sqlite');
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const demo = openStore(path, product, 'demo', () => startTime);
  const staging = openStore(path, product, 'staging', () => startTime);
  try {
    const stagingOffer = staging.publish(launch);
    const stagingClaim = staging.reserve(stagingOffer, 'test-customer', site);
    assert.throws(() => staging.completeDemo(stagingClaim.id, 'test-customer'), /only available in demo mode/);
    const demoOffer = demo.publish({ ...launch, quantity: 2 });
    const order = demo.reserve(demoOffer, 'buyer', site);
    demo.completeDemo(order.id, 'buyer');
    const held = demo.reserve(demoOffer, 'second-buyer', site);
    assert.equal(demo.transactions('buyer').length, 1);

    assert.throws(() => staging.resetDemo(), /only available in local demo mode/);
    demo.resetDemo();
    assert.equal(demo.merchantView(), null);
    assert.deepEqual(demo.transactions('buyer'), []);
    assert.throws(() => demo.readClaim(held.id, 'second-buyer'), /reservation not found/i);

    const freshOffer = demo.publish({ ...launch, quantity: product.inventory });
    assert.equal(demo.merchantView().id, freshOffer);
    assert.equal(demo.merchantView().available, product.inventory);
    assert.equal(staging.merchantView().id, stagingOffer);
    assert.equal(staging.readClaim(stagingClaim.id, 'test-customer').claim.status, 'held');
  } finally {
    staging.close();
    demo.close();
  }
});

test('reset rolls back prepared workspaces if another workspace cannot be cleared', (t) => {
  const first = open();
  const second = open();
  t.after(() => { first.close(); second.close(); });
  const firstLaunch = first.publish(launch);
  const secondLaunch = second.publish(launch);
  const receipt = first.reserve(firstLaunch, 'buyer', site);
  first.completeDemo(receipt.id, 'buyer');
  assert.throws(() => first.resetDemo(() => second.resetDemo(() => {
    throw new Error('Workspace unavailable');
  })), /Workspace unavailable/);
  assert.equal(first.transactions('buyer').length, 1);
  assert.equal(second.merchantView().id, secondLaunch);
  first.resetDemo(() => second.resetDemo());
  assert.deepEqual(first.transactions('buyer'), []);
  assert.equal(first.merchantView(), null);
  assert.equal(second.merchantView(), null);
});

test('expired holds release capacity and expired offers reject new claims', (t) => {
  let now = startTime;
  const store = open(() => now);
  t.after(() => store.close());
  const id = store.publish(launch);
  const first = store.reserve(id, 'first', site);
  now += 10 * 60_000;
  const currentFix = { ...site, updated: now };
  assert.throws(() => store.completeDemo(first.id, 'first'), /expired/);
  const second = store.reserve(id, 'second', currentFix);
  assert.notEqual(first.id, second.id);
  now += 5 * 60_000;
  assert.throws(() => store.reserve(id, 'third', { ...site, updated: now }), /ended/);
});

test('a pending stage checkout survives restart and applies completion once', (t) => {
  let now = startTime;
  const dir = mkdtempSync(join(tmpdir(), 'pulse-test-'));
  const path = join(dir, 'pulse.sqlite');
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  let store = openStore(path, product, 'staging', () => now);
  const id = store.publish(launch);
  const hold = store.reserve(id, 'buyer', site);
  const cart = { orderId: hold.id, lineItems: [{ amountCents: 900 }] };
  store.startCheckout(hold.id, 'buyer', cart);
  store.rememberVisitor('digest', 'buyer', now + 20 * 60_000);
  store.close();

  now += 11 * 60_000;
  store = openStore(path, product, 'staging', () => now);
  try {
    assert.equal(store.findVisitor('digest', now).customer, 'buyer');
    assert.equal(store.merchantView().held, 1);
    assert.deepEqual(store.transactions('buyer'), []);
    assert.deepEqual(store.startCheckout(hold.id, 'buyer', { orderId: 'new' }), cart);
    const replacement = store.publish({ ...launch, discount: 10 }, id);
    assert.equal(store.pendingCheckouts()[0].offer.id, id);
    store.deleteOffer(replacement);
    assert.equal(store.pendingCheckouts()[0].claim.id, hold.id);
    store.attachCheckout(hold.id, 'session-a');
    store.finishCheckout(hold.id, 'session-a', 'completed');
    store.finishCheckout(hold.id, 'session-a', 'completed');
    assert.equal(store.readClaim(hold.id, 'buyer').offer.completed, 1);
    assert.deepEqual(store.transactions('buyer').map((row) => ({ ...row })), [
      { merchant: product.merchant, item: product.name, amount: 900, savings: 300, completedAt: now },
    ]);
  } finally {
    store.close();
  }
});

test('Bilt member auth binds the exact callback with PKCE and state', () => {
  const session = {};
  const start = new URL(startMemberConnect(session, 'http://localhost:45454'));
  assert.equal(start.hostname, 'www.bilt.com');
  assert.equal(start.searchParams.get('redirect_uri'), 'http://localhost:45454/callback');
  assert.equal(start.searchParams.get('state'), session.oauth.state);
  assert.equal(start.searchParams.get('code_challenge_method'), 'S256');
  assert.notEqual(start.searchParams.get('code_challenge'), session.oauth.verifier);
});

test('live Member MCP can be checked independently of the staging Checkout configuration', () => {
  assert.equal(readConfig({ BILT_MEMBER_ENABLED: '0' }).memberEnabled, false);
  const config = readConfig({});
  assert.equal(config.mode, 'demo');
  assert.equal(config.memberEnabled, true);
});

test('the Member MCP client sends its read-only requests to Bilt with redirects disabled', async (t) => {
  const methods = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    assert.equal(new URL(input instanceof Request ? input.url : input).origin, 'https://mcp.bilt.com');
    assert.equal(options.redirect, 'error');
    if (options.method === 'GET') return new Response(null, { status: 405 });
    const rpc = JSON.parse(options.body);
    methods.push(rpc.method);
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (rpc.method === 'initialize') {
      result = { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (rpc.method === 'tools/list') {
      result = { tools: [{ name: 'get_offers', inputSchema: { type: 'object' } }] };
    } else {
      assert.equal(rpc.method, 'tools/call');
      assert.equal(rpc.params.name, 'get_offers');
      result = { content: [{ type: 'text', text: '# Dining\nRead the benefit terms.' }] };
    }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
  });
  const offers = await checkBiltOffers({ member: { access: 'fixture', expires: Date.now() + 60_000 } });
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
  assert.equal(offers[0].title, 'Dining');
});

test('Member MCP reads available points from the verified loyalty account tool', async (t) => {
  const loyalty = { name: 'get_loyalty_user', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } };
  let availablePoints = 0;
  t.mock.method(globalThis, 'fetch', async (_input, options) => {
    if (options.method === 'GET') return new Response(null, { status: 405 });
    const { id, method, params } = JSON.parse(options.body);
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (method === 'initialize') {
      result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (method === 'tools/list') {
      result = { tools: [{ ...loyalty, name: 'get_points_history' }, loyalty] };
    } else {
      assert.equal(method, 'tools/call');
      assert.deepEqual(params, { name: 'get_loyalty_user', arguments: {} });
      result = { content: [], structuredContent: { data: { availablePoints, tierPoints: 8750 } } };
    }
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  const session = { member: { access: 'fixture', expires: Date.now() + 60_000 } };
  assert.equal(await checkBiltPoints(session), 0);
  availablePoints = -105;
  assert.equal(await checkBiltPoints(session), -105);
  availablePoints = undefined;
  await assert.rejects(checkBiltPoints(session), /readable points balance/);
});

test('Member MCP reads the total Bilt Card limit and ignores available credit', async (t) => {
  const card = { name: 'get_bilt_card_account_summary', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } };
  let creditLimit = '$6,200.50';
  t.mock.method(globalThis, 'fetch', async (_input, options) => {
    if (options.method === 'GET') return new Response(null, { status: 405 });
    const { id, method, params } = JSON.parse(options.body);
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (method === 'initialize') {
      result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (method === 'tools/list') {
      result = { tools: [{ ...card, name: 'get_bilt_card_statement' }, card] };
    } else {
      assert.equal(method, 'tools/call');
      assert.deepEqual(params, { name: 'get_bilt_card_account_summary', arguments: {} });
      result = { content: [], structuredContent: { success: true, data: { creditLimit, availableCredit: '$5,950.25' } } };
    }
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  const session = { member: { access: 'fixture', expires: Date.now() + 60_000 } };
  assert.equal(await checkBiltCardLimit(session), 620050);
  creditLimit = undefined;
  await assert.rejects(checkBiltCardLimit(session), /usable total credit limit/);
  creditLimit = '€6,200';
  await assert.rejects(checkBiltCardLimit(session), /usable total credit limit/);
});

test('points and credit limit share a single refresh when the member token expires', async (t) => {
  let refreshes = 0;
  const tools = ['get_loyalty_user', 'get_bilt_card_account_summary'].map((name) => ({
    name, inputSchema: { type: 'object' }, annotations: { readOnlyHint: true },
  }));
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith('/token')) {
      refreshes++;
      return Response.json({ access_token: 'fresh-fixture', refresh_token: 'rotated-fixture', expires_in: 900 });
    }
    assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer fresh-fixture');
    if (options.method === 'GET') return new Response(null, { status: 405 });
    const { id, method, params } = JSON.parse(options.body);
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (method === 'initialize') {
      result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (method === 'tools/list') {
      result = { tools };
    } else {
      assert.equal(method, 'tools/call');
      const data = params.name === tools[0].name ? { availablePoints: 120 } : { creditLimit: '$1,000.00' };
      result = { content: [], structuredContent: { data } };
    }
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  const session = { member: { access: 'expired-fixture', refresh: 'previous-fixture', expires: 0 } };
  const values = await Promise.all([checkBiltPoints(session), checkBiltCardLimit(session)]);
  assert.deepEqual(values, [120, 100_000]);
  assert.equal(refreshes, 1);
  assert.equal(session.member.refresh, 'rotated-fixture');
});

test('staging checkout builds a cart from the approved item and a dummy customer ID', () => {
  const input = {
    orderId: 'sample-order',
    origin: 'http://localhost:45454',
    offer: { price: 900, product: { sku: 'test-coffee', name: 'Demo coffee' } },
  };
  const payload = buildStagingCheckoutRequest(input);
  assert.deepEqual(Object.keys(payload).sort(), ['integratorCustomerId', 'lineItems', 'orderId', 'redirectOverrides']);
  assert.equal(payload.integratorCustomerId, 'pulse_test_sample-order');
  assert.deepEqual(payload.lineItems, [{
    integratorSkuId: 'test-coffee', title: 'Demo coffee', lineItemType: 'PRODUCT',
    quantity: 1, unitPriceCents: 900, amountCents: 900, currency: 'USD',
  }]);
  assert.equal(payload.redirectOverrides.paymentSuccess, 'http://localhost:45454/checkout/return?id=sample-order');
  assert.equal(buildStagingCheckoutRequest({ ...input, testCustomerId: 'sponsor-fixture' }).integratorCustomerId, 'sponsor-fixture');
});

test('staging checkout sends the same reservation idempotency key and reads status server-side', async () => {
  const seen = [];
  const id = '32ec6e10-1048-4a52-8a1a-f99f4749399f';
  const fixture = { sessionId: id, launchCode: 'lc_fixture', status: 'OPEN' };
  const client = createCheckoutClient({ clientId: 'fixture', secret: 'fixture' }, async (url, request) => {
    seen.push({ url, ...request });
    if (url.endsWith('/token')) return Response.json({ access_token: 'fixture', expires_in: 300 });
    if (request.method === 'POST') return Response.json({ data: fixture });
    return Response.json({ data: { sessionId: id, status: 'COMPLETED' } });
  });
  const payload = { orderId: 'claim-a', lineItems: [{ amountCents: 900 }] };
  const launch = await client.open('claim-a', payload);
  assert.equal(launch.link, `https://staging.biltrewards.com/checkout/${id}#launchCode=lc_fixture`);
  assert.equal(seen[1].headers['Idempotency-Key'], 'claim-a');
  assert.deepEqual(JSON.parse(seen[1].body), payload);
  assert.equal((await client.status(id)).status, 'COMPLETED');
  assert.match(seen[2].url, /staging\.partnerapi\.biltrewards\.com\/partner\/checkout/);
  assert.equal(seen.length, 3);
});

test('the staging diagnostic reads an order without opening a session', async () => {
  const methods = [];
  const client = createCheckoutClient({ clientId: 'fixture', secret: 'fixture' }, async (url, request) => {
    methods.push(request.method ?? 'GET');
    if (url.endsWith('/token')) return Response.json({ access_token: 'fixture', expires_in: 300 });
    assert.equal(new URL(url).searchParams.get('orderId'), 'probe');
    return Response.json({ data: { orderId: 'probe', sessions: [] } });
  });
  assert.deepEqual(await client.forOrder('probe'), []);
  assert.deepEqual(methods, ['POST', 'GET']);
});

test('Checkout authentication errors retain the provider code and omit the response description', async () => {
  const client = createCheckoutClient({ clientId: 'fixture', secret: 'fixture' }, async () =>
    Response.json({ error: 'unauthorized_client', error_description: 'private detail' }, { status: 401 }));
  await assert.rejects(client.forOrder('probe'), {
    message: 'Bilt Checkout staging OAuth returned HTTP 401 (unauthorized_client).',
  });
});
