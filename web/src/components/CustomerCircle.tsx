// Map overlay on the shop screen: how many nearby customers sit inside the offer radius, and how far they'd walk.
export function CustomerCircle({ inside, radiusLabel, walks }: {
  inside: number; radiusLabel: string; walks: number[];
}) {
  const sorted = [...walks].filter((m) => Number.isFinite(m)).sort((a, b) => a - b);
  const stats = sorted.length ? [
    { label: 'Nearest', value: sorted[0] },
    { label: 'Typical', value: sorted[Math.floor(sorted.length / 2)] },
    { label: 'Farthest', value: sorted.at(-1)! },
  ] : [];
  return (
    <div className="pointer-events-none absolute top-4 left-4 w-[232px] rounded-xl bg-paper/95 shadow-[0_1px_2px_rgb(0_0_0/0.08),0_8px_24px_-12px_rgb(0_0_0/0.3)] ring-1 ring-black/5 backdrop-blur-sm">
      <div className="px-3.5 pt-3 pb-2.5">
        <p className="text-[13px] text-graphite"><span className="text-[20px] leading-none font-semibold tracking-[-0.03em] text-ink tnum">{inside}</span> {inside === 1 ? 'customer' : 'customers'}</p>
        <p className="mt-0.5 text-[11.5px] text-slate">within {radiusLabel}</p>
      </div>
      {stats.length > 0 ? (
        <dl className="grid grid-cols-3 border-t border-rule px-3.5 py-2.5">
          {stats.map((s) => (
            <div key={s.label}>
              <dt className="text-[11px] text-slate">{s.label}</dt>
              <dd className="text-[14px] font-semibold text-ink tnum">{s.value} min</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="border-t border-rule px-3.5 py-2.5 text-[12px] text-slate">No one inside the circle right now.</p>
      )}
    </div>
  );
}
