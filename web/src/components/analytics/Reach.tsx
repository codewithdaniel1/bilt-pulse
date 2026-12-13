// How far customers walk for each item, and how its demand responds to a discount.
import { useMemo, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { motion } from 'motion/react';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { elasticityLabel, reachFor, TIME_VALUE_PER_MIN, WALK_MIN_PER_MILE, type Reach as ReachModel, type ReachItem } from './reach-model';

const ease = [0.16, 1, 0.3, 1] as const;
const miles = (minutes: number) => (minutes / WALK_MIN_PER_MILE).toFixed(2);
const perWeek = (cents: number) => `${cents < 0 ? '−' : '+'}${money(Math.round(Math.abs(cents)))}/wk`;

export function Reach({ items, historyDays, period }: { items: ReachItem[]; historyDays: number; period: string }) {
  const rows = useMemo(() => items.filter((i) => i.units > 0).sort((a, b) => b.units * b.price - a.units * a.price).slice(0, 8)
    .map((item) => reachFor(item, historyDays)), [items, historyDays]);
  const [sku, setSku] = useState<string | null>(null);
  const selected = rows.find((r) => r.item.sku === sku) ?? rows[0];
  if (!selected) return null;
  return <section aria-labelledby="reach-title" className="relative rounded-xl border border-rule bg-paper">
    <header className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule px-4 py-2.5 sm:px-5">
      <div className="min-w-0">
        <h2 id="reach-title" className="text-[13.5px] font-semibold tracking-[-0.01em]">How far customers walk, and what they'll pay</h2>
        <p className="text-[12px] text-slate">{period}. Walking time is valued at ${(TIME_VALUE_PER_MIN * 60 / 100).toFixed(0)} an hour, so every minute is part of the price.</p>
      </div>
      <label className="flex items-center gap-2 text-[12.5px] text-slate">Item
        <select value={selected.item.sku} onChange={(e) => setSku(e.target.value)}
          className="h-8 max-w-[14rem] truncate rounded-md border border-rule bg-paper px-2 text-[13px] text-ink">
          {rows.map((r) => <option key={r.item.sku} value={r.item.sku}>{r.item.name}</option>)}
        </select>
      </label>
    </header>

    <div className="grid grid-cols-1 gap-0 lg:grid-cols-2 [&>*]:min-w-0">
      <WalkHistogram r={selected} />
      <PriceResponse key={selected.item.sku} r={selected} />
    </div>

    <div className="overflow-x-auto border-t border-rule">
      <table className="w-full min-w-[760px] text-left text-[13px] whitespace-nowrap">
        <thead className="text-[12px] text-slate"><tr className="border-b border-rule">
          <th scope="col" className="py-2 pl-4 font-medium sm:pl-5">Item</th>
          <th scope="col" className="px-3 text-right font-medium" title="Half of buyers walk less than this">Median walk</th>
          <th scope="col" className="px-3 text-right font-medium" title="90% of buyers come from within this walk">Catchment</th>
          <th scope="col" className="px-3 text-right font-medium" title="Percent change in units for a 1% change in price">Elasticity</th>
          <th scope="col" className="px-3 text-right font-medium" title="Menu price plus the walking time the median buyer gives up">Full price</th>
          <th scope="col" className="px-3 text-right font-medium" title="Discount that earns the most contribution">Best discount</th>
          <th scope="col" className="pr-4 text-right font-medium sm:pr-5">Contribution lift</th>
        </tr></thead>
        <tbody className="divide-y divide-rule">
          {rows.map((r) => <tr key={r.item.sku} onClick={() => setSku(r.item.sku)} aria-selected={r === selected}
            className={cn('cursor-pointer transition-colors hover:bg-mist/50', r === selected && 'bg-mist/70')}>
            <th scope="row" className="max-w-[15rem] truncate py-2.5 pl-4 font-medium text-ink sm:pl-5">{r.item.name}</th>
            <td className="px-3 text-right text-ink tnum">{r.medianWalk.toFixed(1)} min</td>
            <td className="px-3 text-right text-ink tnum">{r.p90Walk.toFixed(0)} min <span className="text-slate">({miles(r.p90Walk)} mi)</span></td>
            <td className="px-3 text-right tnum"><span className="text-ink">{r.elasticity.toFixed(2)}</span> <span className="text-[11.5px] text-slate">{elasticityLabel(r.elasticity)}</span></td>
            <td className="px-3 text-right text-ink tnum">{money(Math.round(r.fullPrice))}</td>
            <td className="px-3 text-right tnum">{r.best.discount ? <span className="font-medium text-ink">{r.best.discount}% → {money(Math.round(r.best.price))}</span> : <span className="text-slate">Hold price</span>}</td>
            <td className="pr-4 text-right tnum sm:pr-5">{r.best.discount ? <span className="font-medium text-ink">{perWeek(r.best.contribution - r.baseline.contribution)}</span> : <span className="text-slate">—</span>}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}

function WalkHistogram({ r }: { r: ReachModel }) {
  const max = Math.max(...r.bins.map((b) => b.share));
  return <div className="border-b border-rule px-4 py-4 sm:px-5 lg:border-r lg:border-b-0">
    <h3 className="text-[12.5px] font-medium text-slate">Distance decay</h3>
    <p className="mt-1 text-[14px] leading-snug text-ink text-pretty">
      Half of {r.item.name} buyers walk under <strong className="font-semibold tnum">{r.medianWalk.toFixed(1)} min</strong>; 90% come from within <strong className="font-semibold tnum">{r.p90Walk.toFixed(0)} min</strong> ({miles(r.p90Walk)} mi), its catchment.
    </p>
    <div role="img" aria-label={`Share of buyers by walk time: ${r.bins.map((b) => `${b.from}${b.to === null ? '+' : `–${b.to}`} min ${Math.round(b.share * 100)}%`).join(', ')}`}
      className="mt-4 flex h-36 items-end gap-1.5 border-b border-rule">
      {r.bins.map((b, i) => {
        const median = r.medianWalk >= b.from && (b.to === null || r.medianWalk < b.to);
        return <div key={b.from} className="relative flex h-full flex-1 flex-col justify-end">
          <span className="mb-1 text-center text-[10.5px] text-slate tnum">{Math.round(b.share * 100)}%</span>
          <motion.span className={cn('w-full rounded-t-[3px]', median ? 'bg-brass' : b.to !== null && b.to <= r.p90Walk ? 'bg-graphite/55' : 'bg-fog/60')}
            initial={{ height: 0 }} animate={{ height: `${(b.share / (max || 1)) * 78}%` }} transition={{ duration: 0.55, delay: i * 0.03, ease }} />
        </div>;
      })}
    </div>
    <div className="mt-1 flex gap-1.5 text-[10.5px] text-slate tnum" aria-hidden>
      {r.bins.map((b) => <span key={b.from} className="flex-1 text-center">{b.to === null ? `${b.from}+` : `${b.from}–${b.to}`}</span>)}
    </div>
    <p className="mt-0.5 text-right text-[10.5px] text-slate">minutes walked</p>
    <dl className="mt-3 grid grid-cols-3 divide-x divide-rule rounded-lg bg-mist/60 text-[12px] tnum">
      <div className="px-2.5 py-1.5"><dt className="text-slate">Within 5 min</dt><dd className="font-medium text-ink">{Math.round(r.within5 * 100)}%</dd></div>
      <div className="px-2.5 py-1.5"><dt className="text-slate">Full price</dt><dd className="font-medium text-ink">{money(Math.round(r.fullPrice))}</dd></div>
      <div className="px-2.5 py-1.5"><dt className="text-slate">Willing to pay</dt><dd className="font-medium text-ink">{money(Math.round(r.wtp.p25))}–{money(Math.round(r.wtp.p75))}</dd></div>
    </dl>
    <p className="mt-2 text-[11.5px] leading-relaxed text-slate">Full price is the menu price plus the time the median buyer spends walking. Buyers who walk farther reveal a higher willingness to pay; the range covers the middle half of buyers.</p>
  </div>;
}

function PriceResponse({ r }: { r: ReachModel }) {
  const [index, setIndex] = useState<number | null>(null);
  const W = 520, H = 170;
  const cs = r.curve.map((c) => c.contribution);
  const us = r.curve.map((c) => c.units);
  const cMax = Math.max(...cs), cMin = Math.min(0, ...cs);
  const uMax = Math.max(...us);
  const x = (d: number) => 6 + (d / (r.curve.length - 1)) * (W - 12);
  const yC = (v: number) => 12 + (1 - (v - cMin) / (cMax - cMin || 1)) * (H - 24);
  const yU = (v: number) => 12 + (1 - v / (uMax || 1)) * (H - 24);
  const path = (ys: number[], y: (v: number) => number) => ys.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const shown = r.curve[index ?? r.best.discount];
  const lift = shown.contribution - r.baseline.contribution;
  const unitLift = shown.units / (r.baseline.units || 1) - 1;
  function scrub(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setIndex(Math.round(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * (r.curve.length - 1)));
  }
  const reachGain = ((r.item.price - shown.price) / 100) * r.minutesPerDollar;
  return <div className="px-4 py-4 sm:px-5">
    <h3 className="text-[12.5px] font-medium text-slate">Price response</h3>
    <p className="mt-1 text-[14px] leading-snug text-ink text-pretty">
      Own-price elasticity of <strong className="font-semibold tnum">{r.elasticity.toFixed(2)}</strong> ({elasticityLabel(r.elasticity)}): a 10% price cut moves units about <span className="tnum">{Math.abs(r.elasticity * 10).toFixed(0)}%</span>.{' '}
      {r.best.discount
        ? <>Contribution peaks at <strong className="font-semibold tnum">{r.best.discount}% off ({money(Math.round(r.best.price))})</strong>, where marginal revenue meets marginal cost.</>
        : <>Demand is too {Math.abs(r.elasticity) < 1 ? 'inelastic' : 'thin at this margin'} for a discount to pay; hold the price.</>}
    </p>
    <div className="relative mt-3">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[170px] w-full touch-none" role="img"
        aria-label={`Weekly contribution and units by discount for ${r.item.name}. Best discount ${r.best.discount}%.`}
        onPointerMove={scrub} onPointerDown={scrub} onPointerLeave={() => setIndex(null)}>
        <line x1="0" x2={W} y1={yC(r.baseline.contribution)} y2={yC(r.baseline.contribution)} stroke="#000" strokeOpacity="0.18" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
        <path d={path(us, yU)} fill="none" stroke="#000" strokeOpacity="0.4" strokeWidth="1.3" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        <motion.path d={path(cs, yC)} fill="none" stroke="#000" strokeWidth="1.8" vectorEffect="non-scaling-stroke" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease }} />
        <line x1={x(r.best.discount)} x2={x(r.best.discount)} y1="0" y2={H} stroke="#000" strokeOpacity="0.3" vectorEffect="non-scaling-stroke" />
        <circle cx={x(shown.discount)} cy={yC(shown.contribution)} r="3.5" fill="#fff" stroke="#000" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-between text-[10.5px] text-slate tnum"><span>Full price</span><span>{r.curve.length - 1}% off</span></div>
    </div>
    <div className="mt-1 flex flex-wrap items-center gap-x-4 text-[11.5px] text-slate" aria-hidden>
      <span className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 bg-ink" />Contribution a week</span>
      <span className="flex items-center gap-1.5"><span className="w-3.5 border-t border-dashed border-ink/50" />Units a week</span>
    </div>
    <dl className="mt-3 grid grid-cols-2 divide-rule rounded-lg bg-mist/60 text-[12px] tnum sm:grid-cols-4 sm:divide-x" aria-live="polite">
      <div className="px-2.5 py-1.5"><dt className="text-slate">At {shown.discount}% off</dt><dd className="font-medium text-ink">{money(Math.round(shown.price))}</dd></div>
      <div className="px-2.5 py-1.5"><dt className="text-slate">Units</dt><dd className="font-medium text-ink">{shown.units.toFixed(0)}/wk <span className="text-slate">({unitLift >= 0 ? '+' : '−'}{Math.abs(unitLift * 100).toFixed(0)}%)</span></dd></div>
      <div className="px-2.5 py-1.5"><dt className="text-slate">Contribution</dt><dd className="font-medium text-ink">{shown.discount ? perWeek(lift) : money(Math.round(shown.contribution)) + '/wk'}</dd></div>
      <div className="px-2.5 py-1.5"><dt className="text-slate">Extra reach</dt><dd className="font-medium text-ink">{shown.discount ? `+${reachGain.toFixed(1)} min walk` : '—'}</dd></div>
    </dl>
    <p className="mt-2 text-[11.5px] leading-relaxed text-slate">Each $1 off is worth {r.minutesPerDollar.toFixed(0)} more minutes of walking to a buyer, so a discount widens the catchment as well as moving existing buyers along the demand curve.</p>
  </div>;
}
