import assert from 'node:assert/strict';
import test from 'node:test';
import { withBiltMerchantTools } from '../lib/bilt.mjs';
import {
  biltHq, biltHqArea, checkBiltHqLocalMerchants, checkBiltHqMerchants, checkChelseaMerchants,
  chelseaDirectory, chelseaMarket, locateDirectoryListings, readDirectoryListings,
} from '../lib/merchant-directory.mjs';
import { matchCensusAddress, metroAddress } from '../lib/census-geocoder.mjs';
import { matchNycAddress } from '../lib/nyc-geosearch.mjs';
import { distanceMeters, HttpError, mile } from '../lib/pulse.mjs';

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
  const { located: live } = await locateDirectoryListings(readDirectoryListings(payload), chelseaMarket, async (street) => {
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

test('dining rewards expose the restaurant bonus separately from card and combined earn rates', () => {
  const [merchant, conditional, cardOnly] = readDirectoryListings(makePayload(
    { name: 'With restaurant bonus', merchant_catalog_id: 'one', offers: {
      total_value: '4X',
      components: [
        { value: '1X', value_type: 'EARN_POINTS', text: 'Earn 1X Bilt Points', earned_with: 'with any linked card', benefit_disclaimer: 'Eligible linked card required.' },
        { value: '3X', value_type: 'EARN_POINTS', text: 'Earn 3X Bilt Points', is_member_card_rate: true },
      ],
    } },
    { name: 'With variable offer', merchant_catalog_id: 'two', offers: [
      { value: '3X', value_type: 'EARN_POINTS', text: 'Earn up to 3X Bilt Points', is_member_card_rate: false },
    ] },
    { name: 'Card rate only', merchant_catalog_id: 'three', offers: {
      total_value: '3X', components: [{ value: '3X', value_type: 'EARN_POINTS', is_member_card_rate: true }],
    } },
  ));
  assert.equal(merchant.diningRewards.multiplier, 1);
  assert.equal(merchant.diningRewards.bonuses.length, 1);
  assert.equal(merchant.diningRewards.bonuses[0].disclaimer, 'Eligible linked card required.');
  assert.equal(conditional.diningRewards.multiplier, null);
  assert.equal(cardOnly.diningRewards, null);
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
    liveListings: 150, withDiningMultiplier: 0, moreAvailable: true, rateLimited: false,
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
  const listings = readDirectoryListings(payload, { searchCenter: chelseaMarket });
  const { located: result } = await locateDirectoryListings(listings, chelseaMarket, async () => assert.fail('The far-away address should not be geocoded.'));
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

test('the five-mile HQ directory searches New York and excludes New Jersey listings', async () => {
  const centers = [];
  const metresPerLongitudeDegree = 111_194.9266 * Math.cos(biltHq.lat * Math.PI / 180);
  const coordinatesAt = (miles) => ({ lat: biltHq.lat, lng: biltHq.lng + miles * mile / metresPerLongitudeDegree });
  const data = makePayload(
    { name: 'Near the edge', merchant_catalog_id: 'inside', coordinates: coordinatesAt(4.99) },
    { name: 'Just beyond the edge', merchant_catalog_id: 'outside', coordinates: coordinatesAt(5.01) },
    { name: 'Across the Hudson', merchant_catalog_id: 'hoboken', address: '94 Washington St, Hoboken, NJ 07030' },
    { name: 'Coordinates only in New Jersey', merchant_catalog_id: 'nj-pin', coordinates: { lat: 40.7373, lng: -74.0303 } },
    { name: 'New Jersey address with a mismatched pin', merchant_catalog_id: 'wrong-state', address: '94 Washington St, Hoboken NJ', coordinates: biltHq },
    { name: 'Unknown address', merchant_catalog_id: 'unresolved' },
  );
  const result = await checkBiltHqMerchants({}, {
    withTools: (_session, useTools) => useTools({
      async search(center, query) {
        centers.push({ center, query });
        return data;
      },
    }),
    locate: async () => assert.fail('New Jersey addresses should never reach geocoding.'),
  });
  assert.equal(result.area.radiusMeters, 5 * mile);
  assert.deepEqual([result.area.lat, result.area.lng], [biltHq.lat, biltHq.lng]);
  assert.ok(centers.every(({ center }) => distanceMeters(biltHq, center) <= 5 * mile));
  assert.ok(centers.every(({ center }) => center.lng > -74.025));
  assert.ok(centers.some(({ center }) => center.lng > -73.95));
  assert.equal(result.biltStatus, 'ok');
  assert.equal(result.coverage.searchedAreas, 10);
  assert.equal(result.coverage.searchedQueries, 16);
  assert.equal(result.coverage.liveListings, 1);
  assert.equal(result.coverage.unresolvedLocations, 1);
  const listings = result.merchants.filter(({ source }) => source === 'bilt_mcp');
  assert.deepEqual(listings.map(({ id }) => id), ['bilt:inside']);
});

test('the local HQ directory retains Bilt merchants beyond Chelsea Market and enforces the 1.5-mile boundary', async () => {
  const coordinatesAt = (miles) => ({ lat: biltHq.lat + miles * mile / 111_194.9266, lng: biltHq.lng });
  const searches = [];
  const result = await checkBiltHqLocalMerchants({}, {
    withTools: (_session, useTools) => useTools({
      async search(center, query) {
        searches.push({ center, query });
        if (query.includes('fitness')) {
          return makePayload({ name: 'Local fitness studio', merchant_catalog_id: 'fitness', coordinates: coordinatesAt(1.2) });
        }
        return makePayload(
          {
            name: 'At the edge', merchant_catalog_id: 'edge', category: 'DINING', coordinates: coordinatesAt(1.4995),
            offers: [{ value: '3X', value_type: 'EARN_POINTS', earned_with: 'with any linked card' }],
          },
          { name: 'Outside the circle', merchant_catalog_id: 'outside', coordinates: coordinatesAt(1.5005) },
          { name: 'Across the Hudson', merchant_catalog_id: 'hoboken', coordinates: { lat: 40.7373, lng: -74.0303 } },
        );
      },
    }),
    locate: async () => assert.fail('Bilt already supplied coordinates.'),
  });
  assert.equal(result.area.id, 'bilt-hq-local');
  assert.equal(result.area.radiusMeters, 1.5 * mile);
  assert.equal(result.coverage.searchedAreas, 11);
  assert.equal(result.coverage.searchedQueries, 20);
  assert.ok(searches.some(({ center }) => distanceMeters(biltHq, center) >= mile));
  assert.ok(searches.every(({ center }) => distanceMeters(biltHq, center) < 1.5 * mile));
  const live = result.merchants.filter(({ source }) => source === 'bilt_mcp');
  assert.deepEqual(live.map(({ id }) => id), ['bilt:fitness', 'bilt:edge']);
  assert.ok(live.every(({ distanceMeters }) => distanceMeters > chelseaMarket.radiusMeters));
  assert.equal(result.coverage.liveListings, 2);
  assert.equal(result.coverage.withDiningMultiplier, 1);
  assert.equal(live.find(({ id }) => id === 'bilt:edge').diningRewards.multiplier, 3);
});

test('Census fallback requires the merchant street and New York or New Jersey locality to match', () => {
  const address = metroAddress('94 Washington Street', { city: 'Hoboken', state: 'NJ', zip: '07030' });
  assert.deepEqual(metroAddress('94 Washington Street', null, '94 Washington Street, Hoboken, NJ, 07030'), address);
  assert.equal(metroAddress('94 Washington Street', { city: 'Other city', state: 'PA' }), null);
  const entry = {
    coordinates: { x: -74.03, y: 40.737 },
    addressComponents: { state: 'NJ', city: 'HOBOKEN', zip: '07030' },
    matchedAddress: '94 WASHINGTON ST, HOBOKEN, NJ, 07030',
  };
  const response = (...addressMatches) => ({ result: { addressMatches } });
  const wrongState = { ...entry, addressComponents: { ...entry.addressComponents, state: 'NY' } };
  const wrongHouse = { ...entry, matchedAddress: '96 WASHINGTON ST, HOBOKEN, NJ, 07030' };
  assert.equal(matchCensusAddress(response(wrongState, wrongHouse), address), null);
  assert.deepEqual(matchCensusAddress(response(wrongState, wrongHouse, entry), address), {
    lat: 40.737, lng: -74.03, source: 'us_census_geocoder',
  });
});
