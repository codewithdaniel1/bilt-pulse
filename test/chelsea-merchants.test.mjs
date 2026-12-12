import assert from 'node:assert/strict';
import test from 'node:test';
import { withBiltMerchantTools } from '../lib/bilt.mjs';
import { checkChelseaMerchants, chelseaDirectory, chelseaMarket, locateChelseaListings, readChelseaListings } from '../lib/chelsea-merchants.mjs';
import { matchNycAddress } from '../lib/nyc-geosearch.mjs';
import { HttpError } from '../lib/pulse.mjs';

const makePayload = (...merchants) => ({ success: true, data: { merchants } });

test('geographic searches reuse one MCP connection and use the advertised read-only schema', async (t) => {
  const argumentsPassed = [];
  let initialized = 0;
  let catalogsRead = 0;
  const tool = {
    name: 'omnisearch',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object', required: ['query'],
      properties: {
        query: { type: 'string' }, latitude: { type: 'number' },
        longitude: { type: 'number' }, page_size: { type: 'integer' },
      },
    },
  };
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'GET') return new Response(null, { status: 405 });
    const rpc = JSON.parse(options.body);
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (rpc.method === 'initialize') {
      initialized++;
      result = { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (rpc.method === 'tools/list') {
      catalogsRead++;
      result = { tools: [tool] };
    } else {
      assert.equal(rpc.params.name, 'omnisearch');
      argumentsPassed.push(rpc.params.arguments);
      result = { content: [], structuredContent: makePayload() };
    }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
  });
  const session = { member: { access: 'fixture', expires: Date.now() + 60_000 } };
  const results = await withBiltMerchantTools(session, ({ search }) => Promise.all([
    search(chelseaMarket), search(chelseaMarket, 'cafes and coffee shops'),
  ]));
  assert.deepEqual(results, [makePayload(), makePayload()]);
  assert.equal(initialized, 1);
  assert.equal(catalogsRead, 1);
  tool.annotations.readOnlyHint = false;
  await assert.rejects(withBiltMerchantTools(session, ({ search }) => search(chelseaMarket)), /read-only geographic merchant search/);
  assert.deepEqual(argumentsPassed, ['restaurants', 'cafes and coffee shops'].map((query) => ({
    query, latitude: chelseaMarket.lat, longitude: chelseaMarket.lng, page_size: 30,
  })));
});

test('directory keeps verified nearby pins, identifies their sources, and drops raw Bilt benefit data', async () => {
  const biltPin = { latitude: chelseaMarket.lat + 0.002, longitude: chelseaMarket.lng };
  const payload = makePayload(
    { markdown_link: '[Buddakan NY](https://example.test)', merchant_catalog_id: 'market-one',
      address: { street: '75 Ninth Avenue', city: 'New York', state: 'NY' }, is_dining_partner: true, offers: ['fixture'] },
    { name: 'Nearby merchant', merchant_catalog_id: 'market-two',
      address: { street: '40 9th Ave', city: 'New York', state: 'NY' }, coordinates: biltPin },
    { name: 'Out of radius', merchant_catalog_id: 'far', coordinates: { ...biltPin, latitude: 40.8 } },
    { name: 'Same name out of town', merchant_catalog_id: 'out-of-town',
      address: { street: '40 9th Ave', city: 'Philadelphia', state: 'PA' } },
    { name: 'Unresolved', merchant_catalog_id: 'missing', address: { street: 'Unknown Place' } },
  );
  const geocoded = [];
  const live = await locateChelseaListings(readChelseaListings(payload), async (street) => {
    geocoded.push(street);
    return street === '75 Ninth Avenue' ? { lat: chelseaMarket.lat, lng: chelseaMarket.lng, source: 'nyc_geosearch' } : null;
  });
  assert.deepEqual(geocoded, ['75 Ninth Avenue', 'Unknown Place']);
  assert.deepEqual(live.map((merchant) => [merchant.id, merchant.location.source, merchant.source]), [
    ['buddakan', 'nyc_geosearch', 'bilt_mcp'],
    ['bilt:market-two', 'bilt_mcp', 'bilt_mcp'],
  ]);
  assert.equal(live[0].offers, undefined);
  const directory = chelseaDirectory('ok', live);
  assert.equal(directory.merchants.filter((merchant) => merchant.id === 'buddakan').length, 1);
  assert.equal(directory.merchants.find((merchant) => merchant.id === 'catch-nyc').source, 'public');
});

