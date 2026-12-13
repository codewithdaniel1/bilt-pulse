/** Minimum discount as a slider (0-40%, steps of 5), with how many places qualify. */
export function DiscountFilter({ value, onChange, discounts }: { value: number; onChange: (v: number) => void; discounts: number[] }) {
  const max = 40;
  const pct = (value / max) * 100;
  const count = discounts.filter((d) => d >= value).length;
  const label = value ? `${value}% off or more` : 'Any discount';
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-ink">{label}</span>
        <span className="text-slate tnum">{count} {count === 1 ? 'place' : 'places'}</span>
      </div>
      <div className="group relative mx-2 h-8">
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-ink" aria-hidden>
          <div className="h-full rounded-full bg-rule" style={{ width: `${pct}%` }} />
        </div>
        {[0, 10, 20, 30, 40].map((t) => (
          <span key={t} className="pointer-events-none absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper" style={{ left: `${(t / max) * 100}%` }} aria-hidden />
        ))}
        <div className="pointer-events-none absolute top-1/2 size-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-paper shadow-lift ring-2 ring-ink outline-offset-2 outline-ink group-has-[input:focus-visible]:outline-2" style={{ left: `${pct}%` }} aria-hidden />
        <input type="range" min={0} max={max} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))}
          aria-label="Minimum discount" aria-valuetext={`${label}, ${count} places`}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </div>
      <div className="relative mx-2 h-4 text-[11px] text-slate tnum" aria-hidden>
        {[0, 10, 20, 30, 40].map((t) => (
          <span key={t} className="absolute whitespace-nowrap" style={{ left: `${(t / max) * 100}%`, transform: t === 0 ? undefined : t === max ? 'translateX(-100%)' : 'translateX(-50%)' }}>{t ? `${t}%` : 'Any'}</span>
        ))}
      </div>
    </div>
  );
}
