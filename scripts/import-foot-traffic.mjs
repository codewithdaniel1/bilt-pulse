// Builds web/src/data/city/traffic.json from two NYC DOT open datasets:
//  - Pedestrian Mobility Plan Pedestrian Demand (fwpa-qxaf): a demand rank for every street segment
//    (1 Global ... 5 Baseline).
//  - Bicycle and Pedestrian Counts (ct66-47at): automated pedestrian counters, averaged by weekday
//    and hour since 2023 to give the shape of a day.
// Street traffic at an hour = segment demand weight x that hour's share of the daily peak.
// It is an estimate from public data, not a live count. Run after import-city.mjs.
import { readFile, writeFile } from 'node:fs/promises';

const API = 'https://data.cityofnewyork.us/resource/';
const out = new URL('../web/src/data/city/', import.meta.url);
const { origin, shop, reach } = JSON.parse(await readFile(new URL('city.json', out), 'utf8'));
const RAD = Math.PI / 180, R = 6378137, KX = RAD * R * Math.cos(origin.lat * RAD), KZ = RAD * R;
const project = ([lng, lat]) => [Math.round((lng - origin.lon) * KX * 10), Math.round(-(lat - origin.lat) * KZ * 10)];

async function query(id, params) {
  const url = new URL(API + id + '.json');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${id} returned ${response.status}`);
  return response.json();
}

const dLat = reach / KZ, dLng = reach / KX;
const segments = await query('fwpa-qxaf', {
  $select: 'street, rank, the_geom',
  $where: `within_box(the_geom, ${shop.lat + dLat}, ${shop.lng - dLng}, ${shop.lat - dLat}, ${shop.lng + dLng})`,
  $limit: 50000,
});
const weight = { 1: 1, 2: 0.72, 3: 0.42, 4: 0.24, 5: 0.12 };
const streets = segments.flatMap(({ street, rank, the_geom }) => (the_geom?.coordinates ?? []).map((line) => ({
  n: street, w: weight[rank] ?? 0.2, p: line.flatMap(project).map((v, i, all) => (i < 2 ? v : v - all[i - 2])),
})));

const rows = await query('ct66-47at', {
  $select: 'date_extract_dow(timestamp) as d, date_extract_hh(timestamp) as h, avg(counts) as c',
  $where: "travelmode='pedestrian' AND timestamp > '2023-01-01'",
  $group: 'd, h', $limit: 500,
});
const curve = (days) => {
  const hours = Array.from({ length: 24 }, (_, h) => {
    const matching = rows.filter((row) => days.includes(Number(row.d)) && Number(row.h) === h);
    return matching.reduce((sum, row) => sum + Number(row.c), 0) / (matching.length || 1);
  });
  const peak = Math.max(...hours);
  return hours.map((value) => Math.round((value / peak) * 1000) / 1000);
};

await writeFile(new URL('traffic.json', out), JSON.stringify({
  sources: ['NYC DOT Pedestrian Mobility Plan Pedestrian Demand (fwpa-qxaf)', 'NYC DOT Bicycle and Pedestrian Counts (ct66-47at)'],
  encoding: 'delta',
  hourly: { weekday: curve([1, 2, 3, 4, 5]), weekend: curve([0, 6]) },
  streets,
}));
console.log(`Wrote ${streets.length} street segments and weekday/weekend hourly curves.`);
