// Merchant analytics: order history, profit, slow hours, item performance and offer candidates.
// Every number shown to the merchant or sent to the model is computed here, never by the model.
import { DatabaseSync } from 'node:sqlite';

export const TIME_ZONE = 'America/New_York';
export const WINDOW_DAYS = 60;
export const MILE_M = 1609.344;
const DAY = 86_400_000;
const HOUR = 3_600_000;
const SLOW_RATIO = 0.65;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_OF = { weekday: [1, 2, 3, 4, 5], weekend: [0, 6] };
export const CHANNELS = ['in_store', 'pickup', 'delivery'];
export const PAYMENTS = ['card', 'mobile_wallet', 'cash', 'gift_card'];
// New York City sales tax. Applied to every ticket in the demo; tax is collected for the state, not revenue.
export const SALES_TAX = 0.08875;
// The simulated record ends at midnight New York time on Dec 13, 2026, so it is the same on every run.
export const DEMO_END = Date.parse('2026-12-13T05:00:00Z');
// Simulated third-party delivery commission, taken from the order subtotal.
export const DELIVERY_COMMISSION = 0.2;

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, weekday: 'short', hour: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** Weekday, hour and calendar date of a timestamp in the merchant's time zone. */
export function localParts(ts) {
  const parts = Object.fromEntries(partsFormat.formatToParts(ts).map((p) => [p.type, p.value]));
  return { dow: DAY_NAMES.indexOf(parts.weekday), hour: Number(parts.hour) % 24, date: `${parts.year}-${parts.month}-${parts.day}` };
}

export const dayType = (dow) => (dow === 0 || dow === 6 ? 'weekend' : 'weekday');
export const hourLabel = (h) => `${h % 12 || 12}${h < 12 || h === 24 ? 'am' : 'pm'}`;
const round1 = (n) => Math.round(n * 10) / 10;
const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);

/** Largest whole-percent discount that keeps the price above cost plus the minimum contribution. */
export function maxSafeDiscount(item) {
  for (let d = item.maxDiscount; d > 0; d--) {
    const price = item.price - Math.round(item.price * d / 100);
    if (price > 0 && price - item.cost >= item.minimumContribution) return d;
  }
  return 0;
}

// ---- Storage ----

