// Competitor menu prices fetched through String.
// Only item names and validated prices are stored. Page text is never kept and never sent to the model.
import { isIP } from 'node:net';
import { distanceMeters, HttpError } from './pulse.mjs';
import { cleanText } from './insights.mjs';

const STRING_FETCH = 'https://request.usestring.ai/v1/fetch';
const STRING_SEARCH = 'https://request.usestring.ai/v1/search';
const GEOSEARCH = 'https://geosearch.planninglabs.nyc/v2/search';
const MIN_PRICE = 50;
const MAX_PRICE = 20_000;
const MAX_ITEMS = 300;
const MAX_COMPETITORS = 12;
const DISCOVER_LIMIT = 8;

export function validateCompetitor(input) {
  const name = cleanText(input?.name, 60);
  if (name.length < 2) throw new HttpError(422, 'Enter the competitor name.');
  let url;
  try { url = new URL(String(input?.url ?? '').trim()); } catch { throw new HttpError(422, 'Enter a full menu URL starting with https://.'); }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.username || url.password || isIP(host) || !host.includes('.') ||
      /(^|\.)(localhost|local|internal)$/i.test(host)) {
    throw new HttpError(422, 'Use a public https:// menu page.');
  }
  url.hash = '';
  return { name, url: url.href };
}

export async function stringFetchMarkdown(url, key, fetcher = fetch) {
  let response;
  try {
    response = await fetcher(STRING_FETCH, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, format: 'markdown' }),
    });
  } catch (error) {
    throw new HttpError(504, `String did not respond (${error.name}).`);
  }
  const text = await response.text();
  if (!response.ok) {
    const refusal = response.headers.get('x-string-refusal');
    throw new HttpError(502, `String returned HTTP ${response.status}${refusal ? ` (${cleanText(refusal, 40)})` : ''}.`);
  }
  if ((response.headers.get('content-type') ?? '').includes('application/json')) {
    let data;
    try { data = JSON.parse(text); } catch { throw new HttpError(502, 'String returned unreadable JSON.'); }
    const body = [data?.markdown, data?.content, data?.data?.markdown, data?.data?.content, data?.result?.markdown]
      .find((value) => typeof value === 'string');
    if (body === undefined) throw new HttpError(502, 'String returned no Markdown for this page.');
    return body;
  }
  return text;
}

const PRICE = /\$\s?(\d{1,3}(?:\.\d{2})?)(?!\d)/g;

function cleanName(value) {
  return value
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_#`>|~]+/g, ' ')
    .replace(/\s*[-:.\u2013\u2014]+\s*$/, '')
    .replace(/^\s*[-+*\d.)]+\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const looksLikeName = (name) => name.length >= 2 && name.length <= 80 && /[a-z]{2}/i.test(name) && !/\$/.test(name);

/** Menu lines like "Latte $4.50", "| Latte | $4.50 |", or a name line followed by a price line. */
export function extractPrices(markdown) {
  const items = [];
  const seen = new Set();
  let previous = '';
  for (const raw of String(markdown).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    PRICE.lastIndex = 0;
    const match = PRICE.exec(line);
    if (!match) {
      const name = cleanName(line);
      if (looksLikeName(name)) previous = name;
      continue;
    }
    const price = Math.round(Number(match[1]) * 100);
    let name = cleanName(line.slice(0, match.index));
    if (!looksLikeName(name)) name = previous;
    previous = '';
    const key = normalize(name);
    if (!looksLikeName(name) || price < MIN_PRICE || price > MAX_PRICE || seen.has(key)) continue;
    seen.add(key);
    items.push({ name: cleanText(name, 80), price });
    if (items.length >= MAX_ITEMS) break;
  }
  return items;
}

const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'with', 'w', 'our', 'house', 'fresh', 'classic', 'small', 'medium',
  'large', 'sm', 'md', 'lg', 'reg', 'regular', 'hot', 'cup', 'each', 'new']);
const ALIASES = { oatmilk: 'oat', milk: '', capp: 'cappuccino', cappucino: 'cappuccino', expresso: 'espresso', sandwhich: 'sandwich' };

