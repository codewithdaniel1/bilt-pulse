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
      if (id.endsWith('/src/views/CustomerView.tsx')) return `${code}\nexport { pickupFor, PickupPanel, OfferThumbnail, ActivityView, StorePanel, quickCartItem, ActivityCart, availableCartLines };`;
      if (id.endsWith('/src/views/MerchantView.tsx')) return `${code}\nexport { MenuSection, recommendSettings, scheduledMinutes }; `;
      if (id.endsWith('/src/components/MerchantAnalytics.tsx')) return `${code}\nexport { SalesChannels };`;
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

test('neighborhood restaurant menus offer ordering instead of a menu-search action', async () => {
  const { StorePanel } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
  const html = renderToStaticMarkup(createElement(StorePanel, {
    row: { id: 'demo:order-cafe', merchant: 'Neighborhood Cafe', headline: 'Chicken Tacos', category: 'Lunch',
      address: '1 Main St', lat: 40.74, lng: -74, position: [0, 0], discount: 20, fromPrice: 1280,
      available: 10, quantity: 10, expires: Date.now() + 600000, rating: 0, simulated: true,
      menu: [{ name: 'Chicken Tacos', price: 1600, sale: 1280, deal: true }] },
    walk: { points: [[0, 0], [100, 0]], times: [0, 100], metres: 100, seconds: 100, crowdSeconds: 0, busiest: null, kind: 'walk',
      legs: [{ kind: 'walk', points: [[0, 0], [100, 0]], metres: 100, seconds: 100 }] },
    travelMode: 'best', onTravelMode() {},
    ask: { maxPrice: null, maxWalk: null, categories: [], text: '' }, benefits: [], partner: null, pickup: null, onClose() {},
  }));
  assert.match(html, /aria-label="Add Chicken Tacos"/);
  assert.match(html, /\$12\.80/);
  assert.doesNotMatch(html, /Find menu|View menu/);
  assert.match(html, /role="radiogroup"[^>]*>.*Fastest.*Walk.*Subway.*Bike/);
});

test('a shop reached by subway shows the line, stops and travel-mode choice', async () => {
  const { StorePanel } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
  const { travelRoute } = await server.ssrLoadModule('/src/lib/transit.ts');
  const { toScene } = await server.ssrLoadModule('/src/lib/geo.ts');
  const position = toScene(40.7172, -73.9566);
  const walk = travelRoute(toScene(40.7357905, -74.0075879), position, 0.5, 'subway');
  const html = renderToStaticMarkup(createElement(StorePanel, {
    row: { id: 'demo:far-cafe', merchant: 'Far Cafe', headline: 'Tacos', category: 'Lunch', address: '1 Bedford Ave',
      lat: 40.7172, lng: -73.9566, position, discount: 20, fromPrice: 1280, available: 10, quantity: 10,
      expires: Date.now() + 600000, rating: 0, simulated: true, menu: [{ name: 'Tacos', price: 1600, sale: 1280, deal: true }] },
    walk, travelMode: 'subway', onTravelMode() {},
    ask: { maxPrice: null, maxWalk: null, categories: [], text: '' }, benefits: [], partner: null, pickup: null, onClose() {},
  }));
  assert.match(html, /subway/i);
  assert.match(html, /aria-label="Directions"/);
  assert.match(html, />L</);
  assert.match(html, /Bedford Av/);
  assert.match(html, /aria-checked="true"[^>]*>(<span aria-hidden[^>]*><\/span>)?<span class="relative">Subway/);
});

