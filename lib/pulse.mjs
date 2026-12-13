import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const mile = 1609.344;
export const locationLifetime = 5 * 60_000;
const holdLifetime = 10 * 60_000;
const triggers = ['Slow foot traffic', 'Extra inventory', 'Open capacity'];
// Public Bilt staging test card. The local simulator never sends it to a payment provider.
const demoCard = Object.freeze({
  brand: 'Mastercard',
  cardholderName: 'John Smith',
  number: '5555444433331111',
  expiry: '03/30',
  cvc: '737',
  postalCode: '10011',
});

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function distanceMeters(from, to) {
  const rad = Math.PI / 180;
  const latitude = Math.sin((to.lat - from.lat) * rad / 2);
  const longitude = Math.sin((to.lng - from.lng) * rad / 2);
  const h = latitude ** 2 + Math.cos(from.lat * rad) * Math.cos(to.lat * rad) * longitude ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

function integer(value, minimum, maximum, label) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new HttpError(422, `${label} must be between ${minimum} and ${maximum}.`);
  }
  return value;
}

const claimsSchema = `
  CREATE TABLE IF NOT EXISTS claims (
    id TEXT PRIMARY KEY,
    offer_id TEXT NOT NULL REFERENCES offers(id),
    customer TEXT NOT NULL,
    expires INTEGER NOT NULL,
    status TEXT NOT NULL,
    external_id TEXT UNIQUE,
    checkout_request TEXT,
    completed_at INTEGER,
    demo_card_last4 TEXT
  );
`;

export function quote(product, discount) {
  const price = product.price - Math.round(product.price * discount / 100);
  return { price, savings: product.price - price, contribution: price - product.cost };
}