export function normalize(name) {
  return String(name).normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/).map((t) => ALIASES[t] ?? t).map((t) => t.replace(/(?<=[a-z]{3})s$/, ''))
    .filter((t) => t && !STOP.has(t)).sort().join(' ');
}

/** Dice similarity of normalized word sets. 1 means the same words. */
export function similarity(a, b) {
  const x = new Set(normalize(a).split(' ').filter(Boolean));
  const y = new Set(normalize(b).split(' ').filter(Boolean));
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const t of x) if (y.has(t)) shared++;
  return (2 * shared) / (x.size + y.size);
}

/** For each menu item, the best item from each competitor. Exact word matches are confirmed, others wait for the merchant. */
export function suggestMatches(menu, competitorItems) {
  const byCompetitor = new Map();
  for (const item of competitorItems) {
    if (!byCompetitor.has(item.competitorId)) byCompetitor.set(item.competitorId, []);
    byCompetitor.get(item.competitorId).push(item);
  }
  const matches = [];
  for (const ours of menu) {
    for (const items of byCompetitor.values()) {
      let best = null;
      for (const theirs of items) {
        const score = similarity(ours.name, theirs.name);
        if (score >= 0.6 && (!best || score > best.score)) best = { sku: ours.sku, competitorItemId: theirs.id, score };
      }
      if (best) matches.push({ ...best, status: best.score === 1 ? 'confirmed' : 'suggested' });
    }
  }
  return matches;
}

export function listCompetitors(db) {
  const competitors = db.prepare(`
    SELECT id, name, url, menu_url AS menuUrl, address, lat, lng, distance_m AS distanceMeters, rating, source, bilt_partner AS biltPartner,
      status, error, fetched_at AS fetchedAt
    FROM competitors ORDER BY distance_m IS NULL, distance_m, id
  `).all().map((c) => ({
    ...c, distanceMeters: c.distanceMeters === null ? null : Math.round(c.distanceMeters),
    biltPartner: c.biltPartner === null ? null : c.biltPartner === 1,
  }));
  const counts = db.prepare('SELECT competitor_id AS id, COUNT(*) AS n FROM competitor_items GROUP BY competitor_id').all();
  const matches = db.prepare(`
    SELECT m.sku, m.status, m.score, ci.id AS competitorItemId, ci.name AS item, ci.size, ci.price, c.name AS competitor
    FROM item_matches m JOIN competitor_items ci ON ci.id = m.competitor_item_id JOIN competitors c ON c.id = ci.competitor_id
    WHERE m.status != 'rejected' ORDER BY m.status DESC, m.score DESC
  `).all();
  return {
    competitors: competitors.map((c) => ({ ...c, items: counts.find((n) => n.id === c.id)?.n ?? 0 })),
    matches,
  };
}

export function addCompetitor(db, input) {
  clearSimulatedCompetitors(db);
  const { name, url } = validateCompetitor(input);
  if (db.prepare('SELECT COUNT(*) AS n FROM competitors').get().n >= MAX_COMPETITORS) {
    throw new HttpError(422, `Track up to ${MAX_COMPETITORS} competitors.`);
  }
  try {
    db.prepare('INSERT INTO competitors (name, url) VALUES (?, ?)').run(name, url);
  } catch {
    throw new HttpError(409, 'This menu URL is already tracked.');
  }
}

export function removeCompetitor(db, id) {
  if (!db.prepare('DELETE FROM competitors WHERE id = ?').run(Number(id)).changes) throw new HttpError(404, 'Competitor not found.');
}

export function setMatch(db, sku, competitorItemId, status) {
  if (!['confirmed', 'rejected'].includes(status)) throw new HttpError(422, 'Choose confirm or reject.');
  const changed = db.prepare('UPDATE item_matches SET status = ? WHERE sku = ? AND competitor_item_id = ?')
    .run(status, String(sku), Number(competitorItemId)).changes;
  if (!changed) throw new HttpError(404, 'This match is no longer available.');
}

