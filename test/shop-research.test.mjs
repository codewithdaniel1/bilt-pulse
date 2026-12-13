import assert from 'node:assert/strict';
import test from 'node:test';
import { createShopResearch, matchingImages, publicReviews, researchShopsTogether } from '../lib/shop-research.mjs';
import { publicAddress } from '../lib/menu-images.mjs';

test('menu photos require an exact item label and a public HTTPS source', () => {
  const items = [{ name: 'Latte', price: 450 }, { name: 'Croissant', price: 500 }];
  const images = matchingImages('![Latte](/latte.jpg)\n![Our restaurant](https://cafe.example/shop.jpg)\n![Croissant](http://127.0.0.1/private)', items, 'https://cafe.example/menu');
  assert.deepEqual([...images], [['Latte', 'https://cafe.example/latte.jpg']]);
});

test('image downloads reject private, local and reserved addresses', () => {
  for (const address of ['127.0.0.1', '10.2.3.4', '172.16.1.2', '192.168.2.3', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fc00::1', 'fe80::1', '2001:db8::1', '2002:7f00:1::']) assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress('8.8.8.8'), true);
  assert.equal(publicAddress('2606:4700:4700::1111'), true);
});

test('research coalesces public requests, matches photos and never needs member credentials', async () => {
  let requests = 0;
  const service = createShopResearch({ stringKey: 'test-string', googleKey: 'test-google',
    fetcher: async (url, options) => {
      requests++;
      assert.doesNotMatch(options.body, /member|token|pointsBalance/);
      if (url.includes('googleapis')) {
        assert.equal(options.headers['X-Goog-FieldMask'], 'places.id');
        return Response.json({ places: [{ id: 'ChIJ_test' }] });
      }
      return Response.json({ markdown: 'Latte $4.50\n![Latte](https://cafe.example/latte.jpg)' });
    },
    saveImage: async (source) => { assert.equal(source, 'https://cafe.example/latte.jpg'); return `/menu-images/${'a'.repeat(64)}.jpg`; },
  });
  const shop = { id: 'shop-1', name: 'Cafe', address: '1 Main St, New York NY', website: 'https://cafe.example' };
  const [a, b] = await Promise.all([service.research(shop), service.research(shop)]);
  assert.equal(a, b);
  assert.equal(a.status, 'ok');
  assert.equal(a.menu[0].name, 'Latte');
  assert.match(a.menu[0].photo, /^\/menu-images\//);
  assert.match(a.googleMapsUrl, /query_place_id=ChIJ_test/);
  await service.research(shop);
  assert.equal(requests, 3);
});

test('research publishes a complete directory in source order after concurrent lookups', async () => {
  const started = [];
  const release = new Map();
  const progress = [];
  const shops = [0, 1, 2, 3].map((id) => ({ id }));
  let published = false;
  const batch = researchShopsTogether(shops, (shop) => new Promise((resolve) => {
    started.push(shop.id);
    release.set(shop.id, () => resolve({ id: shop.id }));
  }), () => true, (count) => progress.push(count)).then((results) => {
    published = true;
    return results;
  });
  assert.deepEqual(started, [0, 1, 2]);
  release.get(2)();
  await new Promise(setImmediate);
  assert.deepEqual(started, [0, 1, 2, 3]);
  assert.equal(published, false);
  release.get(3)();
  release.get(1)();
  await new Promise(setImmediate);
  assert.equal(published, false);
  release.get(0)();
  assert.deepEqual(await batch, shops);
  assert.deepEqual(progress, [1, 2, 3, 4]);
});

test('public research limits provider calls without serializing every shop', async () => {
  const release = [];
  let active = 0;
  let peak = 0;
  const service = createShopResearch({ googleKey: 'test', fetcher: () => new Promise((resolve) => {
    active++;
    peak = Math.max(peak, active);
    release.push(() => { active--; resolve(Response.json({ places: [] })); });
  }) });
  const jobs = Array.from({ length: 7 }, (_, id) => service.research({ id: String(id), name: `Shop ${id}` }));
  await new Promise(setImmediate);
  assert.equal(peak, 6);
  assert.equal(release.length, 6);
  release[0]();
  await new Promise(setImmediate);
  assert.equal(release.length, 7);
  for (const done of release.slice(1)) done();
  assert.equal((await Promise.all(jobs)).length, 7);
});

test('public review excerpts preserve attribution and reject unsafe links', () => {
  const reviews = publicReviews([{ text: 'Great coffee', author_name: 'Alex', rating: 5, url: 'https://reviews.example/cafe' },
    { text: 'Bad link', url: 'javascript:alert(1)' }, { text: '' }], 'https://cafe.example');
  assert.deepEqual(reviews, [{ text: 'Great coffee', author: 'Alex', rating: 5, source: 'https://reviews.example/cafe' }]);
});

test('missing research keys and ambiguous business matches never invent menu data', async () => {
  const shop = { id: 'shop-2', name: 'Cafe', address: 'New York', location: { lat: 40.74, lng: -74 } };
  const missing = await createShopResearch().research(shop);
  assert.equal(missing.status, 'needs_string_key');
  assert.deepEqual(missing.menu, []);
  const service = createShopResearch({ stringKey: 'test', fetcher: async () => Response.json({ places: [{ name: 'Cafe', website: 'https://cafe.example', lat: 34, lng: -118 }] }) });
  const ambiguous = await service.research(shop);
  assert.equal(ambiguous.status, 'no_verified_website');
  assert.deepEqual(ambiguous.menu, []);
});
