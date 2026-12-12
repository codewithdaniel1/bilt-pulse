import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupBiltRestaurant } from '../lib/bilt.mjs';
import { matchBiltRestaurant } from '../lib/bilt-merchant.mjs';
import { merchantLocations } from '../lib/merchant-locations.mjs';

const cafe = merchantLocations['11th-street-cafe'];
const response = (...merchants) => ({ success: true, data: { merchants, total: merchants.length } });

test('Bilt merchant GPS requires a matching café name and street address and a nearby pin', () => {
  const address = '327 West 11th Street, New York, NY 10014';
  const coordinates = { lat: cafe.lat, lng: cafe.lng };
  const entry = { name: '11th St Café', address, coordinates };
  assert.equal(matchBiltRestaurant(response(), cafe), null);
  assert.equal(matchBiltRestaurant(response({ ...entry, address: '328 West 11th Street' }), cafe), null);
  assert.equal(matchBiltRestaurant(response({ ...entry, name: 'Another Café' }), cafe), null);
  assert.deepEqual(matchBiltRestaurant(response({ ...entry, coordinates: { ...coordinates, lat: cafe.lat + 0.02 } }), cafe),
    { coordinates: null });
  assert.deepEqual(matchBiltRestaurant(response({ ...entry, coordinates: null }, entry), cafe), { coordinates });
});

test('Catch NYC accepts a known listing alias at the Meatpacking address', () => {
  const catchNyc = merchantLocations['catch-nyc'];
  const coordinates = { lat: catchNyc.lat, lng: catchNyc.lng };
  const listing = { name: 'Catch New York', address: '21 Ninth Avenue, New York, NY 10014', coordinates };
  assert.deepEqual(matchBiltRestaurant(response(listing), catchNyc), { coordinates });
  assert.equal(matchBiltRestaurant(response({ ...listing, address: '21 8th Ave' }), catchNyc), null);
});

test('the restaurant lookup uses the live read-only tool schema and searches for the configured café', async (t) => {
  const tool = {
    name: 'get_restaurant_by_name',
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, location_name: { type: 'string' }, result_limit: { type: 'integer' } },
      required: ['name'],
    },
  };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_input, options) => {
    if (options.method === 'GET') return new Response(null, { status: 405 });
    const rpc = JSON.parse(options.body);
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (rpc.method === 'initialize') {
      result = { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
    } else if (rpc.method === 'tools/list') {
      result = { tools: [tool] };
    } else {
      assert.equal(rpc.method, 'tools/call');
      calls.push(rpc.params);
      result = { content: [{ type: 'text', text: JSON.stringify(response()) }], structuredContent: response() };
    }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
  });
  const session = { member: { access: 'fixture', expires: Date.now() + 60_000 } };
  assert.deepEqual(await lookupBiltRestaurant(session, cafe), response());
  tool.annotations.readOnlyHint = false;
  await assert.rejects(lookupBiltRestaurant(session, cafe), /does not expose the read-only restaurant lookup/);
  assert.deepEqual(calls, [{
    name: 'get_restaurant_by_name',
    arguments: { name: cafe.name, location_name: cafe.searchArea, result_limit: 5 },
  }]);
});
