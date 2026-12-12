// Copies the DAO city tiles (NYC buildings + streets, 500 m squares) that sit within
// reach of the merchant into web/src/data/city/city.json (bundled into the app), keeping only what the radius map draws.
// Usage: node scripts/import-city.mjs [path-to-DAO]  (MERCHANT_LAT / MERCHANT_LNG override the demo shop)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dao = process.argv[2] ?? '/home/czr/projects/TETR/DAO';
const source = join(dao, 'web/public/data');
const out = new URL('../web/src/data/city/', import.meta.url);
const shop = { lat: Number(process.env.MERCHANT_LAT ?? 40.7357905), lng: Number(process.env.MERCHANT_LNG ?? -74.0075879) };
const reach = Number(process.env.CITY_REACH ?? 2300); // metres: the 1 mi offer radius, a second shop nearby, and street context

// Store each ring as its first point plus differences: far fewer digits in the bundle.
const delta = (ring) => ring.map((v, i) => (i < 2 ? v : v - ring[i - 2]));

const meta = JSON.parse(await readFile(join(source, 'meta.json'), 'utf8'));
const { origin, tileSize } = meta;
const RAD = Math.PI / 180, R = 6378137;
const x = (shop.lng - origin.lon) * RAD * R * Math.cos(origin.lat * RAD);
const z = -(shop.lat - origin.lat) * RAD * R;

await mkdir(out, { recursive: true });
const tiles = {};
for (let tx = Math.floor((x - reach) / tileSize); tx <= Math.floor((x + reach) / tileSize); tx++) {
  for (let tz = Math.floor((z - reach) / tileSize); tz <= Math.floor((z + reach) / tileSize); tz++) {
    const key = `${tx}_${tz}`;
    if (!meta.tiles[key]) continue;
    const cx = Math.max(tx * tileSize, Math.min(x, (tx + 1) * tileSize));
    const cz = Math.max(tz * tileSize, Math.min(z, (tz + 1) * tileSize));
    if (Math.hypot(cx - x, cz - z) > reach) continue;
    const { b = [] } = JSON.parse(await readFile(join(source, 'tiles', `${key}.json`), 'utf8'));
    tiles[key] = { b: b.filter(({ h }) => h >= 30).map(({ h, p }) => ({ h, p: p.map((polygon) => polygon.map(delta)) })) }; // footprints and heights only; skip sheds under 3 m
  }
}
const body = JSON.stringify({ origin, tileSize, shop: { ...shop, x, z }, reach, encoding: 'delta', tiles });
await writeFile(new URL('city.json', out), body);
console.log(`Imported ${Object.keys(tiles).length} tiles (${(body.length / 1e6).toFixed(1)} MB) around ${shop.lat}, ${shop.lng}.`);
