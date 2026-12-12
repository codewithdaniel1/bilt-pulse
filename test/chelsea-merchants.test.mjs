import assert from 'node:assert/strict';
import test from 'node:test';
import { searchBiltMerchants } from '../lib/bilt.mjs';
import { chelseaDirectory, chelseaMarket, locateChelseaListings, readChelseaListings } from '../lib/chelsea-merchants.mjs';
import { matchNycAddress } from '../lib/nyc-geosearch.mjs';

const makePayload = (...merchants) => ({ success: true, data: { merchants } });

test('Omnisearch gets the fixed Chelsea Market coordinates using the advertised read-only schema', async (t) => {
  const argumentsPassed = [];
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
      result = { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (rpc.method === 'tools/list') {
      result = { tools: [tool] };
    } else {
      assert.equal(rpc.params.name, 'omnisearch');
      argumentsPassed.push(rpc.params.arguments);
      result = { content: [], structuredContent: makePayload() };
    }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
  });
  const session = { member: { access: 'fixture', expires: Date.now() + 60_000 } };
  assert.deepEqual(await searchBiltMerchants(session, chelseaMarket), makePayload());
  tool.annotations.readOnlyHint = false;
  await assert.rejects(searchBiltMerchants(session, chelseaMarket), /read-only geographic merchant search/);
  assert.deepEqual(argumentsPassed, [{ query: 'restaurants', latitude: chelseaMarket.lat, longitude: chelseaMarket.lng, page_size: 30 }]);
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
