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
      if (id.endsWith('/src/views/CustomerView.tsx')) return `${code}\nexport { pickupFor, PickupPanel, OfferThumbnail, ActivityView };`;
      if (id.endsWith('/src/views/MerchantView.tsx')) return `${code}\nexport { MenuSection };`;
      if (id.endsWith('/src/lib/api.ts')) return `${code}\nexport const getCachedState = getState;`;
      if (id.endsWith('/src/lib/member.ts')) return `${code}\nexport const getMemberSnapshot = () => state;`;
    },
  }],
});
after(() => server.close());
const { pickupFor, PickupPanel, OfferThumbnail } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
const member = await server.ssrLoadModule('/src/lib/member.ts');
const { MenuSection } = await server.ssrLoadModule('/src/views/MerchantView.tsx');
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
  const pickup = pickupFor(row, state);
  assert.equal(pickup.item, 'Actually reserved');
  assert.equal(pickup.price, 750);
  assert.equal(pickup.phase, 'checkout');
});

test('checking pending payment does not report order completion', async () => {
  const previousFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify(state));
    assert.equal(await pickupFor(row, state).confirm(), false);
    globalThis.fetch = async () => new Response(JSON.stringify({ ...state, claim: { ...state.claim, status: 'completed' } }));
    assert.equal(await pickupFor(row, state).confirm(), true);
  } finally { globalThis.fetch = previousFetch; }
});

test('inline order action checks pending payment without a checkout screen', () => {
  const html = renderToStaticMarkup(createElement(PickupPanel, {
    row, pickup: pickupFor(row, state), walk: { seconds: 120, metres: 150 },
    directions: 'https://example.com', onClose() {},
  }));
  assert.match(html, /Check payment status/);




  assert.doesNotMatch(html, /I’ve picked it up|with your Bilt Card/);
});

test('a merchant without its own photo receives a labeled food photograph', () => {
  const html = renderToStaticMarkup(createElement(OfferThumbnail, { row: { ...row, headline: 'Coffee' } }));
  assert.match(html, /<img /);
  assert.match(html, /alt="Coffee at Cafe"/);
  assert.match(html, /cat-espresso/);
});

test('map labels merge directory and workspace pins without merging distinct branches', async () => {
  const { uniqueShopMarkers } = await server.ssrLoadModule('/src/lib/map-markers.ts');
  const place = { id: 'place:kobrick-coffee', position: [0, 0], title: 'Kobrick Coffee Co.', detail: 'Bilt', muted: true };
  const shop = { ...place, id: 'shop:kobrick-coffee', detail: 'View shop', muted: false };
  const offer = { ...shop, id: 'server:kobrick-coffee', title: '$4.00', detail: 'Kobrick Coffee Co.' };
  assert.deepEqual(uniqueShopMarkers([place, shop]), [shop]);
  assert.deepEqual(uniqueShopMarkers([place, shop, offer]), [offer]);
  assert.deepEqual(uniqueShopMarkers([{ ...place, id: 'place:bilt:provider-id' }, shop]), [shop]);
  const branch = { ...place, id: 'place:kobrick-second-branch' };
  assert.equal(uniqueShopMarkers([place, branch]).length, 2);
  assert.deepEqual(uniqueShopMarkers([place, { ...offer, hidden: true }]), [place]);
});

test('merchant menus render native images and avoid a pancake photo for wraps', () => {
  const html = renderToStaticMarkup(createElement(MenuSection, { menu: [
    { sku: 'wrap', name: 'A.M. Wrap', category: 'Breakfast Specials', price: 1000 },
    { sku: 'pancakes', name: 'Buttermilk Pancakes', category: 'Breakfast Specials', price: 1200 },
    { sku: 'kobrick-espresso', name: 'Double Espresso', category: 'Hot Beverages', price: 525 },
  ] }));
  assert.equal((html.match(/<img /g) ?? []).length, 3);
  assert.doesNotMatch(html, /<canvas/);
  assert.match(html, /loading="lazy"/);
  assert.doesNotMatch(html, /Photo unavailable/);
  assert.match(html, /alt="Buttermilk Pancakes"/);
});