test('neighborhood ordering preserves the chosen item, confirms once and creates a tracked pickup', async () => {
  const { reserveNeighborhoodOrder } = await server.ssrLoadModule('/src/lib/neighborhood-checkout.ts');
  const orders = await server.ssrLoadModule('/src/lib/orders.ts');
  const input = { merchantId: 'order-cafe', merchant: 'Neighborhood Cafe', item: 'Chicken Tacos', total: 1280, original: 1600,
    walk: { points: [[0, 0], [100, 0]], times: [0, 100], metres: 100, seconds: 100, crowdSeconds: 0, busiest: null, kind: 'walk',
      legs: [{ kind: 'walk', points: [[0, 0], [100, 0]], metres: 100, seconds: 100 }] } };
  const id = reserveNeighborhoodOrder(input);
  assert.equal(reserveNeighborhoodOrder(input), id);
  const pickup = pickupFor({ id: 'demo:order-cafe' }, null, orders.getPickupOrders());
  assert.equal(pickup.id, id);
  assert.equal(pickup.item, 'Chicken Tacos');
  assert.equal(pickup.price, 1280);
  assert.equal(pickup.phase, 'local');
  const html = renderToStaticMarkup(createElement(PickupPanel, { row: { merchant: input.merchant }, pickup, onClose() {} }));
  assert.match(html, /Complete checkout/);
  assert.doesNotMatch(html, /Mastercard|staging|test card/);
  assert.equal(await pickup.confirm(), true);
  assert.equal(await pickup.confirm(), true);
  const completed = orders.getPickupOrders().find((order) => order.id === id);
  assert.equal(completed.status, 'paid');
  assert.equal(completed.original - completed.total, 320);
  assert.equal(completed.journey.durationSeconds, 100);
  assert.equal(orders.getPickupOrders().filter((order) => order.id === id).length, 1);
  assert.throws(() => reserveNeighborhoodOrder({ ...input, total: -1 }), /price is unavailable/);
});

test('merchant dashboard channel chart presents accurate counts and accessible shares', async () => {
  const { SalesChannels } = await server.ssrLoadModule('/src/components/MerchantAnalytics.tsx');
  const html = renderToStaticMarkup(createElement(SalesChannels, { channels: [
    { channel: 'in_store', orders: 3, revenue: 3000 }, { channel: 'pickup', orders: 1, revenue: 1000 },
    { channel: 'delivery', orders: 0, revenue: 0 },
  ] }));
  assert.match(html, /Sales channels/);
  assert.match(html, /aria-label="Order mix. in store 75%, pickup 25%."/);
  assert.match(html, /3 orders/);
  assert.match(html, /\$30\.00/);
  const empty = renderToStaticMarkup(createElement(SalesChannels, { channels: [] }));
  assert.match(empty, /No channel orders/);
  assert.doesNotMatch(empty, /NaN/);
});

test('Aceternity metric cards preserve accessible labels, values and comparison details', async () => {
  const { default: MetricCard } = await server.ssrLoadModule('/src/components/3d-card-demo.tsx');
  const html = renderToStaticMarkup(createElement(MetricCard, { label: 'Revenue', value: '$179,825.90',
    detail: '-3% vs. previous 7 days', tone: 'revenue' }));
  assert.match(html, /<dt[^>]*>Revenue<\/dt>/);
  assert.match(html, /\$179,825\.90/);
  assert.match(html, /-3% vs. previous 7 days/);
  assert.match(html, /aceternity-3d-card/);
  assert.doesNotMatch(html, /Sign up|Try now|<img/);
});

test('location header replaces the sidebar title without accessing device location on render', async () => {
  const { LocationControl, headquartersLocation } = await server.ssrLoadModule('/src/components/LocationControl.tsx');
  const html = renderToStaticMarkup(createElement(LocationControl, { value: headquartersLocation(), onChange: async () => {} }));
  assert.match(html, /<h1[^>]*>Explore nearby<\/h1>/);
  assert.match(html, /Change location, currently Bilt HQ/);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.doesNotMatch(html, /Nearby offers|Your activity/);
});

test('NYC location search calls the same-origin API and returns its place results', async () => {
  const { searchNycLocations } = await server.ssrLoadModule('/src/lib/location-search.ts');
  const fetcher = async (path) => {
    assert.equal(path, '/api/locations/search?q=120+Broadway');
    return Response.json({ locations: [
      { label: '120 Broadway', detail: '120 Broadway, New York, NY', lat: 40.708, lng: -74.009 },
    ] });
  };
  assert.deepEqual(await searchNycLocations('120 Broadway', new AbortController().signal, fetcher), [
    { label: '120 Broadway', detail: '120 Broadway, New York, NY', lat: 40.708, lng: -74.009 },
  ]);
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
  const catchOffer = { ...offer, id: 'demo:catch-ny', detail: 'Catch NY', highlighted: true };
  const catchPin = { ...shop, id: 'shop:catch-nyc', title: 'Catch NYC' };
  assert.deepEqual(uniqueShopMarkers([catchPin, catchOffer]), [catchOffer]);
  const selected = { ...catchPin, active: true };
  assert.deepEqual(uniqueShopMarkers([selected, catchOffer]), [selected]);
});

