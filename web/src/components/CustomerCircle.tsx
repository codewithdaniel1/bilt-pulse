// Map overlay on the shop screen: how many nearby customers sit inside the offer radius, and how far they'd walk.
import { motion } from 'motion/react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';

const BUCKETS = [0, 3, 6, 9, 12, 15]; // walk minutes; the last bucket is open-ended

export function CustomerCircle({ inside, radiusLabel, walks, shown, onToggle }: {
  inside: number; radiusLabel: string; walks: number[]; shown: boolean; onToggle: () => void;
}) {
  const sorted = [...walks].filter((m) => Number.isFinite(m)).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  const farthest = sorted.at(-1) ?? null;
  const counts = BUCKETS.map((from, i) => sorted.filter((m) => m >= from && (BUCKETS[i + 1] === undefined || m < BUCKETS[i + 1])).length);
  const peak = Math.max(1, ...counts);
  return (
    <div className="pointer-events-none absolute top-4 left-4 w-[272px] rounded-2xl bg-paper/95 p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.08),0_12px_32px_-14px_rgb(0_0_0/0.35)] ring-1 ring-black/5 backdrop-blur-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-baseline gap-1.5 text-ink">
            <span className="text-[28px] leading-none font-semibold tracking-[-0.04em] tnum">{inside}</span>
            <span className="text-[13px] font-medium">customers nearby</span>
          </p>
          <p className="mt-1 text-[12px] text-slate">Inside your {radiusLabel} circle, by minutes of walking</p>
        </div>
        <button type="button" aria-pressed={shown} aria-label={shown ? 'Hide customers on the map' : 'Show customers on the map'} onClick={onToggle}
          title={shown ? 'Hide customers' : 'Show customers'}
          className={cn('pointer-events-auto grid size-8 shrink-0 place-items-center rounded-full! transition-colors',
            shown ? 'bg-ink text-paper hover:bg-graphite' : 'bg-mist text-slate ring-1 ring-rule ring-inset hover:text-ink')}>
          {shown ? <Eye className="size-4" aria-hidden /> : <EyeOff className="size-4" aria-hidden />}
        </button>
      </div>
      {sorted.length > 0 && <>
        <div className="mt-3 flex h-9 items-end gap-1" role="img"
          aria-label={`Walk times: ${counts.map((c, i) => `${c} within ${BUCKETS[i]}${BUCKETS[i + 1] ? `–${BUCKETS[i + 1]}` : '+'} min`).join(', ')}`}>
          {counts.map((c, i) => <motion.span key={BUCKETS[i]} className={cn('flex-1 rounded-t-[3px]', c === peak ? 'bg-ink' : 'bg-fog/70')}
            initial={{ height: 0 }} animate={{ height: `${Math.max(c ? 12 : 4, (c / peak) * 100)}%` }} transition={{ duration: 0.5, delay: i * 0.04, ease: [0.16, 1, 0.3, 1] }} />)}
        </div>
        <div className="mt-1 flex gap-1 text-[10px] text-slate tnum" aria-hidden title="Minutes walking to your shop">
          {BUCKETS.map((b, i) => <span key={b} className="flex-1 text-center">{BUCKETS[i + 1] === undefined ? `${b}+` : b}</span>)}
        </div>
        <p className="mt-2 border-t border-rule pt-2 text-[12px] text-slate tnum">
          Most walk about <span className="font-medium whitespace-nowrap text-ink">{median} min</span>; the farthest is <span className="font-medium whitespace-nowrap text-ink">{farthest} min</span> away.
        </p>
      </>}
    </div>
  );
}
