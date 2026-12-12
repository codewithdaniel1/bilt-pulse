import { mile } from './pulse.mjs';

export function createDemoCustomers(origin) {
  const rad = Math.PI / 180;
  const earthRadius = 6_371_000;
  const latitude = origin.lat * rad;
  const longitude = origin.lng * rad;
  const customers = [];
  const bands = [
    { count: 12, min: 0.04, max: 0.23 },
    { count: 17, min: 0.27, max: 0.48 },
    { count: 47, min: 0.52, max: 0.98 },
    { count: 8, min: 1.06, max: 1.4 },
  ];

  for (const { count, min, max } of bands) {
    for (let i = 0; i < count; i++) {
      const angle = (min + (max - min) * i / (count - 1)) * mile / earthRadius;
      const bearing = customers.length * 137.508 * rad;
      const lat = Math.asin(Math.sin(latitude) * Math.cos(angle) +
        Math.cos(latitude) * Math.sin(angle) * Math.cos(bearing));
      const lng = longitude + Math.atan2(Math.sin(bearing) * Math.sin(angle) * Math.cos(latitude),
        Math.cos(angle) - Math.sin(latitude) * Math.sin(lat));
      customers.push({ id: customers.length + 1, lat: lat / rad, lng: ((lng / rad + 540) % 360) - 180 });
    }
  }
  return customers;
}