test('every category and the three missing dish thumbnails resolve to bundled photos', async () => {
  const { offerPhoto } = await server.ssrLoadModule('/src/lib/offer-photos.ts');
  const { hasPhoto } = await server.ssrLoadModule('/src/components/ui/photo.tsx');
  for (const category of ['Coffee', 'Bakery', 'Lunch', 'Drinks', 'Dessert', 'Grocery', 'Unknown']) {
    assert.equal(hasPhoto(offerPhoto({ id: 'unknown', headline: '', category })), true, category);
  }
  for (const [headline, key] of [['Edamame Dumplings', 'item-dumplings'], ['Insalata d’Autunno', 'item-salad'], ['Cheeseburger à l’Américaine', 'item-burger']]) {
    const photo = offerPhoto({ id: 'unknown', headline, category: 'Lunch' });
    assert.equal(photo, key);
    assert.equal(hasPhoto(photo), true);
  }
});

test('saved server reservations remain visible despite old reload markers', async () => {
  const previousFetch = globalThis.fetch;
  const previousSession = globalThis.sessionStorage;
  try {
    globalThis.sessionStorage = { getItem: () => 'saved-claim' };
    globalThis.fetch = async () => Response.json({ merchantId: 'saved-cafe', claim: { id: 'saved-claim', status: 'held' } });
    const api = await server.ssrLoadModule('/src/lib/api.ts');
    await api.refresh('saved-cafe');
    assert.equal(api.getCachedState('saved-cafe').claim.id, 'saved-claim');
  } finally { globalThis.fetch = previousFetch; globalThis.sessionStorage = previousSession; }
});

test('connected accounts show a points error and refresh action instead of asking to connect', async () => {
  const { ActivityView } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
  const html = renderToStaticMarkup(createElement(ActivityView, {
    now: Date.now(), connected: true, points: null, pointsLoading: false, pointsError: 'Bilt could not load points.',
    onRefreshPoints() {}, onBrowse() {}, claims: [], held: [], onOpenHeld() {}, onRelease() {}, approaches: null,
    shops: null, benefits: [], local: [], revision: 0, partners: [], needsConnect: false, canConnect: true,
    onConnect() {}, offerAt: () => null, onOpenOffer() {},
  }));
  assert.match(html, /Bilt could not load points/);
  assert.match(html, /Refresh points/);
  assert.doesNotMatch(html, /Connect Bilt to see/);
});

test('sidebar sync cannot restart the current account load or erase a points failure', async () => {
  const previousFetch = globalThis.fetch;
  try {
    member.syncMember(true, false);
    let calls = 0;
    let finishOffers;
    globalThis.fetch = async (url) => {
      calls++;
      if (url.includes('/offers')) return new Promise((resolve) => { finishOffers = () => resolve(Response.json({ memberOffers: [] })); });
      if (url.includes('/points')) return Response.json({ error: 'Points temporarily unavailable' }, { status: 502 });
      return Response.json({ creditLimitCents: 10000 });
    };
    member.syncMember(true, true, 'account-revision');
    member.syncMember(true, true);
    assert.equal(calls, 3);
    await new Promise(setImmediate);
    assert.equal(member.getMemberSnapshot().pointsError, 'Points temporarily unavailable');
    finishOffers();
    await new Promise(setImmediate);
    assert.equal(member.getMemberSnapshot().error, 'Points temporarily unavailable');
    assert.equal(member.getMemberSnapshot().loadingPoints, false);
    member.syncMember(true, false);
  } finally { globalThis.fetch = previousFetch; }
});

test('route caches preserve routes and shading after other origins and traffic levels', async () => {
  const { walkingRoute, walkMinutesFrom } = await server.ssrLoadModule('/src/lib/route.ts');
  const from = [0, 0], to = [400, 300];
  const first = walkingRoute(from, to, 0.5);
  const shading = walkMinutesFrom(from, 0.5);
  for (let n = 0; n < 8; n++) walkingRoute([n * 100, -n * 80], to, n / 10);
  assert.deepEqual(walkingRoute(from, to, 0.5), first);
  assert.deepEqual(walkMinutesFrom(from, 0.5), shading);
  assert.ok(first.seconds > 0);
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
  const pickup = pickupFor(row, previewState);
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
