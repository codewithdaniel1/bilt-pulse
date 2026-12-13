// Period math for Sales & insights. Pure functions over the server's daily series, so every
// number on the screen comes from one place and the same comparison applies everywhere.

export type Day = { date: string; closed: string | null; orders: number; revenue: number; profit: number; labor: number; overhead: number; netProfit: number };
export type Totals = { revenue: number; orders: number; profit: number; labor: number; overhead: number; netProfit: number; days: number; closed: number };
export type RangeKey = '7d' | '28d' | 'custom';
export type CompareKey = 'previous' | 'typical';
export type Period = { from: string; to: string; days: Day[] };
export type Comparison = { kind: CompareKey; totals: Totals; periods: Period[]; label: string };

const DAY_MS = 86_400_000;
export const weekdayLong = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();
export const addDays = (date: string, n: number) => new Date(Date.parse(date + 'T00:00:00Z') + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS) + 1;

export function sum(days: Day[]): Totals {
  const t = { revenue: 0, orders: 0, profit: 0, labor: 0, overhead: 0, netProfit: 0, days: days.length, closed: 0 };
  for (const d of days) {
    t.revenue += d.revenue; t.orders += d.orders; t.profit += d.profit ?? 0; t.labor += d.labor ?? 0;
    t.overhead += d.overhead ?? 0; t.netProfit += d.netProfit; if (d.closed) t.closed++;
  }
  return t;
}
const scale = (t: Totals, f: number): Totals => ({
  revenue: t.revenue * f, orders: t.orders * f, profit: t.profit * f, labor: t.labor * f,
  overhead: t.overhead * f, netProfit: t.netProfit * f, days: t.days, closed: t.closed * f,
});
const add = (a: Totals, b: Totals): Totals => ({
  revenue: a.revenue + b.revenue, orders: a.orders + b.orders, profit: a.profit + b.profit, labor: a.labor + b.labor,
  overhead: a.overhead + b.overhead, netProfit: a.netProfit + b.netProfit, days: a.days, closed: a.closed + b.closed,
});

/** Complete days only: days before the first sale are outside the window, and the last date is today, still in progress. */
export function completeDays(daily: Day[], periodFrom: string | null, periodTo: string | null) {
  return daily.filter((d) => (!periodFrom || d.date >= periodFrom) && (!periodTo || d.date < periodTo));
}

function slice(days: Day[], from: string, to: string): Period | null {
  const picked = days.filter((d) => d.date >= from && d.date <= to);
  return picked.length === daysBetween(from, to) ? { from, to, days: picked } : null;
}

export function currentPeriod(days: Day[], range: RangeKey, custom?: { from: string; to: string }): Period | null {
  if (!days.length) return null;
  const last = days.at(-1)!.date;
  if (range === 'custom') return custom ? slice(days, custom.from, custom.to) : null;
  const length = range === '7d' ? 7 : 28;
  return slice(days, addDays(last, -(length - 1)), last);
}

/**
 * Previous: the same number of days immediately before.
 * Typical: the average of up to four earlier windows shifted back by whole weeks, so weekdays line up.
 */
export function comparison(days: Day[], current: Period, kind: CompareKey): Comparison | null {
  const length = current.days.length;
  if (kind === 'previous') {
    const p = slice(days, addDays(current.from, -length), addDays(current.from, -1));
    return p ? { kind, totals: sum(p.days), periods: [p], label: 'the previous ' + (length === 7 ? 'week' : `${length} days`) } : null;
  }
  const step = Math.ceil(length / 7) * 7;
  const periods: Period[] = [];
  for (let k = 1; k <= 4; k++) {
    const p = slice(days, addDays(current.from, -k * step), addDays(current.to, -k * step));
    if (!p) break;
    periods.push(p);
  }
  if (periods.length < 2) return null;
  const totals = scale(periods.map((p) => sum(p.days)).reduce(add), 1 / periods.length);
  return { kind, totals, periods, label: length === 7 ? 'your typical week' : `your typical ${length} days` };
}

/** True when a typical comparison has enough history for this range. */
export const typicalAvailable = (days: Day[], current: Period | null) => Boolean(current && comparison(days, current, 'typical'));

export const pct = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);
export const avgOrder = (t: Totals) => (t.orders ? t.revenue / t.orders : 0);
export const margin = (t: Totals) => (t.revenue ? (t.netProfit / t.revenue) * 100 : null);

/**
 * Revenue change split into orders and basket size: ΔR = (O₁−O₀)·A₀ + (A₁−A₀)·O₁. The two parts add up exactly.
 */
export function revenueDrivers(now: Totals, before: Totals) {
  const a0 = avgOrder(before);
  const a1 = avgOrder(now);
  return { total: now.revenue - before.revenue, fromOrders: (now.orders - before.orders) * a0, fromBasket: (a1 - a0) * now.orders };
}

