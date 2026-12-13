import { createServer } from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildStagingCheckoutRequest, checkBiltCardLimit, checkBiltOffers, checkBiltPoints, createCheckoutClient, finishMemberConnect, lookupBiltRestaurant, startMemberConnect } from './lib/bilt.mjs';
import { matchBiltRestaurant } from './lib/bilt-merchant.mjs';
import {
  biltHq, biltHqDirectory, biltHqLocalArea, biltHqLocalDirectory, checkBiltHqMerchants, checkBiltHqLocalMerchants,
  checkChelseaMerchants, chelseaDirectory,
} from './lib/merchant-directory.mjs';
import { distanceMeters, HttpError, locationLifetime, mile, openStore } from './lib/pulse.mjs';
import { createDemoCustomers } from './lib/demo-customers.mjs';
import cafeItems from './lib/11th-street-menu.json' with { type: 'json' };
import { merchantLocations } from './lib/merchant-locations.mjs';
import { cleanText, computeAnalytics, finalizeRecommendations, MILE_M, offerDurations, offerRadii, openInsights, ordersCsv, recommendationInput, seedDemoOrders, transactions as transactionRecord } from './lib/insights.mjs';
import { addCompetitor, discoverCompetitors, importScrape, listCompetitors, refreshCompetitors, removeCompetitor, seedDemoCompetitors, setMatch } from './lib/competitors.mjs';
import { scrapeList } from './lib/scrape-list.mjs';
import { askForRecommendations, llmConfig } from './lib/llm.mjs';
import { askGroq, groqConfig } from './lib/groq-chat.mjs';
import { createGoogleRoutes } from './lib/google-routes.mjs';
import { createShopResearch, researchShopsTogether } from './lib/shop-research.mjs';
import { searchNycPlaces } from './lib/google-place-search.mjs';
import { createMenuImageStore } from './lib/menu-images.mjs';

const cafeLocation = merchantLocations['11th-street-cafe'];
function priceDemoMenu(location, items) {
  return items.map((item) => ({
    ...item, merchant: location.name, lat: location.lat, lng: location.lng,
    cost: Math.round(item.price * 0.4), minimumContribution: Math.round(item.price * 0.15),
    inventory: 20, maxDiscount: 40,
  }));
}
const demoMenu = priceDemoMenu(cafeLocation, cafeItems);
const catchLocation = merchantLocations['catch-nyc'];
const catchMenu = priceDemoMenu(catchLocation, [
  { sku: 'catch-edamame', name: 'Edamame', category: 'Snacks', price: 1400 },
  { sku: 'catch-roll', name: 'Catch Roll', category: 'Rolls', price: 2600 },
  { sku: 'catch-truffle-sashimi', name: 'Truffle Sashimi', category: 'Signature Cold', price: 3800 },
]);
const kobrickLocation = merchantLocations['kobrick-coffee'];
const kobrickMenu = priceDemoMenu(kobrickLocation, [
  { sku: 'kobrick-drip-coffee', name: 'Drip Coffee', category: 'Hot Beverages', price: 580 },
  { sku: 'kobrick-espresso', name: 'Double Espresso', category: 'Hot Beverages', price: 525 },
  { sku: 'kobrick-latte', name: 'Latte', category: 'Hot Beverages', price: 800 },
  { sku: 'kobrick-iced-latte', name: 'Iced Latte', category: 'Cold Beverages', price: 800 },
  { sku: 'kobrick-cold-brew', name: 'Draft Cold Brew', category: 'Cold Beverages', price: 750 },
  { sku: 'kobrick-croissant', name: 'Croissant', category: 'Pastries', price: 625 },
]);
const sessionAge = 8 * 60 * 60_000;
const directoryCacheMs = 5 * 60_000;
const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/neighborhood.js', ['neighborhood.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/cafe-logo.png', ['cafe-logo.png', 'image/png']],
  ['/catch-nyc-logo.png', ['catch-nyc-logo.png', 'image/png']],
  ['/kobrick-logo.png', ['kobrick-logo.png', 'image/png']],
  ['/favicon.svg', ['favicon.svg', 'image/svg+xml']],
  ['/fonts/geist.woff2', ['fonts/geist.woff2', 'font/woff2']],
  ['/fonts/schibsted-grotesk.woff2', ['fonts/schibsted-grotesk.woff2', 'font/woff2']],
  ['/fonts/instrument-serif.woff2', ['fonts/instrument-serif.woff2', 'font/woff2']],
  ['/maps/fonts/geist.woff2', ['fonts/geist.woff2', 'font/woff2']],
  ['/maps/fonts/instrument-serif.woff2', ['fonts/instrument-serif.woff2', 'font/woff2']],
]);

function numberEnv(env, key, min, max, integer = false) {
  const value = env[key]?.trim() ? Number(env[key]) : NaN;
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`Set ${key} to a value between ${min} and ${max}.`);
  }
  return value;
}

function requireEnv(env, key) {
  if (!env[key]?.trim()) throw new Error(`Set ${key} for staging mode.`);
  return env[key].trim();
}

export function readConfig(env) {
  const mode = env.PULSE_MODE ?? 'demo';
  if (!['demo', 'staging'].includes(mode)) throw new Error('PULSE_MODE must be demo or staging.');
  const origin = env.PULSE_URL ?? 'http://localhost:45454';
  // A hosted deploy (Netlify) opts in with PULSE_HOSTED=1 and its own https origin; Bilt sign-in stays loopback-only.
  const hosted = env.PULSE_HOSTED === '1' && /^https:\/\/[a-z0-9.-]+$/i.test(origin);
  if (!hosted && !['http://localhost:45454', 'http://127.0.0.1:45454'].includes(origin)) {
    throw new Error('PULSE_URL must match a registered Bilt loopback origin.');
  }
  const common = {
    mode, origin, database: env.PULSE_DB_PATH ?? (mode === 'demo' ? 'data/11th-street-cafe.sqlite' : 'data/pulse.sqlite'),
    memberEnabled: mode === 'staging' || env.BILT_MEMBER_ENABLED !== '0',
    llm: llmConfig(env),
    stringKey: env.STRING_API_KEY?.trim() || null,
    googleKey: env.GOOGLE_MAPS_API_KEY?.trim() || null,
    groq: groqConfig(env),
  };
  const checkoutConfig = mode === 'staging' || env.BILT_HOSTED_CHECKOUT === '1' ? {
    credentials: {
      clientId: env.BILT_CHECKOUT_CLIENT_ID?.trim() || 'partner-bilt-hackathon',
      secret: requireEnv(env, 'BILT_CHECKOUT_CLIENT_SECRET'),
    },
    checkoutCustomerId: env.BILT_CHECKOUT_CUSTOMER_ID?.trim() || null,
  } : {};
  if (mode === 'demo') return { ...common, ...checkoutConfig, product: demoMenu[0], menu: demoMenu, merchantLocation: cafeLocation, merchantCode: null };
  const config = {
    ...common,
    ...checkoutConfig,
    merchantCode: requireEnv(env, 'MERCHANT_ACCESS_CODE'),
    product: {
      merchant: requireEnv(env, 'MERCHANT_NAME'), name: requireEnv(env, 'OFFER_ITEM_NAME'),
      sku: requireEnv(env, 'BILT_CHECKOUT_ITEM_SKU'),
      lat: numberEnv(env, 'MERCHANT_LAT', -90, 90), lng: numberEnv(env, 'MERCHANT_LNG', -180, 180),
      price: numberEnv(env, 'OFFER_PRICE_CENTS', 1, 100_000, true),
      cost: numberEnv(env, 'OFFER_COST_CENTS', 0, 100_000, true),
      minimumContribution: numberEnv(env, 'MIN_CONTRIBUTION_CENTS', 0, 100_000, true),
      inventory: numberEnv(env, 'OFFER_INVENTORY', 1, 1000, true),
      maxDiscount: env.OFFER_MAX_DISCOUNT ? numberEnv(env, 'OFFER_MAX_DISCOUNT', 0, 50, true) : 0,
    },
  };
  if (config.merchantCode.length < 12) throw new Error('MERCHANT_ACCESS_CODE must have at least 12 characters.');
  config.menu = [{ ...config.product, category: 'Menu' }];
  return config;
}

