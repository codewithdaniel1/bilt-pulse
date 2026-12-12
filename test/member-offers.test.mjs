import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeMemberOffers } from '../lib/member-offers.mjs';

test('dining results retain the Bilt terms and rank above other live benefits', () => {
  const offers = summarizeMemberOffers({
    travel: [{ title: 'Travel benefit', description: 'Use your travel credit on eligible bookings.' }],
    cardholderBenefits: {
      dining: [{
        displayName: 'Neighborhood benefit', description: 'Earn on eligible purchases.',
        terms: 'See exclusions.', termsUrl: 'https://www.bilt.com/terms',
      }],
    },
  });
  assert.deepEqual(offers.map(({ title, dining }) => ({ title, dining })), [
    { title: 'Neighborhood benefit', dining: true }, { title: 'Travel benefit', dining: false },
  ]);
  assert.equal(offers[0].description, 'Earn on eligible purchases.\n\nSee exclusions.');
  assert.equal(offers[0].url, 'https://www.bilt.com/terms');
});

test('text offers keep separate categories and unknown links stay out of the cards', () => {
  const offers = summarizeMemberOffers([
    '# Travel\nCheck your available credits.\n\n**Dining**\nJuniper Coffee is mentioned in these terms.',
    { headline: 'Offer from Bilt', url: 'https://bilt.com.example.org/benefit' },
  ]);
  assert.equal(offers[0].title, 'Dining');
  assert.equal(offers[0].description, 'Juniper Coffee is mentioned in these terms.');
  assert.equal(offers.find(({ title }) => title === 'Travel').dining, false);
  assert.equal(offers.find(({ title }) => title === 'Offer from Bilt').url, null);
  assert.deepEqual(summarizeMemberOffers({ offers: [] }), []);
});
