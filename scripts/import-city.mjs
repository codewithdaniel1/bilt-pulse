// Copies the DAO city tiles (NYC buildings + streets, 500 m squares) that sit within
// reach of the merchant into web/src/data/city/city.json (bundled into the app), keeping only what the radius map draws.
// Usage: node scripts/import-city.mjs [path-to-DAO]  (MERCHANT_LAT / MERCHANT_LNG override the demo shop)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dao = process.argv[2] ?? '/home/czr/projects/TETR/DAO';
const source = join(dao, 'web/public/data');
const out = new URL('../web/src/data/city/', import.meta.url);
const shop = { lat: Number(process.env.MERCHANT_LAT ?? 40.73061), lng: Number(process.env.MERCHANT_LNG ?? -73.99118) };
const reach = 2100; // metres: the 1 mi offer radius plus a margin of street context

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
    const { b = [], s = [] } = JSON.parse(await readFile(join(source, 'tiles', `${key}.json`), 'utf8'));
    tiles[key] = { b: b.map(({ h, p }) => ({ h, p })), s: s.map(([kind, width, points, lift]) => [kind, width, points, lift]) };
  }
}
const body = JSON.stringify({ origin, tileSize, shop: { ...shop, x, z }, reach, tiles });
await writeFile(new URL('city.json', out), body);
console.log(`Imported ${Object.keys(tiles).length} tiles (${(body.length / 1e6).toFixed(1)} MB) around ${shop.lat}, ${shop.lng}.`);
