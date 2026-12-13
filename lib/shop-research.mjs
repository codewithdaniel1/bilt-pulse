// Public business research only. Never pass a member session or Bilt tokens here.
import { createHash } from 'node:crypto';
import { extractPrices, menuLinks, normalize, normalizePlace, stringFetchMarkdown, stringSearchPlaces, validateCompetitor } from './competitors.mjs';
import { distanceMeters } from './pulse.mjs';
import { cleanText } from './insights.mjs';

export function publicReviews(values, source) {
  if (!Array.isArray(values)) return [];
  return values.slice(0, 3).flatMap((review) => {
    if (!review || typeof review !== 'object') return [];
    const text = cleanText(typeof review.text === 'string' ? review.text : review.text?.text ?? review.comment, 180);
    if (!text) return [];
    let url;
    try { url = validateCompetitor({ name: 'Review source', url: review.url ?? review.link ?? source }).url; } catch { return []; }
    return [{ text, author: cleanText(review.author_name ?? review.authorAttribution?.displayName ?? review.author, 80) || null,
      rating: typeof review.rating === 'number' && review.rating >= 1 && review.rating <= 5 ? review.rating : null, source: url }];
  });
}

export function matchingImages(markdown, items, source) {
  const images = new Map();
  for (const [, alt, href] of markdown.matchAll(/!\[([^\]]+)\]\(([^\s)]+)\)/g)) {
    let url;
    try { url = validateCompetitor({ name: alt, url: new URL(href, source).href }).url; } catch { continue; }
    const label = normalize(alt);
    // A restaurant exterior or a generic gallery image is never a menu-item photo.
    const item = items.find((item) => normalize(item.name) === label);
    if (item && !images.has(item.name)) images.set(item.name, url);
  }
  return images;
}

export function createShopResearch({ stringKey, googleKey, fetcher = fetch, saveImage = async () => null } = {}) {
  const results = new Map();
  const pending = new Map();
  const waiting = [];
  let active = 0;

  function startWaiting() {
    while (active < 6 && waiting.length) {
      const { run, resolve, reject } = waiting.shift();
      active++;
      Promise.resolve().then(run).then(resolve, reject).finally(() => {
        active--;
        startWaiting();
      });
    }
  }

  async function run(shop) {
    const checkedAt = new Date().toISOString();
    const result = { id: shop.id, checkedAt, status: 'unavailable', menu: [], reviews: [], googleMapsUrl: null, sources: [] };
    if (googleKey) {
      try {
        const response = await fetcher('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey, 'X-Goog-FieldMask': 'places.id' },
          body: JSON.stringify({ textQuery: `${shop.name}, ${shop.address ?? 'New York NY'}`, pageSize: 1 }),
        });
        if (response.ok) {
          const id = (await response.json()).places?.[0]?.id;
          if (typeof id === 'string' && /^[\w-]{1,250}$/.test(id)) result.googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${shop.name} ${shop.address ?? ''}`)}&query_place_id=${encodeURIComponent(id)}`;
        }
      } catch { /* Google lookup is optional; menu research can still succeed. */ }
    }
    if (!stringKey) { result.status = 'needs_string_key'; return result; }
    try {
      let website = shop.website;
      {
        // Review content and branch matching come from public search, never member data.
        const search = await stringSearchPlaces(`${shop.name} ${shop.address ?? ''} New York official menu`, stringKey, fetcher).catch(() => ({ places: [] }));
        const candidates = search.places.map((raw) => ({ raw, place: normalizePlace(raw) })).filter(({ place }) => place);
        // Reject same-name businesses elsewhere and uncertain branch matches.
        const match = candidates.find(({ place: p }) => normalize(p.name) === normalize(shop.name)
          && p.lat !== null && p.lng !== null && shop.location && distanceMeters(shop.location, p) < 150);
        website ??= match?.place.website;
        if (match && (match.place.website || shop.website)) result.reviews = publicReviews(match.raw.reviews, match.place.website ?? shop.website);
      }
      if (!website) { result.status = 'no_verified_website'; return result; }
      const source = validateCompetitor({ name: shop.name, url: website }).url;
      let markdown = await stringFetchMarkdown(source, stringKey, fetcher);
      let menuSource = source;
      const links = menuLinks(markdown, source).slice(0, 2);
      for (const link of links) {
        const page = await stringFetchMarkdown(link, stringKey, fetcher).catch(() => '');
        if (extractPrices(page).length > extractPrices(markdown).length) { markdown = page; menuSource = link; }
      }
      const items = extractPrices(markdown);
      const images = matchingImages(markdown, items, menuSource);
      result.sources.push(menuSource);
      for (const item of items) {
        const imageSource = images.get(item.name);
        const photo = imageSource ? await saveImage(imageSource).catch(() => null) : null;
        result.menu.push({ ...item, source: menuSource, photo, imageSource: photo ? imageSource : null });
      }
      result.status = items.length ? 'ok' : 'no_menu_prices';
    } catch { result.status = 'unavailable'; }
    return result;
  }

  function research(shop) {
    // Public records are shared; no account information or authenticated payload is cached.
    const key = createHash('sha256').update(JSON.stringify([shop.id, shop.name, shop.address, shop.website])).digest('hex');
    const existing = results.get(key);
    if (existing && Date.now() - Date.parse(existing.checkedAt) < (existing.status === 'ok' ? 24 * 60 * 60_000 : 30_000)) return Promise.resolve(existing);
    if (pending.has(key)) return pending.get(key);
    const task = new Promise((resolve, reject) => {
      waiting.push({ run: () => run(shop), resolve, reject });
      startWaiting();
    }).then((result) => {
      if (results.size >= 2000) results.delete(results.keys().next().value);
      results.set(key, result);
      return result;
    }).finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  }
  return { research, ready: Boolean(stringKey), googleReady: Boolean(googleKey) };
}

export async function researchShopsTogether(shops, research, isCurrent, onProgress) {
  const results = new Array(shops.length);
  let next = 0;
  let completed = 0;
  await Promise.all(Array.from({ length: Math.min(3, shops.length) }, async () => {
    while (isCurrent()) {
      const index = next++;
      if (index >= shops.length) return;
      results[index] = await research(shops[index]);
      onProgress(++completed);
    }
  }));
  return isCurrent() ? results : null;
}
