// Door-to-door trips on foot, by bike, or riding the subway or bus. Transit comes from MTA GTFS (one weekday-
// midday stop pattern per line and direction, see scripts/import-transit.mjs). The search is
// Dijkstra over stops and on-board positions, using expected waits of half the midday headway.
import transitData from '@/data/city/transit.json';
import { MinHeap, straightWalk, walkingRoute, WALK_PACE, type Walk } from '@/lib/route';

export type TravelMode = 'best' | 'walk' | 'subway' | 'bike';
export type LegKind = 'walk' | 'subway' | 'bus' | 'bike';
export type Leg = {
  kind: LegKind; points: [number, number][]; seconds: number; metres: number;
  /** Ride legs: line name and colour, boarding and alighting stop, stops travelled, expected wait. */
  line?: string; color?: string; from?: string; to?: string; stops?: number; wait?: number;
};
/** A door-to-door trip. Still a Walk, so distance/time consumers keep working. */
export type Trip = Walk & { kind: 'walk' | 'transit' | 'bike'; legs: Leg[]; times: number[] };

type Raw = { stops: [string, number, number][]; lines: { m: 'subway' | 'bus'; n: string; c: string; h: number; p: { s: number[]; t: number[] }[] }[] };
const data = transitData as unknown as Raw;

/** Longest walk to or from a stop, and between stops when changing (crow-flies metres). */
const ACCESS = 1000;
const TRANSFER = 300;
/** Stairs and fare control at each end of a subway ride. */
const STATION_SECONDS = 90;
/** Small cost per boarding so equal-time trips prefer fewer changes. */
const BOARD_SECONDS = 45;
const MAX_WAIT = 600;
const walkSeconds = (metres: number) => (metres * 1.3) / WALK_PACE;

type Net = {
  n: number; xs: Float64Array; zs: Float64Array; names: string[]; subway: Uint8Array;
  ridePattern: Int32Array; ridePos: Int32Array; patternStart: Int32Array;
  patterns: { line: number; s: number[]; t: number[] }[];
  boardAt: number[][]; transfers: number[][]; grid: Map<string, number[]>;
};
let net: Net | null = null;
const cell = (x: number, z: number) => `${Math.floor(x / ACCESS)}:${Math.floor(z / ACCESS)}`;

function build(): Net {
  const n = data.stops.length;
  const xs = Float64Array.from(data.stops, (s) => s[1]), zs = Float64Array.from(data.stops, (s) => s[2]);
  const subway = new Uint8Array(n);
  const patterns = data.lines.flatMap((line, li) => line.p.map((p) => ({ line: li, s: p.s, t: p.t })));
  const total = patterns.reduce((sum, p) => sum + p.s.length, 0);
  const ridePattern = new Int32Array(total), ridePos = new Int32Array(total), patternStart = new Int32Array(patterns.length);
  const boardAt: number[][] = Array.from({ length: n }, () => []);
  let r = 0;
  patterns.forEach((p, pi) => {
    patternStart[pi] = r;
    const isSubway = data.lines[p.line].m === 'subway';
    p.s.forEach((stop, i) => {
      ridePattern[r] = pi; ridePos[r] = i;
      if (isSubway) subway[stop] = 1;
      if (i < p.s.length - 1) boardAt[stop].push(r);
      r++;
    });
  });
  const grid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const key = cell(xs[i], zs[i]);
    (grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
  }
  const net0 = { n, xs, zs, names: data.stops.map((s) => tidyName(s[0])), subway, ridePattern, ridePos, patternStart, patterns, boardAt, transfers: [] as number[][], grid };
  net0.transfers = Array.from({ length: n }, (_, i) => near(net0, xs[i], zs[i], TRANSFER).filter((j) => j !== i));
  return net0;
}

function near(g: Pick<Net, 'xs' | 'zs' | 'grid'>, x: number, z: number, radius: number) {
  const out: number[] = [];
  const cx = Math.floor(x / ACCESS), cz = Math.floor(z / ACCESS);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    for (const i of g.grid.get(`${cx + dx}:${cz + dz}`) ?? []) if (Math.hypot(g.xs[i] - x, g.zs[i] - z) <= radius) out.push(i);
  }
  return out;
}

/** Bus stop names arrive in capitals ("8 AV/BLEECKER ST"). */
function tidyName(name: string) {
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, d, s) => d + s.toLowerCase()).replace(/\//g, ' / ');
}

type Allowed = 'any' | 'subway' | 'bus';
const allows = (allowed: Allowed, mode: 'subway' | 'bus') => allowed === 'any' || allowed === mode;