function sameCode(expected, candidate) {
  if (typeof candidate !== 'string') return false;
  const input = Buffer.from(candidate);
  const valid = Buffer.from(expected);
  return input.length === valid.length && timingSafeEqual(input, valid);
}

const digest = (value) => createHash('sha256').update(value).digest('base64url');

function headers(response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'");
}

function json(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

async function readBody(request, limit = 8192) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new HttpError(415, 'Send a JSON request.');
  }
  if (Number(request.headers['content-length']) > limit) throw new HttpError(413, 'Request is too large.');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new HttpError(400, 'Invalid JSON request.');
  }
}

function safeOffer(offer, merchant = false) {
  if (!offer) return null;
  const { product, ...details } = offer;
  if (!merchant) {
    delete details.completed;
    delete details.held;
  }
  return { ...details, merchant: product.merchant, name: product.name, sku: product.sku, category: product.category };
}

function safeClaim(claim) {
  if (!claim) return null;
  return { id: claim.id, status: claim.status, expires: claim.expires, ready: Boolean(claim.external_id) };
}

// The random HttpOnly visitor cookie unlocks the saved connection for that browser.
function saveMemberConnection(session, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), nonce);
  const data = cipher.update(JSON.stringify({ member: session.member, memberConnection: session.memberConnection }));
  const ciphertext = Buffer.concat([data, cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
}

function restoreMemberConnection(saved, key) {
  if (!saved) return {};
  try {
    const bytes = Buffer.from(saved);
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
  } catch {
    return {};
  }
}

function publicOrder({ lines, total }) {
  return { total, lines: lines.map(({ product, price, quantity }) => ({ name: product.name, price, quantity })) };
}

function resetDemoWorkspaces(workspaces, index = 0) {
  const workspace = workspaces[index];
  if (workspace) workspace.store.resetDemo(() => resetDemoWorkspaces(workspaces, index + 1));
}

function sampleCartLines(input) {
  const label = (value) => typeof value === 'string' && value.trim() && value.trim().length <= 120 && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : null;
  const merchant = label(input.merchant);
  if (!merchant || Object.keys(input).length !== 2 || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 20) {
    throw new HttpError(422, 'Choose a shop and up to 20 different sandbox items.');
  }
  const seen = new Set();
  let total = 0;
  const lines = input.items.map((item) => {
    const name = label(item?.name);
    const { price, original, quantity } = item ?? {};
    if (!name || Object.keys(item).length !== 4 || seen.has(name) || !Number.isSafeInteger(price) || price < 1
      || !Number.isSafeInteger(original) || original < price || original > 100_000
      || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 50) throw new HttpError(422, 'A sandbox item has an invalid price or quantity.');
    seen.add(name);
    total += price * quantity;
    return { product: { merchant, name, sku: `pulse-sample-${digest(JSON.stringify([merchant, name])).slice(0, 24)}` }, price, original, quantity };
  });
  if (total > 100_000) throw new HttpError(422, 'Sandbox orders cannot exceed $1,000.');
  return lines;
}

export function createPulseServer(config, services = {}) {
  const { origin, mode, product, memberEnabled = mode === 'staging' } = config;
  const sessions = new Map();
  const checkoutOperations = new Set();
  let demoResetVersion = randomBytes(12).toString('base64url');
  const directoryReads = new WeakMap();
  const checkout = services.checkout ?? (config.credentials ? createCheckoutClient(config.credentials) : null);
  const memberOfferCheck = services.checkBiltOffers ?? checkBiltOffers;
  const memberPointsCheck = services.checkBiltPoints ?? checkBiltPoints;
  const memberCardLimitCheck = services.checkBiltCardLimit ?? checkBiltCardLimit;
  const merchantDirectories = new Map([
    ['/api/merchants/chelsea-market', { fallback: chelseaDirectory, check: services.checkChelseaMerchants ?? checkChelseaMerchants }],
    ['/api/merchants/bilt-hq-local', { fallback: biltHqLocalDirectory, check: services.checkBiltHqLocalMerchants ?? checkBiltHqLocalMerchants }],
    ['/api/merchants/bilt-hq', { fallback: biltHqDirectory, check: services.checkBiltHqMerchants ?? checkBiltHqMerchants }],
  ]);
  const outbound = services.fetch ?? fetch;
  const googleRoutes = services.googleRoutes ?? createGoogleRoutes({ key: config.googleKey, fetcher: outbound });
  const imageDirectory = resolve('data/menu-images');
  const research = createShopResearch({ stringKey: config.stringKey, googleKey: config.googleKey, fetcher: outbound,
    saveImage: services.saveMenuImage ?? createMenuImageStore(imageDirectory) });
  const researchJobs = new WeakMap();
  const insightsCacheMs = 10 * 60_000;
  if (config.database !== ':memory:') mkdirSync(dirname(resolve(config.database)), { recursive: true, mode: 0o700 });
  function openWorkspace(location, product, menu, database) {
    return {
      id: location?.id ?? 'staging', product, menu, baseline: location,
      location: location ? { gpsSource: 'Café website', ...location } : null,
      demoCustomers: mode === 'demo' ? createDemoCustomers(location ?? product) : [],
      store: openStore(database, product, mode, Date.now, menu),
      ...openWorkspaceInsights(location, menu ?? [product], database),
    };
  }
  function openWorkspaceInsights(location, menu, database) {
    const db = openInsights(database === ':memory:' ? ':memory:' : `${database}.insights.sqlite`);
    if (mode === 'demo' && !services.skipDemoOrders) {
      seedDemoOrders(db, menu, { seed: location?.id ?? 'staging', profile: location?.id === 'catch-nyc' ? 'dinner' : 'cafe' });
      // Placeholder competitors until a real String area search or a manual add replaces them.
      if (location) seedDemoCompetitors(db, menu, location, { seed: location.id });
    }
    return { insights: db, insightsCache: null, analyticsRadius: 1.5, profile: location?.id === 'catch-nyc' ? 'dinner' : 'cafe' };
  }
  function analyticsRadius(workspace, value) {
    const radius = Number(value);
    if (value === undefined || value === null || value === '') return workspace.analyticsRadius;
    // The owner picks the search range. Up to 2 miles keeps the String search and menu fetches small.
    if (!Number.isFinite(radius) || radius < 0.1 || radius > 2) throw new HttpError(422, 'Choose a radius between 0.1 and 2 miles.');
    return radius;
  }
  function workspaceAnalytics(workspace, radius = workspace.analyticsRadius) {
    return computeAnalytics(workspace.insights, workspace.menu ?? [workspace.product], { competitors: true, radiusMeters: radius * MILE_M });
  }
  function gpsPoint(input) {
    if (input.lat === undefined && input.lng === undefined) return null;
    const lat = Number(input.lat);
    const lng = Number(input.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new HttpError(422, 'Send lat and lng as numbers.');
    }
    return { lat, lng };
  }
  function requireMerchant(session) {
    if (!session?.merchant) throw new HttpError(403, 'Merchant access is required.');
  }
  function throttle(session, key, ms, message) {
    session.throttles ??= {};
    if ((session.throttles[key] ?? 0) > Date.now() - ms) throw new HttpError(429, message);
    session.throttles[key] = Date.now();
  }
  async function biltLaunchContext(workspace, session) {
    if (!memberEnabled || !session.member) return { status: memberEnabled ? 'connect_bilt' : 'disabled', zones: [] };
    const center = workspace.location ?? workspace.product;
    const local = distanceMeters(center, biltHqLocalArea) + mile <= biltHqLocalArea.radiusMeters;
    const directory = merchantDirectories.get(local ? '/api/merchants/bilt-hq-local' : '/api/merchants/bilt-hq');
    const result = await getMerchantDirectory(directory, session, 'same-origin')
      .catch((error) => ({ biltStatus: error.status === 401 ? 'connect_bilt' : 'unavailable', merchants: [] }));
    const restaurants = result.merchants.filter((merchant) => merchant.source === 'bilt_mcp' && merchant.id !== workspace.id
      && (merchant.category?.toUpperCase() === 'DINING' || merchant.diningRewards || merchant.diningPartner))
      .map((merchant) => ({ distance: distanceMeters(center, merchant.location), bonus: merchant.diningRewards?.multiplier ?? null }));
    return {
      status: result.biltStatus,
      mayHaveMoreListings: Boolean(result.coverage?.moreAvailable || result.coverage?.unresolvedLocations),
      zones: offerRadii.filter((radiusMiles) => result.area
        && distanceMeters(center, result.area) + radiusMiles * mile <= result.area.radiusMeters).map((radiusMiles) => {
        const nearby = restaurants.filter((merchant) => merchant.distance <= radiusMiles * mile);
        const rates = nearby.map(({ bonus }) => bonus).filter(Number.isFinite);
        return { radiusMiles, restaurantListings: nearby.length, confirmedBonuses: rates.length,
          highestObservedBonus: rates.length ? Math.max(...rates) : null };
      }),
    };
  }

  async function recommendations(workspace, radius, session) {
    const analytics = workspaceAnalytics(workspace, radius);
    const facts = recommendationInput(analytics, radius);
    facts.business.items = facts.business.items.map((item) => ({ ...item, availableQuantity: Math.min(50, workspace.store.offerCapacity(item.sku)) }))
      .filter((item) => item.availableQuantity > 0);
    const availableSkus = new Set(facts.business.items.map(({ sku }) => sku));
    facts.business.slowWindows = facts.business.slowWindows.map((window) => {
      const source = analytics.slowWindows.find(({ id }) => id === window.windowId);
      return { ...window, topItems: window.topItems.filter(({ sku }) => availableSkus.has(sku)),
        durationChoices: offerDurations.filter((minutes) => minutes <= (source.end - source.start) * 60) };
    }).filter((window) => window.topItems.length && window.durationChoices.length);
    facts.business.offerRadii = offerRadii;
    if (facts.business.slowWindows.length) facts.biltNeighborhood = await biltLaunchContext(workspace, session);
    const key = JSON.stringify(facts);
    const cached = workspace.insightsCache;
    if (cached?.key === key && cached.until > Date.now()) return cached.value;
    // Discounts come only from the model's analysis. Without a model there are no discounts, just the facts.
    let value;
    if (!facts.business.slowWindows.length || !facts.business.items.length) {
      value = { source: 'none', recommendations: [], note: 'There is not enough order history to find slow hours yet.' };
    } else if (!config.llm) {
      value = { source: 'none', recommendations: [], note: 'Configure the local Claude connection to generate discount suggestions.' };
    } else {
      try {
        const picks = finalizeRecommendations(await askForRecommendations(config.llm, facts, outbound), analytics, facts.business);
        value = picks.length ? { source: 'model', model: config.llm.model, recommendations: picks }
          : { source: 'model', model: config.llm.model, recommendations: [], note: 'The model suggested no offers that pass the margin checks.' };
      } catch (error) {
        console.error('Insights model call failed:', error.message);
        value = { source: 'error', recommendations: [], note: error instanceof HttpError ? error.message : 'The model is unavailable. Try again shortly.' };
      }
    }
    // The facts the model analyzed (or would analyze), so the screen can show them either way.
    value.facts = facts;
    value.generatedAt = Date.now();
    workspace.insightsCache = { key, value, until: Date.now() + (value.source === 'model' ? insightsCacheMs : 60_000) };
    return value;
  }
  const primary = openWorkspace(config.merchantLocation, product, config.menu, config.database);
  const store = primary.store;
  const workspaces = new Map([[primary.id, primary]]);
  if (mode === 'demo' && primary.id === cafeLocation.id) {
    for (const [location, menu] of [[kobrickLocation, kobrickMenu], [catchLocation, catchMenu]]) {
      const database = config.database === ':memory:' ? ':memory:' : `${config.database}.${location.id}.sqlite`;
      workspaces.set(location.id, openWorkspace(location, menu[0], menu, database));
    }
  }
  // Browser-generated quotes are accepted only by the isolated staging checkout store, never as merchant sales.
  const sampleWorkspace = mode === 'demo' && checkout ? { id: 'sample-checkout', store: openStore(
    config.database === ':memory:' ? ':memory:' : `${config.database}.sample-checkouts.sqlite`, product, 'sandbox', Date.now, [],
  ) } : null;
  const merchants = [...workspaces.values()].map(({ id, product, location }) => ({
    id, name: product.merchant, logo: location?.logo ?? null,
  }));

  function trackMemberSession(session, key) {
    session.onMemberChange = () => store.saveMemberSession(digest(key), session.member ? saveMemberConnection(session, key) : null);
    return session;
  }

  const visitorKey = (request) => /(?:^|;\s*)pulse_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];
  function keepVisitorCookie(response, key, session, now = Date.now()) {
    response.setHeader('Set-Cookie', `pulse_session=${key}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.max(0, Math.floor((session.expires - now) / 1000))}`);
  }

  function sessionFor(request, response, create = true) {
    const key = visitorKey(request);
    const existing = sessions.get(key);
    const now = Date.now();
    if (existing && existing.expires > now) return existing;
    const visitor = key && store.findVisitor(digest(key), now);
    if (visitor) {
      const { customer, expires, member_session } = visitor;
      const saved = memberEnabled ? restoreMemberConnection(member_session, key) : {};
      const session = trackMemberSession({ customer, expires, merchant: false, ...saved }, key);
      sessions.set(key, session);
      return session;
    }
    if (!create) return null;
    const id = randomBytes(32).toString('base64url');
    const session = trackMemberSession({
      customer: randomBytes(18).toString('base64url'), expires: now + sessionAge, merchant: false,
    }, id);
    store.rememberVisitor(digest(id), session.customer, session.expires);
    sessions.set(id, session);
    keepVisitorCookie(response, id, session, now);
    return session;
  }

  const cleanup = setInterval(() => {
    const now = Date.now();
    store.pruneVisitors(now);
    for (const [id, session] of sessions) {
      if (session.expires <= now) sessions.delete(id);
      else if (session.location?.source !== 'hq' && session.location?.updated + locationLifetime <= now) delete session.location;
    }
  }, 30_000).unref();

  function customerLocation(session, workspace) {
    if (session.location?.source === 'hq') return { ...session.location, updated: Date.now() };
    if (session.location?.updated + locationLifetime <= Date.now()) delete session.location;
    const location = session.location;
    return location?.merchantId && location.merchantId !== workspace.id ? null : location;
  }

  async function getMerchantDirectory(directory, session, fetchSite) {
    if (!memberEnabled) return directory.fallback('disabled');
    if (!session?.member) return directory.fallback('connect_bilt');
    if (fetchSite && fetchSite !== 'none' && fetchSite !== 'same-origin') {
      throw new HttpError(403, 'Merchant discovery must be requested by Pulse.');
    }
    const connection = session.memberConnection;
    let reads = directoryReads.get(session);
    if (!reads) directoryReads.set(session, reads = new Map());
    const cached = reads.get(directory);
    if (cached && cached.connection === connection && (cached.pending || cached.until > Date.now())) {
      return cached.pending ?? cached.value;
    }
    const read = { connection, value: cached?.connection === connection ? cached.value : undefined };
    reads.set(directory, read);
    read.pending = Promise.resolve().then(() => directory.check(session, {
      onProgress: (snapshot) => { read.progress = snapshot; },
    }))
      .catch((error) => {
        if (error instanceof HttpError && error.status === 401) throw error;
        return directory.fallback('unavailable', [], new Date().toISOString());
      })
      .then((directory) => {
        if (!session.member || session.memberConnection !== connection) {
          throw new HttpError(401, 'The Bilt account connection changed. Check again.');
        }
        return directory;
      });
    try {
      read.value = await read.pending;
    } catch (error) {
      if (reads.get(directory) === read) reads.delete(directory);
      throw error;
    } finally {
      read.pending = null;
    }
    const unavailable = read.value.biltStatus === 'unavailable';
    if (unavailable && cached?.connection === connection && cached.value?.merchants?.length) {
      read.value = { ...cached.value, biltStatus: 'partial' };
    }
    read.until = Date.now() + (unavailable ? 30_000 : directoryCacheMs);
    return read.value;
  }

  function getMemberBenefits(session) {
    if (!session.member) throw new HttpError(401, 'Connect your Bilt account to load dining benefits.');
    const connection = session.memberConnection;
    const cached = session.benefitRead;
    if (cached && cached.connection === connection && cached.until > Date.now()) return cached.result;
    const read = { connection, until: Infinity };
    read.result = Promise.resolve().then(() => memberOfferCheck(session))
      .then((offers) => {
        if (!session.member || connection !== session.memberConnection) {
          throw new HttpError(401, 'The Bilt account connection changed. Check offers again.');
        }
        session.checkedOffers = true;
        read.until = Date.now() + directoryCacheMs;
        return offers;
      })
      .catch((error) => {
        read.until = Date.now() + 3000;
        throw error;
      });
    session.benefitRead = read;
    return read.result;
  }

  function sampleOrder(customer) {
    if (!sampleWorkspace) return null;
    const { store } = sampleWorkspace;
    const claim = store.openReservation(customer, Date.now());
    if (!claim) return null;
    const order = store.orderFor(claim.id);
    return { id: claim.id, status: claim.status, merchant: order.lines[0].product.merchant, order: publicOrder(order) };
  }

  function state(session, workspace, selectedOfferId) {
    const { product, menu, store, location: merchantLocation } = workspace;
    const location = customerLocation(session, workspace);
    const customer = store.customerView(session.customer, location, selectedOfferId);
    const merchantOffers = session.merchant ? store.merchantOffers() : [];
    return {
      mode, memberEnabled, checkoutEnabled: Boolean(checkout), sampleCheckoutEnabled: Boolean(sampleWorkspace),
      ...(workspace === primary && sampleWorkspace ? { sampleOrder: sampleOrder(session.customer) } : {}), merchantAccess: session.merchant, merchantNeedsCode: Boolean(config.merchantCode),
      demoResetVersion: mode === 'demo' ? demoResetVersion : null,
      merchantId: workspace.id, merchants,
      sessionExpiresAt: session.expires,
      merchantLocation: merchantLocation ?? { id: workspace.id, name: product.merchant, address: '', lat: product.lat, lng: product.lng },
      product: {
        name: product.name, merchant: product.merchant, price: product.price,
        inventory: product.inventory, maxDiscount: product.maxDiscount,
        ...(session.merchant ? { cost: product.cost, minimumContribution: product.minimumContribution } : {}),
      },
      menu: session.merchant && menu ? menu.map(({ sku, name, category, price, cost, minimumContribution, inventory, maxDiscount }) => ({
        sku, name, category, price, cost, minimumContribution, inventory, maxDiscount,
      })) : [],
      merchantOffer: session.merchant ? safeOffer(store.merchantView(), true) : null,
      merchantOffers: merchantOffers.map((offer) => safeOffer(offer, true)),
      merchantAnalytics: session.merchant ? {
        ...store.analytics(),
        liveOffers: merchantOffers.filter((offer) => offer.status === 'live').length,
      } : null,
      ...(session.merchant && mode === 'demo' ? {
        demoCustomers: workspace.demoCustomers.map((customer) => ({
          ...customer, distanceMiles: distanceMeters(merchantLocation ?? product, customer) / mile,
        })),
      } : {}),
      pendingCheckouts: session.merchant && checkout ? store.pendingCheckouts().length : 0,
      discoveryRadius: session.discoveryRadius ?? 0.5,
      discovery: location ? { source: location.source, radius: location.radius } : null,
      ...(location?.source === 'hq' ? { demoLocation: biltHq } : {}),
      demoDiscoveryOff: mode === 'demo' && Boolean(session.demoDiscoveryOff),
      offer: safeOffer(customer.offer),
      customerOffers: customer.offers.map((offer) => safeOffer(offer)),
      customerLaunches: customer.launches.map(({ offer, availability }) => ({ ...safeOffer(offer), availability })),
      claim: customer.claim ? {
        ...safeClaim(customer.claim),
        order: publicOrder(store.orderFor(customer.claim.id)),
      } : null,
      distance: customer.distance,
      memberConnected: Boolean(session.member),
      memberRevision: session.member ? session.memberConnection : null,
      memberChecked: Boolean(session.checkedOffers),
    };
  }

  function setDiscoveryRadius(session, radius) {
    if (!Number.isFinite(radius) || radius < 0.1 || radius > 5) throw new HttpError(422, 'Pick a discovery distance from 0.1 to 5 miles.');
    session.discoveryRadius = radius;
    if (session.location) session.location.radius = radius;
  }

  function setLocation(session, workspace, input) {
    if (mode === 'demo' && input.source === 'hq') {
      if (input.initialize === true && (session.demoDiscoveryOff || customerLocation(session, workspace))) return;
      setDiscoveryRadius(session, input.radius);
      session.demoDiscoveryOff = false;
      session.location = { ...biltHq, radius: input.radius, source: 'hq', accuracy: 0, updated: Date.now() };
      return;
    }
    if (mode === 'demo' && ['nearby', 'far'].includes(input.source)) {
      setDiscoveryRadius(session, input.radius);
      const location = workspace.location ?? workspace.product;
      session.location = { lat: location.lat + (input.source === 'nearby' ? 0.0028 : 0.045), lng: location.lng,
        radius: input.radius, source: input.source, accuracy: 0, updated: Date.now(), merchantId: workspace.id };
      return;
    }
    if (input.source !== 'gps' || !Number.isFinite(input.lat) || Math.abs(input.lat) > 90 ||
        !Number.isFinite(input.lng) || Math.abs(input.lng) > 180 || !Number.isFinite(input.accuracy) ||
        input.accuracy < 0 || input.accuracy > 100 || !Number.isFinite(input.timestamp) ||
        Math.abs(Date.now() - input.timestamp) > locationLifetime) {
      throw new HttpError(422, 'An accurate, fresh browser location is required. Refresh your location and try again.');
    }
    setDiscoveryRadius(session, input.radius);
    session.location = { lat: input.lat, lng: input.lng, accuracy: input.accuracy, updated: Math.min(input.timestamp, Date.now()),
      radius: input.radius, source: 'gps' };
  }

  function verifyCheckout(data, claim, total) {
    if (typeof data.sessionId !== 'string' || !/^[A-Fa-f0-9-]{36}$/.test(data.sessionId) ||
        (claim.external_id && data.sessionId !== claim.external_id) || data.mode !== 'hosted' ||
        data.orderId !== claim.id || data.amounts?.currency !== 'USD' || data.amounts?.subtotalCents !== total) {
      throw new HttpError(502, 'Bilt staging returned a session that could not be matched to the approved offer.');
    }
  }

  function applyStatus(store, data, claim) {
    if (data.status === 'COMPLETED' && data.checkoutPaymentId) {
      store.finishCheckout(claim.id, data.sessionId, 'completed');
    } else if (['CANCELLED', 'EXPIRED', 'FAILED', 'REVERSED'].includes(data.status)) {
      store.finishCheckout(claim.id, data.sessionId, 'released');
    }
  }

  async function openCheckout({ store, id: merchantId }, session, id) {
    const { claim } = store.readClaim(id, session.customer);
    const { lines, total } = store.orderFor(id);
    if (claim.status === 'completed') return null;
    if (checkoutOperations.has(id)) throw new HttpError(409, 'Checkout is already opening. Try again in a moment.');
    checkoutOperations.add(id);
    try {
      const request = buildStagingCheckoutRequest({ orderId: id, lines, origin, testCustomerId: config.checkoutCustomerId, merchantId: merchantId === primary.id ? undefined : merchantId });
      const payload = store.startCheckout(id, session.customer, request);
      let result;
      try {
        result = await checkout.open(id, payload);
      } catch (error) {
        if (claim.status === 'held' && error.rejectedBeforeCreation) store.resumeHold(id);
        throw error;
      }
      verifyCheckout(result.data, claim, total);
      store.attachCheckout(id, result.data.sessionId);
      applyStatus(store, result.data, claim);
      return result.data.status === 'OPEN' ? result.link : null;
    } finally {
      checkoutOperations.delete(id);
    }
  }

  async function updateCheckout(store, claim) {
    if (claim.status !== 'checkout' || checkoutOperations.has(claim.id)) return;
    checkoutOperations.add(claim.id);
    try {
      let data;
      if (claim.external_id) {
        data = await checkout.status(claim.external_id);
      } else {
        const sessions = await checkout.forOrder(claim.id);
        if (sessions?.length > 1) throw new HttpError(502, 'More than one staging session needs review for this reservation.');
        data = sessions?.[0];
        if (!data) return;
      }
      verifyCheckout(data, claim, store.orderFor(claim.id).total);
      if (!claim.external_id) store.attachCheckout(claim.id, data.sessionId);
      applyStatus(store, data, claim);
    } finally {
      checkoutOperations.delete(claim.id);
    }
  }

  async function checkoutReturn(request, response, url) {
    const id = url.searchParams.get('id');
    const merchantId = url.searchParams.get('merchant');
    const workspace = merchantId === sampleWorkspace?.id ? sampleWorkspace : merchantId ? workspaces.get(merchantId) : primary;
    const session = sessionFor(request, response, false);
    let result = 'missing';
    if (checkout && workspace && session && id && /^[a-f0-9-]{36}$/i.test(id)) {
      try {
        const { store } = workspace;
        const { claim } = store.readClaim(id, session.customer);
        await updateCheckout(store, claim);
        result = store.readClaim(id, session.customer).claim.status;
      } catch (error) { if (error.status !== 404) result = 'retry'; }
    }
    const query = new URLSearchParams({ view: 'customer', checkout: result });
    if (workspace && workspace !== sampleWorkspace && merchantId) query.set('merchant', merchantId);
    response.writeHead(303, { Location: `/?${query}` });
    response.end();
  }

  async function handle(request, response) {
    headers(response);
    if (request.headers.host !== new URL(origin).host) {
      // Canonicalize only known loopback page loads; API origin checks stay strict.
      if (request.method === 'GET' && ['localhost:45454', '127.0.0.1:45454'].includes(request.headers.host)
        && (request.url === '/' || request.url?.startsWith('/?') || request.url?.startsWith('/checkout/return?'))) {
        response.writeHead(303, { Location: `${origin}${request.url}` });
        return response.end();
      }
      throw new HttpError(403, `Open Bilt Pulse at ${origin}.`);
    }
    const url = new URL(request.url, origin);
    const path = url.pathname;
    if (request.method === 'GET' && path === '/checkout/return') return checkoutReturn(request, response, url);
    const merchantDirectory = merchantDirectories.get(path);
    if (request.method === 'GET' && path === '/api/locations/search') {
      const query = url.searchParams.get('q')?.trim() ?? '';
      if (query.length < 3 || query.length > 100) throw new HttpError(400, 'Enter 3 to 100 characters to search locations.');
      if (!config.googleKey) throw new HttpError(503, 'Location search is unavailable.');
      const session = sessionFor(request, response);
      throttle(session, 'location-search', 300, 'Please wait a moment before searching again.');
      try {
        return json(response, 200, { locations: await searchNycPlaces(query, {
          key: config.googleKey, fetcher: outbound, signal: AbortSignal.timeout(6000),
        }) });
      } catch {
        throw new HttpError(502, 'Location search is unavailable. Try again.');
      }
    }
    if (request.method === 'GET' && path === '/api/merchants/research') {
      const session = sessionFor(request, response, false);
      if (!session?.member) throw new HttpError(401, 'Connect Bilt to research your nearby shops.');
      return json(response, 200, { ready: research.ready, googleReady: research.googleReady,
        ...(researchJobs.get(session) ?? { status: 'idle', completed: 0, total: 0, shops: [] }) });
    }
    if (request.method === 'GET' && merchantDirectory) {
      const session = sessionFor(request, response, false);
      const reads = session && directoryReads.get(session);
      const existing = reads?.get(merchantDirectory);
      if (url.searchParams.get('refresh') === '1' && existing && !existing.pending) existing.until = 0;
      const result = getMerchantDirectory(merchantDirectory, session, request.headers['sec-fetch-site']);
      if (url.searchParams.get('incremental') === '1' && session?.member
        && ['same-origin', 'none', undefined].includes(request.headers['sec-fetch-site'])) {
        const current = directoryReads.get(session)?.get(merchantDirectory);
        if (current?.pending) {
          void result.catch(() => {});
          const visible = current.value ?? current.progress ?? merchantDirectory.fallback('loading');
          return json(response, 200, { ...visible, loading: true });
        }
      }
      return json(response, 200, await result);
    }
    const merchantId = url.searchParams.get('merchant');
    const workspace = merchantId === null ? primary : workspaces.get(merchantId);
    if (!workspace && path.startsWith('/api/')) throw new HttpError(404, 'This merchant workspace is unavailable.');
    if (request.method === 'GET' && path === '/' && !workspace) {
      response.writeHead(303, { Location: url.searchParams.get('view') === 'customer' ? '/?view=customer' : '/' });
      return response.end();
    }
    const { store, baseline } = workspace ?? primary;
    if (request.method === 'GET' && /^\/[a-z0-9][a-z0-9-]{0,80}\.webp$/.test(path)) {
      let data;
      try { data = await readFile(new URL(`./public${path}`, import.meta.url)); }
      catch { throw new HttpError(404, 'Menu photo not found.'); }
      response.writeHead(200, { 'Content-Type': 'image/webp' });
      return response.end(data);
    }
    const menuImage = /^\/menu-images\/([a-f0-9]{64}\.(jpg|png|webp))$/.exec(path);
    if (request.method === 'GET' && menuImage) {
      let data;
      try { data = await readFile(resolve(imageDirectory, menuImage[1])); }
      catch { throw new HttpError(404, 'Menu image not found.'); }
      response.writeHead(200, { 'Content-Type': menuImage[2] === 'jpg' ? 'image/jpeg' : `image/${menuImage[2]}` });
      return response.end(data);
    }
    if (request.method === 'GET' && path === '/maps/neighborhood/') {
      let data;
      try { data = await readFile(new URL('./web/dist/neighborhood/index.html', import.meta.url)); }
      catch { throw new HttpError(503, 'The neighborhood map build is unavailable.'); }
      response.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'");
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return response.end(data);
    }
    const mapAsset = /^\/maps\/assets\/([\w-]+\.(js|css))$/.exec(path);
    if (request.method === 'GET' && mapAsset) {
      let data;
      try { data = await readFile(new URL(`./web/dist/assets/${mapAsset[1]}`, import.meta.url)); }
      catch { throw new HttpError(404, 'Map asset not found.'); }
      response.writeHead(200, { 'Content-Type': mapAsset[2] === 'js' ? 'text/javascript' : 'text/css' });
      return response.end(data);
    }
    if (request.method === 'GET' && files.has(path)) {
      const [file, type] = files.get(path);
      let data;
      try { data = await readFile(new URL(`./public/${file}`, import.meta.url)); }
      catch { throw new HttpError(404, 'File not found.'); }
      response.writeHead(200, { 'Content-Type': type });
      return response.end(data);
    }
    if (request.method === 'GET' && path === '/callback') {
      let result = 'connected';
      let reason;
      const session = sessionFor(request, response, false);
      const returnTo = session?.oauthMerchant;
      const returnToAnalytics = session?.oauthAnalytics === true;
      try {
        if (!memberEnabled) throw new HttpError(403, 'Bilt member sign-in is disabled.');
        await finishMemberConnect(session, origin, url.searchParams);
        void getMerchantDirectory(merchantDirectories.get('/api/merchants/bilt-hq'), session, 'same-origin').catch(() => {});
      } catch (error) {
        result = 'error';
        reason = !session || error.status === 403 ? 'expired' : error.status === 400 ? 'cancelled' : 'unavailable';
      }
      const query = new URLSearchParams({ view: returnToAnalytics ? 'merchant' : 'customer', bilt: result });
      if (returnToAnalytics) query.set('panel', 'analytics');
      if (reason) query.set('bilt_reason', reason);
      if (returnTo && returnTo !== primary.id) query.set('merchant', returnTo);
      response.writeHead(303, { Location: `/?${query}` });
      return response.end();
    }
    if (request.method === 'GET' && path === '/api/state') {
      return json(response, 200, state(sessionFor(request, response), workspace, url.searchParams.get('offer')));
    }
    if (request.method === 'GET' && path === '/api/customer/transactions') {
      const session = sessionFor(request, response, false);
      const transactions = session ? [...workspaces.values(), ...(sampleWorkspace ? [sampleWorkspace] : [])]
        .flatMap(({ store }) => store.transactions(session.customer))
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)).slice(0, 10) : [];
      return json(response, 200, { transactions });
    }
    if (request.method === 'GET' && path === '/api/merchant/orders.csv') {
      requireMerchant(sessionFor(request, response, false));
      response.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${workspace.id}-orders.csv"` });
      return response.end(ordersCsv(workspace.insights, workspace.menu ?? [workspace.product]));
    }
    if (request.method === 'GET' && path === '/api/merchant/transactions') {
      requireMerchant(sessionFor(request, response, false));
      // ?date=YYYY-MM-DD for one business day; without it, the whole record.
      const date = url.searchParams.get('date');
      if (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(422, 'Use date=YYYY-MM-DD.');
      const record = [...workspace.store.merchantTransactions(), ...transactionRecord(workspace.insights, workspace.menu ?? [workspace.product])];
      const rows = date ? record.filter((t) => t.local_date === date) : record;
      return json(response, 200, { merchant: workspace.product.merchant, count: rows.length, transactions: rows });
    }
    if (request.method === 'GET' && path === '/api/merchant/events') {
      requireMerchant(sessionFor(request, response, false));
      const since = Number(url.searchParams.get('since') ?? 0);
      if (!Number.isSafeInteger(since) || since < 0) throw new HttpError(422, 'Choose a valid event time.');
      return json(response, 200, { events: workspace.store.merchantEvents(since) });
    }
    if (request.method === 'GET' && path === '/api/merchant/scrape-list') {
      requireMerchant(sessionFor(request, response, false));
      const center = workspace.location ?? workspace.product;
      return json(response, 200, {
        center: { lat: center.lat, lng: center.lng, address: workspace.location?.address ?? null },
        radiusMiles: workspace.analyticsRadius,
        rowFormat: { store_name: 'string', store_id: 'string', store_address: 'string', item_name: 'string', price: 'dollars', search: 'one of items[].search', source: 'grubhub, doordash, ...' },
        items: scrapeList(workspace.menu ?? [workspace.product]),
      });
    }
    if (request.method === 'GET' && path === '/api/merchant/analytics') {
      const session = sessionFor(request, response, false);
      requireMerchant(session);
      const radius = analyticsRadius(workspace, url.searchParams.get('radius'));
      const center = workspace.location ?? workspace.product;
      return json(response, 200, {
        merchantId: workspace.id, merchants, merchant: workspace.product.merchant, mode,
        location: { lat: center.lat, lng: center.lng, address: workspace.location?.address ?? null },
        radiusMiles: radius,
        analytics: workspaceAnalytics(workspace, radius),
        pulse: workspace.store.analytics(),
        ...listCompetitors(workspace.insights),
        competitorsSimulated: Boolean(workspace.insights.prepare("SELECT 1 FROM competitors WHERE source = 'simulated' LIMIT 1").get()),
        stringReady: Boolean(config.stringKey), modelReady: Boolean(config.llm), chatReady: Boolean(config.groq), model: config.llm?.model ?? null,
      });
    }
    if (request.method !== 'POST' || !path.startsWith('/api/')) throw new HttpError(404, 'Page not found.');
    if (request.headers.origin !== origin) throw new HttpError(403, 'This request must come from Bilt Pulse.');
    // Scrape imports carry up to a few thousand rows. Every other request stays under 8 KB.
    const input = await readBody(request, path === '/api/merchant/competitors/import' ? 1_000_000 : path === '/api/merchant/chat' ? 32_768 : 8192);
    if (['/api/claims/demo-complete', '/api/checkout/open', '/api/checkout/status'].includes(path)
      && (typeof input.id !== 'string' || !input.id || Object.keys(input).length !== 1)) {
      throw new HttpError(400, 'Send only the reservation ID. Enter test card details on Bilt’s staging checkout page.');
    }
    const session = sessionFor(request, response);
    let extra = {};
    if (path === '/api/routes/compare') {
      if (session.routeRunning) throw new HttpError(429, 'A route comparison is already running. Try again shortly.');
      throttle(session, 'routeComparison', 1000, 'Wait a moment before checking another route.');
      session.routeRunning = true;
      try { return json(response, 200, await googleRoutes(input)); }
      finally { session.routeRunning = false; }
    } else if (path === '/api/merchants/research') {
      if (!session.member) throw new HttpError(401, 'Connect Bilt to import nearby shops.');
      if (!research.ready && !research.googleReady) throw new HttpError(501, 'Set STRING_API_KEY for public menus and photos, or GOOGLE_MAPS_API_KEY for Google Maps links.');
      const previous = researchJobs.get(session);
      if (previous?.status === 'running') return json(response, 200, previous);
      const job = { status: 'running', completed: 0, total: 0, shops: [] };
      researchJobs.set(session, job);
      const connection = session.memberConnection;
      void (async () => {
        const directory = await getMerchantDirectory(merchantDirectories.get('/api/merchants/bilt-hq'), session, request.headers['sec-fetch-site']);
        const shops = directory.merchants.filter((shop) => shop.source === 'bilt_mcp').slice(0, 2000);
        job.total = shops.length;
        const current = () => Boolean(session.member && session.memberConnection === connection);
        const results = await researchShopsTogether(shops, research.research, current, (completed) => { job.completed = completed; });
        if (!results) { job.status = 'cancelled'; return; }
        job.shops = results;
        job.status = directory.biltStatus === 'ok' ? 'complete' : 'partial';
      })().catch(() => { job.status = 'unavailable'; });
      return json(response, 202, job);
    } else if (path === '/api/merchant/access') {
      if (config.merchantCode && (session.lastAccessAttempt ?? 0) > Date.now() - 1000) throw new HttpError(429, 'Wait a moment before trying again.');
      session.lastAccessAttempt = Date.now();
      if (config.merchantCode && !sameCode(config.merchantCode, input.code)) throw new HttpError(403, 'The merchant access code is incorrect.');
      session.merchant = true;
    } else if (['/api/merchant/publish', '/api/merchant/relaunch', '/api/merchant/end', '/api/merchant/delete'].includes(path)) {
      if (!session.merchant) throw new HttpError(403, 'Merchant access is required.');
      if (path.endsWith('/publish')) store.publish(input, undefined, workspace.location);
      else if (path.endsWith('/relaunch')) store.publish(input, input.id ?? null, workspace.location);
      else if (path.endsWith('/end')) store.end(input.id);
      else store.deleteOffer(input.id);
    } else if (path === '/api/merchant/edit-discount') {
      requireMerchant(session);
      store.editDiscount(input.replaces, input.items, workspace.location);
    } else if (path === '/api/merchant/chat') {
      requireMerchant(session);
      if (!config.groq) throw new HttpError(503, 'The assistant is not configured.');
      throttle(session, 'chat', 1500, 'Wait a moment before asking again.');
      return json(response, 200, await askGroq(config.groq, input, outbound));
    } else if (path === '/api/merchant/insights') {
      requireMerchant(session);
      throttle(session, 'insights', 5000, 'Wait a moment before asking again.');
      return json(response, 200, await recommendations(workspace, analyticsRadius(workspace, input.radius), session));
    } else if (path.startsWith('/api/merchant/competitors/')) {
      requireMerchant(session);
      const action = path.slice('/api/merchant/competitors/'.length);
      if (action === 'add') addCompetitor(workspace.insights, input);
      else if (action === 'remove') removeCompetitor(workspace.insights, input.id);
      else if (action === 'match') setMatch(workspace.insights, input.sku, input.competitorItemId, input.status);
      else if (action === 'import') {
        const center = workspace.location ?? workspace.product;
        const records = Array.isArray(input.records) ? input.records : null;
        const result = await importScrape(workspace.insights, records, {
          center, list: scrapeList(workspace.menu ?? [workspace.product]), menu: workspace.menu ?? [workspace.product], fetcher: outbound,
        });
        workspace.insightsCache = null;
        return json(response, 200, { import: result, ...listCompetitors(workspace.insights) });
      } else if (action === 'discover') {
        throttle(session, 'discover', 60_000, 'The area was just searched. Try again in a minute.');
        const radius = analyticsRadius(workspace, input.radius ?? workspace.analyticsRadius);
        // The business GPS fix can be sent as { lat, lng }. Otherwise the workspace location is the center.
        const gps = gpsPoint(input);
        const center = gps ?? workspace.location ?? workspace.product;
        const near = gps ? `${gps.lat.toFixed(5)},${gps.lng.toFixed(5)}` : workspace.location?.address ?? `${center.lat},${center.lng}`;
        const kind = cleanText(input.query, 60) || (workspace.profile === 'dinner' ? 'restaurants' : 'coffee shops');
        const discovery = await discoverCompetitors(workspace.insights, {
          center, radiusMeters: radius * MILE_M, query: `${kind} near ${near}`, merchantName: workspace.product.merchant,
          key: config.stringKey, fetcher: outbound,
        });
        workspace.analyticsRadius = radius;
        if (input.fetchMenus !== false && discovery.kept) {
          await refreshCompetitors(workspace.insights, workspace.menu ?? [workspace.product], config.stringKey, { fetcher: outbound });
        }
        workspace.insightsCache = null;
        return json(response, 200, { radiusMiles: radius, discovery, ...listCompetitors(workspace.insights) });
      } else if (action === 'refresh') {
        throttle(session, 'competitors', 30_000, 'Competitor menus were just fetched. Try again in 30 seconds.');
        await refreshCompetitors(workspace.insights, workspace.menu ?? [workspace.product], config.stringKey, { fetcher: outbound });
      } else throw new HttpError(404, 'This action is unavailable.');
      workspace.insightsCache = null;
      return json(response, 200, listCompetitors(workspace.insights));
    } else if (path === '/api/merchant/reset-demo' && mode === 'demo') {
      if (config.merchantCode && !session.merchant) throw new HttpError(403, 'Merchant access is required.');
      if (input.resetVersion !== demoResetVersion) throw new HttpError(409, 'The demo has changed. Try again.');
      resetDemoWorkspaces([...workspaces.values()]);
      for (const visitor of sessions.values()) {
        delete visitor.location;
        delete visitor.discoveryRadius;
        delete visitor.demoDiscoveryOff;
      }
      demoResetVersion = randomBytes(12).toString('base64url');
    } else if (path === '/api/discovery') {
      setLocation(session, workspace, input);
    } else if (path === '/api/discovery/radius') {
      setDiscoveryRadius(session, input.radius);
    } else if (path === '/api/discovery/stop') {
      delete session.location;
      session.demoDiscoveryOff = true;
    } else if (path === '/api/claims') {
      store.reserve(input.id, session.customer, customerLocation(session, workspace), input.afterClaimId);
    } else if (path === '/api/claims/cart') {
      store.reserveCart(input.items, session.customer, customerLocation(session, workspace));
    } else if (path === '/api/claims/demo-complete' && mode === 'demo' && !checkout) {
      store.completeDemo(input.id, session.customer);
    } else if (path === '/api/claims/nearby') {
      store.nearby(input.id, session.customer);
    } else if (path === '/api/member/connect' && memberEnabled) {
      extra = { redirect: startMemberConnect(session, origin) };
      session.oauthMerchant = workspace.id;
      session.oauthAnalytics = input.returnTo === 'merchant-analytics' && session.merchant;
    } else if (path === '/api/member/disconnect' && memberEnabled) {
      directoryReads.delete(session);
      delete session.checkedOffers;
      delete session.benefitRead;
      delete session.member;
      delete session.memberConnection;
      session.onMemberChange();
      delete session.oauth;
      delete session.oauthExchange;
      delete session.oauthMerchant;
      delete session.oauthAnalytics;
    } else if (path === '/api/member/restaurant' && memberEnabled && baseline) {
      if (!session.member) throw new HttpError(401, 'Connect Bilt to look up the café.');
      if (session.restaurantLookupRunning || (session.lastRestaurantLookup ?? 0) > Date.now() - 3000) {
        throw new HttpError(429, 'Wait a moment before checking the café again.');
      }
      session.restaurantLookupRunning = true;
      session.lastRestaurantLookup = Date.now();
      const connection = session.memberConnection;
      try {
        let restaurant = null;
        for (const name of [baseline.name, ...(baseline.listingAliases ?? [])]) {
          const payload = await lookupBiltRestaurant(session, baseline, name);
          if (!session.member || connection !== session.memberConnection) throw new HttpError(401, 'Bilt connection changed. Check again.');
          restaurant = matchBiltRestaurant(payload, baseline);
          if (restaurant) break;
        }
        if (restaurant?.coordinates) {
          workspace.location = { ...baseline, ...restaurant.coordinates, gpsSource: 'Bilt Member MCP' };
        }
        extra = { biltRestaurant: restaurant };
      } finally {
        delete session.restaurantLookupRunning;
      }
    } else if (path === '/api/member/offers' && memberEnabled) {
      extra = { memberOffers: await getMemberBenefits(session) };
    } else if (memberEnabled && ['/api/member/points', '/api/member/card-limit'].includes(path)) {
      if (!session.member) throw new HttpError(401, 'Connect your Bilt account to view this information.');
      const isPoints = path === '/api/member/points';
      session.privateReads ??= new Map();
      const previous = session.privateReads.get(path);
      if (previous?.running || (previous?.started ?? 0) > Date.now() - 3000) {
        throw new HttpError(429, 'Wait a moment before checking again.');
      }
      const read = { running: true, started: Date.now() };
      session.privateReads.set(path, read);
      try {
        const connection = session.memberConnection;
        const value = await (isPoints ? memberPointsCheck(session) : memberCardLimitCheck(session));
        if (!session.member || connection !== session.memberConnection) {
          throw new HttpError(401, 'The Bilt account connection changed. Check again.');
        }
        return json(response, 200, isPoints ? { pointsBalance: value } : { creditLimitCents: value });
      } finally {
        read.running = false;
      }
    } else if (path === '/api/checkout/sample/open' && sampleWorkspace) {
      const lines = sampleCartLines(input);
      throttle(session, 'sampleCheckoutOpen', 2500, 'Wait a moment before opening Bilt again.');
      const id = sampleWorkspace.store.reserveSampleCart(session.customer, lines);
      const redirect = await openCheckout(sampleWorkspace, session, id);
      const key = visitorKey(request);
      if (redirect && key) keepVisitorCookie(response, key, session);
      return json(response, 200, { redirect, sampleOrder: sampleOrder(session.customer) });
    } else if (path === '/api/checkout/sample/check' && sampleWorkspace) {
      if (typeof input.id !== 'string' || Object.keys(input).length !== 1) throw new HttpError(400, 'Send only the reservation ID.');
      throttle(session, 'sampleCheckoutRead', 2500, 'Wait a moment before checking again.');
      const { claim } = sampleWorkspace.store.readClaim(input.id, session.customer);
      const redirect = claim.status === 'held' ? await openCheckout(sampleWorkspace, session, claim.id) : null;
      if (claim.status === 'checkout') await updateCheckout(sampleWorkspace.store, claim);
      const key = visitorKey(request);
      if (redirect && key) keepVisitorCookie(response, key, session);
      return json(response, 200, { redirect, checkoutStatus: sampleWorkspace.store.readClaim(input.id, session.customer).claim.status });
    } else if (path === '/api/checkout/open' && checkout) {
      const redirect = await openCheckout(workspace, session, input.id);
      const key = visitorKey(request);
      if (redirect && key) keepVisitorCookie(response, key, session);
      extra = { redirect, checkoutStatus: store.readClaim(input.id, session.customer).claim.status };
    } else if (path === '/api/checkout/status' && checkout) {
      if ((session.lastCheckoutRead ?? 0) > Date.now() - 2500) throw new HttpError(429, 'Wait a moment before checking again.');
      session.lastCheckoutRead = Date.now();
      const { claim } = store.readClaim(input.id, session.customer);
      await updateCheckout(store, claim);
      extra = { checkoutStatus: store.readClaim(input.id, session.customer).claim.status };
    } else if (path === '/api/merchant/reconcile' && checkout) {
      if (!session.merchant) throw new HttpError(403, 'Merchant access is required.');
      if ((session.lastCheckoutRead ?? 0) > Date.now() - 2500) throw new HttpError(429, 'Wait a moment before checking again.');
      session.lastCheckoutRead = Date.now();
      const pending = store.pendingCheckouts();
      const start = (session.reconcileOffset ?? 0) % Math.max(1, pending.length);
      session.reconcileOffset = start + 5 < pending.length ? start + 5 : 0;
      const results = await Promise.allSettled(pending.slice(start, start + 5).map(({ claim }) => updateCheckout(store, claim)));
      if (results.some((result) => result.status === 'rejected')) {
        throw new HttpError(502, 'Some staging checkouts could not be verified. Try again shortly.');
      }
    } else {
      throw new HttpError(404, 'This action is unavailable in the current mode.');
    }
    return json(response, 200, { ...state(session, workspace, url.searchParams.get('offer')), ...extra });
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error) => {
      if (response.headersSent) return response.end();
      const status = error instanceof HttpError ? error.status : 502;
      if (!(error instanceof HttpError)) console.error('Request failed:', error.name, error.cause?.code ?? '');
      json(response, status, { error: error instanceof HttpError ? error.message : 'The request could not be completed. Try again.' });
    });
  });
  server.once('close', () => {
    clearInterval(cleanup);
    sampleWorkspace?.store.close();
    for (const workspace of workspaces.values()) {
      workspace.store.close();
      workspace.insights.close();
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const config = readConfig(process.env);
    const server = createPulseServer(config);
    server.on('error', (error) => {
      console.error(`Could not start Bilt Pulse on ${config.origin} (${error.code ?? error.name}).`);
      process.exitCode = 1;
    });
    server.listen(45454, '127.0.0.1', () => console.log(`Bilt Pulse is at ${config.origin} (${config.mode} mode)`));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
