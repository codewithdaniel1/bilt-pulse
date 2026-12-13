import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
};
globalThis.addEventListener = () => {};
globalThis.location = { search: '', assign: () => {} };

const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
  plugins: [{
    name: 'expose-ui-flow-checks', enforce: 'pre',
    transform(code, id) {
      if (id.endsWith('/src/views/CustomerView.tsx')) return `${code}\nexport { pickupFor, PickupPanel, OfferThumbnail, reserveServerOffer };`;
      if (id.endsWith('/src/lib/member.ts')) return `${code}\nexport const getMemberSnapshot = () => state;`;
    },
  }],
});
after(() => server.close());
const { pickupFor, PickupPanel, OfferThumbnail, reserveServerOffer } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
const store = await server.ssrLoadModule('/src/lib/store.ts');
const member = await server.ssrLoadModule('/src/lib/member.ts');
const expires = Date.now() + 1_200_000;
const row = {
  id: 'server:cafe', merchant: 'Cafe', category: 'Coffee', address: '1 Broadway', fromPrice: 300,
  server: { merchantId: 'cafe', logo: '/cafe-logo.png' },
  menu: [{ name: 'First item', offerId: 'first', price: 300, deal: true }],
};
const state = {
  mode: 'staging', merchantId: 'cafe',
  offer: { id: 'second', name: 'Actually reserved', price: 750 },
  customerOffers: [{ id: 'first', name: 'First item', price: 300 }],
  claim: { id: 'claim-1', status: 'checkout', expires },
};

test('pickup uses the reserved offer, not the first available menu item', () => {
  const pickup = pickupFor(row, state, []);
  assert.equal(pickup.item, 'Actually reserved');
  assert.equal(pickup.price, 750);
  assert.equal(pickup.phase, 'checkout');
});

test('checking pending payment does not report order completion', async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify(state));
    assert.equal(await pickupFor(row, state, []).confirm(), false);
    globalThis.fetch = async () => new Response(JSON.stringify({ ...state, claim: { ...state.claim, status: 'completed' } }));
    assert.equal(await pickupFor(row, state, []).confirm(), true);
  } finally { globalThis.fetch = previousFetch; }
});

test('inline order action checks pending payment without a checkout screen', () => {
  const html = renderToStaticMarkup(createElement(PickupPanel, {
    row, pickup: pickupFor(row, state, []), walk: { seconds: 120, metres: 150 },
    directions: 'https://example.com', onClose() {},
  }));
  assert.match(html, /Check payment status/);




  assert.doesNotMatch(html, /I’ve picked it up|with your Bilt Card/);
});

test('duplicate demo reservation does not consume another item', () => {
  const item = { offerId: 'ui-test-offer', merchant: 'Cafe', item: 'Coffee', price: 300, original: 500 };
  store.reserve(item);
  store.reserve(item);
  const saved = JSON.parse(storage.get('bilt-pulse:workspace:v2'));
  assert.equal(saved.reservations.filter((r) => r.offerId === item.offerId).length, 1);
  assert.equal(saved.claimedNearby[item.offerId], 1);
});

test('expired demo hold cannot be paid and releases its inventory', () => {
  const saved = JSON.parse(storage.get('bilt-pulse:workspace:v2'));
  const held = saved.reservations.find((r) => r.offerId === 'ui-test-offer');
  const originalNow = Date.now;
  const count = saved.transactions.length;
  try {
    Date.now = () => held.expires + 1;
    assert.throws(() => store.pay(held.id), /reservation expired/);
    assert.equal(pickupFor({ id: held.offerId }, null, [held]), null);
  } finally { Date.now = originalNow; }
  const afterExpiry = JSON.parse(storage.get('bilt-pulse:workspace:v2'));
  assert.equal(afterExpiry.transactions.length, count);
  assert.equal(afterExpiry.claimedNearby[held.offerId], 0);
});

test('a real merchant without a bundled photo still has a labeled thumbnail', () => {
  const html = renderToStaticMarkup(createElement(OfferThumbnail, { row }));
  assert.match(html, /aria-label="Cafe logo"/);
  assert.match(html, /cafe-logo.png/);
  assert.match(html, /bg-contain/);
});

test('late Bilt responses cannot restore member data after disconnect', async () => {
  const previousFetch = globalThis.fetch;
  const pending = [];
  try {
    globalThis.fetch = (url) => url.includes('disconnect')
      ? Promise.resolve(new Response('{}'))
      : new Promise((resolve) => pending.push({ url, resolve }));
    member.syncMember(true, true);
    assert.equal(pending.length, 3);
    await member.disconnect();
    for (const { url, resolve } of pending) resolve(new Response(JSON.stringify(
      url.includes('/points') ? { pointsBalance: 1000 }
        : url.includes('card-limit') ? { creditLimitCents: 50000 }
          : { memberOffers: [{ title: 'Old account benefit' }] },
    )));
    await new Promise(setImmediate);
    assert.equal(member.getMemberSnapshot().connected, false);
    assert.equal(member.getMemberSnapshot().points, null);
    assert.equal(member.getMemberSnapshot().offers, null);
    assert.equal(member.getMemberSnapshot().loadingOffers, false);
  } finally { globalThis.fetch = previousFetch; }
});

test('failed disconnect keeps the account connected and displays an error', async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('{}');
    member.syncMember(true, true);
    await new Promise(setImmediate);
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Please retry disconnecting.' }), { status: 503 });
    await member.disconnect();
    assert.equal(member.getMemberSnapshot().connected, true);
    assert.equal(member.getMemberSnapshot().error, 'Please retry disconnecting.');
    assert.equal(member.getMemberSnapshot().busy, false);
  } finally { member.syncMember(true, false); globalThis.fetch = previousFetch; }
});