// Node ids: [0, n) stop reached on foot from the origin, [n, 2n) stop after riding, then on-board positions.
const trees = new Map<string, { dist: Float64Array; prev: Int32Array }>();
function search(g: Net, from: [number, number], allowed: Allowed) {
  const key = `${Math.round(from[0] / 5)}:${Math.round(from[1] / 5)}:${allowed}`;
  const cached = trees.get(key);
  if (cached) return cached;
  const { n } = g, size = 2 * n + g.ridePattern.length;
  const dist = new Float64Array(size).fill(Infinity), prev = new Int32Array(size).fill(-1);
  const heap = new MinHeap();
  const relax = (v: number, d: number, u: number) => { if (d < dist[v]) { dist[v] = d; prev[v] = u; heap.push(d, v); } };
  for (const s of near(g, from[0], from[1], ACCESS)) relax(s, walkSeconds(Math.hypot(g.xs[s] - from[0], g.zs[s] - from[1])) + (g.subway[s] ? STATION_SECONDS : 0), -2);
  while (heap.size) {
    const [d, u] = heap.pop();
    if (d > dist[u]) continue;
    if (u < 2 * n) {
      const stop = u % n;
      for (const r of g.boardAt[stop]) {
        const line = data.lines[g.patterns[g.ridePattern[r]].line];
        if (allows(allowed, line.m)) relax(2 * n + r, d + Math.min(MAX_WAIT, line.h / 2) + BOARD_SECONDS, u);
      }
      if (u >= n) for (const t of g.transfers[stop]) relax(n + t, d + walkSeconds(Math.hypot(g.xs[t] - g.xs[stop], g.zs[t] - g.zs[stop])), u);
    } else {
      const r = u - 2 * n, p = g.patterns[g.ridePattern[r]], i = g.ridePos[r];
      if (i > 0) relax(n + p.s[i], d, u);
      if (i < p.s.length - 1) relax(u + 1, d + Math.max(0, p.t[i + 1] - p.t[i]), u);
    }
  }
  if (trees.size >= 6) trees.delete(trees.keys().next().value!);
  const result = { dist, prev };
  trees.set(key, result);
  return result;
}

function transitTrip(from: [number, number], to: [number, number], level: number, allowed: Allowed, detailed: boolean): Trip | null {
  net ??= build();
  const g = net, { n } = g;
  const { dist, prev } = search(g, from, allowed);
  let best = -1, bestTotal = Infinity;
  for (const s of near(g, to[0], to[1], ACCESS)) {
    const total = dist[n + s] + walkSeconds(Math.hypot(g.xs[s] - to[0], g.zs[s] - to[1])) + (g.subway[s] ? STATION_SECONDS : 0);
    if (total < bestTotal) { bestTotal = total; best = s; }
  }
  if (best < 0 || !Number.isFinite(bestTotal)) return null;
  const path: number[] = [];
  for (let v = n + best; v >= 0; v = prev[v]) path.push(v);
  path.reverse();

  const at = (stop: number): [number, number] => [g.xs[stop], g.zs[stop]];
  let crowd = 0;
  const walkLeg = (a: [number, number], b: [number, number], extra: number): Leg => {
    const w = detailed ? walkingRoute(a, b, level) : straightWalk(a, b);
    crowd += w.crowdSeconds;
    return { kind: 'walk', points: w.points, seconds: w.seconds + extra, metres: w.metres };
  };
  // Rides, and walks as [from, to, extra seconds]; back-to-back walks merge into one.
  const plan: (Leg | [[number, number], [number, number], number])[] = [];
  const walk = (a: [number, number], b: [number, number], extra: number) => {
    const last = plan.at(-1);
    if (Array.isArray(last)) { last[1] = b; last[2] += extra; } else plan.push([a, b, extra]);
  };
  const first = path[0] % n;
  walk(from, at(first), g.subway[first] ? STATION_SECONDS : 0);
  for (let k = 1; k < path.length; k++) {
    const u = path[k - 1], v = path[k];
    if (v >= 2 * n && u < 2 * n) {
      // Board: collect the whole ride on this pattern.
      let end = k;
      while (end + 1 < path.length && path[end + 1] === path[end] + 1 && path[end + 1] >= 2 * n) end++;
      const r0 = v - 2 * n, r1 = path[end] - 2 * n;
      const p = g.patterns[g.ridePattern[r0]], i0 = g.ridePos[r0], i1 = g.ridePos[r1];
      const line = data.lines[p.line];
      const stops = p.s.slice(i0, i1 + 1);
      const points = stops.map(at);
      let metres = 0;
      for (let i = 1; i < points.length; i++) metres += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      plan.push({ kind: line.m, points, metres, seconds: p.t[i1] - p.t[i0], line: line.n, color: `#${line.c}`,
        from: g.names[stops[0]], to: g.names[stops.at(-1)!], stops: i1 - i0, wait: Math.min(MAX_WAIT, line.h / 2) });
      k = end;
    } else if (u >= n && u < 2 * n && v >= n && v < 2 * n) {
      walk(at(u - n), at(v - n), 0);
    }
  }
  walk(at(best), to, g.subway[best] ? STATION_SECONDS : 0);
  const legs = plan.map((item) => Array.isArray(item) ? walkLeg(...item) : item);
  return assemble(legs.filter((leg) => leg.kind !== 'walk' || leg.metres > 1 || leg.seconds > 1), 'transit', crowd, null);
}