/** Fetch every tracked menu through String, replace stored prices, and refresh match suggestions. */
/** Links on the page that look like a menu on the same site, absolute or relative. */
export function menuLinks(markdown, pageUrl) {
  const base = new URL(pageUrl);
  const site = base.hostname.replace(/^www\./, '');
  const found = [];
  for (const [, text, href] of String(markdown).matchAll(/\[([^\]]{0,80})\]\(([^)\s]+)[^)]*\)/g)) {
    if (!/menu|food|drinks|order/i.test(`${text} ${href}`)) continue;
    let url;
    try { url = new URL(href, base); } catch { continue; }
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol !== 'https:' || url.hostname.replace(/^www\./, '') !== site || url.href === base.href) continue;
    url.hash = '';
    if (!found.includes(url.href)) found.push(url.href);
  }
  return found.sort((a, b) => Number(/menu/i.test(b)) - Number(/menu/i.test(a))).slice(0, 2);
}

/** Fetch a competitor page, and follow a menu link on the same site when the page itself lists few prices. */
async function fetchMenu(url, key, fetcher) {
  const page = await stringFetchMarkdown(url, key, fetcher);
  let items = extractPrices(page);
  let menuUrl = url;
  if (items.length < 3) {
    for (const link of menuLinks(page, url)) {
      const linked = extractPrices(await stringFetchMarkdown(link, key, fetcher).catch(() => ''));
      if (linked.length > items.length) { items = linked; menuUrl = link; }
      if (items.length >= 3) break;
    }
  }
  return { items, menuUrl };
}

export async function refreshCompetitors(db, menu, key, { fetcher = fetch, now = Date.now() } = {}) {
  if (!key) throw new HttpError(501, 'Set STRING_API_KEY to fetch competitor menus.');
  // Simulated competitors have no page, and imported ones came from a scrape file, so neither is fetched.
  const competitors = db.prepare("SELECT id, url FROM competitors WHERE source != 'simulated' AND source NOT LIKE 'import_%'").all();
  const fetched = new Set(competitors.map((c) => c.id));
  const results = await Promise.allSettled(competitors.map((c) => fetchMenu(c.url, key, fetcher)));
  // Confirmed and rejected decisions survive a refresh when the competitor keeps the same item name.
  const decided = db.prepare(`
    SELECT m.sku, m.status, ci.competitor_id AS competitorId, ci.name FROM item_matches m
    JOIN competitor_items ci ON ci.id = m.competitor_item_id WHERE m.status IN ('confirmed', 'rejected')
  `).all();
  db.exec('BEGIN IMMEDIATE');
  try {
    competitors.forEach((competitor, index) => {
      const result = results[index];
      if (result.status === 'rejected') {
        db.prepare("UPDATE competitors SET status = 'error', error = ? WHERE id = ?")
          .run(cleanText(result.reason?.message ?? 'Fetch failed.', 160), competitor.id);
        return;
      }
      const { items, menuUrl } = result.value;
      db.prepare('DELETE FROM competitor_items WHERE competitor_id = ?').run(competitor.id);
      const insert = db.prepare('INSERT INTO competitor_items (competitor_id, name, price, fetched_at) VALUES (?, ?, ?, ?)');
      for (const item of items) insert.run(competitor.id, item.name, item.price, now);
      db.prepare('UPDATE competitors SET status = ?, error = ?, fetched_at = ?, menu_url = ? WHERE id = ?')
        .run(items.length ? 'ok' : 'empty', items.length ? null : 'No prices found on the site or its menu page.', now, menuUrl, competitor.id);
    });
    // Rebuild matches only for the fetched competitors. Imported and simulated matches stay as they are.
    const all = db.prepare('SELECT id, competitor_id AS competitorId, name FROM competitor_items').all().filter((i) => fetched.has(i.competitorId));
    db.prepare(`DELETE FROM item_matches WHERE competitor_item_id IN (
      SELECT ci.id FROM competitor_items ci JOIN competitors c ON c.id = ci.competitor_id
      WHERE c.source != 'simulated' AND c.source NOT LIKE 'import_%')`).run();
    const insert = db.prepare('INSERT OR REPLACE INTO item_matches (sku, competitor_item_id, status, score) VALUES (?, ?, ?, ?)');
    for (const match of suggestMatches(menu, all)) insert.run(match.sku, match.competitorItemId, match.status, match.score);
    for (const old of decided) {
      const item = all.find((i) => i.competitorId === old.competitorId && i.name === old.name);
      if (item) insert.run(old.sku, item.id, old.status, 1);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return results.filter((r) => r.status === 'fulfilled').length;
}

// ---- Area discovery: nearby businesses through String's places search ----

const pickString = (...values) => values.find((v) => typeof v === 'string' && v.trim())?.trim() ?? null;
const pickNumber = (...values) => values.map(Number).find((v) => Number.isFinite(v)) ?? null;

/** Field names in String's places results are not documented on the overview page, so read the common shapes. */
export function normalizePlace(place) {
  if (!place || typeof place !== 'object') return null;
  const name = cleanText(pickString(place.title, place.name, place.businessName), 80);
  if (!name) return null;
  const gps = place.gps_coordinates ?? place.gpsCoordinates ?? place.coordinates ?? place.location ?? place.geo ?? {};
  let lat = pickNumber(place.latitude, place.lat, gps.latitude, gps.lat);
  let lng = pickNumber(place.longitude, place.lng, place.lon, gps.longitude, gps.lng, gps.lon);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) { lat = null; lng = null; }
  let website = pickString(place.website, place.websiteUrl, place.site, place.url, place.link);
  try {
    const url = new URL(website);
    if (url.protocol === 'http:') url.protocol = 'https:';
    // Map and search links are not the business's own site.
    website = /(^|\.)(google|goo\.gl|bing|yelp|tripadvisor|facebook|instagram)\./i.test(`${url.hostname}.`) ? null : validateCompetitor({ name, url: url.href }).url;
  } catch { website = null; }
  return {
    name, website, lat, lng,
    address: cleanText(pickString(place.address, place.formattedAddress, place.full_address, place.street), 140) || null,
    rating: pickNumber(place.rating, place.stars),
    category: cleanText(pickString(place.category, place.type, place.types?.[0]), 60) || null,
  };
}

export async function stringSearchPlaces(query, key, fetcher = fetch) {
  let response;
  try {
    response = await fetcher(STRING_SEARCH, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, searchType: 'places', country: 'us', language: 'en' }),
    });
  } catch (error) {
    throw new HttpError(504, `String search did not respond (${error.name}).`);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new HttpError(502, `String search returned HTTP ${response.status}.`);
  const places = [data.places, data.results, data.data?.places].find(Array.isArray) ?? [];
  return { places, raw: data };
}