test('inline order confirmation completes without collecting card details', async () => {
  const previewState = { ...state, mode: 'demo', claim: { ...state.claim, status: 'held' } };
  const pickup = pickupFor(row, previewState, []);
  const html = renderToStaticMarkup(createElement(PickupPanel, {
    row, pickup, walk: { seconds: 120, metres: 150 }, directions: 'https://example.com', onClose() {},
  }));




  assert.match(html, /Place order/);
  assert.doesNotMatch(html, /Card number|Name on card|Security code|Order summary|role="dialog"/);
  const previousFetch = globalThis.fetch;
  const posted = [];
  try {
    globalThis.fetch = async (url, options) => {
      if (options?.method === 'POST') posted.push({ url, body: JSON.parse(options.body) });
      return new Response(JSON.stringify({ ...previewState, claim: { ...previewState.claim, status: 'completed' } }));
    };
    assert.equal(await pickup.confirm(), true);
    assert.deepEqual(posted, [{ url: '/api/claims/demo-complete?merchant=cafe', body: { id: 'claim-1' } }]);
  } finally { globalThis.fetch = previousFetch; }
});

test('a repeat purchase sends the completed claim for the selected offer', async () => {
  const previousFetch = globalThis.fetch;
  const requests = [];
  try {
    globalThis.fetch = async (url, options) => {
      requests.push([url, options?.body && JSON.parse(options.body)]);
      const claim = options?.method === 'POST' ? { id: 'next', status: 'held' } : { id: 'previous', status: 'completed' };
      return new Response(JSON.stringify({ ...state, mode: 'demo', claim }));
    };
    assert.equal((await reserveServerOffer('second', 'cafe')).claim.id, 'next');
    assert.deepEqual(requests, [
      ['/api/state?merchant=cafe&offer=second', undefined],
      ['/api/claims?merchant=cafe', { id: 'second', afterClaimId: 'previous' }],
    ]);
  } finally { globalThis.fetch = previousFetch; }
});

test('customer transactions display the empty state or the masked checkout receipt', async () => {
  const { CustomerTransactions } = await server.ssrLoadModule('/src/components/CustomerTransactions.tsx');
  const props = { error: false, onRetry() {}, onBrowse() {} };
  const render = (rows) => renderToStaticMarkup(createElement(CustomerTransactions, { ...props, rows }));
  assert.match(render([]), /No completed transactions yet/);
  const receipt = render([{
    merchant: '11th Street Cafe', item: 'House Coffee', amount: 390, completedAt: 1797100000000,
    paymentMethod: { brand: 'Mastercard', cardholderName: 'John Smith', last4: '1111', simulated: true },
  }]);
  for (const text of ['House Coffee', '11th Street Cafe', 'John Smith', 'Test Mastercard', '1111', 'Completed']) {
    assert.ok(receipt.includes(text));
  }
  assert.match(receipt, /\$3\.90/);
});


test('workspace and shop switching use history instead of reloading the document', async () => {
  const { navigate } = await server.ssrLoadModule('/src/lib/navigation.ts');
  const previousLocation = globalThis.location;
  const previousHistory = globalThis.history;
  const navigations = [];
  const reloads = [];
  globalThis.location = Object.assign(new URL('http://localhost:45454/?view=merchant&merchant=catch-nyc'), { assign: (url) => reloads.push(url) });
  globalThis.history = { pushState(_state, _title, url) {
    navigations.push(url);
    globalThis.location = Object.assign(new URL(url), { assign: (next) => reloads.push(next) });
  } };
  try {
    navigate('/?view=customer');
    assert.equal(new URL(navigations[0]).searchParams.get('view'), 'customer');
    assert.equal(new URL(navigations[0]).searchParams.get('merchant'), 'catch-nyc');
    navigate('/?view=merchant&merchant=11th-street-cafe');
    assert.equal(new URL(navigations[1]).searchParams.get('merchant'), '11th-street-cafe');
    assert.deepEqual(reloads, []);
    navigate('https://www.bilt.com/');
    assert.deepEqual(reloads, ['https://www.bilt.com/']);
  } finally { globalThis.location = previousLocation; globalThis.history = previousHistory; }
});


test('11th Street Cafe remains discoverable when it has no available offer', async () => {
  const { CustomerShops } = await server.ssrLoadModule('/src/components/CustomerShops.tsx');
  const html = renderToStaticMarkup(createElement(CustomerShops, {
    shops: [{ id: '11th-street-cafe', name: '11th Street Cafe', address: '327 W 11th St', lat: 40.7357905, lng: -74.0075879, offers: 0 }],
    selected: null, onSelect() {}, onClose() {},
  }));
  assert.match(html, /11th Street Cafe/);
  assert.match(html, /No offers right now/);
  assert.doesNotMatch(html, /Reserve for|% off/);
});

test('overlapping workspace refreshes share a request and allow later refreshes', async () => {
  const { refresh } = await server.ssrLoadModule('/src/lib/api.ts');
  const previousFetch = globalThis.fetch;
  const previousSession = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: () => null };
  let calls = 0;
  let release;
  try {
    globalThis.fetch = async () => {
      calls++;
      await new Promise((resolve) => { release = resolve; });
      return new Response(JSON.stringify({ merchantId: 'refresh-dedupe', claim: null }));
    };
    const first = refresh('refresh-dedupe');
    const second = refresh('refresh-dedupe');
    assert.equal(calls, 1);
    release();
    await Promise.all([first, second]);
    const next = refresh('refresh-dedupe');
    assert.equal(calls, 2);
    release();
    await next;
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.sessionStorage = previousSession;
  }
});
