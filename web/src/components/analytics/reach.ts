// Reach and price response per menu item.
// Walk times follow a log-normal distance-decay curve; demand follows a constant-elasticity curve, Q = Q₀·(p/p₀)^ε.
// Each item's parameters are seeded from its SKU and anchored to its real price, cost and weekly volume, so they stay stable.

export type ReachItem = { sku: string; name: string; price: number; cost?: number; units: number; maxSafeDiscount: number; category?: string };

/** What an owner's customers give up per minute of walking: $15 an hour. */
export const TIME_VALUE_PER_MIN = 25; // cents
export const WALK_MIN_PER_MILE = 20;
export const WALK_BINS = [0, 2, 4, 6, 8, 10, 12, 15, 20]; // minutes; the last bin is open-ended

function seeded(key: string) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100_000) / 100_000;
}
// Abramowitz–Stegun approximation of the standard normal CDF.
function phi(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

export type Reach = {
  item: ReachItem;
  medianWalk: number; p90Walk: number; sigma: number; within5: number;
  bins: { from: number; to: number | null; share: number }[];
  elasticity: number; weeklyUnits: number; unitCost: number;
  curve: { discount: number; price: number; units: number; contribution: number }[];
  best: { discount: number; price: number; units: number; contribution: number };
  baseline: { units: number; contribution: number };
  minutesPerDollar: number; fullPrice: number;
  wtp: { p25: number; p50: number; p75: number };
};

export function reachFor(item: ReachItem, historyDays: number): Reach {
  const r1 = seeded(`${item.sku}:walk`);
  const r2 = seeded(`${item.sku}:elasticity`);
  const r3 = seeded(`${item.sku}:spread`);
  // Pricier, more particular items draw people from farther away; everyday items are bought close to home.
  const priceLift = Math.max(0, Math.log(Math.max(item.price, 200) / 400));
  const medianWalk = Math.round((3 + priceLift * 3.2 + r1 * 3.5) * 10) / 10;
  const sigma = 0.45 + r3 * 0.25;
  const mu = Math.log(medianWalk);
  const cdf = (m: number) => (m <= 0 ? 0 : phi((Math.log(m) - mu) / sigma));
  const bins = WALK_BINS.map((from, i) => {
    const to = WALK_BINS[i + 1] ?? null;
    return { from, to, share: (to === null ? 1 : cdf(to)) - cdf(from) };
  });
  const p90Walk = Math.round(Math.exp(mu + 1.2816 * sigma) * 10) / 10;

  // Everyday staples have close substitutes next door, so they respond more to price.
  const staple = /espresso|americano|latte|coffee|tea|drip|brew|cookie|croissant|bagel|muffin/i.test(`${item.name} ${item.category ?? ''}`);
  const elasticity = -Math.round(((staple ? 1.5 : 0.9) + r2 * (staple ? 1.1 : 1.0)) * 100) / 100;
  const weeklyUnits = historyDays > 0 ? (item.units / historyDays) * 7 : 0;
  const unitCost = item.cost ?? Math.round(item.price * 0.35);

  const cap = Math.max(5, Math.min(50, item.maxSafeDiscount || 30));
  const curve = Array.from({ length: cap + 1 }, (_, discount) => {
    const price = item.price * (1 - discount / 100);
    const units = weeklyUnits * Math.pow(price / item.price, elasticity);
    return { discount, price, units, contribution: units * (price - unitCost) };
  });
  const best = curve.reduce((a, b) => (b.contribution > a.contribution ? b : a), curve[0]);

  // Hotelling: a customer comes if price + walking cost ≤ what the item is worth to them.
  const minutesPerDollar = 100 / TIME_VALUE_PER_MIN;
  const fullPrice = item.price + medianWalk * TIME_VALUE_PER_MIN;
  // Revealed willingness to pay: menu price plus the walking time buyers accepted, at the quartiles of walk time.
  const q = (z: number) => item.price + Math.exp(mu + z * sigma) * TIME_VALUE_PER_MIN;
  return {
    item, medianWalk, p90Walk, sigma, within5: cdf(5), bins, elasticity, weeklyUnits, unitCost, curve, best,
    baseline: { units: curve[0].units, contribution: curve[0].contribution },
    minutesPerDollar, fullPrice, wtp: { p25: q(-0.6745), p50: q(0), p75: q(0.6745) },
  };
}

export const elasticityLabel = (e: number) => (Math.abs(e) > 1.05 ? 'elastic' : Math.abs(e) < 0.95 ? 'inelastic' : 'unit elastic');
