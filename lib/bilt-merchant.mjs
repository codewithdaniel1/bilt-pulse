import { distanceMeters } from './pulse.mjs';

export function normalizeMerchantText(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/\bstreet\b/g, 'st').replace(/\bwest\b/g, 'w')
    .replace(/\bavenue\b/g, 'ave').replace(/\bninth\b/g, '9th')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

export function merchantStreet(address) {
  if (typeof address === 'string') return address;
  return address?.streetAddress ?? address?.street_address ?? address?.address1 ?? address?.street;
}

export function matchBiltRestaurant(payload, location) {
  const merchants = payload?.data?.merchants;
  if (payload?.success !== true || !Array.isArray(merchants)) return null;
  const expectedNames = [location.name, ...(location.listingAliases ?? [])].map(normalizeMerchantText);
  const expectedStreet = normalizeMerchantText(location.address.split(',')[0]);
  let match = null;
  for (const merchant of merchants) {
    const name = biltMerchantName(merchant);
    const address = merchantStreet(merchant?.address ?? merchant?.location?.address ?? merchant?.full_address);
    const normalizedAddress = normalizeMerchantText(address);
    if (!expectedNames.includes(normalizeMerchantText(name)) ||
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

export function biltMerchantName(record) {
  const markdownName = typeof record?.markdown_link === 'string' ? /^\[([^\]\r\n]+)\]\(/.exec(record.markdown_link)?.[1] : null;
  return record?.name ?? record?.merchant_name ?? record?.restaurantName ?? record?.restaurant_name ?? markdownName;
}
