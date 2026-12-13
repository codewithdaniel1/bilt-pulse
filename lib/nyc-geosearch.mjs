import { normalizeMerchantText } from './bilt-merchant.mjs';

const cache = new Map();
const maxCache = 200;

export function normalizeStreet(value) {
  return normalizeMerchantText(value)
    .replace(/\beast\b/g, 'e').replace(/\bnorth\b/g, 'n').replace(/\bsouth\b/g, 's')
    .replace(/\broad\b/g, 'rd').replace(/\bboulevard\b/g, 'blvd').replace(/\bdrive\b/g, 'dr')
    .replace(/\bplace\b/g, 'pl').replace(/\blane\b/g, 'ln').replace(/\bcourt\b/g, 'ct')
    .replace(/\b(\d+)(?:st|nd|rd|th)? (?=ave\b|st\b)/g, '$1 ');
}

export function matchNycAddress(payload, street) {
  const expected = normalizeStreet(street);
  if (!Array.isArray(payload?.features)) return null;
  for (const feature of payload.features) {
    const { borough, housenumber, street: road } = feature?.properties ?? {};
    const candidate = normalizeStreet(`${housenumber ?? ''} ${road ?? ''}`);
    if (borough !== 'Manhattan' || !housenumber || !road || feature.geometry?.type !== 'Point' ||
        (expected !== candidate && !expected.startsWith(candidate + ' '))) continue;
    const [lng, lat] = feature.geometry.coordinates ?? [];
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat, lng, source: 'nyc_geosearch' };
    }
  }
  return null;
}

async function geocode(street, focus) {
  const url = new URL('https://geosearch.planninglabs.nyc/v2/search');
  url.search = new URLSearchParams({
    text: `${street}, Manhattan, NY`, size: '4',
    'focus.point.lat': String(focus.lat), 'focus.point.lon': String(focus.lng),
  });
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(2500) });
  if (!response.ok) throw new Error('NYC GeoSearch request failed.');
  return matchNycAddress(await response.json(), street);
}

export function geocodeManhattanStreet(street, focus) {
  const key = normalizeStreet(street);
  if (!/^\d+[a-z]?\s/.test(key)) return Promise.resolve(null);
  const cached = cache.get(key);
  if (cached?.until > Date.now()) return cached.result;
  if (cache.size >= maxCache) cache.delete(cache.keys().next().value);
  const entry = { until: Date.now() + 6 * 60 * 60_000 };
  entry.result = geocode(street, focus).catch(() => {
    if (cache.get(key) === entry) cache.delete(key);
    return null;
  });
  cache.set(key, entry);
  return entry.result;
}
