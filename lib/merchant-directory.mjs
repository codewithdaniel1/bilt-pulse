import { withBiltMerchantTools } from './bilt.mjs';
import { biltMerchantName, merchantStreet, normalizeMerchantText } from './bilt-merchant.mjs';
import { geocodeMetroAddress, metroAddress } from './census-geocoder.mjs';
import { merchantLocations } from './merchant-locations.mjs';
import nyState from './ny-state-near-bilt-hq.json' with { type: 'json' };
import { geocodeManhattanStreet, normalizeStreet } from './nyc-geosearch.mjs';
import { distanceMeters, HttpError, mile } from './pulse.mjs';

export const chelseaMarket = {
  id: 'chelsea-market', name: 'Chelsea Market',
  address: '75 Ninth Avenue, New York, NY 10011',
  lat: 40.742352, lng: -74.00621, radiusMeters: 800,
};

export const biltHq = { lat: 40.7405942, lng: -74.0075211 };
export const biltHqArea = {
  id: 'bilt-hq', name: 'Bilt HQ', address: '837 Washington Street, New York, NY',
  ...biltHq, radiusMeters: 5 * mile,
};
export const biltHqLocalArea = {
  ...biltHqArea, id: 'bilt-hq-local', radiusMeters: 1.5 * mile,
};

// Omnisearch has a page size but no continuation input. Nearby centers bring different merchants into its first page.
const searchCenters = [
  chelseaMarket,
  { lat: 40.7458, lng: -74.0069 }, // West Chelsea
  { lat: 40.7429, lng: -74.0011 }, // East of the market
  { lat: 40.7389, lng: -74.0078 }, // Meatpacking District
  { lat: 40.7467, lng: -74.0035 }, // North Chelsea
  { lat: 40.7400, lng: -74.0021 }, // Southeast of the market
  { lat: 40.7420, lng: -74.0091 }, // 10th Avenue and West 15th Street
];
const searchBatchSize = 3;
const geocodeBatchSize = 8;
const distanceEstimateMarginMeters = 160;

function isInNewYork({ lat, lng }) {
  function contains(ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j];
      const [bx, by] = ring[i];
      if ((ay > lat) !== (by > lat) && lng < (bx - ax) * (lat - ay) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  }
  return nyState.polygons.some(([outline, ...holes]) => contains(outline) && !holes.some(contains));
}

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

const areaSearches = [
  ...searchCenters.map((searchCenter) => ({ searchCenter, query: 'restaurants' })),
  ...[0, 1, 2, 3].map((index) => ({ searchCenter: searchCenters[index], query: 'cafes and coffee shops' })),
  ...[0, 2].map((index) => ({ searchCenter: searchCenters[index], query: 'bakeries and dessert shops' })),
];
const chelseaSearch = {
  area: chelseaMarket, listingLimit: 150,
  searches: [...areaSearches, ...namedAnchors.map((expectedAnchor) => ({ expectedAnchor }))],
};

function searchRing(radiusMiles, points) {
  const latitudeOffset = radiusMiles * mile / 111_195;
  const longitudeOffset = latitudeOffset / Math.cos(biltHq.lat * Math.PI / 180);
  return Array.from({ length: points }, (_, index) => {
    const angle = index * 2 * Math.PI / points;
    return {
      lat: biltHq.lat + latitudeOffset * Math.cos(angle),
      lng: biltHq.lng + longitudeOffset * Math.sin(angle),
    };
  });
}

const innerHqCenters = [biltHq, ...searchRing(2.2, 6)];
const hqSearches = [
  ...['restaurants', 'cafes and coffee shops', 'bakeries and dessert shops'].map((query) => ({ searchCenter: biltHq, query })),
  ...[...searchRing(4.2, 12), ...innerHqCenters.slice(1)]
    .map((searchCenter) => ({ searchCenter, query: 'restaurants' })),
  ...innerHqCenters.slice(1).map((searchCenter) => ({ searchCenter, query: 'cafes and coffee shops' })),
  ...[innerHqCenters[2]].map((searchCenter) => ({ searchCenter, query: 'bakeries and dessert shops' })),
];
const hqSearch = {
  area: biltHqArea, listingLimit: hqSearches.length * 30, searches: hqSearches, metro: true,
};