function assemble(legs: Leg[], kind: Trip['kind'], crowdSeconds: number, busiest: string | null): Trip {
  const points: [number, number][] = [], times: number[] = [];
  let clock = 0, metres = 0;
  const add = (point: [number, number], time: number) => {
    const last = points.at(-1);
    if (last && last[0] === point[0] && last[1] === point[1] && times.at(-1) === time) return;
    points.push(point); times.push(time);
  };
  for (const leg of legs) {
    metres += leg.metres;
    if (leg.wait) { add(leg.points[0], clock); clock += leg.wait; }
    const lengths = leg.points.slice(1).map((p, i) => Math.hypot(p[0] - leg.points[i][0], p[1] - leg.points[i][1]));
    const total = lengths.reduce((a, b) => a + b, 0);
    let done = 0;
    add(leg.points[0], clock);
    lengths.forEach((length, i) => { done += length; add(leg.points[i + 1], clock + (total ? (leg.seconds * done) / total : leg.seconds)); });
    clock += leg.seconds;
  }
  return { points, times, metres, seconds: clock, crowdSeconds, busiest, kind, legs };
}

export function walkTrip(walk: Walk): Trip {
  return assemble([{ kind: 'walk', points: walk.points, seconds: walk.seconds, metres: walk.metres }], 'walk', walk.crowdSeconds, walk.busiest);
}

/** City cycling pace including lights (about 9.5 mph), plus unlocking and locking up. */
const BIKE_PACE = 4.25;
const BIKE_SETUP_SECONDS = 90;
const BIKE_COLOR = '#1f8a4c';

/** Cycling over the same street network; sidewalk crowds do not slow a bike. */
export function bikeTrip(from: [number, number], to: [number, number]): Trip {
  const street = walkingRoute(from, to, 0);
  return assemble([{ kind: 'bike', points: street.points, metres: street.metres, seconds: street.metres / BIKE_PACE + BIKE_SETUP_SECONDS, color: BIKE_COLOR }], 'bike', 0, null);
}

/**
 * The trip to take in a travel mode. 'best' is whichever of walking or public transit (subway and
 * bus, changes allowed) arrives first; it does not assume a bike. 'subway' falls back to walking
 * when nothing serves the trip (the result's kind says which). `detailed` routes station walks over streets.
 */
export function travelRoute(from: [number, number], to: [number, number], level = 0, mode: TravelMode = 'best', detailed = true): Trip {
  if (mode === 'bike') return bikeTrip(from, to);
  const walk = walkTrip(walkingRoute(from, to, level));
  if (mode === 'walk') return walk;
  if (mode === 'subway') return transitTrip(from, to, level, 'subway', detailed) ?? walk;
  // The search ranks on estimated walks; compare the finished trips so 'best' really is fastest.
  const options = (['any', 'subway', 'bus'] as const).map((allowed) => transitTrip(from, to, level, allowed, detailed));
  return options.reduce<Trip>((fastest, trip) => trip && trip.seconds < fastest.seconds ? trip : fastest, walk);
}

/** "walk", "bike", "subway", "bus" or "subway + bus": what the trip mostly is, for short labels. */
export function tripMode(trip: Trip) {
  if (trip.kind === 'bike') return 'bike';
  const kinds = [...new Set(trip.legs.filter((leg) => leg.kind !== 'walk').map((leg) => leg.kind))];
  return kinds.length ? kinds.join(' + ') : 'walk';
}
export const tripLabel = (trip: Trip, minutes: number) => trip.kind === 'walk' ? `${minutes} min walk` : `${minutes} min by ${tripMode(trip)}`;
