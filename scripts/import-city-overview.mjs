// Build a compact, separate overview of all NYC boroughs from the DAO source.
// Usage: node scripts/import-city-overview.mjs [path-to-DAO] [NYC boundary GeoJSON]
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const source = join(process.argv[2] ?? '/home/czr/projects/TETR/DAO', 'web/public/data');
const meta = JSON.parse(await readFile(join(source, 'meta.json'), 'utf8'));
const detail = JSON.parse(await readFile(new URL('../web/src/data/city/city.json', import.meta.url), 'utf8'));
if (JSON.stringify(meta.origin) !== JSON.stringify(detail.origin)) throw new Error('Overview and detailed map origins differ.');
const cellSize = 80;
const cells = new Map();
const roads = new Set();
let buildings = 0;
for (const key of Object.keys(meta.tiles)) {
  const tile = JSON.parse(await readFile(join(source, 'tiles', `${key}.json`), 'utf8'));
  buildings += tile.b?.length ?? 0;
  if (detail.tiles[key]) continue;
  for (const building of tile.b ?? []) {
    const ring = building.p?.[0]?.[0];
    if (!ring?.length) continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      minX = Math.min(minX, ring[i] / 10); maxX = Math.max(maxX, ring[i] / 10);
      minZ = Math.min(minZ, ring[i + 1] / 10); maxZ = Math.max(maxZ, ring[i + 1] / 10);
    }
    const x = Math.floor((minX + maxX) / 2 / cellSize), z = Math.floor((minZ + maxZ) / 2 / cellSize);
    const id = `${x}:${z}`;
    const cell = cells.get(id) ?? { x, z, height: 0, area: 0 };
    cell.height = Math.max(cell.height, Math.round(building.h / 10));
    cell.area += (maxX - minX) * (maxZ - minZ);
    cells.set(id, cell);
  }
  for (const street of tile.s ?? []) {
    const p = street[2];
    if (!Array.isArray(p)) continue;
    for (let i = 2; i < p.length; i += 2) {
      const a = [Math.round(p[i - 2] / 10 - detail.shop.x), Math.round(p[i - 1] / 10 - detail.shop.z)];
      const b = [Math.round(p[i] / 10 - detail.shop.x), Math.round(p[i + 1] / 10 - detail.shop.z)];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 12) continue;
      const forward = [...a, ...b].join(','); const reverse = [...b, ...a].join(',');
      roads.add(forward < reverse ? forward : reverse);
    }
  }
}
const blocks = [];
for (const cell of cells.values()) blocks.push(
  Math.round((cell.x + 0.5) * cellSize - detail.shop.x), Math.round((cell.z + 0.5) * cellSize - detail.shop.z),
  Math.max(3, Math.min(100, cell.height)), Math.round(Math.max(18, Math.min(cellSize * 0.82, Math.sqrt(cell.area)))),
);
const data = { origin: meta.origin, bounds: meta.bbox, cellSize, sourceBuildings: buildings,
  sources: meta.sources, blocks, roads: [...roads].flatMap((road) => road.split(',').map(Number)) };
await writeFile(new URL('../web/src/data/city/overview.json', import.meta.url), JSON.stringify(data));

const boundaryUrl = 'https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/ArcGIS/rest/services/v_NYC_Borough_Boundary/FeatureServer/0/query?where=1%3D1&outFields=BoroCode%2CBoroName&returnGeometry=true&outSR=4326&f=geojson';
const city = process.argv[3] ? JSON.parse(await readFile(process.argv[3], 'utf8'))
  : await fetch(boundaryUrl, { signal: AbortSignal.timeout(45000) }).then((response) => {
    if (!response.ok) throw new Error('Could not fetch the NYC Department of City Planning shoreline boundaries.');
    return response.json();
  });
if (!Array.isArray(city.features) || city.features.length !== 5) throw new Error('Expected all five official NYC borough boundaries.');
const scaleX = 111319.49079327358 * Math.cos(meta.origin.lat * Math.PI / 180);
const scaleZ = 111319.49079327358;
const xy = ([lng, lat]) => [lng * scaleX, lat * scaleZ];
function simplifyOpen(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length); keep[0] = 1; keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]], limit = tolerance * tolerance;
  while (stack.length) {
    const [first, last] = stack.pop(), a = xy(points[first]), b = xy(points[last]);
    let furthest = -1, maxDistance = limit;
    for (let i = first + 1; i < last; i++) {
      const p = xy(points[i]), dx = b[0] - a[0], dz = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const distance = (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dz) ** 2;
      if (distance > maxDistance) { maxDistance = distance; furthest = i; }
    }
    if (furthest !== -1) { keep[furthest] = 1; stack.push([first, furthest], [furthest, last]); }
  }
  return points.filter((_, index) => keep[index]);
}
function simplifyRing(ring) {
  const points = ring.slice(0, -1);
  if (points.length < 4) return ring;
  let opposite = 1, farthest = 0;
  const start = xy(points[0]);
  for (let i = 1; i < points.length; i++) {
    const point = xy(points[i]), distance = (point[0] - start[0]) ** 2 + (point[1] - start[1]) ** 2;
    if (distance > farthest) { farthest = distance; opposite = i; }
  }
  const firstArc = simplifyOpen(points.slice(0, opposite + 1), 1);
  const secondArc = simplifyOpen([...points.slice(opposite), points[0]], 1);
  const result = [...firstArc, ...secondArc.slice(1, -1)];
  if (result.length < 3) return ring;
  result.push(result[0]);
  return result.map((point) => point.map((n) => Math.round(n * 1e6) / 1e6));
}
const shoreline = [];
for (const feature of city.features) {
  const groups = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.type === 'MultiPolygon' ? feature.geometry.coordinates : [];
  for (const polygon of groups) shoreline.push(polygon.map(simplifyRing));
}
data.shoreline = shoreline;
await writeFile(new URL('../web/src/data/city/overview.json', import.meta.url), JSON.stringify(data));
console.log(`Overview: ${buildings.toLocaleString()} source buildings, ${blocks.length / 4} blocks, ${roads.size} street segments, ${shoreline.length} official shoreline polygons.`);
