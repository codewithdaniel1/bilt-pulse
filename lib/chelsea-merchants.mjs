import { lookupBiltRestaurant, searchBiltMerchants } from './bilt.mjs';
import { biltMerchantName, merchantStreet, normalizeMerchantText } from './bilt-merchant.mjs';
import { merchantLocations } from './merchant-locations.mjs';
import { geocodeManhattanStreet, normalizeStreet } from './nyc-geosearch.mjs';
import { distanceMeters, HttpError } from './pulse.mjs';

export const chelseaMarket = {
  id: 'chelsea-market', name: 'Chelsea Market',
  address: '75 Ninth Avenue, New York, NY 10011',
  lat: 40.742352, lng: -74.00621, radiusMeters: 800,
};

const localAnchors = [
  {
    id: 'buddakan', name: 'Buddakan', listingAliases: ['Buddakan NYC', 'Buddakan NY', 'Buddakan New York'],
    address: '75 9th Ave, New York, NY 10011', lat: 40.742352, lng: -74.00621,
    locationSource: 'market_building', website: 'https://www.chelseamarket.com/directory-all/buddakan',
  },
  {
    id: 'la-devozione', name: 'La Devozione', listingAliases: ['La Devozione: The Oval', 'La Devozione - The Oval'],
    address: '75 9th Ave, New York, NY 10011', addressAliases: ['428 W 16th St'],
    lat: 40.742352, lng: -74.00621,
    locationSource: 'market_building', website: 'https://www.ladevozionenyc.com/location/la-devozione/',
  },
  {
    id: 'pastis', name: 'Pastis', listingAliases: ['Pastis NYC', 'Pastis New York'],
    address: '52 Gansevoort St, New York, NY 10014', addressAliases: ['52-56 Gansevoort St', '54-56 Gansevoort St'],
    lat: 40.7392357, lng: -74.0069542, website: 'https://pastisnyc.com/',
  },
  merchantLocations['catch-nyc'],
  merchantLocations['11th-street-cafe'],
].map((merchant) => ({ ...merchant, searchArea: 'New York, NY' }));

const namedAnchors = localAnchors.slice(0, 3);

function plain(value, limit = 180) {
  if (typeof value !== 'string' || /[<>\u0000-\u001f\u007f]/.test(value)) return null;
  return value.trim().slice(0, limit) || null;
}

function addressOf(record) {
  const address = record.address ?? record.location?.address ?? record.full_address;
  if (typeof address === 'string') return address;
  return plain(address?.formatted_address ?? address?.formattedAddress)
    ?? [merchantStreet(address), address?.city, address?.state, address?.zip ?? address?.postal_code].map((part) => plain(part, 80)).filter(Boolean).join(', ');
}

function findAnchor(name, address) {
  const street = normalizeStreet(address);
  const normalizedName = normalizeMerchantText(name);
  return localAnchors.find((merchant) => {
    const names = [merchant.name, ...(merchant.listingAliases ?? [])].map(normalizeMerchantText);
    const streets = [merchant.address.split(',')[0], ...(merchant.addressAliases ?? [])].map(normalizeStreet);
    return names.includes(normalizedName) && streets.some((value) => street === value || street.startsWith(value + ' '));
  });
}

function coordinatesOf(record) {
  const raw = record.coordinates ?? record.location?.coordinates ?? record.location ?? record;
  const lat = raw.lat ?? raw.latitude;
  const lng = raw.lng ?? raw.lon ?? raw.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, source: 'bilt_mcp' };
}

function publishedPin(anchor) {
  return { lat: anchor.lat, lng: anchor.lng, source: anchor.locationSource ?? 'public_map' };
}

function publicListing(anchor) {
  return {
    id: anchor.id, source: 'public', name: anchor.name, address: anchor.address,
    location: publishedPin(anchor), distanceMeters: Math.round(distanceMeters(chelseaMarket, anchor)),
    website: anchor.website ?? null, mapUrl: anchor.mapUrl ?? null,
  };
}

const fallbackMerchants = localAnchors.map(publicListing)
  .filter((merchant) => merchant.distanceMeters <= chelseaMarket.radiusMeters);

