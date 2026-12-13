import { money } from '@/lib/format';

/** Top price as a slider: $3 to $25 in 50¢ steps; the far right end means any price. Values are cents, null = any. */
export function PriceSlider({ value, onChange, prices }: { value: number | null; onChange: (cents: number | null) => void; prices: number[] }) {
  const min = 300, max = 2500, any = 2550;
  const position = value ?? any;
  const pct = ((position - min) / (any - min)) * 100;
  const count = prices.filter((p) => value === null || p <= value).length;
  const label = value === null ? 'Any price' : `Under ${money(value)}`;
  const ticks: [number, string][] = [[300, '$3'], [1000, '$10'], [1500, '$15'], [2000, '$20'], [any, 'Any']];
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-ink">{label}</span>
        <span className="text-slate tnum">{count} {count === 1 ? 'place' : 'places'}</span>
      </div>
      <div className="group relative mx-2 h-8">
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-rule" aria-hidden>
          <div className="h-full rounded-full bg-ink" style={{ width: `${pct}%` }} />
        </div>
        <div className="pointer-events-none absolute top-1/2 size-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper shadow-lift ring-2 ring-ink outline-offset-2 outline-ink group-has-[input:focus-visible]:outline-2" style={{ left: `${pct}%` }} aria-hidden />
        <input type="range" min={min} max={any} step={50} value={position}
          onChange={(e) => { const v = Number(e.target.value); onChange(v > max ? null : v); }}
          aria-label="Top price" aria-valuetext={`${label}, ${count} places`}
          className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
      <div className="relative mx-2 h-4 text-[11px] text-slate tnum" aria-hidden>
        {ticks.map(([t, l]) => (
          <span key={t} className="absolute whitespace-nowrap" style={{ left: `${((t - min) / (any - min)) * 100}%`, transform: t === min ? undefined : t === any ? 'translateX(-100%)' : 'translateX(-50%)' }}>{l}</span>
        ))}
      </div>
    </div>
  );
}
