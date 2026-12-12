import { cn } from '@/lib/utils';

/** Pick any walking distance. Shows the distance and roughly how long the walk to its edge takes. */
export function DistanceSlider({ value, onChange, min = 0.1, max = 1.5, className }: {
  value: number; onChange: (miles: number) => void; min?: number; max?: number; className?: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  const minutes = Math.max(1, Math.round((value * 1609.344 * 1.25) / 80));
  const label = value < 0.995 ? `${value.toFixed(2).replace(/^0/, '')} mi` : `${value.toFixed(value % 1 ? 2 : 0)} mi`;
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-ink">Within {label}</span>
        <span className="text-slate tnum">about a {minutes} min walk</span>
      </div>
      <div className="relative h-6">
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-rule" aria-hidden>
          <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
        </div>
        <div className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper shadow-lift ring-2 ring-ink" style={{ left: `${pct}%` }} aria-hidden />
        <input type="range" min={min} max={max} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Distance" aria-valuetext={`Within ${label}, about a ${minutes} minute walk`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
      <div className="flex justify-between text-[11px] text-slate tnum" aria-hidden><span>0.1 mi</span><span>½ mi</span><span>1 mi</span><span>1.5 mi</span></div>
    </div>
  );
}