const localOuterCenters = searchRing(1.3, 8);
const localInnerCenters = searchRing(0.65, 6);
const localHqSearches = [
  ...[biltHq, ...localOuterCenters, ...localInnerCenters].map((searchCenter) => ({ searchCenter, query: 'restaurants' })),
  ...[biltHq, ...localOuterCenters.filter((_, index) => index % 2 === 0)]
    .map((searchCenter) => ({ searchCenter, query: 'cafes and coffee shops' })),
  ...[biltHq, localOuterCenters[2], localOuterCenters[5]]
    .map((searchCenter) => ({ searchCenter, query: 'bakeries and dessert shops' })),
  ...[biltHq, ...localOuterCenters.filter((_, index) => index % 2 !== 0)]
    .map((searchCenter) => ({ searchCenter, query: 'shops, fitness studios, and pharmacies' })),
];
const hqLocalSearch = {
  area: biltHqLocalArea, listingLimit: localHqSearches.length * 30,
  searches: localHqSearches, metro: true,
};

function plain(value, limit = 180) {
  if (typeof value !== 'string' || /[<>\u0000-\u001f\u007f]/.test(value)) return null;
  return value.trim().slice(0, limit) || null;
}

function diningRewards(offers) {
  const entries = Array.isArray(offers) ? offers : [offers];
  const components = entries.flatMap((offer) => Array.isArray(offer?.components) && offer.components.length
    ? offer.components : [offer]);
  const bonuses = components.flatMap((component) => {
    if (component?.value_type !== 'EARN_POINTS' || component.is_member_card_rate === true) return [];
    const earnedWith = plain(component.earned_with, 100);
    if (component.is_member_card_rate !== false && !/^with any linked card$/i.test(earnedWith ?? '')) return [];
    const text = plain(component.text, 240);
    const description = plain(component.benefit_description, 240);
    const disclaimer = plain(component.benefit_disclaimer, 350);
    const value = plain(component.value, 40);
    if (value === null && !text && !description) return [];

    const label = [text, description].filter(Boolean).join(' ');
    const rate = value?.match(/^\+?(\d+(?:\.\d+)?)\s*[x×]$/i);
    const multiplier = Number(rate?.[1]);
    return [{ value, earnedWith, text, description, disclaimer,
      multiplier: Number.isFinite(multiplier) && multiplier > 0 && !/\bup to\b/i.test(label) ? multiplier : null }];
  });
  if (!bonuses.length) return null;
  const rates = new Set(bonuses.map((bonus) => bonus.multiplier).filter((rate) => rate !== null));
  return { multiplier: rates.size === 1 && bonuses.every((bonus) => bonus.multiplier !== null) ? [...rates][0] : null, bonuses };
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

function publicListing(anchor, area) {
  return {
    id: anchor.id, source: 'public', name: anchor.name, address: anchor.address,
    location: publishedPin(anchor), distanceMeters: Math.round(distanceMeters(area, anchor)),
    website: anchor.website ?? null, mapUrl: anchor.mapUrl ?? null, logo: anchor.logo ?? null,
  };
}

function directory(area, biltStatus, listings = [], checkedAt = null, coverage = null) {
  const found = new Map(listings.map((listing) => [listing.id, listing]));
  for (const anchor of localAnchors) {
    if (distanceMeters(area, anchor) > area.radiusMeters || !isInNewYork(anchor)) continue;
    const merchant = publicListing(anchor, area);
    if (!found.has(merchant.id)) found.set(merchant.id, merchant);
  }
  return {
    area, biltStatus, checkedAt, coverage,
    merchants: [...found.values()].sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name)),
  };
}

export function chelseaDirectory(...args) {
  return directory(chelseaMarket, ...args);
}

export function biltHqDirectory(...args) {
  return directory(biltHqArea, ...args);
}

export function biltHqLocalDirectory(...args) {
  return directory(biltHqLocalArea, ...args);
}

