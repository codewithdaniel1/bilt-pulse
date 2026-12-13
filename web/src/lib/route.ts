// Walking routes over the street network from the DOT demand layer: street polylines become a
// graph (vertices joined where coordinates meet within a metre), searched with Dijkstra.
import { streets } from '@/lib/traffic';

/** Walking pace in m/s on an empty sidewalk, and how much a packed one slows it. */
const FREE_PACE = 1.35;
const CROWD_SLOWDOWN = 0.38;
const pace = (weight: number, level: number) => FREE_PACE * (1 - CROWD_SLOWDOWN * weight * weight * level);

type Graph = { xs: Float64Array; zs: Float64Array; edges: number[][]; costs: number[][]; weights: number[][]; names: string[][] };
let graph: Graph | null = null;
let keyIndex: Map<string, number> | null = null;

function build(): Graph {
  const index = new Map<string, number>();
  keyIndex = index;
  const xs: number[] = [], zs: number[] = [], edges: number[][] = [], costs: number[][] = [], weights: number[][] = [], names: string[][] = [];
  const node = (x: number, z: number) => {
    const key = `${Math.round(x)}:${Math.round(z)}`;
    let i = index.get(key);
    if (i === undefined) { i = xs.length; index.set(key, i); xs.push(x); zs.push(z); edges.push([]); costs.push([]); weights.push([]); names.push([]); }
    return i;
  };
  for (const street of streets) {
    const p = street.points;
    let prev = node(p[0], p[1]);
    for (let k = 2; k < p.length; k += 2) {
      const cur = node(p[k], p[k + 1]);
      if (cur === prev) continue;
      const cost = Math.hypot(xs[cur] - xs[prev], zs[cur] - zs[prev]);
      edges[prev].push(cur); costs[prev].push(cost); weights[prev].push(street.weight); names[prev].push(street.name);
      edges[cur].push(prev); costs[cur].push(cost); weights[cur].push(street.weight); names[cur].push(street.name);
      prev = cur;
    }
  }
  return { xs: Float64Array.from(xs), zs: Float64Array.from(zs), edges, costs, weights, names };
}

function nearest(g: Graph, x: number, z: number) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < g.xs.length; i++) {
    if (!g.edges[i].length) continue;
    const d = (g.xs[i] - x) ** 2 + (g.zs[i] - z) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

const OFF_GRID = 250;
export const WALK_PACE = FREE_PACE;

export type Walk = { points: [number, number][]; metres: number; seconds: number; crowdSeconds: number; busiest: string | null };

// Every shop from the same origin shares a shortest-path tree. Keep only a few
// origins/traffic levels so a five-mile directory does not retain unbounded data.
const pathTrees = new Map<string, { dist: Float64Array; prev: Int32Array }>();
function shortestPaths(g: Graph, start: number, level: number, initial = 0) {
  const key = `${start}:${level}:${initial}`;
  const cached = pathTrees.get(key);
  if (cached) return cached;
  const dist = new Float64Array(g.xs.length).fill(Infinity);
  const prev = new Int32Array(g.xs.length).fill(-1);
  const heap = new MinHeap();
  heap.push(initial, start);
  dist[start] = initial;
  while (heap.size) {
    const [d, u] = heap.pop();
    if (d > dist[u]) continue;
    for (let k = 0; k < g.edges[u].length; k++) {
      const v = g.edges[u][k], nd = d + g.costs[u][k] / pace(g.weights[u][k], level);
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; heap.push(nd, v); }
    }
  }
  if (pathTrees.size >= 4) pathTrees.delete(pathTrees.keys().next().value!);
  const result = { dist, prev };
  pathTrees.set(key, result);
  return result;
}

/**
 * Fastest walk between two scene points at a foot-traffic level (0-1 of the day's peak).
 * Busy streets are slower, so the route bends around crowds when that saves time.
 */
