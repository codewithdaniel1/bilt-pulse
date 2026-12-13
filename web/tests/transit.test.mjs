import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false },
  optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' });
after(() => server.close());
const { travelRoute, tripLabel } = await server.ssrLoadModule('/src/lib/transit.ts');
const { createApproachPlan, approachAt } = await server.ssrLoadModule('/src/lib/approach.ts');
const { toScene } = await server.ssrLoadModule('/src/lib/geo.ts');

const shop = toScene(40.7357905, -74.0075879);
const williamsburg = toScene(40.7172, -73.9566);
const nextDoor = toScene(40.7362, -74.0070);

test('a far shop rides by default, and each forced mode is honoured', () => {
  const best = travelRoute(shop, williamsburg, 0.5, 'best');
  const walk = travelRoute(shop, williamsburg, 0.5, 'walk');
  const subway = travelRoute(shop, williamsburg, 0.5, 'subway');
  const bike = travelRoute(shop, williamsburg, 0.5, 'bike');
  assert.equal(best.kind, 'transit');
  assert.ok(best.seconds < walk.seconds / 2, 'transit should be far faster than a 5 km walk');
  assert.ok(best.seconds <= Math.min(walk.seconds, subway.seconds) + 1, 'best is the fastest option');
  assert.ok(best.legs.every((leg) => leg.kind !== 'bike'), 'fastest does not assume a bike');
  assert.equal(walk.kind, 'walk');
  assert.deepEqual(walk.legs.map((leg) => leg.kind), ['walk']);
  assert.ok(subway.legs.some((leg) => leg.kind === 'subway') && subway.legs.every((leg) => leg.kind !== 'bus'));
  assert.equal(bike.kind, 'bike');
  assert.deepEqual(bike.legs.map((leg) => leg.kind), ['bike']);
  assert.ok(bike.seconds < walk.seconds / 2.5 && bike.seconds > walk.seconds / 5, 'a bike is roughly three times walking pace');
  assert.match(tripLabel(bike, 20), /^20 min by bike$/);
  assert.deepEqual(bike.points.at(-1), williamsburg);
  assert.match(tripLabel(subway, 24), /^24 min by subway$/);
  // Trips start and end at the door, and walk to and from the stops.
  assert.deepEqual(subway.points[0], shop);
  assert.deepEqual(subway.points.at(-1), williamsburg);
  assert.equal(subway.legs[0].kind, 'walk');
  assert.equal(subway.legs.at(-1).kind, 'walk');
  // No two walking legs in a row.
  assert.ok(subway.legs.every((leg, i) => i === 0 || leg.kind !== 'walk' || subway.legs[i - 1].kind !== 'walk'));
});

test('a nearby shop is walked in fastest mode', () => {
  const trip = travelRoute(shop, nextDoor, 0.5, 'best');
  assert.equal(trip.kind, 'walk');
  assert.equal(tripLabel(trip, 2), '2 min walk');
});

test('a transit approach waits at the stop, then moves at ride speed', () => {
  const trip = travelRoute(shop, williamsburg, 0.5, 'subway');
  const plan = createApproachPlan(trip.points, trip.seconds, 0, trip.times);
  assert.equal(plan.durationSeconds, trip.seconds);
  const ride = trip.legs.find((leg) => leg.kind === 'subway');
  const walkIn = trip.legs[0].seconds;
  // During the platform wait the position holds at the boarding stop.
  const waiting = approachAt(plan, (walkIn + ride.wait / 2) * 1000).position;
  assert.ok(Math.hypot(waiting[0] - ride.points[0][0], waiting[1] - ride.points[0][1]) < 1);
  // Halfway through the ride the position is well past the boarding stop.
  const riding = approachAt(plan, (walkIn + ride.wait + ride.seconds / 2) * 1000).position;
  assert.ok(Math.hypot(riding[0] - ride.points[0][0], riding[1] - ride.points[0][1]) > 500);
  assert.equal(approachAt(plan, trip.seconds * 1000 + 1).arrived, true);
  assert.throws(() => createApproachPlan(trip.points, trip.seconds, 0, trip.times.slice(1)), /valid approach/);
});

test('Google and Apple Maps open in the same mode as the chosen trip', async () => {
  const { directionsLinks } = await server.ssrLoadModule('/src/components/DirectionsButton.tsx');
  const subway = travelRoute(shop, williamsburg, 0.5, 'subway');
  const walk = travelRoute(shop, williamsburg, 0.5, 'walk');
  const bike = travelRoute(shop, williamsburg, 0.5, 'bike');
  const [appleRide, googleRide] = directionsLinks(40.7172, -73.9566, subway.kind);
  const [appleWalk, googleWalk] = directionsLinks(40.7172, -73.9566, walk.kind);
  const [appleBike, googleBike] = directionsLinks(40.7172, -73.9566, bike.kind);
  assert.match(appleRide.href, /mode=transit$/);
  assert.match(googleRide.href, /travelmode=transit$/);
  assert.match(appleWalk.href, /mode=walking$/);
  assert.match(googleWalk.href, /travelmode=walking$/);
  assert.match(appleBike.href, /mode=cycling$/);
  assert.match(googleBike.href, /travelmode=bicycling$/);
});