/** NYC Planning GeoSearch: address to coordinates. Only used when String returns no coordinates. */
export async function geocodeNyc(address, fetcher = fetch) {
  const response = await fetcher(`${GEOSEARCH}?${new URLSearchParams({ text: address, size: '1' })}`, {
    redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  const [lng, lat] = data?.features?.[0]?.geometry?.coordinates ?? [];
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

/**
 * Find businesses near the merchant with String, keep the ones inside the radius that have a website,
 * and save them as competitors. Returns what was kept and why the rest were skipped.
 */
export async function discoverCompetitors(db, { center, radiusMeters, query, merchantName, key, fetcher = fetch, geocode = geocodeNyc }) {
  if (!key) throw new HttpError(501, 'Set STRING_API_KEY to discover nearby businesses.');
  const { places } = await stringSearchPlaces(query, key, fetcher);
  const skipped = { outsideRadius: 0, noLocation: 0, noWebsite: 0, self: 0 };
  const kept = [];
  for (const place of places.slice(0, 40).map(normalizePlace).filter(Boolean)) {
    if (place.lat === null && place.address) {
      const point = await geocode(place.address, fetcher).catch(() => null);
      if (point) Object.assign(place, point);
    }
    if (place.lat === null) { skipped.noLocation++; continue; }
    place.distanceMeters = distanceMeters(center, place);
    if (place.distanceMeters < 25 || similarity(place.name, merchantName) >= 0.8) { skipped.self++; continue; }
    if (place.distanceMeters > radiusMeters) { skipped.outsideRadius++; continue; }
    if (!place.website) { skipped.noWebsite++; continue; }
    kept.push(place);
  }
  kept.sort((a, b) => a.distanceMeters - b.distanceMeters);
  const chosen = kept.slice(0, DISCOVER_LIMIT);
  clearSimulatedCompetitors(db);
  const room = MAX_COMPETITORS - db.prepare("SELECT COUNT(*) AS n FROM competitors WHERE source != 'string_places'").get().n;
  db.exec('BEGIN IMMEDIATE');
  try {
    // A new search replaces the previous search results. Competitors added by hand stay.
    db.prepare("DELETE FROM competitors WHERE source = 'string_places'").run();
    const insert = db.prepare(`
      INSERT INTO competitors (name, url, address, lat, lng, distance_m, rating, source) VALUES (?, ?, ?, ?, ?, ?, ?, 'string_places')
      ON CONFLICT(url) DO UPDATE SET address = excluded.address, lat = excluded.lat, lng = excluded.lng, distance_m = excluded.distance_m, rating = excluded.rating
    `);
    for (const place of chosen.slice(0, Math.max(0, room))) {
      insert.run(place.name, place.website, place.address, place.lat, place.lng, place.distanceMeters, place.rating);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { found: places.length, kept: chosen.length, skipped };
}

// ---- Simulated competitors for the local demo ----

/** Real data replaces the simulated set: the first manual add or area search removes it. */
export function clearSimulatedCompetitors(db) {
  db.prepare("DELETE FROM competitors WHERE source = 'simulated'").run();
}

// Invented names on the reserved .example domain, so nothing here points at a real business.
const DEMO_SHOPS = [
  ['Lantern Coffee', 'lantern-coffee'], ['Copperleaf Cafe', 'copperleaf-cafe'], ['Two Pigeons Espresso', 'two-pigeons'],
  ['Morning Ledger', 'morning-ledger'], ['Quayside Bakehouse', 'quayside-bakehouse'],
];

function seededRandom(seed) {
  let s = 0;
  for (const c of seed) s = (Math.imul(s, 31) + c.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Five invented nearby shops with menus priced around ours: coffee and pastries a little cheaper on average,
 * food about the same. Item names vary only in words the matcher ignores, so matches confirm automatically.
 */
export function seedDemoCompetitors(db, menu, center, { seed = 'demo', now = Date.now() } = {}) {
  if (db.prepare('SELECT COUNT(*) AS n FROM competitors').get().n > 0) return 0;
  const rand = seededRandom(seed);
  const bias = (item) => (/coffee|espresso|latte|cappuccino|americano|tea|drink/i.test(`${item.category} ${item.name}`) ? 0.9
    : /pastr|bak|croissant|muffin|cookie|scone/i.test(`${item.category} ${item.name}`) ? 0.93 : 1);
  db.exec('BEGIN IMMEDIATE');
  try {
    const shop = db.prepare(`INSERT INTO competitors (name, url, address, lat, lng, distance_m, rating, source, status, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'simulated', 'ok', ?)`);
    const line = db.prepare('INSERT INTO competitor_items (competitor_id, name, price, fetched_at) VALUES (?, ?, ?, ?)');
    const all = [];
    for (const [name, slug] of DEMO_SHOPS) {
      // Between about 0.15 and 0.9 miles away, in a random direction.
      const meters = 240 + rand() * 1200;
      const angle = rand() * 2 * Math.PI;
      const lat = center.lat + (meters * Math.cos(angle)) / 111_320;
      const lng = center.lng + (meters * Math.sin(angle)) / (111_320 * Math.cos((center.lat * Math.PI) / 180));
      const id = Number(shop.run(name, `https://${slug}.example/menu`, 'Simulated location', lat, lng, meters,
        Math.round((3.9 + rand() * 0.9) * 10) / 10, now).lastInsertRowid);
      for (const item of menu) {
        if (rand() > 0.7) continue;
        const factor = bias(item) * (0.9 + rand() * 0.2);
        const price = Math.max(MIN_PRICE, Math.round((item.price * factor) / 25) * 25);
        const label = rand() < 0.3 ? `House ${item.name}` : rand() < 0.3 ? `${item.name} (small)` : item.name;
        const itemId = Number(line.run(id, label, price, now).lastInsertRowid);
        all.push({ id: itemId, competitorId: id, name: label });
      }
    }
    const insert = db.prepare('INSERT OR REPLACE INTO item_matches (sku, competitor_item_id, status, score) VALUES (?, ?, ?, ?)');
    for (const m of suggestMatches(menu, all)) insert.run(m.sku, m.competitorItemId, m.status, m.score);
    db.exec('COMMIT');
    return DEMO_SHOPS.length;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// ---- Import of structured scrape results (String output as JSON rows) ----

// Same word, different product: an English muffin, a scallion pancake, Peking duck pancakes, catering sizes.
const NOT_THE_SAME = /\bwith (butter|jelly)\b|english muffin|scallion|peking|\bduck\b|^side of\b|\bbox\b|serves \d|catering|dozen|\bpack\b|\btray\b/i;
// A protein turns a dish into a pricier one (a chicken Caesar is not a Caesar salad).
const CHANGES_THE_DISH = /\b(chicken|steak|salmon|shrimp|tuna|tofu|turkey|lobster|beef)\b/i;
// Confirmed only when the price is within this range of ours; anything else waits for the owner.
const PRICE_BAND = [0.5, 1.6];
const tokens = (text) => new Set(normalize(text).split(' ').filter((t) => t && !/^\d+$/.test(t)));

/** One scrape row in either known shape (Grubhub-style or DoorDash-style) to one internal shape. */
export function normalizeScrapeRow(row, now = Date.now()) {
  if (!row || typeof row !== 'object') return null;
  const url = typeof row.business_url === 'string' ? row.business_url : null;
  let host = null;
  try { host = url ? new URL(url).hostname.replace(/^www\./, '') : null; } catch { host = null; }
  const source = (cleanText(row.source, 30) || (host ? host.split('.')[0] : 'string')).toLowerCase().replace(/[^a-z0-9_]/g, '') || 'string';
  // Leading menu numbers ("1. Muffin", "#12 Bagel") are not part of the name.
  const itemName = cleanText(String(row.menu_item_name ?? row.item_name ?? '').replace(/^\s*#?\d+\s*[.)]?\s+/, ''), 80);
  // Drop a leading building or venue name before the street number, and suite numbers.
  const address = cleanText(String(row.business_address ?? row.store_address ?? '')
    .replace(/^[^,\d]+,\s*(?=\d)/, '').replace(/\s*#\s*\w+/, ''), 140) || null;
  const runDate = Date.parse(row.run_date ?? '');
  return {
    store: cleanText(row.business_name ?? row.store_name, 80),
    storeId: cleanText(String(row.dd_store_id ?? row.store_id ?? ''), 40),
    address, source, itemName,
    size: cleanText(row.size, 40) || null,
    price: Math.round(Number(row.price) * 100),
    request: cleanText(row.search ?? row.item, 60).toLowerCase() || null,
    biltPartner: typeof row.bilt_dining_partner === 'boolean' ? row.bilt_dining_partner : null,
    fetchedAt: Number.isFinite(runDate) ? runDate : now,
  };
}

/** Which scrape-list entry a row answers: its search term, or our item name. */
function entryFor(request, list) {
  if (!request) return null;
  const key = normalize(request);
  return list.find((e) => normalize(e.search) === key || normalize(e.name) === key) ?? null;
}

/** Decide how a scraped item relates to the requested one: confirmed, suggested, or not comparable. */
export function judgeMatch(entry, itemName, price) {
  if (NOT_THE_SAME.test(itemName)) return null;
  const want = tokens(entry.search);
  const have = tokens(itemName);
  const head = normalize(entry.search.split(' ').at(-1));
  const containsAll = [...want].every((t) => have.has(t)) || [...tokens(entry.name)].every((t) => have.has(t));
  if (!containsAll && !have.has(head)) return null;
  const ratio = price / entry.price;
  const inBand = ratio >= PRICE_BAND[0] && ratio <= PRICE_BAND[1];
  return containsAll && inBand && !CHANGES_THE_DISH.test(itemName) ? 'confirmed' : 'suggested';
}

/**
 * Import scraped competitor prices. Rows are grouped by store, each store is placed on the map from its
 * address, and items are matched to the scrape list (see judgeMatch). Business data is never touched:
 * this only writes the competitor tables. Descriptions and other fields are ignored and never stored.
 */
export async function importScrape(db, records, { center, list, menu, geocode = geocodeNyc, fetcher = fetch, now = Date.now() }) {
  if (!Array.isArray(records) || !records.length) throw new HttpError(422, 'Send the scraped rows as a JSON array.');
  if (records.length > 2000) throw new HttpError(413, 'Send at most 2000 rows at a time.');
  const stores = new Map();
  const skipped = { invalid: 0, notComparable: 0, noLocation: 0 };
  for (const raw of records) {
    const row = normalizeScrapeRow(raw, now);
    if (!row?.itemName || !row.store || !Number.isFinite(row.price) || row.price < MIN_PRICE || row.price > MAX_PRICE) { skipped.invalid++; continue; }
    const key = `${row.source}:${row.storeId || normalize(`${row.store} ${row.address ?? ''}`)}`;
    if (!stores.has(key)) stores.set(key, { key, name: row.store, address: row.address, source: row.source, biltPartner: row.biltPartner, items: [] });
    stores.get(key).items.push(row);
  }
  if (stores.size > 60) throw new HttpError(413, 'Send at most 60 stores at a time.');
  const placed = [];
  for (const store of stores.values()) {
    const point = store.address ? await geocode(store.address, fetcher).catch(() => null) : null;
    if (!point) { skipped.noLocation++; continue; }
    placed.push({ ...store, ...point, distanceMeters: distanceMeters(center, point) });
  }

  clearSimulatedCompetitors(db);
  const matches = [];
  db.exec('BEGIN IMMEDIATE');
  try {
    const upsert = db.prepare(`
      INSERT INTO competitors (name, url, address, lat, lng, distance_m, source, bilt_partner, status, error, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ok', NULL, ?)
      ON CONFLICT(url) DO UPDATE SET name = excluded.name, address = excluded.address, lat = excluded.lat, lng = excluded.lng,
        distance_m = excluded.distance_m, source = excluded.source, bilt_partner = excluded.bilt_partner, status = 'ok', error = NULL,
        fetched_at = excluded.fetched_at
    `);
    const line = db.prepare('INSERT INTO competitor_items (competitor_id, name, size, price, fetched_at) VALUES (?, ?, ?, ?, ?)');
    for (const store of placed) {
      const url = `urn:store:${store.key}`;
      const fetchedAt = Math.max(...store.items.map((i) => i.fetchedAt));
      upsert.run(store.name, url, store.address, store.lat, store.lng, store.distanceMeters, `import_${store.source}`,
        store.biltPartner === null ? null : Number(store.biltPartner), fetchedAt);
      const id = db.prepare('SELECT id FROM competitors WHERE url = ?').get(url).id;
      db.prepare('DELETE FROM competitor_items WHERE competitor_id = ?').run(id);
      const seen = new Set();
      for (const item of store.items) {
        const dedupe = `${normalize(item.itemName)}|${item.size ?? ''}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        const itemId = Number(line.run(id, item.itemName, item.size, item.price, item.fetchedAt).lastInsertRowid);
        const entry = entryFor(item.request, list ?? []);
        if (entry) {
          const status = judgeMatch(entry, item.itemName, item.price);
          if (status) matches.push({ sku: entry.sku, competitorItemId: itemId, status, score: status === 'confirmed' ? 1 : 0.5 });
          else skipped.notComparable++;
        } else if (!NOT_THE_SAME.test(item.itemName)) {
          const [best] = suggestMatches(menu, [{ id: itemId, competitorId: id, name: item.itemName }]);
          if (best) matches.push({ ...best, status: 'suggested' });
        } else skipped.notComparable++;
      }
    }
    const insert = db.prepare('INSERT OR REPLACE INTO item_matches (sku, competitor_item_id, status, score) VALUES (?, ?, ?, ?)');
    for (const m of matches) insert.run(m.sku, m.competitorItemId, m.status, m.score);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return {
    rows: records.length, stores: stores.size, placed: placed.length,
    confirmed: matches.filter((m) => m.status === 'confirmed').length,
    suggested: matches.filter((m) => m.status === 'suggested').length, skipped,
  };
}
