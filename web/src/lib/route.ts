// Walking routes over the street network from the DOT demand layer: street polylines become a
// graph (vertices joined where coordinates meet within a metre), searched with Dijkstra.
import { streets } from '@/lib/traffic';

type Graph = { xs: Float64Array; zs: Float64Array; edges: number[][]; costs: number[][] };
let graph: Graph | null = null;

function build(): Graph {
  const index = new Map<string, number>();
  const xs: number[] = [], zs: number[] = [], edges: number[][] = [], costs: number[][] = [];
  const node = (x: number, z: number) => {
    const key = `${Math.round(x)}:${Math.round(z)}`;
    let i = index.get(key);
    if (i === undefined) { i = xs.length; index.set(key, i); xs.push(x); zs.push(z); edges.push([]); costs.push([]); }
    return i;
  };
  for (const street of streets) {
    const p = street.points;
    let prev = node(p[0], p[1]);
    for (let k = 2; k < p.length; k += 2) {
      const cur = node(p[k], p[k + 1]);
      if (cur === prev) continue;
      const cost = Math.hypot(xs[cur] - xs[prev], zs[cur] - zs[prev]);
      edges[prev].push(cur); costs[prev].push(cost);
      edges[cur].push(prev); costs[cur].push(cost);
      prev = cur;
    }
  }
  return { xs: Float64Array.from(xs), zs: Float64Array.from(zs), edges, costs };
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

/** Shortest walk between two scene points; returns the path (scene coords) and its length in metres. */
export function walkingRoute(from: [number, number], to: [number, number]): { points: [number, number][]; metres: number } {
  graph ??= build();
  const g = graph;
  const start = nearest(g, from[0], from[1]), goal = nearest(g, to[0], to[1]);
  const dist = new Float64Array(g.xs.length).fill(Infinity);
  const prev = new Int32Array(g.xs.length).fill(-1);
  const heap = new MinHeap();
  heap.push(0, start);
  dist[start] = 0;
  while (heap.size) {
    const [d, u] = heap.pop();
    if (u === goal) break;
    if (d > dist[u]) continue;
    for (let k = 0; k < g.edges[u].length; k++) {
      const v = g.edges[u][k], nd = d + g.costs[u][k];
      if (nd < dist[v]) { dist[v] = nd; prev[v] = u; heap.push(nd, v); }
    }
  }
  if (!Number.isFinite(dist[goal])) return { points: [from, to], metres: Math.hypot(to[0] - from[0], to[1] - from[1]) };
  const path: [number, number][] = [to];
  for (let v = goal; v !== -1; v = prev[v]) path.push([g.xs[v], g.zs[v]]);
  path.push(from);
  path.reverse();
  let metres = 0;
  for (let i = 1; i < path.length; i++) metres += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return { points: path, metres };
}

class MinHeap {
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
