import { cn } from '@/lib/utils';

/** Pick any walking distance. Shows the distance and roughly how long the walk to its edge takes. */
export function DistanceSlider({ value, onChange, min = 0.1, max = 1.5, className }: {
  value: number; onChange: (miles: number) => void; min?: number; max?: number; className?: string;
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const minutes = Math.max(1, Math.round((value * 1609.344 * 1.25) / 80));
  const label = `${Number(value.toFixed(2))} mi`;
  const ticks = [...new Set([min, 0.5, 1, max])].filter((tick) => tick >= min && tick <= max).sort((a, b) => a - b);
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[13px]">
        <span className="font-medium text-ink">Within {label}</span>
        <span className="text-slate tnum">~{minutes} min walk</span>
      </div>
      <div className="group relative mx-2 h-8">
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-rule" aria-hidden>
          <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
        </div>
        <div className="pointer-events-none absolute top-1/2 size-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper shadow-lift ring-2 ring-ink outline-offset-2 outline-ink group-has-[input:focus-visible]:outline-2" style={{ left: `${pct}%` }} aria-hidden />
        <input type="range" min={min} max={max} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Distance" aria-valuetext={`Within ${label}, about a ${minutes} minute walk`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
      <div className="relative mx-2 h-4 text-[11px] text-slate tnum" aria-hidden>
        {ticks.map((tick) => <span key={tick} className="absolute whitespace-nowrap" style={{
          left: `${((tick - min) / (max - min)) * 100}%`,
          transform: tick === min ? undefined : tick === max ? 'translateX(-100%)' : 'translateX(-50%)',
        }}>{tick} mi</span>)}
      </div>
    </div>
  );
}