export function openInsights(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  // The first version stored one line per order with no ticket. It only ever held simulated data.
  const legacy = db.prepare('PRAGMA table_info(orders)').all();
  if (legacy.some((c) => c.name === 'sku')) db.exec('DROP TABLE orders');
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      channel TEXT NOT NULL CHECK(channel IN ('in_store', 'pickup', 'delivery')),
      fees INTEGER NOT NULL DEFAULT 0 CHECK(fees >= 0),
      source TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS orders_at ON orders(at);
    CREATE TABLE IF NOT EXISTS order_items (
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      sku TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
      unit_cost INTEGER NOT NULL CHECK(unit_cost >= 0)
    );
    CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);
    CREATE TABLE IF NOT EXISTS staffing (
      dow INTEGER NOT NULL CHECK(dow BETWEEN 0 AND 6),
      hour INTEGER NOT NULL CHECK(hour BETWEEN 0 AND 23),
      staff INTEGER NOT NULL CHECK(staff >= 0),
      hourly_wage INTEGER NOT NULL CHECK(hourly_wage >= 0),
      PRIMARY KEY (dow, hour)
    );
    CREATE TABLE IF NOT EXISTS fixed_costs (
      name TEXT PRIMARY KEY,
      monthly INTEGER NOT NULL CHECK(monthly >= 0)
    );
    CREATE TABLE IF NOT EXISTS closed_days (
      date TEXT PRIMARY KEY,
      reason TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS competitors (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'new',
      error TEXT,
      fetched_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS competitor_items (
      id INTEGER PRIMARY KEY,
      competitor_id INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      fetched_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS item_matches (
      sku TEXT NOT NULL,
      competitor_item_id INTEGER NOT NULL REFERENCES competitor_items(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('suggested', 'confirmed', 'rejected')),
      score REAL NOT NULL,
      PRIMARY KEY (sku, competitor_item_id)
    );
  `);
  const columns = db.prepare('PRAGMA table_info(competitors)').all().map((c) => c.name);
  for (const [name, type] of [['address', 'TEXT'], ['lat', 'REAL'], ['lng', 'REAL'], ['distance_m', 'REAL'],
    ['rating', 'REAL'], ['website', 'TEXT'], ['menu_url', 'TEXT'], ['source', "TEXT NOT NULL DEFAULT 'manual'"], ['bilt_partner', 'INTEGER']]) {
    if (!columns.includes(name)) db.exec(`ALTER TABLE competitors ADD COLUMN ${name} ${type}`);
  }
  const orderColumns = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  for (const [name, type] of [['receipt', 'TEXT'], ['payment', "TEXT NOT NULL DEFAULT 'card'"], ['tax', 'INTEGER NOT NULL DEFAULT 0'],
    ['tip', 'INTEGER NOT NULL DEFAULT 0'], ['bilt_member', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!orderColumns.includes(name)) db.exec(`ALTER TABLE orders ADD COLUMN ${name} ${type}`);
  }
  const itemColumns = db.prepare('PRAGMA table_info(competitor_items)').all().map((c) => c.name);
  if (!itemColumns.includes('size')) db.exec('ALTER TABLE competitor_items ADD COLUMN size TEXT');
  return db;
}

// ---- Simulated order history for the local demo ----

// Seeded so every rehearsal shows the same history.
function random(seed) {
  let s = 0;
  for (const c of seed) s = (Math.imul(s, 31) + c.charCodeAt(0)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(mean, rand) {
  const limit = Math.exp(-mean);
  let k = 0;
  let p = rand();
  while (p > limit) { k++; p *= rand(); }
  return k;
}

function gaussian(rand) {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

/*
 * Simulated 11th Street Cafe. Opening hours follow the cafe's public listings: weekdays 7am to 3pm,
 * weekends 7:30am to 5pm (the 7am hour on weekends counts half). Tickets per hour on a normal
 * Tuesday or Wednesday, with day factors on top. Three slow stretches are built in on purpose:
 * Mondays 7am to 9am, Thursdays 1pm to 3pm, Saturdays 3pm to 5pm. Everything else varies with
 * daily noise, rain days, a holiday closure and a slow upward trend.
 */
const PROFILES = {
  cafe: {
    open: { weekday: [7, 15], weekend: [7, 17] },
    weekday: { 7: 30, 8: 42, 9: 40, 10: 28, 11: 24, 12: 32, 13: 28, 14: 18 },
    weekend: { 7: 8, 8: 22, 9: 34, 10: 40, 11: 40, 12: 36, 13: 32, 14: 28, 15: 24, 16: 20 },
    dayFactor: [0.94, 0.93, 1, 1, 1.02, 1.06, 1],
    slow: [{ dow: 1, hours: [7, 9], factor: 0.3 }, { dow: 4, hours: [13, 15], factor: 0.4 }, { dow: 6, hours: [15, 17], factor: 0.4 }],
    // Share of sales by menu section (category first, then item name), split across the products in it.
    shares: [
      [/^espresso drinks$|^espresso$|latte|cappuccino|americano|cortado|macchiato|flat white|mocha/i, 26],
      [/brewed coffee|house coffee|au lait/i, 16],
      [/pastr|croissant|muffin|cookie|loaf|scone|madeleine|cake/i, 12],
      [/iced espresso/i, 9],
      [/breakfast|wrap|toast|pancake|oat|blt/i, 8],
      [/iced coffee|cold brew|iced/i, 7],
      [/lunch|sandwich|salad|bowl|soup|cubano|grilled cheese/i, 7],
      [/seasonal|chai|matcha|tea|chocolate/i, 6],
      [/bagel/i, 5],
      [/scramble|omelet/i, 4],
      [/smoothie|juice|lemonade/i, 4],
      [/bottled|pellegrino|coke|water/i, 2],
      [/side/i, 1.5],
    ],
    // Best sellers inside their section.
    staples: /^(latte|cappuccino|americano|flat white|cortado|house coffee|cold brew.*|iced latte|plain croissant|chocolate croissant|chocolate chip cookie|bagel with spread.*|avocado toast|a\.m\. wrap|chicken salad sandwich|orange juice)$/i,
    boosts: [
      { hours: [7, 11], match: /coffee|espresso|latte|cappuccino|americano|cortado|croissant|bagel|breakfast|wrap|oat/i, factor: 1.6 },
      { hours: [11, 15], match: /lunch|sandwich|salad|bowl|soup|cubano|grilled cheese|iced|cold brew/i, factor: 1.8 },
      { hours: [14, 17], match: /pastr|cookie|cake|loaf|madeleine|chocolate|chai|matcha/i, factor: 1.5 },
    ],
    // Merch, whole beans and catering boxes are not counter sales.
    exclude: /merch|grocery|box|serves|whole bean|cap$|olive oil|hot sauce|dog biscuit|granola$|milk quart|ice cup/i,
    channels: [0.72, 0.2, 0.08],
    // Staff on the floor. Mondays 7am to 9am stay fully staffed, which is what makes that stretch expensive.
    staff: (dow, h) => (dow === 0 || dow === 6 ? (h >= 9 && h < 15 ? 4 : 3) : h < 13 ? 4 : 3),
    wage: 2500,
    fixed: [['Rent', 1_300_000], ['Utilities', 160_000], ['Insurance and licenses', 50_000], ['Software and card terminals', 35_000], ['Cleaning and supplies', 60_000]],
    closed: [['2026-11-26', 'Thanksgiving']],
    events: { '2026-11-27': 0.75, '2026-12-24': 0.6 },
  },
  dinner: {
    open: { weekday: [17, 23], weekend: [17, 23] },
    weekday: { 17: 4, 18: 11, 19: 16, 20: 14, 21: 6, 22: 3 },
    weekend: { 17: 7, 18: 15, 19: 19, 20: 18, 21: 12, 22: 6 },
    dayFactor: [0.9, 0.8, 0.85, 0.95, 1, 1.15, 1.2],
    slow: [],
    shares: [],
    staples: null,
    boosts: [{ hours: [17, 19], match: /snack|starter|appet|small/i, factor: 1.5 }],
    exclude: null,
    channels: [0.85, 0.05, 0.1],
    staff: (_dow, h) => (h >= 18 && h < 21 ? 9 : 6),
    wage: 2600,
    fixed: [['Rent', 6_500_000], ['Utilities', 900_000], ['Insurance and licenses', 250_000]],
    closed: [['2026-11-26', 'Thanksgiving']],
    events: {},
  },
};

/** Size variants share the name before " - " ("Latte - 12oz"). The middle size sells most. */
export const baseName = (name) => String(name).split(' - ')[0].trim();
const VARIANT_SPLIT = { 1: [1], 2: [0.6, 0.4], 3: [0.3, 0.5, 0.2] };

/**
 * Popularity of each sellable menu item: a section's share of sales is split across the products in it,
 * each product gets a random popularity (staples sell three times more), and a product's sales are split
 * across its size variants. Menus with many variants or long sections therefore keep realistic totals.
 */
export function demoWeights(menu, plan, rand) {
  const sellable = menu.filter((item) => !plan.exclude?.test(`${item.category} ${item.name}`));
  const sectionOf = (item) => {
    const found = plan.shares.findIndex(([pattern]) => pattern.test(item.category)) ;
    return found >= 0 ? found : plan.shares.findIndex(([pattern]) => pattern.test(item.name));
  };
  const groups = new Map();
  for (const item of sellable) {
    const key = `${item.category}|${baseName(item.name)}`;
    if (!groups.has(key)) groups.set(key, { section: sectionOf(item), items: [] });
    groups.get(key).items.push(item);
  }
  const perSection = new Map();
  for (const g of groups.values()) perSection.set(g.section, (perSection.get(g.section) ?? 0) + 1);
  const result = [];
  for (const g of groups.values()) {
    const share = g.section >= 0 ? plan.shares[g.section][1] / perSection.get(g.section) : 0.5;
    const staple = plan.staples?.test(baseName(g.items[0].name)) ? 3 : 1;
    const product = share * staple * (0.4 + rand() * 1.2);
    const sizes = [...g.items].sort((a, b) => a.price - b.price);
    const split = VARIANT_SPLIT[sizes.length] ?? sizes.map(() => 1 / sizes.length);
    sizes.forEach((item, index) => result.push({ item, weight: product * split[index], drift: (rand() - 0.5) * 0.8 }));
  }
  return result;
}

export function seedDemoOrders(db, menu, { seed, profile = 'cafe', now = DEMO_END, days = WINDOW_DAYS }) {
  if (db.prepare('SELECT COUNT(*) AS n FROM orders').get().n > 0) return 0;
  const rand = random(seed);
  const plan = PROFILES[profile] ?? PROFILES.cafe;
  // Each item gets a fixed popularity and a drift, so items trend differently over the two months.
  const items = demoWeights(menu, plan, rand);
  const ticket = db.prepare(`INSERT INTO orders (at, channel, fees, source, receipt, payment, bilt_member)
    VALUES (?, ?, 0, 'simulated', ?, ?, ?)`);
  const settle = db.prepare('UPDATE orders SET fees = ?, tax = ?, tip = ? WHERE id = ?');

  const line = db.prepare('INSERT INTO order_items (order_id, sku, quantity, unit_price, unit_cost) VALUES (?, ?, ?, ?, ?)');
  const start = Math.floor((now - days * DAY) / HOUR) * HOUR;
  const closed = new Map(plan.closed);
  const dayNoise = new Map();
  let count = 0;
  db.exec('BEGIN');
  const staffing = db.prepare('INSERT OR REPLACE INTO staffing (dow, hour, staff, hourly_wage) VALUES (?, ?, ?, ?)');
  for (let dow = 0; dow < 7; dow++) {
    const [open, close] = plan.open[dayType(dow)];
    for (let h = open; h < close; h++) staffing.run(dow, h, plan.staff(dow, h), plan.wage);
  }
  for (const [name, monthly] of plan.fixed) db.prepare('INSERT OR REPLACE INTO fixed_costs (name, monthly) VALUES (?, ?)').run(name, monthly);
  for (const [date, reason] of plan.closed) db.prepare('INSERT OR REPLACE INTO closed_days (date, reason) VALUES (?, ?)').run(date, reason);
  for (let hour = start; hour < now; hour += HOUR) {
    const { dow, hour: h, date } = localParts(hour);
    const base = plan[dayType(dow)][h];
    if (!base || closed.has(date)) continue;
    if (!dayNoise.has(date)) {
      // Day to day swing of about 7%, and roughly one rainy day in seven with fewer walk-ins.
      dayNoise.set(date, Math.exp(gaussian(rand) * 0.07) * (rand() < 0.15 ? 0.86 : 1) * (plan.events[date] ?? 1));
    }
    const progress = (hour - start) / (days * DAY);
    const slow = plan.slow.find((s) => s.dow === dow && h >= s.hours[0] && h < s.hours[1]);
    const mean = base * plan.dayFactor[dow] * dayNoise.get(date) * (1 + 0.06 * progress) * (slow ? slow.factor : 1);
    const weights = items.map(({ item, weight, drift }) => {
      const boost = plan.boosts.reduce((f, b) => (h >= b.hours[0] && h < b.hours[1] && b.match.test(`${item.category} ${item.name}`) ? f * b.factor : f), 1);
      return Math.max(0.05, weight * boost * (1 + drift * (progress - 0.5)));
    });
    const total = weights.reduce((a, b) => a + b, 0);
    const pick = () => {
      let r = rand() * total;
      let i = 0;
      while (r > weights[i] && i < weights.length - 1) r -= weights[i++];
      return items[i].item;
    };
    for (let n = poisson(mean, rand); n > 0; n--) {
      const at = hour + Math.floor(rand() * HOUR);
      if (at >= now) continue;
      const c = rand();
      const channel = c < plan.channels[0] ? 'in_store' : c < plan.channels[0] + plan.channels[1] ? 'pickup' : 'delivery';
      // Delivery and pickup apps pay by card. At the counter: card, phone wallet, cash, or gift card.
      const pay = rand();
      const payment = channel !== 'in_store' ? 'card' : pay < 0.62 ? 'card' : pay < 0.86 ? 'mobile_wallet' : pay < 0.96 ? 'cash' : 'gift_card';
      const member = rand() < 0.14 ? 1 : 0;
      const id = Number(ticket.run(at, channel, null, payment, member).lastInsertRowid);
      const lines = rand() < 0.55 ? 1 : rand() < 0.75 ? 2 : 3;
      const chosen = new Map();
      for (let l = 0; l < lines; l++) {
        const item = pick();
        chosen.set(item.sku, { item, quantity: (chosen.get(item.sku)?.quantity ?? 0) + 1 });
      }
      let subtotal = 0;
      for (const { item, quantity } of chosen.values()) {
        line.run(id, item.sku, quantity, item.price, item.cost);
        subtotal += item.price * quantity;
      }
      const fees = channel === 'delivery' ? Math.round(subtotal * DELIVERY_COMMISSION) : 0;
      // Counter tips on card and phone payments, about 60% of the time, 10% to 25%. App orders tip the courier.
      const tip = channel === 'in_store' && payment !== 'cash' && payment !== 'gift_card' && rand() < 0.6
        ? Math.round(subtotal * (0.1 + rand() * 0.15)) : 0;
      settle.run(fees, Math.round(subtotal * SALES_TAX), tip, id);
      count++;
    }
  }
  // Receipt numbers count up through each business day in time order: 20261014-0001, -0002, ...
  const numbering = db.prepare('UPDATE orders SET receipt = ? WHERE id = ?');
  const perDay = new Map();
  for (const { id, at } of db.prepare("SELECT id, at FROM orders WHERE source = 'simulated' ORDER BY at, id").all()) {
    const day = localParts(at).date;
    const n = (perDay.get(day) ?? 0) + 1;
    perDay.set(day, n);
    numbering.run(`${day.replaceAll('-', '')}-${String(n).padStart(4, '0')}`, id);
  }
  db.exec('COMMIT');
  return count;
}

const dollars = (cents) => Math.round(cents) / 100;

/** The transaction record, one object per ticket with its lines, in dollars, like a POS export. */
export function transactions(db, menu = []) {
  const names = new Map(menu.map((m) => [m.sku, m]));
  const tickets = db.prepare('SELECT id, receipt, at, channel, payment, fees, tax, tip, bilt_member AS biltMember, source FROM orders ORDER BY at, id').all();
  const lines = db.prepare('SELECT order_id AS orderId, sku, quantity, unit_price AS price, unit_cost AS cost FROM order_items').all();
  const byOrder = new Map();
  for (const l of lines) {
    if (!byOrder.has(l.orderId)) byOrder.set(l.orderId, []);
    byOrder.get(l.orderId).push(l);
  }
  const time = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return tickets.map((t) => {
    const items = (byOrder.get(t.id) ?? []).map((l) => ({
      sku: l.sku, name: names.get(l.sku)?.name ?? l.sku, category: names.get(l.sku)?.category ?? null,
      quantity: l.quantity, unit_price: dollars(l.price), unit_cost: dollars(l.cost), line_total: dollars(l.price * l.quantity),
    }));
    const subtotal = items.reduce((s, i) => s + Math.round(i.line_total * 100), 0);
    const local = localParts(t.at);
    return {
      transaction_id: t.receipt ?? String(t.id), timestamp_utc: new Date(t.at).toISOString(),
      local_date: local.date, local_time: time.format(t.at), day_of_week: DAY_NAMES[local.dow],
      channel: t.channel, payment_method: t.payment, bilt_member: t.biltMember === 1, items,
      subtotal: dollars(subtotal), tax: dollars(t.tax), tip: dollars(t.tip), total: dollars(subtotal + t.tax + t.tip),
      delivery_commission: dollars(t.fees), source: t.source,
    };
  });
}

/** The same record as CSV, one row per line item, for spreadsheets. */
export function ordersCsv(db, menu = []) {
  const quote = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  const rows = ['transaction_id,local_date,local_time,day_of_week,timestamp_utc,channel,payment_method,bilt_member,sku,item,category,quantity,unit_price,unit_cost,line_total,ticket_subtotal,ticket_tax,ticket_tip,ticket_total,delivery_commission'];
  for (const t of transactions(db, menu)) {
    for (const i of t.items) {
      rows.push([t.transaction_id, t.local_date, t.local_time, t.day_of_week, t.timestamp_utc, t.channel, t.payment_method, t.bilt_member,
        i.sku, i.name, i.category ?? '', i.quantity, i.unit_price, i.unit_cost, i.line_total, t.subtotal, t.tax, t.tip, t.total, t.delivery_commission].map(quote).join(','));
    }
  }
  return `${rows.join('\n')}\n`;
}

// ---- Analytics ----

/** Calendar dates in the window, with how often each weekday occurs. */
function windowDays(now, closed) {
  const dates = new Map();
  for (let ts = now - WINDOW_DAYS * DAY; ts <= now; ts += HOUR) {
    const { date, dow } = localParts(ts);
    if (!dates.has(date)) dates.set(date, dow);
  }
  // Closed days do not count when averaging a weekday, or Thanksgiving would drag Thursdays down.
  const perDow = Array(7).fill(0);
  for (const [date, dow] of dates) if (!closed.has(date)) perDow[dow]++;
  return { dates: [...dates.keys()], perDow };
}

const DOW_PLURAL = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * A slow stretch is a run of open hours on one day of the week where orders fall below 65% of the
 * same hours on comparable days (other weekdays for Mon to Fri, the other weekend day for Sat and Sun).
 * Comparing the same hour avoids flagging the normal late-afternoon taper that every day has.
 */
function slowWindows(heatmap, economics, now, avgTicket, avgProfit) {
  const windows = [];
  const current = localParts(now);
  for (let dow = 0; dow < 7; dow++) {
    const peers = DAYS_OF[dayType(dow)].filter((d) => d !== dow);
    let run = [];
    const flush = () => {
      if (!run.length) return;
      const start = run[0].hour;
      const end = run.at(-1).hour + 1;
      const avg = run.reduce((s, h) => s + h.value, 0) / run.length;
      const typical = run.reduce((s, h) => s + h.expected, 0) / run.length;
      const missed = (typical - avg) * run.length;
      const hours = run.map((h) => economics[dow][h.hour]);
      const labor = hours.reduce((s, e) => s + e.labor, 0);
      const grossProfit = hours.reduce((s, e) => s + e.grossProfit, 0);
      windows.push({
        id: `${DAY_NAMES[dow].toLowerCase()}-${start}`, dayType: dayType(dow), days: [dow], start, end,
        label: `${DOW_PLURAL[dow]} ${hourLabel(start)} to ${hourLabel(end)}`,
        avgOrders: round1(avg), typicalOrders: round1(typical),
        gapPct: Math.round((1 - avg / typical) * 100),
        missedOrdersPerWeek: Math.round(missed),
        missedRevenuePerWeek: Math.round(missed * avgTicket),
        missedProfitPerWeek: Math.round(missed * avgProfit),
        // Per occurrence of the window (one day): what the staff cost against what the sales earned after cost of goods.
        laborCost: labor, grossProfit, coversLabor: grossProfit >= labor,
        isNow: dow === current.dow && current.hour >= start && current.hour < end,
      });
      run = [];
    };
    for (let h = 0; h < 24; h++) {
      const value = heatmap[dow][h];
      const expected = median(peers.map((d) => heatmap[d][h]));
      const slow = value > 0 && expected >= 3 && value < expected * SLOW_RATIO;
      if (slow && (!run.length || run.at(-1).hour === h - 1)) run.push({ hour: h, value, expected });
      else { flush(); if (slow) run.push({ hour: h, value, expected }); }
    }
    flush();
  }
  return windows.sort((a, b) => b.missedProfitPerWeek - a.missedProfitPerWeek);
}

/**
 * @param {object} options
 * @param {number|null} options.radiusMeters  Only competitors within this distance count. Manually added ones (no distance) always count.
 */
export function computeAnalytics(db, menu, { now = Date.now(), competitors = false, radiusMeters = null } = {}) {
  // The window ends at the last recorded transaction (or now, if that is earlier), so a fixed record keeps
  // its full 60 days after the record ends. "Happening now" still uses the real clock.
  const clock = now;
  const last = db.prepare('SELECT MAX(at) AS at FROM orders').get().at;
  now = last ? Math.min(now, Math.ceil((last + 1) / HOUR) * HOUR) : now;
  const since = now - WINDOW_DAYS * DAY;
  const tickets = db.prepare('SELECT id, at, channel, fees, payment, tax, tip, bilt_member AS biltMember FROM orders WHERE at >= ? AND at < ?').all(since, now);
  const lines = db.prepare(`
    SELECT i.order_id AS orderId, i.sku, i.quantity, i.unit_price AS price, i.unit_cost AS cost, o.at
    FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.at >= ? AND o.at < ?
  `).all(since, now);
  const closed = new Map(db.prepare('SELECT date, reason FROM closed_days').all().map((r) => [r.date, r.reason]));
  const { dates, perDow } = windowDays(now, closed);
  const staffing = Array.from({ length: 7 }, () => Array(24).fill(null));
  for (const r of db.prepare('SELECT dow, hour, staff, hourly_wage AS wage FROM staffing').all()) staffing[r.dow][r.hour] = r;
  const fixed = db.prepare('SELECT name, monthly FROM fixed_costs ORDER BY monthly DESC').all();
  const overheadPerDay = Math.round(fixed.reduce((sum, f) => sum + f.monthly, 0) * 12 / 365);
  const money = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ revenue: 0, cogs: 0, fees: 0 })));
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const daily = new Map(dates.map((d) => [d, { date: d, closed: closed.get(d) ?? null, orders: 0, revenue: 0, profit: 0, labor: 0, overhead: closed.has(d) ? 0 : overheadPerDay, netProfit: 0 }]));
  const channels = new Map(CHANNELS.map((c) => [c, { channel: c, orders: 0, revenue: 0, fees: 0, profit: 0 }]));
  const stats = new Map(menu.map((item) => [item.sku, {
    units: 0, revenue: 0, cogs: 0, recent: 0, previous: 0,
    hourly: { weekday: Array(24).fill(0), weekend: Array(24).fill(0) },
    byDow: Array.from({ length: 7 }, () => Array(24).fill(0)),
  }]));
  // All lines on a ticket share its local time. Convert once per ticket.
  const ticketTotals = new Map(tickets.map((t) => [t.id, { ...t, local: localParts(t.at), revenue: 0, cogs: 0 }]));

  for (const l of lines) {
    const t = ticketTotals.get(l.orderId);
    t.revenue += l.price * l.quantity;
    t.cogs += l.cost * l.quantity;
    const s = stats.get(l.sku);
    if (!s) continue;
    const { dow, hour } = t.local;
    s.units += l.quantity;
    s.revenue += l.price * l.quantity;
    s.cogs += l.cost * l.quantity;
    s.hourly[dayType(dow)][hour] += l.quantity;
    s.byDow[dow][hour] += l.quantity;
    const age = now - l.at;
    if (age < 7 * DAY) s.recent += l.quantity;
    else if (age < 14 * DAY) s.previous += l.quantity;
  }

  const payments = new Map(PAYMENTS.map((p) => [p, { payment: p, orders: 0, revenue: 0 }]));
  const totals = { taxCollected: 0, tips: 0, biltMemberOrders: 0, orders: 0, itemsSold: 0, revenue: 0, cogs: 0, fees: 0, profit: 0, recentRevenue: 0, previousRevenue: 0, recentProfit: 0, previousProfit: 0 };
  for (const t of ticketTotals.values()) {
    const { dow, hour, date } = t.local;
    const profit = t.revenue - t.cogs - t.fees;
    heat[dow][hour]++;
    const cell = money[dow][hour];
    cell.revenue += t.revenue; cell.cogs += t.cogs; cell.fees += t.fees;
    totals.orders++;
    totals.revenue += t.revenue;
    totals.cogs += t.cogs;
    totals.fees += t.fees;
    totals.profit += profit;
    const day = daily.get(date);
    if (day) { day.orders++; day.revenue += t.revenue; day.profit += profit; }
    totals.taxCollected += t.tax;
    totals.tips += t.tip;
    if (t.biltMember) totals.biltMemberOrders++;
    const pay = payments.get(t.payment) ?? payments.set(t.payment, { payment: t.payment, orders: 0, revenue: 0 }).get(t.payment);
    pay.orders++; pay.revenue += t.revenue;
    const ch = channels.get(t.channel);
    ch.orders++; ch.revenue += t.revenue; ch.fees += t.fees; ch.profit += profit;
    const age = now - t.at;
    if (age < 7 * DAY) { totals.recentRevenue += t.revenue; totals.recentProfit += profit; }
    else if (age < 14 * DAY) { totals.previousRevenue += t.revenue; totals.previousProfit += profit; }
  }
  totals.itemsSold = lines.reduce((sum, l) => sum + l.quantity, 0);

  // Staff cost for every open hour inside the window, and overhead for every open day.
  totals.labor = 0;
  for (let ts = Math.ceil(since / HOUR) * HOUR; ts < now; ts += HOUR) {
    const { dow, hour, date } = localParts(ts);
    const shift = staffing[dow][hour];
    if (!shift || closed.has(date)) continue;
    const cost = shift.staff * shift.wage;
    totals.labor += cost;
    const day = daily.get(date);
    if (day) day.labor += cost;
  }
  const openDays = dates.filter((d) => !closed.has(d)).length;
  totals.overhead = overheadPerDay * openDays;
  totals.netProfit = totals.profit - totals.labor - totals.overhead;
  for (const day of daily.values()) day.netProfit = day.profit - day.labor - day.overhead;

  // Average economics of one occurrence of each weekday hour.
  const economics = money.map((hours, dow) => hours.map((c, hour) => {
    const n = perDow[dow] || 1;
    const shift = staffing[dow][hour];
    const revenue = Math.round(c.revenue / n);
    const grossProfit = Math.round((c.revenue - c.cogs - c.fees) / n);
    const labor = shift ? shift.staff * shift.wage : 0;
    return { orders: round1(heat[dow][hour] / n), revenue, grossProfit, labor, staff: shift?.staff ?? 0, afterLabor: grossProfit - labor };
  }));

  const typeDays = { weekday: DAYS_OF.weekday.reduce((s, d) => s + perDow[d], 0), weekend: DAYS_OF.weekend.reduce((s, d) => s + perDow[d], 0) };
  const heatmap = heat.map((hours, dow) => hours.map((n) => (perDow[dow] ? round1(n / perDow[dow]) : 0)));
  const hourly = {};
  for (const type of ['weekday', 'weekend']) {
    hourly[type] = Array.from({ length: 24 }, (_, h) => (typeDays[type] ? round1(DAYS_OF[type].reduce((s, d) => s + heat[d][h], 0) / typeDays[type]) : 0));
  }
  const avgTicket = totals.orders ? Math.round(totals.revenue / totals.orders) : 0;
  const avgProfit = totals.orders ? Math.round(totals.profit / totals.orders) : 0;
  const prices = competitors ? competitorComparison(db, menu, radiusMeters) : new Map();

  const items = menu.map((item) => {
    const s = stats.get(item.sku);
    const profit = s.revenue - s.cogs;
    const perDay = {};
    for (const type of ['weekday', 'weekend']) perDay[type] = s.hourly[type].map((n) => (typeDays[type] ? Math.round((n / typeDays[type]) * 100) / 100 : 0));
    return {
      sku: item.sku, name: item.name, category: item.category,
      price: item.price, cost: item.cost, unitProfit: item.price - item.cost, marginPct: pct(item.price - item.cost, item.price),
      minimumContribution: item.minimumContribution, maxSafeDiscount: maxSafeDiscount(item),
      units: s.units, revenue: s.revenue, profit, revenueSharePct: pct(s.revenue, totals.revenue),
      trendPct: s.previous ? Math.round((s.recent / s.previous - 1) * 100) : null,
      unitsPerDayByHour: perDay,
      unitsByDowHour: s.byDow.map((hours, dow) => hours.map((n) => (perDow[dow] ? Math.round((n / perDow[dow]) * 100) / 100 : 0))),
      competitor: prices.get(item.sku) ?? null,
    };
  }).sort((a, b) => b.revenue - a.revenue);

  return {
    timeZone: TIME_ZONE, windowDays: WINDOW_DAYS, generatedAt: now,
    simulated: db.prepare("SELECT 1 FROM orders WHERE source = 'simulated' LIMIT 1").get() !== undefined,
    totals: {
      ...totals, avgTicket, avgProfitPerOrder: avgProfit,
      marginPct: pct(totals.profit, totals.revenue),
      netMarginPct: pct(totals.netProfit, totals.revenue),
      itemsPerOrder: totals.orders ? round1(totals.itemsSold / totals.orders) : 0,
      weekRevenueChangePct: totals.previousRevenue ? Math.round((totals.recentRevenue / totals.previousRevenue - 1) * 100) : null,
      weekProfitChangePct: totals.previousProfit ? Math.round((totals.recentProfit / totals.previousProfit - 1) * 100) : null,
    },
    channels: [...channels.values()].map((c) => ({ ...c, sharePct: pct(c.orders, totals.orders) })),
    payments: [...payments.values()].map((p) => ({ ...p, sharePct: pct(p.orders, totals.orders) })),
    period: { from: tickets.length ? localParts(Math.min(...tickets.map((t) => t.at))).date : localParts(since).date, to: localParts(now - 1).date },
    costs: {
      overheadPerDay, fixed,
      laborByDowHour: staffing.map((hours) => hours.map((h) => (h ? h.staff * h.wage : 0))),
      closedDays: [...closed].map(([date, reason]) => ({ date, reason })),
    },
    // The window touches one more calendar date than its length. The first and last are partial days.
    daily: [...daily.values()],
    heatmap, hourly, economics,
    slowWindows: slowWindows(heatmap, economics, clock, avgTicket, avgProfit),
    items,
  };
}

// ---- Competitor price comparison (confirmed matches only) ----

export function competitorComparison(db, menu, radiusMeters = null) {
  const rows = db.prepare(`
    SELECT m.sku, ci.price, ci.name AS item, ci.size, c.name AS competitor, c.url, c.source, c.bilt_partner AS biltPartner,
      c.distance_m AS distanceMeters, ci.fetched_at AS fetchedAt
    FROM item_matches m
    JOIN competitor_items ci ON ci.id = m.competitor_item_id
    JOIN competitors c ON c.id = ci.competitor_id
    WHERE m.status = 'confirmed' AND (? IS NULL OR c.distance_m IS NULL OR c.distance_m <= ?)
  `).all(radiusMeters, radiusMeters);
  const bySku = new Map();
  for (const row of rows) {
    if (!bySku.has(row.sku)) bySku.set(row.sku, []);
    bySku.get(row.sku).push(row);
  }
  const result = new Map();
  for (const item of menu) {
    const matches = bySku.get(item.sku);
    if (!matches) continue;
    const sorted = matches.map((m) => m.price).sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
    result.set(item.sku, {
      median, min: sorted[0], max: sorted.at(-1), count: matches.length,
      gapPct: Math.round((item.price / median - 1) * 100),
      cheaperThanYou: sorted.filter((p) => p < item.price).length,
      biltPartnerShops: matches.filter((m) => m.biltPartner === 1).length,
      prices: matches.map(({ competitor, item: name, size, price, url, source, biltPartner, distanceMeters, fetchedAt }) => ({
        competitor, item: name, size, price, url, source, biltPartner: biltPartner === null ? null : biltPartner === 1,
        distanceMeters: distanceMeters === null ? null : Math.round(distanceMeters), fetchedAt,
      })),
    });
  }
  return result;
}

// ---- Recommendation candidates and the rule-based fallback ----

/**
 * The facts the model may choose from, in two separate sections: the business's own sales data, and the
 * competitor prices from the scrapes. Competitor names and scraped text never appear here, only numbers
 * keyed to our own skus.
 */
export function recommendationInput(analytics, radiusMiles = null) {
  const offerable = analytics.items.filter((i) => i.maxSafeDiscount >= 5);
  const windows = analytics.slowWindows.slice(0, 4).map((w) => ({
    windowId: w.id, label: w.label, avgOrdersPerHour: w.avgOrders, typicalOrdersPerHour: w.typicalOrders,
    belowTypicalPct: w.gapPct, missedProfitPerWeekCents: w.missedProfitPerWeek, happeningNow: w.isNow,
    staffCostCents: w.laborCost, grossProfitCents: w.grossProfit, salesCoverStaffCost: w.coversLabor,
    // What already sells in this window: the items an offer can move.
    // Items with real demand at these hours: what they sell now, and what they sell at the same hours on comparable days.
    topItems: offerable.map((i) => ({ sku: i.sku, unitsPerWeek: unitsInWindow(i, w), usualUnitsOnOtherDays: typicalUnits(i, w) }))
      .filter((i) => i.usualUnitsOnOtherDays >= 2 * MIN_UNITS_PER_WEEK && i.unitsPerWeek >= MIN_UNITS_PER_WEEK)
      .sort((a, b) => b.usualUnitsOnOtherDays - a.usualUnitsOnOtherDays).slice(0, 8),
  }));
  // The best sellers, plus every item that has competitor prices.
  const inWindows = new Set(windows.flatMap((w) => w.topItems.map((t) => t.sku)));
  const chosen = [...new Set([...offerable.slice(0, 14), ...offerable.filter((i) => i.competitor || inWindows.has(i.sku))])];
  const items = chosen.map((i) => ({
    sku: i.sku, name: i.name, category: i.category, priceCents: i.price, marginPct: i.marginPct, maxDiscountPct: i.maxSafeDiscount,
    unitsLast60Days: i.units, unitTrendPct: i.trendPct,
  }));
  const competitorPrices = chosen.filter((i) => i.competitor).map((i) => ({
    sku: i.sku, shops: i.competitor.count, medianCents: i.competitor.median, minCents: i.competitor.min, maxCents: i.competitor.max,
    ourPriceVsMedianPct: i.competitor.gapPct, biltPartnerShops: i.competitor.biltPartnerShops ?? 0,
  }));
  return {
    business: { periodDays: analytics.windowDays, avgTicketCents: analytics.totals.avgTicket, netMarginPct: analytics.totals.netMarginPct, slowWindows: windows, items },
    competitors: { radiusMiles, note: 'Confirmed matches only. Prices from delivery apps can run higher than in-store prices.', prices: competitorPrices },
  };
}

/** Units of an item sold in one window per week, from the average per weekday and hour. */
export function unitsInWindow(item, window) {
  const units = window.days.reduce((sum, dow) =>
    sum + item.unitsByDowHour[dow].slice(window.start, window.end).reduce((a, b) => a + b, 0), 0);
  return Math.round(units * 10) / 10;
}
/** What the item usually sells at the same hours on comparable days: how much demand an offer can tap. */
export function typicalUnits(item, window) {
  const peers = DAYS_OF[window.dayType].filter((d) => !window.days.includes(d));
  if (!peers.length) return 0;
  const total = peers.reduce((sum, dow) => sum + item.unitsByDowHour[dow].slice(window.start, window.end).reduce((a, b) => a + b, 0), 0);
  return Math.round((total / peers.length) * window.days.length * 10) / 10;
}
// An offer on an item that barely sells in the window moves nothing.
const MIN_UNITS_PER_WEEK = 1;
export const offerDurations = [30, 60, 90, 120];
export const offerRadii = [0.25, 0.5, 1];

/** Keep only picks that reference known windows and items, with discounts inside the safe range, then add the computed numbers. */
export function finalizeRecommendations(picks, analytics, launchFacts) {
  const windows = new Map(analytics.slowWindows.map((w) => [w.id, w]));
  const items = new Map(analytics.items.map((i) => [i.sku, i]));
  const suppliedWindows = new Map(launchFacts?.slowWindows.map((window) => [window.windowId, window]));
  const suppliedItems = new Map(launchFacts?.items.map((item) => [item.sku, item]));
  const seen = new Set();
  const result = [];
  for (const pick of Array.isArray(picks) ? picks : []) {
    const window = windows.get(pick?.windowId);
    const item = items.get(pick?.sku);
    const discount = Number(pick?.discount);
    if (!window || !item || !Number.isInteger(discount) || discount < 5 || discount > item.maxSafeDiscount) continue;
    const { minutes, radius, quantity } = pick;
    if (launchFacts && (!suppliedWindows.get(window.id)?.topItems.some(({ sku }) => sku === item.sku)
      || !suppliedWindows.get(window.id)?.durationChoices.includes(minutes)
      || !offerRadii.includes(radius) || !Number.isInteger(quantity)
      || quantity < 1 || quantity > (suppliedItems.get(item.sku)?.availableQuantity ?? 0))) continue;
    const key = `${window.id}:${item.sku}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const price = item.price - Math.round(item.price * discount / 100);
    const contribution = price - item.cost;
    // Units this item already sells in the window each week, at full price.
    const usualUnitsPerWeek = unitsInWindow(item, window);
    if (usualUnitsPerWeek < MIN_UNITS_PER_WEEK) continue;
    const discountCostPerWeek = Math.round(usualUnitsPerWeek * (item.price - price));
    result.push({
      window: {
        id: window.id, label: window.label, dayType: window.dayType, days: window.days, start: window.start, end: window.end,
        gapPct: window.gapPct, isNow: window.isNow, laborCost: window.laborCost, grossProfit: window.grossProfit, coversLabor: window.coversLabor,
      },
      sku: item.sku, name: item.name, discount, price, original: item.price,
      ...(launchFacts ? { minutes, radius, quantity } : {}),
      contribution, minimumContribution: item.minimumContribution,
      usualUnitsPerWeek, discountCostPerWeek,
      extraUnitsToBreakEvenPerWeek: contribution > 0 ? Math.ceil(discountCostPerWeek / contribution) : null,
      competitorMedian: item.competitor?.median ?? null, competitorCount: item.competitor?.count ?? 0,
      priceVsCompetitorMedianPct: item.competitor ? Math.round((price / item.competitor.median - 1) * 100) : null,
      headline: cleanText(pick.headline, 90) || `${discount}% off ${item.name}`,
      reason: cleanText(pick.reason, 320),
    });
    if (result.length === 3) break;
  }
  return result;
}

export function cleanText(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}
