import assert from 'node:assert/strict';
import test from 'node:test';
import { offerMatches, parseAsk } from '../public/offer-search.mjs';

test('nearby offer search combines item category, price, and modeled walking time', () => {
  const ask = parseAsk('find lunch under $15 within ten minutes');
  const wrap = { name: 'A.M. Wrap', category: 'Breakfast', merchant: '11th Street Cafe', price: 1320 };
  assert.equal(offerMatches(wrap, ask, 9), true);
  assert.equal(offerMatches(wrap, ask, 11), false);
  assert.equal(offerMatches(wrap, ask, null), false);
  assert.equal(offerMatches({ ...wrap, price: 1501 }, ask, 1), false);
  assert.equal(offerMatches({ ...wrap, name: 'House Coffee', category: 'Coffee' }, ask, 1), false);
});
