import earcut from 'earcut';
import { BufferAttribute, BufferGeometry } from 'three';
import { cityData, tileX, tileZ } from '@/lib/geo';

function signedArea(ring: number[]) {
  let area = 0;
  for (let i = 0, n = ring.length / 2, j = n - 1; i < n; j = i++) area += ring[j * 2] * ring[i * 2 + 1] - ring[i * 2] * ring[j * 2 + 1];
  return area / 2;
}

/** Extrudes one DAO tile (decimetre footprints + heights) into a single geometry: walls and flat roofs. */
/** Rings are delta-encoded (first point absolute, then differences) to keep the bundle small. */
function decode(ring: number[]) {
  const out = ring.slice();
  for (let i = 2; i < out.length; i++) out[i] += out[i - 2];
  return out;
}

// City data is immutable. Reuse CPU geometry when switching between workspaces;
// disposing it on unmount still releases the renderer's GPU buffers.
const tileGeometry = new Map<string, BufferGeometry>();
export function buildTile(key: string): BufferGeometry {
  let geometry = tileGeometry.get(key);
  if (!geometry) {
    geometry = buildTileGeometry(key);
    tileGeometry.set(key, geometry);
  }
  return geometry;
}

function buildTileGeometry(key: string): BufferGeometry {
  const b = cityData.tiles[key].b.map((building) => ({ h: building.h, p: building.p.map((polygon) => polygon.map(decode)) }));
  let vertices = 0, indices = 0;
  for (const building of b) for (const polygon of building.p) {
    let ringVertices = 0;
    for (const ring of polygon) { const n = ring.length / 2; vertices += n * 4; indices += n * 6; ringVertices += n; }
    vertices += ringVertices;
    indices += Math.max(0, ringVertices - 2) * 3 + 6 * polygon.length;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Int8Array(vertices * 3);
  const index = new Uint32Array(indices);
  let v = 0, w = 0;

  for (const building of b) {
    const h = building.h / 10;
    for (const polygon of building.p) {
      polygon.forEach((ring, ringIndex) => {
        const n = ring.length / 2;
        const sign = (signedArea(ring) > 0 ? 1 : -1) * (ringIndex === 0 ? 1 : -1);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const ax = tileX(ring[i * 2]), az = tileZ(ring[i * 2 + 1]), bx = tileX(ring[j * 2]), bz = tileZ(ring[j * 2 + 1]);
          const length = Math.hypot(bx - ax, bz - az) || 1;
          const nx = Math.round(((sign * (bz - az)) / length) * 127), nz = Math.round(((-sign * (bx - ax)) / length) * 127);
          const base = v;
          for (const [x, y, z] of [[ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az]]) {
            position.set([x, y, z], v * 3);
            normal.set([nx, 0, nz], v * 3);
            v++;
          }
          index.set(sign < 0 ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2], w);
          w += 6;
        }
      });
      const flat: number[] = [], holes: number[] = [];
      polygon.forEach((ring, ringIndex) => {
        if (ringIndex) holes.push(flat.length / 2);
        for (let i = 0; i < ring.length; i += 2) flat.push(tileX(ring[i]), tileZ(ring[i + 1]));
      });
      const triangles = earcut(flat, holes, 2);
      const base = v;
      for (let i = 0; i < flat.length / 2; i++) {
        position.set([flat[i * 2], h, flat[i * 2 + 1]], v * 3);
        normal.set([0, 127, 0], v * 3);
        v++;
      }
      for (let t = 0; t < triangles.length; t += 3) {
        const a = triangles[t], c = triangles[t + 1], d = triangles[t + 2];
        const cross = (flat[c * 2 + 1] - flat[a * 2 + 1]) * (flat[d * 2] - flat[a * 2]) - (flat[c * 2] - flat[a * 2]) * (flat[d * 2 + 1] - flat[a * 2 + 1]);
        index.set(cross > 0 ? [base + a, base + c, base + d] : [base + a, base + d, base + c], w);
        w += 3;
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position.subarray(0, v * 3), 3));
  geometry.setAttribute('normal', new BufferAttribute(normal.subarray(0, v * 3), 3, true));
  geometry.setIndex(new BufferAttribute(index.subarray(0, w), 1));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Tile keys ordered from the shop outward, so the city assembles around it. */
export function tileOrder(): string[] {
  const size = 500;
  return Object.keys(cityData.tiles).sort((a, b) => {
    const [ax, az] = a.split('_').map(Number), [bx, bz] = b.split('_').map(Number);
    const da = Math.hypot((ax + 0.5) * size - cityData.shop.x, (az + 0.5) * size - cityData.shop.z);
    const db = Math.hypot((bx + 0.5) * size - cityData.shop.x, (bz + 0.5) * size - cityData.shop.z);
    return da - db;
  });
}
