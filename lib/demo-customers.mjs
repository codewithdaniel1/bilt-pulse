import { distanceMeters, mile } from './pulse.mjs';
import city from '../web/src/data/city/city.json' with { type: 'json' };
import traffic from '../web/src/data/city/traffic.json' with { type: 'json' };
import mainland from './manhattan-demo-land.json' with { type: 'json' };

const radians = Math.PI / 180;
const metresPerDegree = 6_378_137 * radians;
const metresPerLongitudeDegree = metresPerDegree * Math.cos(city.origin.lat * radians);
const bands = [
  { count: 12, min: 0.04, max: 0.23 },
  { count: 17, min: 0.27, max: 0.48 },
  { count: 47, min: 0.52, max: 0.98 },
  { count: 8, min: 1.06, max: 1.4 },
];

function insideRing({ lat, lng }, ring) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    if ((ay > lat) !== (by > lat) && lng < (bx - ax) * (lat - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

export function isOnDemoLand(location) {
  const [shoreline, ...holes] = mainland.geometry.coordinates;
  return insideRing(location, shoreline) && !holes.some((ring) => insideRing(location, ring));
}

function streetLocations() {
  const points = new Map();
  for (const { n: name, p: deltas } of traffic.streets) {
    if (/\b(?:bridge|tunnel|pier|ferry)\b/i.test(name)) continue;
    let x = deltas[0];
    let z = deltas[1];
    for (let i = 2; i < deltas.length; i += 2) {
      const dx = deltas[i];
      const dz = deltas[i + 1];
      if (dx || dz) {
        const lat = city.origin.lat - (z + dz / 2) / 10 / metresPerDegree;
        const lng = city.origin.lon + (x + dx / 2) / 10 / metresPerLongitudeDegree;
        const point = { lat, lng };
        if (isOnDemoLand(point)) points.set(`${lat.toFixed(6)},${lng.toFixed(6)}`, point);
      }
      x += dx;
      z += dz;
    }
  }
  return [...points.values()];
}

let locations;

export function createDemoCustomers(origin) {
  locations ??= streetLocations();
  const candidates = bands.map(() => []);
  for (const point of locations) {
    const distance = distanceMeters(origin, point) / mile;
    const index = bands.findIndex(({ min, max }) => distance >= min && distance <= max);
    if (index < 0) continue;
    const bearing = Math.atan2(point.lat - origin.lat,
      (point.lng - origin.lng) * Math.cos(origin.lat * radians));
    candidates[index].push({ point, bearing, distance });
  }

  const customers = [];
  for (const [index, band] of bands.entries()) {
    const points = candidates[index].sort((a, b) => a.bearing - b.bearing || a.distance - b.distance);
    const count = Math.min(band.count, points.length);
    for (let i = 0; i < count; i++) {
      const { point } = points[Math.floor((i + 0.5) * points.length / count)];
      customers.push({ id: customers.length + 1, ...point });
    }
  }
  return customers;
}
