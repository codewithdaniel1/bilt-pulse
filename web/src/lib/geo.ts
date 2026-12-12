import city from '@/data/city/city.json';

// Scene space: metres, origin at the shop, +x east, +z south (matches the city tiles).
export type CityData = { origin: { lat: number; lon: number }; shop: { lat: number; lng: number; x: number; z: number }; tiles: Record<string, { b: { h: number; p: number[][][] }[] }> };
export const cityData = city as unknown as CityData;
const RAD = Math.PI / 180, R = 6378137;
const KX = RAD * R * Math.cos(cityData.origin.lat * RAD), KZ = RAD * R;
export const shop = cityData.shop;
export const MILE = 1609.344;

export function toScene(lat: number, lng: number): [number, number] {
  return [(lng - cityData.origin.lon) * KX - shop.x, -(lat - cityData.origin.lat) * KZ - shop.z];
}
export function fromScene([x, z]: [number, number]) {
  return { lat: cityData.origin.lat - (z + shop.z) / KZ, lng: cityData.origin.lon + (x + shop.x) / KX };
}
/** Raw tile coordinates are decimetres in the city's absolute frame. */
export const tileX = (dm: number) => dm / 10 - shop.x;
export const tileZ = (dm: number) => dm / 10 - shop.z;
export const distance = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const formatMiles = (metres: number) => {
  const miles = metres / MILE;
  return miles < 0.1 ? `${Math.round(metres / 0.3048 / 10) * 10} ft` : `${miles.toFixed(miles < 1 ? 2 : 1)} mi`;
};
