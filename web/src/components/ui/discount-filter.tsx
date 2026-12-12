import { cn } from '@/lib/utils';

/** Minimum-discount slider with a histogram of how many places offer each level. */
export function DiscountFilter({ value, onChange, discounts }: { value: number; onChange: (v: number) => void; discounts: number[] }) {
  const levels = [5, 10, 15, 20, 25, 30, 35, 40];
  const counts = levels.map((level) => discounts.filter((d) => d === level).length);
  const peak = Math.max(1, ...counts);
  const matching = discounts.filter((d) => d >= value).length;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-ink">{value ? `${value}% off or more` : 'Any discount'}</span>
        <span className="text-slate tnum">{matching} {matching === 1 ? 'place' : 'places'}</span>
      </div>
      <div className="relative">
        <div className="flex h-10 items-end gap-1" aria-hidden>
          {levels.map((level, i) => (
            <div key={level} className="flex flex-1 flex-col items-center justify-end gap-1">
              {counts[i] > 0 && <span className={cn('text-[10.5px] tnum', level >= value ? 'text-ink' : 'text-fog')}>{counts[i]}</span>}
              <div className={cn('w-full rounded-[2px] transition-colors duration-150', level >= value ? 'bg-ink' : 'bg-rule')}
                style={{ height: `${counts[i] ? 4 + (counts[i] / peak) * 22 : 2}px` }} />
            </div>
          ))}
        </div>
        <input
          type="range" min={0} max={40} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Minimum discount" aria-valuetext={value ? `${value}% off or more, ${matching} places` : `Any discount, ${matching} places`}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
        <div className="relative mt-1.5 h-[3px] rounded-full bg-rule" aria-hidden>
          <div className="absolute inset-y-0 right-0 rounded-full bg-ink transition-[left] duration-150" style={{ left: `${(value / 40) * 100}%` }} />
          <div className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper shadow-lift ring-2 ring-ink transition-[left] duration-150" style={{ left: `${(value / 40) * 100}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] text-slate tnum" aria-hidden>
          <span>Any</span><span>10%</span><span>20%</span><span>30%</span><span>40%</span>
        </div>
      </div>
    </div>
  );
}