export function walkingRoute(from: [number, number], to: [number, number], level = 0): Walk {
  graph ??= build();
  const g = graph;
  const start = nearest(g, from[0], from[1]), goal = nearest(g, to[0], to[1]);
  // Off the mapped street grid, snapping to the nearest mapped node would detour through it.
  const offGrid = Math.hypot(g.xs[start] - from[0], g.zs[start] - from[1]) > OFF_GRID || Math.hypot(g.xs[goal] - to[0], g.zs[goal] - to[1]) > OFF_GRID;
  if (offGrid) return straightWalk(from, to);
  const { dist, prev } = shortestPaths(g, start, level);
  if (!Number.isFinite(dist[goal])) return straightWalk(from, to);
  const nodes: number[] = [];
  for (let v = goal; v !== -1; v = prev[v]) nodes.push(v);
  nodes.reverse();
  let metres = Math.hypot(g.xs[nodes[0]] - from[0], g.zs[nodes[0]] - from[1]) + Math.hypot(to[0] - g.xs[goal], to[1] - g.zs[goal]);
  let free = metres / FREE_PACE, seconds = free;
  const delayByStreet = new Map<string, number>();
  for (let i = 1; i < nodes.length; i++) {
    const u = nodes[i - 1], k = g.edges[u].indexOf(nodes[i]);
    const length = g.costs[u][k];
    const slow = length / pace(g.weights[u][k], level);
    metres += length; free += length / FREE_PACE; seconds += slow;
    delayByStreet.set(g.names[u][k], (delayByStreet.get(g.names[u][k]) ?? 0) + slow - length / FREE_PACE);
  }
  const busiest = [...delayByStreet.entries()].sort((a, b) => b[1] - a[1])[0];
  const points: [number, number][] = [from, ...nodes.map((v) => [g.xs[v], g.zs[v]] as [number, number]), to];
  return { points, metres, seconds, crowdSeconds: seconds - free, busiest: busiest && busiest[1] > 20 ? busiest[0] : null };
}

/** Street walking is about 1.3x the crow-flies distance in Manhattan's grid. */
export function straightWalk(from: [number, number], to: [number, number]): Walk {
  const metres = Math.hypot(to[0] - from[0], to[1] - from[1]) * 1.3;
  return { points: [from, to], metres, seconds: metres / FREE_PACE, crowdSeconds: 0, busiest: null };
}

export class MinHeap {
  private keys: number[] = [];
  private values: number[] = [];
  get size() { return this.keys.length; }
  push(key: number, value: number) {
    const { keys, values } = this;
    let i = keys.length;
    keys.push(key); values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent]; values[i] = values[parent];
      i = parent;
    }
    keys[i] = key; values[i] = value;
  }
  pop(): [number, number] {
    const { keys, values } = this;
    const top: [number, number] = [keys[0], values[0]];
    const key = keys.pop()!, value = values.pop()!;
    if (keys.length) {
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= keys.length) break;
        if (child + 1 < keys.length && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= key) break;
        keys[i] = keys[child]; values[i] = values[child];
        i = child;
      }
      keys[i] = key; values[i] = value;
    }
    return top;
  }
}

/**
 * Walking minutes from one point to every street point, in the order of `streets` and their
 * points, at a foot-traffic level. Feeds the walk-time shading on the merchant map.
 */
export function walkMinutesFrom(from: [number, number], level: number): Float32Array[] {
  graph ??= build();
  const g = graph;
  const start = nearest(g, from[0], from[1]);
  const { dist } = shortestPaths(g, start, level, Math.hypot(g.xs[start] - from[0], g.zs[start] - from[1]) / FREE_PACE);
  return streets.map((street) => {
    const out = new Float32Array(street.points.length / 2);
    for (let i = 0; i < out.length; i++) {
      const node = keyIndex!.get(`${Math.round(street.points[i * 2])}:${Math.round(street.points[i * 2 + 1])}`);
      out[i] = node === undefined || !Number.isFinite(dist[node]) ? 99 : dist[node] / 60;
    }
    return out;
  });
}