test('area discovery combines restaurant, café and bakery queries and caps merged live listings at 150', async () => {
  const centers = [];
  const queries = new Set();
  const result = await checkChelseaMerchants({}, {
    withTools: (_session, useTools) => useTools({
      search: async (center, query) => {
        queries.add(query);
        const index = centers.push(center) - 1;
        const merchants = Array.from({ length: 25 }, (_, i) => {
          const number = index * 20 + i;
          return {
            merchant_catalog_id: `merchant-${number}`, name: `Merchant ${number}`,
            coordinates: { lat: chelseaMarket.lat + number / 100_000, lng: chelseaMarket.lng },
          };
        });
        return makePayload(...merchants, {
          merchant_catalog_id: 'too-far', name: 'Outside Chelsea Market', coordinates: { lat: 40.77, lng: chelseaMarket.lng },
        });
      },
      lookup: async () => makePayload(),
    }),
    locate: async () => assert.fail('These merchants already have GPS pins.'),
  });
  assert.deepEqual([...queries], ['restaurants', 'cafes and coffee shops', 'bakeries and dessert shops']);
  assert.equal(new Set(centers.map(({ lat, lng }) => `${lat},${lng}`)).size, 7);
  const live = result.merchants.filter((merchant) => merchant.source === 'bilt_mcp');
  assert.equal(live.length, 150);
  assert.equal(new Set(live.map((merchant) => merchant.biltMerchantId)).size, 150);
  assert.ok(live.every((merchant) => merchant.distanceMeters <= chelseaMarket.radiusMeters));
  assert.deepEqual(result.coverage, {
    searchedAreas: 7, plannedAreas: 7, searchedQueries: 13, plannedQueries: 13, listingLimit: 150,
    liveListings: 150, moreAvailable: true, rateLimited: false,
  });
});

test('a provider rate limit stops later search batches and keeps nearby results already fetched', async () => {
  let calls = 0;
  const directory = await checkChelseaMerchants({}, {
    withTools: (_session, useTools) => useTools({
      async search() {
        if (++calls > 1) throw new HttpError(429, 'Rate limited');
        return makePayload({ merchant_catalog_id: 'local', name: 'Local result', coordinates: chelseaMarket });
      },
      lookup: () => assert.fail('Named lookups must wait until the geographic searches are complete.'),
    }),
  });
  assert.equal(calls, 3);
  assert.equal(directory.biltStatus, 'partial');
  assert.equal(directory.coverage.rateLimited, true);
  assert.equal(directory.coverage.liveListings, 1);
  assert.equal(directory.merchants.find(({ id }) => id === 'bilt:local').source, 'bilt_mcp');
});

test('estimated distances avoid far-away address lookups without rejecting a verified local pin', async () => {
  const payload = makePayload(
    { merchant_catalog_id: 'far-address', name: 'Far address', address: '110 Broadway, New York, NY', distance_miles: 3 },
    { merchant_catalog_id: 'local-pin', name: 'Local pin', distance_miles: 3,
      coordinates: { lat: chelseaMarket.lat, lng: chelseaMarket.lng } },
  );
  const listings = readChelseaListings(payload, { searchCenter: chelseaMarket });
  const result = await locateChelseaListings(listings, async () => assert.fail('The far-away address should not be geocoded.'));
  assert.deepEqual(result.map((merchant) => merchant.biltMerchantId), ['local-pin']);
});

test('NYC GeoSearch pin requires a Manhattan point matching the street and house number', () => {
  const entry = (borough, housenumber) => ({
    properties: { borough, housenumber, street: '9 AVENUE' },
    geometry: { type: 'Point', coordinates: [chelseaMarket.lng, chelseaMarket.lat] },
  });
  const nearbyWrong = [entry('Brooklyn', '75'), entry('Manhattan', '76')];
  assert.equal(matchNycAddress({ features: nearbyWrong }, '75 Ninth Avenue'), null);
  assert.deepEqual(matchNycAddress({ features: [...nearbyWrong, entry('Manhattan', '75')] }, '75 Ninth Avenue'), {
    lat: chelseaMarket.lat, lng: chelseaMarket.lng, source: 'nyc_geosearch',
  });
});