export function openStore(path, defaultProduct, mode, clock = Date.now, menu = [defaultProduct]) {
  const db = new DatabaseSync(path);
  const products = new Map(menu.map((item) => [item.sku, item]));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS offers (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      trigger TEXT NOT NULL,
      product TEXT NOT NULL,
      price INTEGER NOT NULL,
      original INTEGER NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      radius REAL NOT NULL,
      expires INTEGER NOT NULL,
      ended INTEGER NOT NULL DEFAULT 0,
      created INTEGER NOT NULL,
      discount INTEGER,
      deleted_at INTEGER
    );

    ${claimsSchema}

    CREATE TABLE IF NOT EXISTS visitors (
      digest TEXT PRIMARY KEY,
      customer TEXT NOT NULL,
      expires INTEGER NOT NULL
    );
  `);

  const latest = () => db.prepare('SELECT * FROM offers WHERE mode = ? ORDER BY rowid DESC LIMIT 1').get(mode);
  const activeOffers = (now) => db.prepare(`
    SELECT * FROM offers WHERE mode = ? AND deleted_at IS NULL AND ended = 0 AND expires > ?
    ORDER BY rowid DESC
  `).all(mode, now);
  const offerById = (id) => db.prepare('SELECT * FROM offers WHERE id = ? AND mode = ?').get(id, mode);
  const claimFor = (offerId, customer) => db.prepare(
    'SELECT * FROM claims WHERE offer_id = ? AND customer = ? ORDER BY rowid DESC LIMIT 1',
  ).get(offerId, customer);
  const completedClaimFor = (offerId, customer) => db.prepare(
    "SELECT * FROM claims WHERE offer_id = ? AND customer = ? AND status = 'completed' ORDER BY rowid DESC LIMIT 1",
  ).get(offerId, customer);
  const transaction = (action) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  transaction(() => {
    const columns = db.prepare('PRAGMA table_info(claims)').all();
    if (!columns.some((column) => column.name === 'completed_at')) {
      db.exec('ALTER TABLE claims ADD COLUMN completed_at INTEGER');
    }
    if (!columns.some((column) => column.name === 'demo_card_last4')) {
      db.exec('ALTER TABLE claims ADD COLUMN demo_card_last4 TEXT');
    }
    const legacy = db.prepare(`
      SELECT 1 FROM pragma_index_list('claims') AS idx
      WHERE idx.origin = 'u' AND
        (SELECT group_concat(name) FROM pragma_index_info(idx.name)) = 'offer_id,customer'
    `).get();
    if (legacy) {
      db.exec(`
        ALTER TABLE claims RENAME TO claims_legacy;
        ${claimsSchema}
        INSERT INTO claims (rowid, id, offer_id, customer, expires, status, external_id, checkout_request, completed_at, demo_card_last4)
          SELECT rowid, id, offer_id, customer, expires, status, external_id, checkout_request, completed_at, demo_card_last4 FROM claims_legacy;
        DROP TABLE claims_legacy;
      `);
    }
    db.exec('CREATE INDEX IF NOT EXISTS claims_offer_customer ON claims(offer_id, customer)');
    const offers = db.prepare('PRAGMA table_info(offers)').all();
    if (!offers.some((column) => column.name === 'discount')) db.exec('ALTER TABLE offers ADD COLUMN discount INTEGER');
    if (!offers.some((column) => column.name === 'deleted_at')) db.exec('ALTER TABLE offers ADD COLUMN deleted_at INTEGER');
  });

  function stats(offerId, now) {
    const counts = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed,
        COALESCE(SUM(CASE WHEN status = 'checkout' OR (status = 'held' AND expires > ?) THEN 1 ELSE 0 END), 0) AS held
      FROM claims WHERE offer_id = ?
    `).get(now, offerId);
    return counts;
  }

  function summary(offer, now) {
    if (!offer) return null;
    const { held, completed } = stats(offer.id, now);
    const available = offer.quantity - held - completed;
    let status = 'live';
    if (offer.ended || offer.deleted_at !== null) status = 'ended';
    else if (offer.expires <= now) status = 'expired';
    else if (completed === offer.quantity) status = 'sold_out';

    return {
      id: offer.id, trigger: offer.trigger, product: JSON.parse(offer.product), price: offer.price,
      original: offer.original, quantity: offer.quantity, radius: offer.radius, expires: offer.expires,
      discount: offer.discount ?? Math.round((offer.original - offer.price) * 100 / offer.original),
      minutes: (offer.expires - offer.created) / 60_000,
      available, held, completed, status,
    };
  }

  function distanceFor(offer, location, now) {
    if (!location || location.updated + locationLifetime <= now) return null;
    const distance = distanceMeters(location, offer.product);
    const radius = Math.min(location.radius, offer.radius) * mile;
    return distance + location.accuracy <= radius ? distance : null;
  }

  function remainingOfferCapacity(product, now, replacementId) {
    const allocated = db.prepare(`
      SELECT COUNT(*) AS count FROM claims JOIN offers ON offers.id = claims.offer_id
      WHERE offers.mode = ? AND json_extract(offers.product, '$.sku') = ?
        AND (claims.status IN ('checkout', 'completed') OR (claims.status = 'held' AND claims.expires > ?))
    `).get(mode, product.sku, now).count;
    const advertised = activeOffers(now)
      .filter((offer) => offer.id !== replacementId && JSON.parse(offer.product).sku === product.sku)
      .reduce((count, offer) => count + summary(offer, now).available, 0);
    return Math.max(0, product.inventory - allocated - advertised);
  }

  function publish(input, replacementId, location) {
    const now = clock();
    const product = products.get(input.sku ?? defaultProduct.sku);
    if (!product) throw new HttpError(422, 'Choose an item on the menu.');
    if (!triggers.includes(input.trigger)) throw new HttpError(422, 'Choose a business condition.');
    const discount = integer(input.discount, 0, product.maxDiscount, 'Discount');
    const quantity = integer(input.quantity, 1, product.inventory, 'Offer quantity');
    const minutes = integer(input.minutes, 5, 120, 'Duration');
    const radius = Number(input.radius);
    if (![0.25, 0.5, 1].includes(radius)) throw new HttpError(422, 'Choose an offer radius.');
    const { price, contribution } = quote(product, discount);
    if (price <= 0 || contribution < product.minimumContribution) {
      throw new HttpError(422, 'The price would fall under the minimum contribution per item.');
    }
    return transaction(() => {
      const previous = replacementId === undefined ? null : offerById(replacementId);
      if (replacementId !== undefined) {
        if (!previous || previous.deleted_at !== null || previous.id !== replacementId) {
          throw new HttpError(409, 'The offer changed. Choose the current offer to relaunch.');
        }
      }
      const remaining = remainingOfferCapacity(product, now, replacementId);
      if (quantity > remaining) {
        throw new HttpError(422, `Only ${Math.max(0, remaining)} items remain after existing orders and reservations.`);
      }
      if (replacementId !== undefined) {
        db.prepare('UPDATE offers SET ended = 1, deleted_at = ? WHERE id = ?').run(now, replacementId);
      }
      const id = randomUUID();
      db.prepare(`
        INSERT INTO offers (id, mode, trigger, product, price, original, quantity, radius, expires, created, discount)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, mode, input.trigger, JSON.stringify(location ? { ...product, lat: location.lat, lng: location.lng } : product),
        price, product.price, quantity, radius, now + minutes * 60_000, now, discount,
      );
      return id;
    });
  }

  function end(id) {
    if (!db.prepare('UPDATE offers SET ended = 1 WHERE id = ? AND mode = ? AND ended = 0').run(id, mode).changes) {
      throw new HttpError(404, 'This offer is no longer active.');
    }
  }

  function deleteOffer(id) {
    transaction(() => {
      const previous = offerById(id);
      if (!previous || previous.id !== id || previous.deleted_at !== null) {
        throw new HttpError(409, 'The offer changed. Choose the current offer to delete.');
      }
      db.prepare('UPDATE offers SET ended = 1, deleted_at = ? WHERE id = ?').run(clock(), id);
    });
  }

  function resetDemo(resetNext) {
    if (mode !== 'demo') throw new HttpError(404, 'Demo reset is only available in local demo mode.');
    transaction(() => {
      db.prepare('DELETE FROM claims WHERE offer_id IN (SELECT id FROM offers WHERE mode = ?)').run(mode);
      db.prepare('DELETE FROM offers WHERE mode = ?').run(mode);
      resetNext?.();
    });
  }

  function openReservation(customer, now) {
    return db.prepare(`
      SELECT claims.* FROM claims JOIN offers ON offers.id = claims.offer_id
      WHERE offers.mode = ? AND claims.customer = ?
        AND (claims.status = 'checkout' OR (claims.status = 'held' AND claims.expires > ?))
      ORDER BY claims.rowid DESC LIMIT 1
    `).get(mode, customer, now);
  }

  function customerView(customer, location, selectedId) {
    const now = clock();
    const reservation = openReservation(customer, now);
    const launches = activeOffers(now).map((row) => summary(row, now))
      .filter((offer) => offer.status === 'live')
      .map((offer) => {
        let availability = 'available';
        if (!offer.available) availability = 'fully_reserved';
        else if (!location) availability = 'discovery_off';
        else if (distanceFor(offer, location, now) === null) availability = 'out_of_range';
        else if (mode === 'staging' && completedClaimFor(offer.id, customer)) availability = 'purchased';
        return { offer, availability };
      });
    const offers = launches.filter(({ availability }) => availability === 'available').map(({ offer }) => offer);
    const selected = selectedId && offerById(selectedId);
    const receipt = selected && completedClaimFor(selected.id, customer) ? selected : latest();
    const offer = reservation ? summary(offerById(reservation.offer_id), now)
      : offers.find((item) => item.id === selectedId)
        ?? (receipt && completedClaimFor(receipt.id, customer) ? summary(receipt, now) : offers[0]);
    if (!offer) return { offer: null, claim: null, distance: null, offers, launches };
    const claim = reservation ?? completedClaimFor(offer.id, customer);
    const hasClaim = Boolean(reservation) || claim?.status === 'completed';
    const distance = distanceFor(offer, location, now);
    const available = offer.status === 'live' && distance !== null && offer.available > 0;
    return { offer: available || hasClaim ? offer : null, claim: hasClaim ? claim : null, distance, offers, launches };
  }

  function reserve(id, customer, location, afterClaimId) {
    return transaction(() => {
      const now = clock();
      const row = offerById(id);
      const offer = summary(row, now);
      if (!offer) throw new HttpError(409, 'This offer is no longer available.');
      const previous = claimFor(id, customer);
      if (previous && (previous.status === 'checkout' || (previous.status === 'held' && previous.expires > now))) {
        return previous;
      }
      const completed = completedClaimFor(id, customer);
      if (completed && (mode !== 'demo' || afterClaimId !== completed.id)) return completed;
      if (afterClaimId !== undefined && !completed) throw new HttpError(409, 'The previous purchase could not be matched.');
      if (row.deleted_at !== null) throw new HttpError(409, 'This offer is no longer available.');
      if (offer.status !== 'live') throw new HttpError(409, 'This offer has ended.');
      if (openReservation(customer, now)) throw new HttpError(409, 'Complete your existing reservation first.');
      if (distanceFor(offer, location, now) === null) throw new HttpError(403, 'Enable discovery and move within range of the offer.');
      if (offer.available <= 0) throw new HttpError(409, 'All remaining offers are currently reserved.');
      if (previous && previous.status !== 'completed') db.prepare('DELETE FROM claims WHERE id = ?').run(previous.id);
      db.prepare('INSERT INTO claims (id, offer_id, customer, expires, status) VALUES (?, ?, ?, ?, ?)').run(
        randomUUID(), id, customer, now + holdLifetime, 'held',
      );
      return claimFor(id, customer);
    });
  }

  function readClaim(id, customer) {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ? AND customer = ?').get(id, customer);
    const offer = claim && offerById(claim.offer_id);
    if (!offer) throw new HttpError(404, 'Reservation not found.');
    return { claim, offer: summary(offer, clock()) };
  }

  function completeDemo(id, customer) {
    if (mode !== 'demo') throw new HttpError(409, 'Simulated payment is only available in demo mode.');
    transaction(() => {
      const { claim } = readClaim(id, customer);
      const now = clock();
      if (claim.status === 'completed') return;
      if (claim.status !== 'held' || claim.expires <= now) throw new HttpError(409, 'This reservation has expired.');
      db.prepare("UPDATE claims SET status = 'completed', completed_at = ?, demo_card_last4 = ? WHERE id = ?")
        .run(now, demoCard.number.slice(-4), id);
    });
  }

  function startCheckout(id, customer, request) {
    const { claim } = readClaim(id, customer);
    if (claim.status === 'checkout') return JSON.parse(claim.checkout_request);
    if (claim.status !== 'held' || claim.expires <= clock()) throw new HttpError(409, 'This reservation has expired.');
    db.prepare("UPDATE claims SET status = 'checkout', checkout_request = ? WHERE id = ?").run(JSON.stringify(request), id);
    return request;
  }

  function attachCheckout(id, externalId) {
    const changed = db.prepare("UPDATE claims SET external_id = ? WHERE id = ? AND status = 'checkout' AND (external_id IS NULL OR external_id = ?)").run(externalId, id, externalId);
    if (!changed.changes) throw new HttpError(409, 'The checkout session could not be matched to this reservation.');
  }

  function finishCheckout(id, externalId, status) {
    const completedAt = status === 'completed' ? clock() : null;
    db.prepare("UPDATE claims SET status = ?, completed_at = ? WHERE id = ? AND external_id = ? AND status = 'checkout'").run(
      status, completedAt, id, externalId,
    );
  }

  function resumeHold(id) {
    db.prepare("UPDATE claims SET status = 'held', checkout_request = NULL WHERE id = ? AND status = 'checkout' AND external_id IS NULL").run(id);
  }

  function pendingCheckouts() {
    const now = clock();
    return db.prepare(`
      SELECT claims.* FROM claims JOIN offers ON offers.id = claims.offer_id
      WHERE offers.mode = ? AND claims.status = 'checkout' ORDER BY claims.rowid
    `).all(mode).map((claim) => ({ claim, offer: summary(offerById(claim.offer_id), now) }));
  }

  function transactions(customer) {
    return db.prepare(`
      SELECT json_extract(offers.product, '$.merchant') AS merchant,
        json_extract(offers.product, '$.name') AS item,
        offers.price AS amount, MAX(0, offers.original - offers.price) AS savings,
        claims.completed_at AS completedAt, claims.demo_card_last4 AS demoCardLast4
      FROM claims JOIN offers ON offers.id = claims.offer_id
      WHERE claims.customer = ? AND offers.mode = ? AND claims.status = 'completed'
      ORDER BY claims.completed_at DESC, claims.rowid DESC
      LIMIT 10
    `).all(customer, mode).map(({ demoCardLast4, ...order }) => demoCardLast4
      ? {
        ...order,
        paymentMethod: {
          brand: demoCard.brand, cardholderName: demoCard.cardholderName, last4: demoCardLast4, simulated: true,
        },
      }
      : order);
  }

  function analytics() {
    const totals = db.prepare(`
      SELECT
        COUNT(CASE WHEN claims.status = 'checkout' OR (claims.status = 'held' AND claims.expires > ?) THEN 1 END) AS reserved,
        COUNT(CASE WHEN claims.status = 'completed' THEN 1 END) AS completed,
        COALESCE(SUM(CASE WHEN claims.status = 'completed' THEN offers.price END), 0) AS sales
      FROM claims JOIN offers ON offers.id = claims.offer_id
      WHERE offers.mode = ?
    `).get(clock(), mode);
    const items = db.prepare(`
      SELECT json_extract(offers.product, '$.name') AS name, COUNT(*) AS orders, SUM(offers.price) AS sales
      FROM claims JOIN offers ON offers.id = claims.offer_id
      WHERE offers.mode = ? AND claims.status = 'completed'
      GROUP BY json_extract(offers.product, '$.sku'), name
      ORDER BY orders DESC, sales DESC, name
      LIMIT 5
    `).all(mode);
    return { ...totals, items };
  }

  return {
    publish, end, deleteOffer, resetDemo, reserve, customerView, readClaim, completeDemo, startCheckout, attachCheckout,
    offerCapacity: (sku) => products.has(sku) ? remainingOfferCapacity(products.get(sku), clock()) : 0,
    finishCheckout, resumeHold, pendingCheckouts, transactions, analytics,
    rememberVisitor: (digest, customer, expires) => {
      db.prepare('INSERT INTO visitors VALUES (?, ?, ?)').run(digest, customer, expires);
    },
    findVisitor: (digest, now) => db.prepare('SELECT customer, expires FROM visitors WHERE digest = ? AND expires > ?').get(digest, now),
    pruneVisitors: (now) => db.prepare('DELETE FROM visitors WHERE expires <= ?').run(now),
    merchantView: () => {
      const offer = latest();
      return offer?.deleted_at === null ? summary(offer, clock()) : null;
    },
    merchantOffers: () => db.prepare('SELECT * FROM offers WHERE mode = ? AND deleted_at IS NULL ORDER BY rowid DESC')
      .all(mode).map((offer) => summary(offer, clock())),
    close: () => db.close(),
  };
}