export function chelseaDirectory(biltStatus, listings = [], checkedAt = null) {
  const found = new Map(listings.map((listing) => [listing.id, listing]));
  for (const merchant of fallbackMerchants) {
    if (!found.has(merchant.id)) found.set(merchant.id, merchant);
  }
  return {
    area: chelseaMarket, biltStatus, checkedAt,
    merchants: [...found.values()].sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name)).slice(0, 30),
  };
}

export function readChelseaListings(payload, expectedAnchor) {
  const listings = [];
  if (payload?.success !== true || !Array.isArray(payload.data?.merchants)) return listings;
  for (const value of payload.data.merchants.slice(0, 30)) {
    if (!value || typeof value !== 'object') continue;
    const merchantId = plain(value.merchant_catalog_id ?? value.merchantCatalogId, 95);
    const name = plain(biltMerchantName(value), 120);
    if (!merchantId || !/^[\w-]+$/.test(merchantId) || !name) continue;
    const address = plain(addressOf(value));
    const anchor = findAnchor(name, address);
    if (expectedAnchor && anchor?.id !== expectedAnchor.id) continue;
    const rawAddress = value.address ?? value.location?.address ?? value.full_address;
    const street = plain(merchantStreet(rawAddress), 140)?.split(',')[0] ?? null;
    const borough = normalizeMerchantText(rawAddress?.city);
    const state = normalizeMerchantText(rawAddress?.state);
    const mayGeocode = street && (!borough || borough === 'new york' || borough === 'manhattan')
      && (!state || state === 'ny' || state === 'new york');
    const rating = typeof value.rating === 'number' && value.rating >= 0 && value.rating <= 5 ? value.rating : null;
    listings.push({
      id: anchor?.id ?? `bilt:${merchantId}`, biltMerchantId: merchantId, source: 'bilt_mcp',
      name, address, street: mayGeocode ? street : null, fallbackLocation: anchor ? publishedPin(anchor) : null,
      location: coordinatesOf(value), category: plain(value.category, 80), cuisine: plain(value.cuisine, 120),
      rating, priceRange: plain(value.price_range, 40),
      description: plain(value.description, 450), diningPartner: typeof value.is_dining_partner === 'boolean' ? value.is_dining_partner : null,
      website: anchor?.website ?? null, mapUrl: anchor?.mapUrl ?? null,
    });
  }
  return listings;
}

export async function locateChelseaListings(listings, locate = geocodeManhattanStreet) {
  const located = [];
  for (let offset = 0; offset < listings.length; offset += 6) {
    const batch = await Promise.all(listings.slice(offset, offset + 6).map(async ({ street, fallbackLocation, ...merchant }) => {
      const location = merchant.location ?? (street ? await locate(street, chelseaMarket) : null) ?? fallbackLocation;
      const distance = location ? distanceMeters(chelseaMarket, location) : Infinity;
      return distance <= chelseaMarket.radiusMeters ? { ...merchant, location, distanceMeters: Math.round(distance) } : null;
    }));
    located.push(...batch.filter(Boolean));
  }
  return located.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 15);
}

export async function checkChelseaMerchants(session) {
  const results = await Promise.allSettled([
    searchBiltMerchants(session, chelseaMarket),
    ...namedAnchors.map((merchant) => lookupBiltRestaurant(session, merchant)),
  ]);
  const listings = new Map();
  let failures = 0;
  for (const [index, result] of results.entries()) {
    if (result.status === 'rejected') {
      if (result.reason instanceof HttpError && result.reason.status === 401) throw result.reason;
      failures++;
      continue;
    }
    for (const merchant of readChelseaListings(result.value, namedAnchors[index - 1])) {
      const key = merchant.biltMerchantId;
      const current = listings.get(key);
      listings.set(key, current
        ? { ...current, ...Object.fromEntries(Object.entries(merchant).filter(([, value]) => value !== null)) }
        : merchant);
    }
  }
  const located = await locateChelseaListings([...listings.values()]);
  const biltStatus = failures === results.length ? 'unavailable' : failures ? 'partial' : located.length ? 'ok' : 'no_matches';
  return chelseaDirectory(biltStatus, located, new Date().toISOString());
}