test('11th Street Cafe disappears outside the radius and reappears inside, including its selected shop pin', async () => {
  const { customerMapMarkers } = await server.ssrLoadModule('/src/lib/map-markers.ts');
  const { merchantLocations, biltHq } = await server.ssrLoadModule('/src/data/locations.ts');
  const { toScene } = await server.ssrLoadModule('/src/lib/geo.ts');
  const center = toScene(biltHq.lat, biltHq.lng);
  const cafe = merchantLocations['11th-street-cafe'];
  const position = toScene(cafe.lat, cafe.lng);
  const metres = Math.hypot(position[0] - center[0], position[1] - center[1]);
  const shop = { id: 'shop:11th-street-cafe', position, title: cafe.name, detail: 'View shop', active: true };
  assert.deepEqual(customerMapMarkers([shop], center, metres - 1), []);
  assert.deepEqual(customerMapMarkers([shop], center, metres), [shop]);
  assert.deepEqual(customerMapMarkers([shop], center, metres + 1), [shop]);
  assert.deepEqual(customerMapMarkers([shop], center, metres - 1), []);
  const offer = { ...shop, id: 'server:11th-street-cafe', title: '$5.00', detail: cafe.name };
  assert.deepEqual(customerMapMarkers([offer, shop], center, metres - 1), []);
  assert.deepEqual(customerMapMarkers([offer, shop], center, metres + 1), [offer]);
});

test('customer map shows store pins without a Bilt account, limited to the chosen distance', async () => {
  const { customerMapMarkers } = await server.ssrLoadModule('/src/lib/map-markers.ts');
  const pins = [
    { id: 'shop:cafe', title: 'Cafe', detail: 'View shop', position: [10, 0], active: true },
    { id: 'demo:other', title: '$12', detail: 'Other place', position: [20, 0] },
  ];
  assert.equal(customerMapMarkers(pins, [0, 0], 100).length, 2);
  assert.deepEqual(customerMapMarkers(pins, [0, 0], 15).map((pin) => pin.id), ['shop:cafe']);
  const hidden = ['Catch NYC', 'Catch NY', 'Kobrick Coffee Co.'].map((title, index) => ({ id: `shop:${index}`, title, detail: '', position: [5, 0] }));
  assert.deepEqual(customerMapMarkers([...hidden, ...pins], [0, 0], 100), pins);
});

