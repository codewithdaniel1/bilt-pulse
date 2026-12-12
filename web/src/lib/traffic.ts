import traffic from '@/data/city/traffic.json';
import { tileX, tileZ } from '@/lib/geo';

export type DayType = 'weekday' | 'weekend';
export type Street = { name: string; weight: number; points: Float32Array; length: number; mid: [number, number] };

const raw = traffic as unknown as { hourly: Record<DayType, number[]>; streets: { n: string; w: number; p: number[] }[] };
export const hourly = raw.hourly;

export const streets: Street[] = raw.streets.map(({ n, w, p }) => {
  const points = new Float32Array(p.length);
  let length = 0;
  for (let i = 0; i < p.length; i += 2) {
    points[i] = tileX(p[i]);
    points[i + 1] = tileZ(p[i + 1]);
    if (i) length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  }
  const m = Math.floor(p.length / 4) * 2;
  return { name: titleCase(n), weight: w, points, length, mid: [points[m], points[m + 1]] as [number, number] };
}).filter((street) => street.length > 1);

function titleCase(name: string) {
  return name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bStreet\b/g, 'St').replace(/\bAvenue\b/g, 'Ave').replace(/\bPlace\b/g, 'Pl').replace(/\bEast\b/g, 'E').replace(/\bWest\b/g, 'W');
}

/** People per hour passing an average high-demand block, used to turn indices into counts. */
const PEAK_PER_HOUR = 2400;
export const intensity = (day: DayType, hour: number) => {
  const h = Math.floor(hour) % 24, next = (h + 1) % 24, f = hour - Math.floor(hour);
  return hourly[day][h] * (1 - f) + hourly[day][next] * f;
};

/** Busiest named streets inside a circle, by demand weight x length inside the circle. */
export function busiestStreets(radius: number, day: DayType, hour: number, limit = 5) {
  const level = intensity(day, hour);
  const byName = new Map<string, { score: number; weight: number }>();
  for (const street of streets) {
    let inside = 0;
    for (let i = 2; i < street.points.length; i += 2) {
      const mx = (street.points[i] + street.points[i - 2]) / 2, mz = (street.points[i + 1] + street.points[i - 1]) / 2;
      if (Math.hypot(mx, mz) <= radius) inside += Math.hypot(street.points[i] - street.points[i - 2], street.points[i + 1] - street.points[i - 1]);
    }
    if (!inside) continue;
    const entry = byName.get(street.name) ?? { score: 0, weight: 0 };
    entry.score += inside * street.weight;
    entry.weight = Math.max(entry.weight, street.weight);
    byName.set(street.name, entry);
  }
  return [...byName.entries()]
    .sort((a, b) => b[1].weight - a[1].weight || b[1].score - a[1].score)
    .slice(0, limit)
    .map(([name, { weight }]) => ({ name, perHour: Math.round((PEAK_PER_HOUR * weight * level) / 10) * 10 }));
}

/** The three best hours to launch: highest foot traffic during opening hours (7:00-21:00). */
export function bestHours(day: DayType) {
  return hourly[day].map((value, hour) => ({ hour, value })).filter(({ hour }) => hour >= 7 && hour <= 21)
    .sort((a, b) => b.value - a.value).slice(0, 3).map(({ hour }) => hour).sort((a, b) => a - b);
}

export const formatHour = (hour: number) => {
  const h = Math.floor(hour) % 24, m = Math.round((hour % 1) * 60);
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${suffix}`;
};
