import { HttpError } from './pulse.mjs';

const modes = { walk: 'WALK', bike: 'BICYCLE', transit: 'TRANSIT', drive: 'DRIVE' };
const duration = (value) => typeof value === 'string' && /^\d+(\.\d+)?s$/.test(value) ? Number(value.slice(0, -1)) : NaN;
function point(value) {
  if (!value || typeof value !== 'object' || typeof value.lat !== 'number' || typeof value.lng !== 'number'
    || !Number.isFinite(value.lat) || !Number.isFinite(value.lng) || Math.abs(value.lat) > 90 || Math.abs(value.lng) > 180) {
    throw new HttpError(400, 'Choose a valid start and destination.');
  }
  return { latitude: value.lat, longitude: value.lng };
}

export function createGoogleRoutes({ key, fetcher = fetch } = {}) {
  return async (input) => {
    const origin = point(input?.origin), destination = point(input?.destination);
    if (!key) throw new HttpError(503, 'Google Maps routing is not configured.');
    const results = await Promise.allSettled(Object.entries(modes).map(async ([mode, travelMode]) => {
      const response = await fetcher('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.legs.steps.navigationInstruction.instructions,routes.legs.steps.travelMode,routes.legs.steps.transitDetails' },
        body: JSON.stringify({ origin: { location: { latLng: origin } }, destination: { location: { latLng: destination } }, travelMode,
          languageCode: 'en-US', ...(mode === 'transit' ? { departureTime: new Date().toISOString() } : {}),
          ...(mode === 'drive' ? { routingPreference: 'TRAFFIC_AWARE' } : {}) }),
      });
      if (!response.ok) throw new Error(response.status === 403 ? 'Enable Routes API and billing for the configured Google key.' : 'Google Maps could not calculate this route.');
      const data = await response.json();
      const route = data.routes?.[0];
      if (!route) return { mode, status: 'unavailable' };
      const seconds = duration(route.duration);
      if (!Number.isFinite(seconds) || seconds < 0 || !Number.isFinite(route.distanceMeters) || route.distanceMeters < 0) throw new Error('Google Maps returned an incomplete route.');
      const steps = (route.legs ?? []).flatMap((leg) => leg.steps ?? []).slice(0, 80).map((step) => {
        const transit = step.transitDetails;
        const line = transit?.transitLine;
        return { instruction: typeof step.navigationInstruction?.instructions === 'string' ? step.navigationInstruction.instructions.slice(0, 500) : '',
          mode: step.travelMode, ...(transit ? { line: line?.nameShort ?? line?.name ?? '',
            from: transit.stopDetails?.departureStop?.name ?? '', to: transit.stopDetails?.arrivalStop?.name ?? '',
            departureTime: transit.stopDetails?.departureTime ?? null } : {}) };
      });
      const params = new URLSearchParams({ api: '1', origin: `${origin.latitude},${origin.longitude}`,
        destination: `${destination.latitude},${destination.longitude}`,
        travelmode: { walk: 'walking', bike: 'bicycling', transit: 'transit', drive: 'driving' }[mode] });
      return { mode, status: 'ok', seconds, metres: route.distanceMeters, steps, url: `https://www.google.com/maps/dir/?${params}` };
    }));
    const routes = results.map((result, i) => result.status === 'fulfilled' ? result.value
      : { mode: Object.keys(modes)[i], status: 'error', error: result.reason?.name === 'TimeoutError' ? 'Google Maps took too long. Try again.' : result.reason?.message === 'Enable Routes API and billing for the configured Google key.' ? result.reason.message : 'Google Maps could not calculate this route.' });
    const available = routes.filter((route) => route.status === 'ok');
    return { source: 'Google Maps', checkedAt: new Date().toISOString(), fastest: available.reduce((best, route) => !best || route.seconds < best.seconds ? route : best, null)?.mode ?? null, routes };
  };
}
