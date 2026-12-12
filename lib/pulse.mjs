import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

export const mile = 1609.344;
export const locationLifetime = 5 * 60_000;
const holdLifetime = 10 * 60_000;
const triggers = ['Slow foot traffic', 'Extra inventory', 'Open capacity'];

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

export function quote(product, discount) {
  const price = product.price - Math.round(product.price * discount / 100);
  return { price, savings: product.price - price, contribution: price - product.cost };
}

export function openStore(path, product, mode, clock = Date.now) {
  const db = new DatabaseSync(path);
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
      created INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      offer_id TEXT NOT NULL REFERENCES offers(id),
      customer TEXT NOT NULL,
      expires INTEGER NOT NULL,
      status TEXT NOT NULL,
      external_id TEXT UNIQUE,
      checkout_request TEXT,
      completed_at INTEGER,
      UNIQUE (offer_id, customer)
    );

    CREATE TABLE IF NOT EXISTS visitors (
      digest TEXT PRIMARY KEY,
      customer TEXT NOT NULL,
      expires INTEGER NOT NULL
    );
  `);

  const latest = () => db.prepare('SELECT * FROM offers WHERE mode = ? ORDER BY rowid DESC LIMIT 1').get(mode);
  const claimFor = (offerId, customer) => db.prepare('SELECT * FROM claims WHERE offer_id = ? AND customer = ?').get(offerId, customer);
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
    if (offer.ended) status = 'ended';
    else if (offer.expires <= now) status = 'expired';
    else if (completed === offer.quantity) status = 'sold_out';

    return {
      id: offer.id, trigger: offer.trigger, product: JSON.parse(offer.product), price: offer.price,
      original: offer.original, quantity: offer.quantity, radius: offer.radius, expires: offer.expires,
      available, held, completed, status,
    };
  }

  function distanceFor(offer, location, now) {
    if (!location || location.updated + locationLifetime <= now) return null;
    const distance = distanceMeters(location, offer.product);
    const radius = Math.min(location.radius, offer.radius) * mile;
    return distance + location.accuracy <= radius ? distance : null;
  }

  function publish(input) {
    const now = clock();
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
      const previous = summary(latest(), now);
      if (previous?.status === 'live' || previous?.held > 0) {
        throw new HttpError(409, 'End the current offer and resolve its open reservations before publishing another.');
      }
      // A single seeded batch is shared by all campaigns in this workspace.
      const sold = db.prepare(`
        SELECT COUNT(*) AS count FROM claims JOIN offers ON offers.id = claims.offer_id
        WHERE offers.mode = ? AND claims.status = 'completed'
      `).get(mode).count;
      if (quantity > product.inventory - sold) {
        throw new HttpError(422, `Only ${product.inventory - sold} items remain in this batch.`);
      }
      const id = randomUUID();
      db.prepare('INSERT INTO offers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)').run(
        id, mode, input.trigger, JSON.stringify(product), price, product.price, quantity, radius, now + minutes * 60_000, now,
      );
      return id;
    });
  }

  function end(id) {
    if (!db.prepare('UPDATE offers SET ended = 1 WHERE id = ? AND mode = ? AND ended = 0').run(id, mode).changes) {
      throw new HttpError(404, 'This offer is no longer active.');
    }
  }

  function customerView(customer, location) {
    const now = clock();
    const offer = summary(latest(), now);
    if (!offer) return { offer: null, claim: null, distance: null };
    const claim = claimFor(offer.id, customer);
    const hasClaim = claim && (['checkout', 'completed'].includes(claim.status) || (claim.status === 'held' && claim.expires > now));
    const distance = distanceFor(offer, location, now);
    const available = offer.status === 'live' && distance !== null && offer.available > 0;
    return { offer: available || hasClaim ? offer : null, claim: hasClaim ? claim : null, distance };
  }

  function reserve(id, customer, location) {
    return transaction(() => {
      const now = clock();
      const offer = summary(latest(), now);
      if (!offer || offer.id !== id) throw new HttpError(409, 'This offer is no longer available.');
      const previous = claimFor(id, customer);
      if (previous && (['checkout', 'completed'].includes(previous.status) || (previous.status === 'held' && previous.expires > now))) {
        return previous;
      }
      if (offer.status !== 'live') throw new HttpError(409, 'This offer has ended.');
      if (distanceFor(offer, location, now) === null) throw new HttpError(403, 'Enable discovery and move within range of the offer.');
      if (offer.available <= 0) throw new HttpError(409, 'All remaining offers are currently reserved.');
      if (previous) db.prepare('DELETE FROM claims WHERE id = ?').run(previous.id);
      db.prepare('INSERT INTO claims (id, offer_id, customer, expires, status) VALUES (?, ?, ?, ?, ?)').run(
        randomUUID(), id, customer, now + holdLifetime, 'held',
      );
      return claimFor(id, customer);
    });
  }

  function readClaim(id, customer) {
    const claim = db.prepare('SELECT * FROM claims WHERE id = ? AND customer = ?').get(id, customer);
    const offer = claim && db.prepare('SELECT * FROM offers WHERE id = ? AND mode = ?').get(claim.offer_id, mode);
    if (!offer) throw new HttpError(404, 'Reservation not found.');
    return { claim, offer: summary(offer, clock()) };
  }

  function completeDemo(id, customer) {
    transaction(() => {
      const { claim } = readClaim(id, customer);
      const now = clock();
      if (claim.status === 'completed') return;
      if (claim.status !== 'held' || claim.expires <= now) throw new HttpError(409, 'This reservation has expired.');
      db.prepare("UPDATE claims SET status = 'completed', completed_at = ? WHERE id = ?").run(now, id);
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
    const offer = summary(latest(), clock());
    if (!offer) return [];
    return db.prepare("SELECT * FROM claims WHERE offer_id = ? AND status = 'checkout' ORDER BY rowid").all(offer.id)
      .map((claim) => ({ claim, offer }));
  }

  function transactions(customer) {
    return db.prepare(`
      SELECT json_extract(offers.product, '$.merchant') AS merchant,
        json_extract(offers.product, '$.name') AS item,
        offers.price AS amount, claims.completed_at AS completedAt
      FROM claims JOIN offers ON offers.id = claims.offer_id
      WHERE claims.customer = ? AND offers.mode = ? AND claims.status = 'completed'
      ORDER BY claims.completed_at DESC, claims.rowid DESC
      LIMIT 10
    `).all(customer, mode);
  }

  return {
    publish, end, reserve, customerView, readClaim, completeDemo, startCheckout, attachCheckout,
    finishCheckout, resumeHold, pendingCheckouts, transactions,
    rememberVisitor: (digest, customer, expires) => {
      db.prepare('INSERT INTO visitors VALUES (?, ?, ?)').run(digest, customer, expires);
    },
    findVisitor: (digest, now) => db.prepare('SELECT customer, expires FROM visitors WHERE digest = ? AND expires > ?').get(digest, now),
    pruneVisitors: (now) => db.prepare('DELETE FROM visitors WHERE expires <= ?').run(now),
    merchantView: () => summary(latest(), clock()),
    close: () => db.close(),
  };
}
