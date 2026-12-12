import { cn } from '@/lib/utils';
import { MILE } from '@/lib/geo';

const milesLabel = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** Pick any walking distance. Shows the distance and roughly how long the walk to its edge takes. */
export function DistanceSlider({ value, onChange, min = 0.1, max = 1.5, className }: {
  value: number; onChange: (miles: number) => void; min?: number; max?: number; className?: string;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  const minutes = Math.max(1, Math.round((value * MILE * 1.25) / 80));
  const label = `${milesLabel.format(value)} mi`;
  const showWalk = value <= 1.5;
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12px]">
        <span className="font-medium text-ink">Within {label}</span>
        {showWalk && <span className="text-slate tnum">~{minutes} min walk</span>}
      </div>
      <div className="relative mx-1 h-6 rounded focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-rule" aria-hidden>
          <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
        </div>
        <div className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper shadow-lift ring-2 ring-ink" style={{ left: `${pct}%` }} aria-hidden />
        <input type="range" min={min} max={max} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Map radius" aria-valuetext={`Within ${label}${showWalk ? `, about a ${minutes} minute walk` : ''}`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
      <div className="flex justify-between text-[11px] text-slate tnum" aria-hidden><span>{min} mi</span><span>{max} mi</span></div>
    </div>
  );
}