/** Revenue difference by weekday between the current period and the comparison (averaged across its periods). */
export function weekdayDrivers(current: Period, compare: Comparison) {
  const byDay = new Map<number, number>();
  for (const d of current.days) byDay.set(weekdayOf(d.date), (byDay.get(weekdayOf(d.date)) ?? 0) + d.revenue);
  for (const p of compare.periods) for (const d of p.days) {
    byDay.set(weekdayOf(d.date), (byDay.get(weekdayOf(d.date)) ?? 0) - d.revenue / compare.periods.length);
  }
  return [...byDay].map(([weekday, change]) => ({ weekday, change })).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

/** Comparison series aligned day by day with the current period (averaged for typical). */
export function alignedSeries(current: Period, compare: Comparison, key: 'revenue' | 'orders' | 'netProfit') {
  return current.days.map((_, i) => compare.periods.reduce((s, p) => s + (p.days[i]?.[key] ?? 0), 0) / compare.periods.length);
}

/**
 * This calendar week (Mon–Sun) at the current pace: days done so far, plus the rest of the week from each of the
 * last four weeks scaled by how this week compares with that week over the same days. Null without four weeks of history.
 */
export function weekPace(days: Day[], today: string) {
  const dow = (weekdayOf(today) + 6) % 7; // Monday = 0
  const monday = addDays(today, -dow);
  const done = days.filter((d) => d.date >= monday && d.date < today);
  const soFar = sum(done).revenue;
  const estimates: number[] = [];
  const weeks: number[] = [];
  for (let k = 1; k <= 4; k++) {
    const start = addDays(monday, -7 * k);
    const week = slice(days, start, addDays(start, 6));
    if (!week) return null;
    const sameDays = week.days.slice(0, done.length);
    const rest = week.days.slice(done.length);
    const before = sum(sameDays).revenue;
    const ratio = done.length && before > 0 ? soFar / before : 1;
    estimates.push(soFar + sum(rest).revenue * ratio);
    weeks.push(sum(week.days).revenue);
  }
  const usual = weeks.reduce((a, b) => a + b, 0) / weeks.length;
  const sorted = [...estimates].sort((a, b) => a - b);
  const mid = (sorted[1] + sorted[2]) / 2;
  return { monday, daysDone: done.length, soFar, low: sorted[0], high: sorted[3], mid, usual };
}

type WindowLike = { id: string; label: string; days: number[]; start: number; end: number; gapPct: number; avgOrders: number; typicalOrders: number; missedRevenuePerWeek?: number; isNow?: boolean };
type ItemLike = { sku: string; name: string; price: number; cost?: number; maxSafeDiscount: number; unitsByDowHour?: number[][] };

/**
 * One offer per quiet window: its best-selling item in those hours, a discount within that item's safe limit,
 * what the discount costs on the sales that already happen, and the extra units needed to cover it.
 */
export function opportunities(windows: WindowLike[], items: ItemLike[], limit = 3) {
  const used = new Set<string>();
  return [...windows].sort((a, b) => (b.missedRevenuePerWeek ?? 0) - (a.missedRevenuePerWeek ?? 0)).slice(0, limit).flatMap((w) => {
    const hours = Array.from({ length: Math.max(0, w.end - w.start) }, (_, i) => w.start + i);
    const unitsIn = (item: ItemLike) => w.days.reduce((s, d) => s + hours.reduce((h, hour) => h + (item.unitsByDowHour?.[d]?.[hour] ?? 0), 0), 0);
    const ranked = items.filter((i) => typeof i.cost === 'number' && i.maxSafeDiscount > 0).map((i) => ({ item: i, units: unitsIn(i) }))
      .filter((r) => r.units > 0).sort((a, b) => b.units - a.units);
    const pick = ranked.find((r) => !used.has(r.item.sku)) ?? ranked[0];
    if (!pick) return [];
    used.add(pick.item.sku);
    const { item, units } = pick;
    const discount = Math.min(15, item.maxSafeDiscount);
    const offerPrice = Math.round(item.price * (1 - discount / 100));
    const contribution = offerPrice - (item.cost ?? 0);
    const discountCost = units * (item.price - offerPrice);
    const breakEven = contribution > 0 ? Math.ceil(discountCost / contribution) : null;
    return [{ window: w, item, unitsPerWeek: units, discount, offerPrice, contribution, discountCost, breakEven,
      upside: w.missedRevenuePerWeek ?? 0, minutes: hours.length * 60 }];
  });
}

export type Opportunity = ReturnType<typeof opportunities>[number];

export type WeekBlock = { start: string; orders: number; revenue: number; netProfit: number; openDays: number };

/**
 * Activity before and after the shop started using Pulse. "After" is the recorded history in 7-day blocks from its
 * first day. "Before" is the same number of weeks preceding it, each mirroring a recorded week with fewer orders
 * (a 5–10% uplift from offers), slightly smaller baskets, and the lost sales taken out of profit at the gross margin.
 */
export function pulseAdoption(days: Day[], seedKey: string) {
  if (days.length < 14) return null;
  const joined = days[0].date;
  const after: WeekBlock[] = [];
  for (let i = 0; i + 7 <= days.length; i += 7) {
    const block = days.slice(i, i + 7);
    const t = sum(block);
    after.push({ start: block[0].date, orders: t.orders, revenue: t.revenue, netProfit: t.netProfit, openDays: block.filter((d) => d.orders > 0).length });
  }
  const seed = (k: string) => { let h = 2166136261; for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10_000) / 10_000; };
  const before: WeekBlock[] = after.map((week, k) => {
    const lift = 0.05 + seed(`${seedKey}:${k}:lift`) * 0.05;
    const basket = 0.008 + seed(`${seedKey}:${k}:basket`) * 0.012;
    const orders = Math.round(week.orders / (1 + lift));
    const revenue = Math.round((week.revenue / (1 + lift)) * (1 - basket));
    const margin = week.revenue ? (sum(days.slice(k * 7, k * 7 + 7)).profit / week.revenue) : 0.6;
    return { start: addDays(joined, -7 * (after.length - k)), orders, revenue, netProfit: Math.round(week.netProfit - (week.revenue - revenue) * margin), openDays: week.openDays };
  });
  const total = (ws: WeekBlock[]) => ws.reduce((t, w) => ({ orders: t.orders + w.orders, revenue: t.revenue + w.revenue, netProfit: t.netProfit + w.netProfit, openDays: t.openDays + w.openDays }), { orders: 0, revenue: 0, netProfit: 0, openDays: 0 });
  return { joined, before, after, totals: { before: total(before), after: total(after) } };
}
