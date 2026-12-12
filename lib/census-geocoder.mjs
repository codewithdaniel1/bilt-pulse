import { normalizeStreet } from './nyc-geosearch.mjs';

const endpoint = 'https://geocoding.geo.census.gov/geocoder/locations/address';

function stateCode(value) {
  if (typeof value !== 'string') return null;
  const state = value.trim().toUpperCase();
  if (state === 'NY' || state === 'NEW YORK') return 'NY';
  if (state === 'NJ' || state === 'NEW JERSEY') return 'NJ';
  return null;
}

export function metroAddress(street, raw, formatted) {
  const parts = formatted?.split(',').map((part) => part.trim()) ?? [];
  const trailingZip = parts.length > 3 && /^\d{5}(?:-\d{4})?$/.test(parts.at(-1)) ? parts.pop() : null;
  const cityAndZip = parts.at(-1)?.match(/^(NY|NJ|New York|New Jersey)(?:\s+(\d{5})(?:-\d{4})?)?$/i);
  const explicitState = raw?.state ?? raw?.region;
  const state = stateCode(explicitState ?? cityAndZip?.[1]);
  const city = raw?.city ?? raw?.locality ?? (cityAndZip && parts.length >= 3 ? parts.at(-2) : null);
  const suppliedZip = raw?.zip ?? raw?.postal_code ?? raw?.postalCode ?? cityAndZip?.[2] ?? trailingZip;
  const zip = typeof suppliedZip === 'string' && /^\d{5}(?:-\d{4})?$/.test(suppliedZip) ? suppliedZip.slice(0, 5) : null;
  const locality = typeof city === 'string' && /^[\p{L} .'’\-]{1,80}$/u.test(city.trim()) ? city.trim() : null;
  if (!state || !/^\d+(?:-\d+)?[a-z]?\s/i.test(street ?? '') || (!zip && !locality)) return null;
  return { street, state, ...(locality && { city: locality }), ...(zip && { zip }) };
}

export function matchCensusAddress(payload, address) {
  const matches = payload?.result?.addressMatches;
  if (!Array.isArray(matches)) return null;
  const street = normalizeStreet(address.street);
  for (const match of matches) {
    const { state, city, zip } = match?.addressComponents ?? {};
    if (stateCode(state) !== address.state || typeof match.matchedAddress !== 'string') continue;
    if (address.zip ? zip !== address.zip : String(city ?? '').toLowerCase() !== address.city.toLowerCase()) continue;
    if (street !== normalizeStreet(match.matchedAddress.split(',')[0])) continue;
    const { x: lng, y: lat } = match.coordinates ?? {};
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      return { lat, lng, source: 'us_census_geocoder' };
    }
  }
  return null;
}

export async function geocodeMetroAddress(address, { signal }) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams({ ...address, benchmark: 'Public_AR_Current', format: 'json' });
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]) });
    return response.ok ? matchCensusAddress(await response.json(), address) : null;
  } catch {
    return null;
  }
}
