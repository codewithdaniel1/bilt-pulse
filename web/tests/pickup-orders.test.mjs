import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const storage = new Map();
const handlers = new Map();
globalThis.localStorage = {
  get length() { return storage.size; },
  key: (index) => [...storage.keys()][index] ?? null,
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => storage.delete(key),
};
globalThis.addEventListener = (name, listener) => handlers.set(name, listener);
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' });
after(() => server.close());
const orders = await server.ssrLoadModule('/src/lib/orders.ts');
const { fromScene, toScene } = await server.ssrLoadModule('/src/lib/geo.ts');
const { IncomingOrders } = await server.ssrLoadModule('/src/components/IncomingOrders.tsx');
const add = (id, merchantId = 'cafe') => orders.recordPickupOrder({ id, merchantId, merchant: 'Cafe',
  item: 'Coffee and pastry', total: 750, mode: 'demo', expires: Date.now() + 1_200_000 });
const get = (id) => orders.getPickupOrders().find((order) => order.id === id);

test('a new pickup is visible to the merchant without sharing location', () => {
  add('new-order');
  const order = get('new-order');
  assert.equal(order.status, 'reserved');
  assert.equal(order.location, null);
  assert.equal(orders.isOwnPickup(order), true);
  const html = renderToStaticMarkup(createElement(IncomingOrders, {
    orders: [order], selected: null, onSelect() {}, eta: new Map(), now: Date.now(),
  }));
  assert.match(html, /Coffee and pastry/);
  assert.match(html, /\$7.50/);
  assert.match(html, /Approach not started/);
  assert.match(html, /Reserved, awaiting payment/);
});

test('duplicate reservation updates do not create duplicate pickup orders', () => {
  add('new-order');
  assert.equal(orders.getPickupOrders().filter((order) => order.id === 'new-order').length, 1);
});

test('GPS coordinates round trip through the map projection', () => {
  const point = { lat: 40.7405942, lng: -74.0075211 };
  const actual = fromScene(toScene(point.lat, point.lng));
  assert.ok(Math.abs(actual.lat - point.lat) < 1e-9);
  assert.ok(Math.abs(actual.lng - point.lng) < 1e-9);
});

test('demo approach moves along the route and collection stops all updates', (context) => {
  context.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  add('walking-order');
  orders.previewApproach('walking-order', [[0, 0], [500, 0], [500, 500]]);
  const start = get('walking-order').location;
  assert.equal(start.source, 'demo');
  context.mock.timers.tick(45_000);
  const halfway = get('walking-order').location;
  assert.notEqual(halfway.lng, start.lng);
  const position = toScene(halfway.lat, halfway.lng);
  assert.ok(Math.abs(position[0] - 500) < 0.01);
  assert.ok(Math.abs(position[1]) < 0.01);
  orders.updatePickupOrder('walking-order', { status: 'paid' });
  orders.updatePickupOrder('walking-order', { status: 'collected' });
  assert.equal(get('walking-order').location, null);
  context.mock.timers.tick(90_000);
  assert.equal(get('walking-order').location, null);
  assert.equal(get('walking-order').status, 'collected');
  orders.updatePickupOrder('walking-order', { status: 'paid' });
  assert.equal(get('walking-order').status, 'collected');
});

test('expired reservations cannot start an approach preview', () => {
  orders.recordPickupOrder({ id: 'expired-order', merchantId: 'cafe', merchant: 'Cafe', item: 'Coffee', total: 300,
    expires: Date.now() - 1, mode: 'demo' });
  assert.equal(orders.pickupStatus(get('expired-order')), 'expired');
  assert.throws(() => orders.previewApproach('expired-order', [[0, 0], [100, 0]]), /no longer available/);
});

test('preset routes never request device location', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let starts = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: {
    watchPosition() { starts++; throw new Error('Device location must not be requested'); },
    getCurrentPosition() { starts++; throw new Error('Device location must not be requested'); },
  } } });
  try {
    add('preset-order');
    orders.previewApproach('preset-order', [[0, 0], [100, 0]]);
    assert.equal(get('preset-order').location.source, 'demo');
    assert.equal(starts, 0);
    orders.stopApproach('preset-order');
    assert.equal(get('preset-order').location, null);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor); else delete globalThis.navigator;
  }
});

test('storage events reflect another customer tab and stale locations are rejected', () => {
  const external = { ...get('new-order'), id: 'other-tab-order', clientId: 'another-tab', status: 'paid',
    location: { lat: 40.74, lng: -74.005, accuracy: 0, updated: Date.now(), source: 'demo' } };
  handlers.get('storage')({ key: 'bilt-pulse:pickup-order:v1:other-tab-order', newValue: JSON.stringify(external) });
  assert.equal(get('other-tab-order').status, 'paid');
  assert.equal(orders.isOwnPickup(get('other-tab-order')), false);
  assert.equal(orders.hasFreshLocation(get('other-tab-order')), true);
  assert.equal(orders.hasFreshLocation(get('other-tab-order'), Date.now() + 60_001), false);
});

test('previous device-location data is discarded on storage updates', () => {
  const previous = { ...get('new-order'), id: 'old-location', location: {
    lat: 40.74, lng: -74.005, accuracy: 10, updated: Date.now(), source: 'gps',
  } };
  handlers.get('storage')({ key: 'bilt-pulse:pickup-order:v1:old-location', newValue: JSON.stringify(previous) });
  assert.equal(get('old-location').location, null);
});

test('resetting one merchant clears only that merchant’s frontend orders', () => {
  add('reset-a', 'merchant-a');
  add('reset-b', 'merchant-b');
  orders.clearPickupOrders('merchant-a');
  assert.equal(get('reset-a'), undefined);
  assert.ok(get('reset-b'));
  assert.equal(storage.has('bilt-pulse:pickup-order:v1:reset-a'), false);
});


test('removing a pickup stops tracking and keeps it out of active orders', () => {
  add('removed-pickup');
  orders.updatePickupOrder('removed-pickup', { status: 'paid' });
  orders.previewApproach('removed-pickup', [[0, 0], [50, 50]]);
  orders.updatePickupOrder('removed-pickup', { status: 'cancelled' });
  assert.equal(get('removed-pickup').status, 'cancelled');
  assert.equal(get('removed-pickup').location, null);
  add('removed-pickup');
  assert.equal(get('removed-pickup').status, 'cancelled');
});
