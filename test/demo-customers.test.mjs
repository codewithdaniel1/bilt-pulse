import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoCustomers, isOnDemoLand } from '../lib/demo-customers.mjs';
import { merchantLocations } from '../lib/merchant-locations.mjs';
import { distanceMeters, mile } from '../lib/pulse.mjs';

test('simulated customers stay on Manhattan land and preserve the demo radius counts', () => {
  for (const merchant of Object.values(merchantLocations)) {
    const customers = createDemoCustomers(merchant);
    assert.equal(customers.length, 84, merchant.name);
    assert.equal(new Set(customers.map(({ lat, lng }) => `${lat},${lng}`)).size, customers.length, merchant.name);
    assert.ok(customers.every(isOnDemoLand), merchant.name);
    assert.deepEqual([0.25, 0.5, 1].map((radius) =>
      customers.filter((customer) => distanceMeters(merchant, customer) <= radius * mile).length,
    ), [12, 29, 76], merchant.name);
  }
  assert.equal(isOnDemoLand({ lat: 40.7408, lng: -74.0119 }), false, 'Hudson River');
});
