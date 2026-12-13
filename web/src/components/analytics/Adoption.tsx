// Store activity before and since the shop started using Pulse.
import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { WeekBlock } from './model';

const ease = [0.16, 1, 0.3, 1] as const;
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const label = (date: string) => shortDate.format(new Date(date + 'T00:00:00Z'));
const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString('en-US')}`;
type Totals = { orders: number; revenue: number; netProfit: number; openDays: number };

function Change({ before, after }: { before: number; after: number }) {
  if (!before) return null;
  const pct = ((after - before) / Math.abs(before)) * 100;
  const Icon = pct >= 0 ? ArrowUpRight : ArrowDownRight;
  return <span className={cn('inline-flex items-center gap-0.5 text-[12px] font-medium tnum', pct >= 0 ? 'text-ink' : 'text-slate')}>
    <Icon className="size-3.5" aria-hidden />{pct >= 0 ? '+' : '−'}{Math.abs(pct).toFixed(1)}%
  </span>;
}

export function Adoption({ joined, before, after, totals, offerOrders }: {
  joined: string; before: WeekBlock[]; after: WeekBlock[]; totals: { before: Totals; after: Totals }; offerOrders: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const b = totals.before;
  const a = totals.after;
  const perDay = (t: Totals, key: 'orders' | 'revenue' | 'netProfit') => (t.openDays ? t[key] / t.openDays : 0);
  const extraOrders = perDay(a, 'orders') - perDay(b, 'orders');
  const extraRevenueWeek = (perDay(a, 'revenue') - perDay(b, 'revenue')) * 7;
  const cells = [
    { label: 'Orders a day', before: perDay(b, 'orders'), after: perDay(a, 'orders'), format: (v: number) => v.toFixed(0) },
    { label: 'Revenue a day', before: perDay(b, 'revenue'), after: perDay(a, 'revenue'), format: dollars },
    { label: 'Average order', before: b.orders ? b.revenue / b.orders : 0, after: a.orders ? a.revenue / a.orders : 0, format: (v: number) => money(Math.round(v)) },
    { label: 'Net profit a day', before: perDay(b, 'netProfit'), after: perDay(a, 'netProfit'), format: dollars },
  ];
  const weeks = [...before.map((w) => ({ ...w, phase: 'before' as const })), ...after.map((w) => ({ ...w, phase: 'after' as const }))];
  const max = Math.max(1, ...weeks.map((w) => w.orders));
  const shown = hover !== null ? weeks[hover] : null;
  return <section aria-labelledby="adoption-title" className="relative rounded-xl border border-rule bg-paper">
    <header className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule px-4 py-2.5 sm:px-5">
      <div className="min-w-0">
        <h2 id="adoption-title" className="text-[13.5px] font-semibold tracking-[-0.01em]">Since you joined Pulse</h2>
        <p className="text-[12px] text-slate">{before.length} weeks before {label(joined)} against the {after.length} weeks since, averaged per open day</p>
      </div>
    </header>
    <div className="px-4 pt-4 sm:px-5">
      <p className="max-w-[70ch] text-[15px] leading-snug text-ink text-pretty">
        About <strong className="font-semibold tnum">{extraOrders.toFixed(0)} more orders a day</strong>, worth roughly <strong className="font-semibold tnum">{dollars(extraRevenueWeek)} a week</strong>.
        <span className="text-slate"> Most of it reaches net profit: staff and rent were already paid for, so each extra sale only carries its own cost.</span>
      </p>
    </div>
    <dl className="mt-4 grid grid-cols-2 border-y border-rule lg:grid-cols-4">
      {cells.map((c) => <div key={c.label} className="-mr-px -mb-px border-r border-b border-rule px-4 py-3 sm:px-5 lg:border-b-0">
        <dt className="text-[12px] text-slate">{c.label}</dt>
        <dd className="mt-1 flex items-baseline gap-2 tnum">
          <span className="text-[13px] text-slate line-through decoration-fog">{c.format(c.before)}</span>
          <span className="text-[22px] leading-tight font-semibold tracking-[-0.025em] text-ink">{c.format(c.after)}</span>
        </dd>
        <dd className="mt-0.5"><Change before={c.before} after={c.after} /></dd>
      </div>)}
    </dl>
    <div className="px-4 pt-4 pb-3 sm:px-5">
      <p className="h-5 text-[12.5px] text-graphite tnum" aria-live="polite">{shown
        ? <>Week of {label(shown.start)}: <strong className="font-semibold text-ink">{shown.orders.toLocaleString('en-US')} orders</strong>, {dollars(shown.revenue)}{shown.phase === 'before' ? ', before Pulse' : ''}</>
        : 'Orders each week'}</p>
      <div className="relative mt-2 flex h-32 items-end gap-1" role="img" onPointerLeave={() => setHover(null)}
        aria-label={`Weekly orders: ${before.length} weeks before Pulse averaging ${Math.round(b.orders / before.length)}, ${after.length} weeks since averaging ${Math.round(a.orders / after.length)}.`}>
        {weeks.map((w, i) => <div key={w.start} className="relative flex h-full flex-1 items-end" onPointerEnter={() => setHover(i)}>
          {i === before.length && <span aria-hidden className="absolute -top-1 -left-[3px] bottom-0 border-l border-dashed border-ink/50">
            <span className="absolute -top-0.5 left-1.5 text-[10.5px] font-medium whitespace-nowrap text-ink">Joined Pulse</span>
          </span>}
          <motion.span className={cn('w-full rounded-t-[3px] transition-colors', w.phase === 'after' ? (hover === i ? 'bg-ink' : 'bg-graphite') : hover === i ? 'bg-slate' : 'bg-fog/60')}
            initial={{ height: 0 }} animate={{ height: `${(w.orders / max) * 82}%` }} transition={{ duration: 0.5, delay: i * 0.025, ease }} />
        </div>)}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-slate tnum" aria-hidden>
        <span>{label(before[0].start)}</span><span>{label(joined)}</span><span>{label(after.at(-1)!.start)}</span>
      </div>
      <p className="mt-3 text-[12px] text-slate">{offerOrders ? `${offerOrders} order${offerOrders === 1 ? '' : 's'} came directly through Pulse offers. ` : ''}The wider change also reflects season, weather and repeat visits, so read it as an estimate of what Pulse is worth to you.</p>
    </div>
  </section>;
}