test('merchant suggestions respect margin and fixed-price staging; a one-time schedule runs only in its window', async () => {
  const { recommendSettings, scheduledMinutes } = await server.ssrLoadModule('/src/views/MerchantView.tsx');
  const item = { price: 1000, cost: 700, minimumContribution: 0, maxDiscount: 2 };
  assert.deepEqual(recommendSettings([item], (miles) => miles === 0.25 ? 30 : 80, true), {
    discount: 2, radius: 0.25, limit: 3, when: { kind: 'now', minutes: 90 },
  });
  assert.equal(recommendSettings([{ ...item, maxDiscount: 0 }], () => 30, false, true).discount, 0);
  assert.equal(recommendSettings([{ ...item, maxDiscount: 0 }], () => 30, false), null);
  const when = { kind: 'once', startsAt: '2026-12-20T15:30', minutes: 30 };
  const start = Date.parse(when.startsAt);
  assert.equal(scheduledMinutes(when, start - 1), 0);
  assert.equal(scheduledMinutes(when, start + 600_000), 20);
  assert.equal(scheduledMinutes(when, start + 26 * 60_000), 0);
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

test('new directory shops receive named dishes and a food photograph for every cuisine', async () => {
  const { neighborhoodMenu } = await server.ssrLoadModule('/src/data/neighborhood-menus.ts');
  const { offerPhoto } = await server.ssrLoadModule('/src/lib/offer-photos.ts');
  const { hasPhoto } = await server.ssrLoadModule('/src/components/ui/photo.tsx');
  for (const name of ['Cookshop', 'MadDough Bagels', 'Ramen Ishida Chelsea', 'Mole Mexican Bar & Grill', 'AnnTremet Cake', 'Don Angie', 'Cafe Cluny']) {
    const menu = neighborhoodMenu({ name });
    assert.ok(menu.length >= 3);
    assert.ok(menu.every((item) => item.name.length > 3 && item.price > 0 && !/menu item|menu selection/i.test(item.name)));
    assert.ok(hasPhoto(offerPhoto({ id: name, headline: menu[0].name, menu, category: 'Lunch' })));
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

test('swipe quick-add picks the advertised deal and never substitutes a different item', async () => {
  const { quickCartItem } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
  const item = { name: 'Sandwich', deal: true, available: 2 };
  const row = { headline: item.name, available: 3, menu: [{ name: 'Soup', deal: true }, item] };
  assert.equal(quickCartItem(row), item);
  assert.equal(quickCartItem({ ...row, menu: [row.menu[0], { ...item, available: 0 }] }), undefined);
  assert.equal(quickCartItem({ ...row, headline: '2 items on offer' }), undefined);
});

test('Activity cart has a separate Place order action and rejects stale quantities', async () => {
  const { ActivityCart, availableCartLines } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
  const item = { name: 'Sandwich', deal: true, price: 1200, sale: 900, offerId: 'offer-1', available: 2 };
  const row = { id: 'server:cafe', merchant: 'Cafe', available: 2, menu: [item], server: { merchantId: 'cafe' } };
  assert.deepEqual(availableCartLines(row, { 'offer-1': 2 }), [{ item, quantity: 2, price: 900 }]);
  assert.deepEqual(availableCartLines(row, { 'offer-1': 3 }), []);
  assert.deepEqual(availableCartLines(row, { 'offer-1': 1, expired: 1 }), []);
  const html = renderToStaticMarkup(createElement(ActivityCart, { carts: { [row.id]: { 'offer-1': 2 } }, rows: [row], placing: null, hasOrder: () => false }));
  assert.match(html, /Place order/);
  assert.match(html, /2 × Sandwich/);
});

test('connected accounts show a points error without a manual refresh action', async () => {
  const { ActivityView } = await server.ssrLoadModule('/src/views/CustomerView.tsx');
  const html = renderToStaticMarkup(createElement(ActivityView, {
    now: Date.now(), connected: true, points: null, pointsLoading: false, pointsError: 'Bilt could not load points.',
    cart: createElement('section', { 'aria-label': 'Cart' }),
    onBrowse() {}, claims: [], held: [], onOpenHeld() {}, onRelease() {}, approaches: null,
    shops: null, benefits: [], local: [], revision: 0, partners: [], needsConnect: false, canConnect: true,
    onConnect() {}, offerAt: () => null, onOpenOffer() {},
  }));
  assert.match(html, /Bilt could not load points/);
  assert.doesNotMatch(html, /Refresh points/);
  assert.doesNotMatch(html, /Connect Bilt to see|Recommended for you/);
  assert.match(html, /aria-label="Your Bilt rewards"[\s\S]*aria-label="Cart"/);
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
    void member.loadPoints();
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




  assert.match(html, /Complete checkout/);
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

test('changing a neighborhood dish or price replaces the unpaid reservation instead of reusing another item', async () => {
  const { reserveNeighborhoodOrder } = await server.ssrLoadModule('/src/lib/neighborhood-checkout.ts');
  const orders = await server.ssrLoadModule('/src/lib/orders.ts');
  const base = { merchantId: 'replacement-cafe', merchant: 'Replacement Cafe', item: 'Latte', total: 400, original: 500,
    walk: { points: [[0, 0], [100, 0]], times: [0, 100], seconds: 100 } };
  const first = reserveNeighborhoodOrder(base);
  assert.equal(reserveNeighborhoodOrder(base), first);
  const second = reserveNeighborhoodOrder({ ...base, item: 'Sandwich', total: 1200, original: 1500 });
  assert.notEqual(second, first);
  const snapshot = orders.getPickupOrders();
  assert.equal(snapshot.find((order) => order.id === first).status, 'cancelled');
  assert.equal(snapshot.find((order) => order.id === second).item, 'Sandwich');
  assert.equal(snapshot.find((order) => order.id === second).total, 1200);
  const third = reserveNeighborhoodOrder({ ...base, item: 'Sandwich', total: 1300, original: 1500 });
  assert.notEqual(third, second);
  assert.equal(orders.getPickupOrders().find((order) => order.id === second).status, 'cancelled');
  assert.equal(orders.getPickupOrders().filter((order) => order.merchantId === base.merchantId && order.status === 'reserved').length, 1);
});

test('the Bilt benefit filter includes directory reward partners even without a matching account promotion', async () => {
  const { hasBiltBenefit } = await server.ssrLoadModule('/src/data/benefits.ts');
  assert.equal(hasBiltBenefit([], 'Partner Cafe', { diningPartner: true }), true);
  assert.equal(hasBiltBenefit([], 'Unrelated Cafe', { diningPartner: false }), false);
  assert.equal(hasBiltBenefit([{ title: 'Save at Partner Cafe', description: 'Eligible member offer' }], 'Partner Cafe', null), true);
  assert.equal(hasBiltBenefit([], 'Unrelated Cafe', null), false);
  const offer = [{ title: 'Save at Partner Cafe', description: 'Eligible member offer' }];
  assert.equal(hasBiltBenefit(offer, 'Partner Cafe', { diningPartner: false }, new Set(['dining'])), false);
  assert.equal(hasBiltBenefit(offer, 'Partner Cafe', { diningPartner: false }, new Set(['member_offer'])), true);
  assert.equal(hasBiltBenefit([], 'Partner Cafe', { diningPartner: true }, new Set(['member_offer'])), false);
  assert.equal(hasBiltBenefit([], 'Partner Cafe', { diningPartner: true }, new Set(['dining'])), true);
});

test('100+ food photos exist, are credited, and never put duplicate food pictures next to each other', async () => {
  const { assignOfferPhotos } = await server.ssrLoadModule('/src/lib/offer-photos.ts');
  const { hasPhoto } = await server.ssrLoadModule('/src/components/ui/photo.tsx');
  const { photoCredits } = await server.ssrLoadModule('/src/data/photo-credits.ts');
  const foodPhotos = (await server.ssrLoadModule('/src/data/food-photos.json')).default;
  const allNewKeys = Object.values(foodPhotos.byBucket).flat();
  assert.ok(allNewKeys.length >= 100, `expected >= 100 new food photos, got ${allNewKeys.length}`);
  for (const key of allNewKeys) {
    assert.equal(hasPhoto(key), true, `missing bundled webp for ${key}`);
    assert.ok(photoCredits[key], `missing credit for ${key}`);
  }

  const samples = [
    ...Array.from({ length: 15 }, (_, i) => ({ id: `demo:italian-${i}`, headline: 'Rigatoni alla Vodka', category: 'Lunch' })),
    ...Array.from({ length: 15 }, (_, i) => ({ id: `demo:coffee-${i}`, headline: 'Cappuccino', category: 'Coffee' })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: `demo:taco-${i}`, headline: 'Chicken Tacos', category: 'Lunch' })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: `demo:bakery-${i}`, headline: 'Butter Croissant', category: 'Bakery' })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: `demo:sushi-${i}`, headline: 'Salmon Avocado Roll', category: 'Lunch' })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: `demo:drinks-${i}`, headline: 'Classic Negroni', category: 'Drinks' })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: `demo:dessert-${i}`, headline: 'Chocolate Layer Cake', category: 'Dessert' })),
    ...Array.from({ length: 10 }, (_, i) => ({ id: `demo:pizza-${i}`, headline: 'Margherita Pizza', category: 'Lunch' })),
  ];
  const assigned = assignOfferPhotos(samples);
  const sequence = samples.map((s) => assigned.get(s.id));
  assert.equal(sequence.length, 100);
  for (let i = 0; i < sequence.length; i++) {
    assert.equal(hasPhoto(sequence[i]), true);
    if (i > 0) assert.notEqual(sequence[i], sequence[i - 1], `adjacent duplicate at index ${i}: ${sequence[i]}`);
  }
  assert.ok(new Set(sequence).size >= 65, `expected high variety across 100 rows, got ${new Set(sequence).size}`);

  const { offerPhoto } = await server.ssrLoadModule('/src/lib/offer-photos.ts');
  assert.match(offerPhoto({ id: 'unknown', headline: 'Chicken Tacos', category: 'Lunch' }), /^food-tacos-/);
  assert.match(offerPhoto({ id: 'unknown', headline: 'Spicy Miso Ramen', category: 'Lunch' }), /^lune-noodle|^food-ramen-/);
  assert.match(offerPhoto({ id: 'unknown', headline: 'Lobster Roll', category: 'Lunch' }), /^food-seafood-/);
  assert.match(offerPhoto({ id: 'unknown', headline: 'Classic Negroni', category: 'Drinks' }), /^food-drinks-/);
  assert.match(offerPhoto({ id: 'unknown', headline: 'Pastrami on Rye', category: 'Lunch' }), /^marrow-deli|^food-sandwich-/);
  assert.match(offerPhoto({ id: 'unknown', headline: 'Margherita Pizza', category: 'Lunch' }), /^mercer-slice|^food-pizza-/);
});
