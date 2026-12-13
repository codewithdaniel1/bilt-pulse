// Build a compact transit table from MTA GTFS feeds: one representative weekday-midday stop
// pattern per line and direction, with real stop-to-stop ride times and midday headways.
// Usage: node scripts/import-transit.mjs <gtfs-dir> [<gtfs-dir> ...]
//   each dir holds stops.txt, routes.txt, trips.txt, stop_times.txt, calendar.txt
//   subway: http://web.mta.info/developers/data/nyct/subway/google_transit.zip
//   bus:    http://web.mta.info/developers/data/nyct/bus/google_transit_{manhattan,brooklyn,queens,bronx}.zip
import { createReadStream } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const dirs = process.argv.slice(2);
if (!dirs.length) throw new Error('Pass one or more extracted GTFS directories.');
const city = JSON.parse(await readFile(new URL('../web/src/data/city/city.json', import.meta.url), 'utf8'));
const RAD = Math.PI / 180, R = 6378137;
const KX = RAD * R * Math.cos(city.origin.lat * RAD), KZ = RAD * R;
const toScene = (lat, lng) => [Math.round((lng - city.origin.lon) * KX - city.shop.x), Math.round(-(lat - city.origin.lat) * KZ - city.shop.z)];
/** Bus stops farther than this from the shop are dropped; the subway is kept whole. */
const BUS_RADIUS = 11000;
const MIDDAY = [10 * 3600, 16 * 3600];

function parseCsvLine(line) {
  const out = []; let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
    else if (c === '"') quoted = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}
async function* rows(file) {
  let header = null;
  for await (const raw of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    const line = raw.replace(/^﻿/, '');
    if (!line) continue;
    const cells = parseCsvLine(line);
    if (!header) { header = cells; continue; }
    yield Object.fromEntries(header.map((h, i) => [h, cells[i] ?? '']));
  }
}
const seconds = (t) => { const [h, m, s] = t.split(':').map(Number); return h * 3600 + m * 60 + s; };

const stops = []; const stopIndex = new Map();
const lines = [];
for (const dir of dirs) {
  const services = new Set();
  for await (const row of rows(join(dir, 'calendar.txt'))) if (row.wednesday === '1') services.add(row.service_id);
  const routes = new Map();
  for await (const row of rows(join(dir, 'routes.txt'))) routes.set(row.route_id, row);
  const rawStops = new Map();
  for await (const row of rows(join(dir, 'stops.txt'))) rawStops.set(row.stop_id, row);
  const trips = new Map();
  for await (const row of rows(join(dir, 'trips.txt'))) if (services.has(row.service_id)) trips.set(row.trip_id, { route: row.route_id, dir: row.direction_id || '0', first: Infinity, count: 0 });

  // Pass 1: each trip's start time and length.
  for await (const row of rows(join(dir, 'stop_times.txt'))) {
    const trip = trips.get(row.trip_id); if (!trip) continue;
    trip.count++; trip.first = Math.min(trip.first, seconds(row.departure_time || row.arrival_time));
  }
  // Per line+direction: midday trip count (headway) and the longest midday trip as the pattern.
  const groups = new Map();
  for (const [id, trip] of trips) {
    if (trip.first < MIDDAY[0] || trip.first >= MIDDAY[1]) continue;
    const key = `${trip.route}|${trip.dir}`;
    const group = groups.get(key) ?? { route: trip.route, dir: trip.dir, n: 0, best: null, bestCount: 0 };
    group.n++;
    if (trip.count > group.bestCount) { group.best = id; group.bestCount = trip.count; }
    groups.set(key, group);
  }
  const chosen = new Map([...groups.values()].map((g) => [g.best, []]));
  // Pass 2: stop rows of the chosen trips only.
  for await (const row of rows(join(dir, 'stop_times.txt'))) {
    const list = chosen.get(row.trip_id); if (!list) continue;
    list.push({ seq: Number(row.stop_sequence), stop: row.stop_id, t: seconds(row.arrival_time || row.departure_time) });
  }
  const byRoute = new Map();
  for (const group of groups.values()) {
    const route = routes.get(group.route);
    const mode = route.route_type === '1' ? 'subway' : 'bus';
    const list = chosen.get(group.best).sort((a, b) => a.seq - b.seq);
    const pattern = { s: [], t: [] };
    for (const { stop, t } of list) {
      let raw = rawStops.get(stop);
      if (mode === 'subway' && raw?.parent_station) raw = rawStops.get(raw.parent_station) ?? raw;
      if (!raw) continue;
      const [x, z] = toScene(Number(raw.stop_lat), Number(raw.stop_lon));
      if (mode === 'bus' && Math.hypot(x, z) > BUS_RADIUS) continue;
      const key = `${mode}:${raw.stop_id}`;
      let index = stopIndex.get(key);
      if (index === undefined) { index = stops.length; stopIndex.set(key, index); stops.push([raw.stop_name, x, z]); }
      if (pattern.s.at(-1) === index) continue;
      pattern.s.push(index); pattern.t.push(t - list[0].t);
    }
    if (pattern.s.length < 2) continue;
    const t0 = pattern.t[0]; pattern.t = pattern.t.map((t) => t - t0);
    const name = route.route_short_name || route.route_id;
    const line = byRoute.get(group.route) ?? { m: mode, n: name, c: route.route_color || (mode === 'bus' ? '1D59B3' : '808183'), h: 0, p: [] };
    // Midday headway in seconds, averaged over directions.
    line.h = Math.round(((line.h * line.p.length) + (MIDDAY[1] - MIDDAY[0]) / group.n) / (line.p.length + 1));
    line.p.push(pattern);
    byRoute.set(group.route, line);
  }
  lines.push(...byRoute.values());
  console.log(`${dir}: ${byRoute.size} lines`);
}
const out = new URL('../web/src/data/city/transit.json', import.meta.url);
await writeFile(out, JSON.stringify({ source: 'MTA NYCT GTFS (weekday midday)', stops, lines }));
console.log(`${stops.length} stops, ${lines.length} lines -> ${out.pathname}`);
