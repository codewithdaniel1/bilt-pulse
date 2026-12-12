import { distanceMeters } from './pulse.mjs';

function normalize(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/\bstreet\b/g, 'st').replace(/\bwest\b/g, 'w')
    .replace(/\bavenue\b/g, 'ave').replace(/\bninth\b/g, '9th')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function street(address) {
  if (typeof address === 'string') return address;
  return address?.streetAddress ?? address?.street_address ?? address?.address1 ?? address?.street;
}

export function matchBiltRestaurant(payload, location) {
  const merchants = payload?.data?.merchants;
  if (payload?.success !== true || !Array.isArray(merchants)) return null;
  const expectedNames = [location.name, ...(location.listingAliases ?? [])].map(normalize);
  const expectedStreet = normalize(location.address.split(',')[0]);
  let match = null;
  for (const merchant of merchants) {
    const name = merchant?.name ?? merchant?.restaurantName ?? merchant?.restaurant_name;
    const address = street(merchant?.address ?? merchant?.location?.address ?? merchant?.full_address);
    const normalizedAddress = normalize(address);
    if (!expectedNames.includes(normalize(name)) ||
        (normalizedAddress !== expectedStreet && !normalizedAddress.startsWith(expectedStreet + ' '))) continue;
    const coordinates = merchant.coordinates ?? merchant.location?.coordinates ?? merchant.location ?? merchant;
    const lat = coordinates.lat ?? coordinates.latitude;
    const lng = coordinates.lng ?? coordinates.lon ?? coordinates.longitude;
    if (Number.isFinite(lat) && Number.isFinite(lng) &&
        Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && distanceMeters(location, { lat, lng }) <= 150) {
      return { coordinates: { lat, lng } };
    }
    match = { coordinates: null };
  }
  return match;
}
