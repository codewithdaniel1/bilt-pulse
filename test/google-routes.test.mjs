import assert from 'node:assert/strict';
import test from 'node:test';
import { createGoogleRoutes } from '../lib/google-routes.mjs';
const input = { origin: { lat: 40.741, lng: -74.006 }, destination: { lat: 40.735, lng: -74.005 } };

test('Google routing compares current walking, biking, transit and traffic-aware driving without exposing the key', async () => {
  const requests = [];
  const compare = createGoogleRoutes({ key: 'private-test-key', fetcher: async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    assert.equal(options.headers['X-Goog-Api-Key'], 'private-test-key');
    assert.equal(url, 'https://routes.googleapis.com/directions/v2:computeRoutes');
    const seconds = { WALK: 600, BICYCLE: 180, TRANSIT: 300, DRIVE: 240 }[body.travelMode];
    return Response.json({ routes: [{ duration: `${seconds}s`, distanceMeters: 800,
      legs: [{ steps: [{ travelMode: body.travelMode, navigationInstruction: { instructions: 'Continue to destination' } }] }] }] });
  } });
  const result = await compare(input);
  assert.equal(result.fastest, 'bike');
  assert.deepEqual(result.routes.map((route) => route.seconds), [600, 180, 300, 240]);
  assert.match(requests.find((body) => body.travelMode === 'TRANSIT').departureTime, /^\d{4}-/);
  assert.equal(requests.find((body) => body.travelMode === 'DRIVE').routingPreference, 'TRAFFIC_AWARE');
  assert.equal(new URL(result.routes[1].url).searchParams.get('travelmode'), 'bicycling');
  assert.equal(result.routes[0].steps[0].instruction, 'Continue to destination');
  assert.doesNotMatch(JSON.stringify(result), /private-test-key|encodedPolyline/);
});

test('Google routing preserves available modes when transit is missing and a provider request fails', async () => {
  const compare = createGoogleRoutes({ key: 'test', fetcher: async (_, options) => {
    const { travelMode } = JSON.parse(options.body);
    if (travelMode === 'TRANSIT') return Response.json({ routes: [] });
    if (travelMode === 'DRIVE') return Response.json({ error: { message: 'private provider error' } }, { status: 403 });
    return Response.json({ routes: [{ duration: travelMode === 'WALK' ? '600s' : '200s', distanceMeters: 800 }] });
  } });
  const result = await compare(input);
  assert.equal(result.fastest, 'bike');
  assert.equal(result.routes.find((route) => route.mode === 'transit').status, 'unavailable');
  assert.equal(result.routes.find((route) => route.mode === 'drive').status, 'error');
  assert.doesNotMatch(JSON.stringify(result), /private provider error/);
});

test('Google routing rejects invalid coordinates and missing configuration before contacting the provider', async () => {
  let calls = 0;
  const compare = createGoogleRoutes({ key: 'test', fetcher: () => { calls++; throw Error('Unexpected fetch'); } });
  for (const origin of [null, { lat: 91, lng: 0 }, { lat: 0, lng: NaN }, { lat: '40', lng: 0 }]) {
    await assert.rejects(compare({ ...input, origin }), (error) => error.status === 400);
  }
  await assert.rejects(createGoogleRoutes()(input), (error) => error.status === 503);
  assert.equal(calls, 0);
});
