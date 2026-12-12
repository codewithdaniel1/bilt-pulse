import { lookupBiltRestaurant, searchBiltMerchants } from './bilt.mjs';
import { biltMerchantName, merchantStreet, normalizeMerchantText } from './bilt-merchant.mjs';
import { merchantLocations } from './merchant-locations.mjs';
import { geocodeManhattanStreet, normalizeStreet } from './nyc-geosearch.mjs';
import { distanceMeters, HttpError, mile } from './pulse.mjs';

export const chelseaMarket = {
  id: 'chelsea-market', name: 'Chelsea Market',
  address: '75 Ninth Avenue, New York, NY 10011',
  lat: 40.742352, lng: -74.00621, radiusMeters: 800,
};

// Omnisearch has a page size but no continuation input. Nearby centers bring different merchants into its first page.
const searchCenters = [
  chelseaMarket,
  { lat: 40.7458, lng: -74.0069 }, // West Chelsea
  { lat: 40.7429, lng: -74.0011 }, // East of the market
  { lat: 40.7389, lng: -74.0078 }, // Meatpacking District
];
const listingLimit = 60;
const geocodeBatchSize = 8;
const distanceEstimateMarginMeters = 160;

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
  merchantLocations['kobrick-coffee'],
  merchantLocations['catch-nyc'],
  merchantLocations['11th-street-cafe'],
].map((merchant) => ({ ...merchant, searchArea: 'New York, NY' }));

const namedAnchors = localAnchors.slice(0, 4);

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
    website: anchor.website ?? null, mapUrl: anchor.mapUrl ?? null, logo: anchor.logo ?? null,
  };
}

const fallbackMerchants = localAnchors.map(publicListing)
  .filter((merchant) => merchant.distanceMeters <= chelseaMarket.radiusMeters);

export function chelseaDirectory(biltStatus, listings = [], checkedAt = null, coverage = null) {
  const found = new Map(listings.map((listing) => [listing.id, listing]));
  for (const merchant of fallbackMerchants) {
    if (!found.has(merchant.id)) found.set(merchant.id, merchant);
  }
  return {
    area: chelseaMarket, biltStatus, checkedAt, coverage,
    merchants: [...found.values()].sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name)),
  };
}

export function readChelseaListings(payload, { expectedAnchor, searchCenter } = {}) {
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
    const minimumDistance = searchCenter && Number.isFinite(value.distance_miles) && value.distance_miles >= 0
      ? Math.max(0, value.distance_miles * mile - distanceMeters(searchCenter, chelseaMarket) - distanceEstimateMarginMeters)
      : null;
    listings.push({
      id: anchor?.id ?? `bilt:${merchantId}`, biltMerchantId: merchantId, source: 'bilt_mcp',
      name, address, street: mayGeocode ? street : null, fallbackLocation: anchor ? publishedPin(anchor) : null,
      location: coordinatesOf(value), minimumDistance, category: plain(value.category, 80), cuisine: plain(value.cuisine, 120),
      rating, priceRange: plain(value.price_range, 40),
      description: plain(value.description, 450), diningPartner: typeof value.is_dining_partner === 'boolean' ? value.is_dining_partner : null,
      website: anchor?.website ?? null, mapUrl: anchor?.mapUrl ?? null, logo: anchor?.logo ?? null,
    });
  }
  return listings;
}

export async function locateChelseaListings(listings, locate = geocodeManhattanStreet) {
  const candidates = listings.filter(({ location, fallbackLocation, minimumDistance }) =>
    location || fallbackLocation || minimumDistance === null || minimumDistance <= chelseaMarket.radiusMeters);
  const located = [];
  for (let offset = 0; offset < candidates.length; offset += geocodeBatchSize) {
    const batch = await Promise.all(candidates.slice(offset, offset + geocodeBatchSize).map(async ({ street, fallbackLocation, minimumDistance, ...merchant }) => {
      const location = merchant.location ?? (street ? await locate(street, chelseaMarket) : null) ?? fallbackLocation;
      const distance = location ? distanceMeters(chelseaMarket, location) : Infinity;
      return distance <= chelseaMarket.radiusMeters ? { ...merchant, location, distanceMeters: Math.round(distance) } : null;
    }));
    located.push(...batch.filter(Boolean));
  }
  return located.sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name));
}

export async function checkChelseaMerchants(session, {
  search = searchBiltMerchants, lookup = lookupBiltRestaurant, locate = geocodeManhattanStreet,
} = {}) {
  const searches = [
    ...searchCenters.map((searchCenter) => ({ searchCenter })),
    ...namedAnchors.map((expectedAnchor) => ({ expectedAnchor })),
  ];
  const results = await Promise.allSettled(searches.map(({ searchCenter, expectedAnchor }) =>
    searchCenter ? search(session, searchCenter) : lookup(session, expectedAnchor)));
  const listings = new Map();
  let failures = 0;
  let searchedAreas = 0;
  let providerHasMore = false;
  for (const [index, result] of results.entries()) {
    if (result.status === 'rejected') {
      if (result.reason instanceof HttpError && result.reason.status === 401) throw result.reason;
      failures++;
      continue;
    }
    const scope = searches[index];
    if (scope.searchCenter) {
      searchedAreas++;
      providerHasMore ||= result.value?.data?.more_available === true;
    }
    for (const merchant of readChelseaListings(result.value, scope)) {
      const key = merchant.biltMerchantId;
      const current = listings.get(key);
      if (!current) {
        listings.set(key, merchant);
        continue;
      }
      const details = Object.fromEntries(Object.entries(merchant).filter(([, value]) => value !== null));
      const minimumDistance = Math.min(current.minimumDistance ?? Infinity, merchant.minimumDistance ?? Infinity);
      listings.set(key, {
        ...current, ...details,
        id: merchant.id.startsWith('bilt:') ? current.id : merchant.id,
        minimumDistance: Number.isFinite(minimumDistance) ? minimumDistance : null,
      });
    }
  }
  const located = await locateChelseaListings([...listings.values()], locate);
  const biltStatus = failures === results.length ? 'unavailable' : failures ? 'partial' : located.length ? 'ok' : 'no_matches';
  return chelseaDirectory(biltStatus, located.slice(0, listingLimit), new Date().toISOString(), {
    searchedAreas, plannedAreas: searchCenters.length, listingLimit,
    moreAvailable: providerHasMore || located.length > listingLimit,
  });
}