export function readDirectoryListings(payload, { expectedAnchor, searchCenter, area = chelseaMarket, metro = false } = {}) {
  const listings = [];
  if (payload?.success !== true || !Array.isArray(payload.data?.merchants)) return listings;
  for (const value of payload.data.merchants.slice(0, 30)) {
    if (!value || typeof value !== 'object') continue;
    const merchantId = plain(value.merchant_catalog_id ?? value.merchantCatalogId, 95);
    const name = plain(biltMerchantName(value), 120);
    if (!merchantId || !/^[\w-]+$/.test(merchantId) || !name) continue;
    const address = plain(addressOf(value));
    const category = plain(value.category, 80);
    const rawAddress = value.address ?? value.location?.address ?? value.full_address;
    const street = plain(merchantStreet(rawAddress) ?? (metro ? address : null), 140)?.split(',')[0] ?? null;
    const borough = normalizeMerchantText(rawAddress?.city);
    const state = normalizeMerchantText(rawAddress?.state ?? rawAddress?.region);
    if (state === 'nj' || state === 'new jersey' || /(?:^|[,\s])(?:nj|new jersey)(?=\s*(?:,|$|\d{5}\b|usa\b|united states\b))/i.test(address ?? '')) continue;
    const mayGeocode = street && (!borough || borough === 'new york' || borough === 'manhattan')
      && (!state || state === 'ny' || state === 'new york');
    const rating = typeof value.rating === 'number' && value.rating >= 0 && value.rating <= 5 ? value.rating : null;
    const minimumDistance = searchCenter && Number.isFinite(value.distance_miles) && value.distance_miles >= 0
      ? Math.max(0, value.distance_miles * mile - distanceMeters(searchCenter, area) - distanceEstimateMarginMeters)
      : null;
    const geocodeAddress = metro ? metroAddress(street, rawAddress, address) : mayGeocode ? street : null;
    const location = coordinatesOf(value);
    if (location && !isInNewYork(location)) continue;
    const anchor = findAnchor(name, address);
    const city = normalizeMerchantText(geocodeAddress?.city);
    const localAnchor = anchor && (!metro || (location && distanceMeters(location, anchor) <= 150)
      || (geocodeAddress?.state === 'NY' && (city === 'new york' || city === 'manhattan'))) ? anchor : null;
    if (expectedAnchor && localAnchor?.id !== expectedAnchor.id) continue;
    listings.push({
      id: localAnchor?.id ?? `bilt:${merchantId}`, biltMerchantId: merchantId, source: 'bilt_mcp',
      name, address, geocodeAddress, fallbackLocation: localAnchor ? publishedPin(localAnchor) : null,
      location, minimumDistance, category, cuisine: plain(value.cuisine, 120),
      rating, priceRange: plain(value.price_range, 40),
      description: plain(value.description, 450), diningPartner: typeof value.is_dining_partner === 'boolean' ? value.is_dining_partner : null,
      diningRewards: category === null || category.toUpperCase() === 'DINING' ? diningRewards(value.offers) : null,
      website: localAnchor?.website ?? null, mapUrl: localAnchor?.mapUrl ?? null, logo: localAnchor?.logo ?? null,
    });
  }
  return listings;
}

export async function locateDirectoryListings(listings, area, locate) {
  const candidates = listings.filter(({ location, fallbackLocation, minimumDistance }) =>
    location || fallbackLocation || minimumDistance === null || minimumDistance <= area.radiusMeters);
  const located = [];
  let unresolved = 0;
  const geocodes = new Map();
  for (let offset = 0; offset < candidates.length; offset += geocodeBatchSize) {
    const batch = await Promise.all(candidates.slice(offset, offset + geocodeBatchSize)
      .map(async ({ geocodeAddress, fallbackLocation, minimumDistance, ...merchant }) => {
        let location = merchant.location;
        if (!location && geocodeAddress) {
          const key = JSON.stringify(geocodeAddress);
          if (!geocodes.has(key)) geocodes.set(key, locate(geocodeAddress, area));
          location = await geocodes.get(key);
        }
        location ??= fallbackLocation;
        if (!location) {
          unresolved++;
          return null;
        }
        const distance = distanceMeters(area, location);
        return distance <= area.radiusMeters && isInNewYork(location)
          ? { ...merchant, location, distanceMeters: Math.round(distance) } : null;
      }));
    located.push(...batch.filter(Boolean));
  }
  located.sort((a, b) => a.distanceMeters - b.distanceMeters || a.name.localeCompare(b.name));
  return { located, unresolved };
}

