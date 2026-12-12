import traffic from '@/data/city/traffic.json';
import { tileX, tileZ } from '@/lib/geo';

export type DayType = 'weekday' | 'weekend';
export type Street = { name: string; weight: number; points: Float32Array; length: number; mid: [number, number] };

const raw = traffic as unknown as { hourly: Record<DayType, number[]>; streets: { n: string; w: number; p: number[] }[] };
export const hourly = raw.hourly;

export const streets: Street[] = raw.streets.map(({ n, w, p }) => {
  const points = new Float32Array(p.length);
  let length = 0;
  let ax = 0, az = 0; // delta-encoded: first point absolute, then differences
  for (let i = 0; i < p.length; i += 2) {
    ax += p[i]; az += p[i + 1];
    points[i] = tileX(ax);
    points[i + 1] = tileZ(az);
    if (i) length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  }
  const m = Math.floor(p.length / 4) * 2;
  return { name: titleCase(n), weight: w, points, length, mid: [points[m], points[m + 1]] as [number, number] };
}).filter((street) => street.length > 1);

function titleCase(name: string) {
  return name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bStreet\b/g, 'St').replace(/\bAvenue\b/g, 'Ave').replace(/\bPlace\b/g, 'Pl').replace(/\bEast\b/g, 'E').replace(/\bWest\b/g, 'W');
}

export const intensity = (day: DayType, hour: number) => {
  const h = Math.floor(hour) % 24, next = (h + 1) % 24, f = hour - Math.floor(hour);
  return hourly[day][h] * (1 - f) + hourly[day][next] * f;
};

export const formatHour = (hour: number) => {
  const h = Math.floor(hour) % 24, m = Math.round((hour % 1) * 60);
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${suffix}`;
};