async function checkMerchants(session, { area, listingLimit, searches, metro }, {
  withTools = withBiltMerchantTools, locate, onProgress,
}) {
  const listings = new Map();
  const searchedAreas = new Set();
  let searchedQueries = 0;
  let successes = 0;
  let failures = 0;
  let rateLimited = false;
  let providerHasMore = false;
  const localSearches = searches.filter(({ searchCenter }) => !searchCenter || isInNewYork(searchCenter));
  const plannedCenters = localSearches.flatMap(({ searchCenter }) => searchCenter ? [searchCenter] : []);
  await withTools(session, async ({ search, lookup }) => {
    for (let offset = 0; offset < localSearches.length && !rateLimited; offset += searchBatchSize) {
      const batch = localSearches.slice(offset, offset + searchBatchSize);
      const results = await Promise.allSettled(batch.map(({ searchCenter, query, expectedAnchor }) =>
        searchCenter ? search(searchCenter, query) : lookup(expectedAnchor)));
      for (const [index, result] of results.entries()) {
        if (result.status === 'rejected') {
          if (result.reason instanceof HttpError) {
            const { status } = result.reason;
            if (status === 401) throw result.reason;
            rateLimited ||= status === 429;
          }
          failures++;
          continue;
        }
        const payload = result.value;
        if (payload?.success !== true || !Array.isArray(payload.data?.merchants)) {
          failures++;
          continue;
        }
        successes++;
        const scope = batch[index];
        if (scope.searchCenter) {
          searchedAreas.add(scope.searchCenter);
          searchedQueries++;
          providerHasMore ||= payload.data.more_available === true;
        }
        for (const merchant of readDirectoryListings(payload, { ...scope, area, metro })) {
          mergeListing(listings, merchant);
        }
      }
      if (onProgress && listings.size) {
        const located = new Map();
        for (const entry of listings.values()) {
          const pin = entry.location ?? entry.fallbackLocation;
          if (!pin || distanceMeters(pin, area) > area.radiusMeters || located.has(entry.id)) continue;
          const { geocodeAddress, fallbackLocation, minimumDistance, ...listing } = entry;
          located.set(entry.id, { ...listing, location: pin, distanceMeters: Math.round(distanceMeters(pin, area)) });
        }
        if (located.size) onProgress(directory(area, 'loading', [...located.values()].slice(0, listingLimit), new Date().toISOString()));
      }
    }
  });
  if (metro && !locate) {
    const signal = AbortSignal.timeout(18_000);
    locate = async (address) => {
      if (signal.aborted) return null;
      if (address.state === 'NY' && ['new york', 'manhattan'].includes(normalizeMerchantText(address.city))) {
        const pin = await geocodeManhattanStreet(address.street, area);
        if (pin || signal.aborted) return pin;
      }
      return geocodeMetroAddress(address, { signal });
    };
  }
  const { located, unresolved } = await locateDirectoryListings([...listings.values()], area, locate ?? geocodeManhattanStreet);
  const unique = new Map();
  for (const merchant of located) {
    if (!unique.has(merchant.id)) unique.set(merchant.id, merchant);
  }
  const live = [...unique.values()].slice(0, listingLimit);
  const biltStatus = !successes ? 'unavailable' : failures ? 'partial' : live.length ? 'ok' : 'no_matches';
  return directory(area, biltStatus, live, new Date().toISOString(), {
    searchedAreas: searchedAreas.size, plannedAreas: new Set(plannedCenters).size,
    searchedQueries, plannedQueries: plannedCenters.length, listingLimit, liveListings: live.length,
    withDiningMultiplier: live.filter((merchant) => merchant.diningRewards?.multiplier != null).length,
    moreAvailable: providerHasMore || unique.size > listingLimit, rateLimited,
    ...(metro && { unresolvedLocations: unresolved }),
  });
}

export function checkChelseaMerchants(session, options = {}) {
  return checkMerchants(session, chelseaSearch, options);
}

export function checkBiltHqMerchants(session, options = {}) {
  return checkMerchants(session, hqSearch, options);
}

export function checkBiltHqLocalMerchants(session, options = {}) {
  return checkMerchants(session, hqLocalSearch, options);
}

function mergeListing(listings, merchant) {
  const key = merchant.biltMerchantId;
  const current = listings.get(key);
  if (!current) {
    listings.set(key, merchant);
    return;
  }
  const details = Object.fromEntries(Object.entries(current).filter(([, value]) => value !== null));
  const minimumDistance = Math.min(current.minimumDistance ?? Infinity, merchant.minimumDistance ?? Infinity);
  listings.set(key, {
    ...merchant, ...details,
    id: merchant.id.startsWith('bilt:') ? current.id : merchant.id,
    diningRewards: current.diningRewards?.multiplier != null ? current.diningRewards
      : merchant.diningRewards ?? current.diningRewards,
    minimumDistance: Number.isFinite(minimumDistance) ? minimumDistance : null,
  });
}
