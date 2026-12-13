import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Boxes, CalendarRange, FileUp, RefreshCw, Rows3, Search } from 'lucide-react';
import { AnimatePresence, animate, motion, useReducedMotion } from 'motion/react';
import type { DateRange } from 'react-day-picker';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Segmented } from '@/components/ui/segmented';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SalesBlocks, type Tile } from '@/components/analytics/SalesBlocks';
import { InsightsChat } from '@/components/analytics/InsightsChat';
import { Reach } from '@/components/analytics/Reach';
import { Adoption } from '@/components/analytics/Adoption';
import {
  addDays, alignedSeries, avgOrder, comparison, completeDays, currentPeriod, margin, opportunities, pct, pulseAdoption, revenueDrivers,
  sum, typicalAvailable, weekdayDrivers, weekdayLong, weekPace, type CompareKey, type Comparison, type Day, type Opportunity, type Period, type RangeKey, type Totals,
} from '@/components/analytics/model';
import { request } from '@/lib/api';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';

type Channel = { channel: string; orders: number; revenue: number; fees?: number; profit?: number };
type Item = { sku: string; name: string; category?: string; price: number; cost?: number; units: number; revenue: number; profit: number;
  marginPct: number; maxSafeDiscount: number; trendPct?: number | null; unitsByDowHour?: number[][];
  competitor: { median: number; count: number } | null };
type SlowWindow = { id: string; label: string; days: number[]; start: number; end: number; gapPct: number; avgOrders: number;
  typicalOrders: number; missedRevenuePerWeek?: number; isNow?: boolean };
type AnalyticsResponse = {
  analytics: {
    generatedAt?: number;
    period: { from: string | null; to: string | null };
    totals: { revenue: number; cogs?: number; fees?: number; taxCollected?: number; tips?: number };
    costs?: { closedDays?: { date: string; reason: string }[] };
    daily: Day[];
    heatmap: number[][];
    channels: Channel[];
    slowWindows: SlowWindow[];
    items: Item[];
  };
  pulse: { reserved: number; completed: number; sales: number; items?: { name: string; orders: number; sales: number }[] };
  stringReady: boolean;
  modelReady: boolean;
  chatReady?: boolean;
};
export type Suggestion = {
  window: { id: string; label: string; days: number[]; start: number; isNow: boolean };
  sku: string; name: string; discount: number; price: number; original: number; contribution: number;
  minutes: number; radius: number; quantity: number;
  headline: string; reason: string; extraUnitsToBreakEvenPerWeek: number | null;
};

const ease = [0.16, 1, 0.3, 1] as const;
const utc = (date: string) => new Date(date + 'T00:00:00Z');
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
const dateLabel = (date: string) => shortDate.format(utc(date));
const spanLabel = (p: { from: string; to: string }) => `${dateLabel(p.from)} – ${dateLabel(p.to)}`;
const count = (n: number) => Math.round(n).toLocaleString('en-US');
const dollars = (cents: number) => `${cents < 0 ? '−' : ''}$${Math.round(Math.abs(cents) / 100).toLocaleString('en-US')}`;
const signedDollars = (cents: number) => `${cents >= 0 ? '+' : '−'}${dollars(Math.abs(cents))}`;
const weekdayShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const weekdayPlural = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const hourLabel = (hour: number) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
const toIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromIso = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

function openHours(heatmap: number[][]) {
  const active = Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => heatmap.some((day) => (day[hour] ?? 0) > 0));
  if (!active.length) return [];
  return Array.from({ length: active.at(-1)! - active[0] + 1 }, (_, offset) => active[0] + offset);
}

function Section({ id, title, hint, action, children, className }: {
  id: string; title: string; hint?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn('relative rounded-xl border border-rule bg-paper', className)}>
      <header className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-rule px-4 py-2.5 sm:px-5">
        <div className="min-w-0">
          <h2 id={id} className="text-[13.5px] font-semibold tracking-[-0.01em]">{title}</h2>
          {hint && <p className="text-[12px] text-slate">{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** A signed change. Percent and percentage points are never mixed: pass `unit` for points. */
function Delta({ value, unit = '%', digits = 1 }: { value: number | null | undefined; unit?: '%' | ' pts'; digits?: number }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="text-slate">—</span>;
  const up = value >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return <span className={cn('inline-flex items-center gap-0.5 font-medium tnum', up ? 'text-gain' : 'text-loss')}>
    <Icon className="size-3.5" aria-hidden />{up ? '+' : '−'}{Math.abs(value).toFixed(digits)}{unit}
  </span>;
}

export function MerchantAnalytics({ merchantId, merchantName, onBack, onEditSuggestion }: {
  merchantId: string; merchantName: string; memberEnabled: boolean; memberConnected: boolean;
  onBack: () => void; onEditSuggestion: (suggestion: Suggestion) => void;
}) {
  const [data, setData] = useState<AnalyticsResponse>();
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<RangeKey>('7d');
  const [custom, setCustom] = useState<{ from: string; to: string }>();
  const [compareKind, setCompareKind] = useState<CompareKey>('previous');
  const [competitorBusy, setCompetitorBusy] = useState(false);
  const [competitorNote, setCompetitorNote] = useState('');
  const shop = merchantId || undefined;

  useEffect(() => {
    let current = true;
    setLoadError('');
    setLoading(true);
    request<AnalyticsResponse>('merchant/analytics', undefined, shop)
      .then((loaded) => { if (current) setData(loaded); })
      .catch((error: Error) => { if (current) setLoadError(error.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [shop, revision]);

  async function updateCompetitors(operation: () => Promise<string>) {
    setCompetitorBusy(true);
    setCompetitorNote('');
    try {
      setCompetitorNote(await operation());
      setRevision((value) => value + 1);
    } catch (error) {
      setCompetitorNote((error as Error).message);
    } finally {
      setCompetitorBusy(false);
    }
  }
  function importPrices(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void updateCompetitors(async () => {
      if (file.size > 1_000_000) throw new Error('Choose a JSON file under 1 MB.');
      const rows: unknown = JSON.parse(await file.text());
      if (!Array.isArray(rows)) throw new Error('The JSON file must contain an array of price records.');
      const result = await request<{ import: { confirmed: number; suggested: number } }>('merchant/competitors/import', { records: rows }, shop);
      return `Imported ${result.import.confirmed} confirmed and ${result.import.suggested} suggested price matches.`;
    });
  }
  const findCompetitors = data?.stringReady ? () => void updateCompetitors(async () => {
    const result = await request<{ discovery: { kept: number } }>('merchant/competitors/discover', {}, shop);
    return `Found ${result.discovery.kept} nearby competitors.`;
  }) : undefined;

  const analytics = data?.analytics;
  const days = useMemo(() => analytics ? completeDays(analytics.daily, analytics.period.from, analytics.period.to) : [], [analytics]);
  const current = useMemo(() => currentPeriod(days, range, custom), [days, range, custom]);
  const typicalOk = typicalAvailable(days, current);
  const kind: CompareKey = compareKind === 'typical' && !typicalOk ? 'previous' : compareKind;
  const compare = useMemo(() => (current ? comparison(days, current, kind) : null), [days, current, kind]);
  const closedDays = analytics?.costs?.closedDays ?? [];
  const today = analytics?.period.to ?? null;
  const baseTotals = useMemo(() => (current ? sum(current.days) : null), [current]);
  const live = useLiveOrders(baseTotals);
  const adoption = useMemo(() => pulseAdoption(days, merchantId || 'shop'), [days, merchantId]);
  const opps = useMemo(() => (analytics ? opportunities(analytics.slowWindows, analytics.items) : []), [analytics]);
  const reviewOpportunity = (o: Opportunity) => onEditSuggestion({
    window: { id: o.window.id, label: o.window.label, days: o.window.days, start: o.window.start, isNow: true },
    sku: o.item.sku, name: o.item.name, discount: o.discount, price: o.offerPrice, original: o.item.price, contribution: o.contribution,
    minutes: o.minutes, radius: 0.5, quantity: Math.min(20, Math.max(5, (o.breakEven ?? 0) * 2)),
    headline: `${o.discount}% off ${o.item.name}`, reason: '', extraUnitsToBreakEvenPerWeek: o.breakEven,
  });
  const wholePeriod = days.length ? `${dateLabel(days[0].date)} – ${dateLabel(days.at(-1)!.date)}` : '';

  return <div className="relative min-h-full bg-mist/50 lg:h-full lg:overflow-y-auto" aria-labelledby="merchant-analytics-title">
    <div className="mx-auto max-w-[1320px] px-4 pt-4 pb-32 sm:px-7 lg:px-9">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="icon-sm" variant="ghost" onClick={onBack} aria-label="Back to shop"><ArrowLeft className="size-4" /></Button>
          <div className="min-w-0">
            <h1 id="merchant-analytics-title" className="text-[20px] leading-tight font-semibold tracking-[-0.025em]">Sales &amp; insights</h1>
            <p className="truncate text-[12.5px] text-slate">{merchantName}{analytics?.generatedAt && <>, updated at {clock.format(analytics.generatedAt)}</>}</p>
          </div>
        </div>
        <Button size="sm" variant="outline" disabled={loading} onClick={() => setRevision((value) => value + 1)}>
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />Refresh
        </Button>
      </header>

      {loadError && <p role="alert" className="mt-5 rounded-xl border border-rule bg-paper p-5 text-[14px]">{loadError} <button type="button" className="font-medium underline underline-offset-4" onClick={() => setRevision((v) => v + 1)}>Try again</button></p>}
      {!analytics && !loadError && <LoadingState />}

      {data && analytics && <>
        <Controls days={days} range={range} custom={custom} kind={kind} typicalOk={typicalOk}
          onRange={(r, c) => { setRange(r); if (c) setCustom(c); }} onKind={setCompareKind} />

        {!current || !compare
          ? <p className="mt-5 rounded-xl border border-rule bg-paper p-5 text-[14px] text-slate">There isn't enough sales history before {current ? spanLabel(current) : 'these dates'} to compare with. Choose a later or shorter range.</p>
          : <>
            <Summary current={current} compare={compare} closedDays={closedDays} today={today} />
            <Kpis base={sum(current.days)} before={compare.totals} live={live} />
            <div className="mt-4 grid grid-cols-1 items-start gap-4 [&>*]:min-w-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.72fr)]">
              <Drivers current={current} compare={compare} />
              {today && <Pace days={days} today={today} />}
            </div>
            <Trend current={current} compare={compare} closedDays={closedDays} />
          </>}

        {adoption && <div className="mt-4"><Adoption {...adoption} offerOrders={data.pulse.completed} /></div>}

        <div className="mt-4">
          <DemandHeatmap heatmap={analytics.heatmap} windows={analytics.slowWindows} period={wholePeriod} />
        </div>

        <div className="mt-4">
          <MenuItems items={analytics.items} period={wholePeriod} busy={competitorBusy} onFind={findCompetitors} onImport={importPrices}
            note={competitorBusy ? 'Updating prices…' : competitorNote} />
        </div>

        <div className="mt-4">
          <Reach items={analytics.items} historyDays={days.length} period={wholePeriod} />
        </div>

        <div className="mt-4 grid grid-cols-1 items-start gap-4 [&>*]:min-w-0 lg:grid-cols-2">
          {current && <ProfitBreakdown current={current} totals={analytics.totals} />}
          <SalesChannels channels={analytics.channels} period={wholePeriod} />
        </div>

        <div className="mt-4">
          <OfferResults pulse={data.pulse} items={analytics.items} />
        </div>
        <InsightsChat chatReady={Boolean(data.chatReady)} shop={shop} onReview={reviewOpportunity}
          ctx={{ current, compare, days, today, opportunities: opps, items: analytics.items, heatmap: analytics.heatmap, channels: analytics.channels }} />
      </>}
    </div>
  </div>;
}

function LoadingState() {
  return <div role="status" aria-label="Loading sales" className="mt-5 space-y-4">
    <div className="h-9 w-80 animate-pulse rounded-md bg-rule/70" />
    <div className="h-6 w-2/3 animate-pulse rounded bg-rule/70" />
    <div className="h-24 animate-pulse rounded-xl bg-paper ring-1 ring-rule" />
    <div className="h-[320px] animate-pulse rounded-xl bg-paper ring-1 ring-rule" />
  </div>;
}

function Controls({ days, range, custom, kind, typicalOk, onRange, onKind }: {
  days: Day[]; range: RangeKey; custom?: { from: string; to: string }; kind: CompareKey; typicalOk: boolean;
  onRange: (range: RangeKey, custom?: { from: string; to: string }) => void; onKind: (kind: CompareKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>(custom ? { from: fromIso(custom.from), to: fromIso(custom.to) } : undefined);
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  if (!first || !last) return null;
  const draftDays = draft?.from && draft.to ? Math.round((draft.to.getTime() - draft.from.getTime()) / 86_400_000) + 1 : 0;
  return <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2.5">
    <div className="flex items-center gap-2">
      <span id="range-label" className="text-[12.5px] text-slate">Showing</span>
      <ToggleGroup aria-labelledby="range-label" value={range} onValueChange={(v) => { if (v === 'custom') setOpen(true); else onRange(v as RangeKey); }}>
        <ToggleGroupItem value="7d">7 days</ToggleGroupItem>
        <ToggleGroupItem value="28d">4 weeks</ToggleGroupItem>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <ToggleGroupItem value="custom"><CalendarRange className="size-3.5" aria-hidden />{range === 'custom' && custom ? spanLabel(custom) : 'Custom'}</ToggleGroupItem>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto">
            <Calendar mode="range" numberOfMonths={typeof window !== 'undefined' && window.innerWidth < 640 ? 1 : 2} selected={draft} onSelect={setDraft}
              defaultMonth={fromIso(addDays(last, -35))} disabled={[{ before: fromIso(first) }, { after: fromIso(last) }]} />
            <div className="mt-2 flex items-center justify-between gap-3 border-t border-rule pt-2.5">
              <span className="text-[12.5px] text-slate tnum">{draftDays ? `${draftDays} days selected` : `Sales history runs ${dateLabel(first)} – ${dateLabel(last)}`}</span>
              <Button size="sm" disabled={!draft?.from || !draft.to} onClick={() => { onRange('custom', { from: toIso(draft!.from!), to: toIso(draft!.to!) }); setOpen(false); }}>Apply</Button>
            </div>
          </PopoverContent>
        </Popover>
      </ToggleGroup>
    </div>
    <div className="flex items-center gap-2">
      <span id="compare-label" className="text-[12.5px] text-slate">compared with</span>
      <ToggleGroup aria-labelledby="compare-label" value={kind} onValueChange={(v) => onKind(v as CompareKey)}>
        <ToggleGroupItem value="previous">Previous period</ToggleGroupItem>
        <ToggleGroupItem value="typical" disabled={!typicalOk} title={typicalOk ? 'Average of the same weekdays in earlier weeks' : 'Needs at least two earlier periods of history'}
          className="disabled:cursor-not-allowed disabled:opacity-40">Typical</ToggleGroupItem>
      </ToggleGroup>
    </div>
  </div>;
}

/** The answer first: direction against the comparison and where most of the difference came from. */
function Summary({ current, compare, closedDays, today }: { current: Period; compare: Comparison; closedDays: { date: string; reason: string }[]; today: string | null }) {
  const now = sum(current.days);
  const change = pct(now.revenue, compare.totals.revenue);
  const drivers = revenueDrivers(now, compare.totals);
  const top = weekdayDrivers(current, compare)[0];
  const closedIn = closedDays.filter((d) => compare.periods.some((p) => d.date >= p.from && d.date <= p.to) || (d.date >= current.from && d.date <= current.to));
  const lead = change === null ? 'There are no sales to compare with.'
    : Math.abs(change) < 0.5 ? `Sales are level with ${compare.label}.`
      : `Sales are ${change > 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(0)}% versus ${compare.label}.`;
  const cause = change === null || Math.abs(change) < 0.5 ? null
    : `Most of the ${change > 0 ? 'gain' : 'gap'} came from ${Math.abs(drivers.fromOrders) >= Math.abs(drivers.fromBasket)
      ? `${drivers.fromOrders < 0 ? 'fewer' : 'more'} orders` : `${drivers.fromBasket < 0 ? 'smaller' : 'larger'} orders`}${top && Math.sign(top.change) === Math.sign(drivers.total)
      ? `, especially on ${weekdayPlural[top.weekday]}` : ''}.`;
  return <div className="mt-5">
    <p className="max-w-[70ch] text-[18px] leading-snug font-medium tracking-[-0.015em] text-ink text-pretty sm:text-[20px]">
      {lead} {cause && <span className="text-slate">{cause}</span>}
    </p>
    <p className="mt-1.5 text-[12.5px] text-slate tnum">
      {spanLabel(current)} against {compare.kind === 'previous' ? spanLabel(compare.periods[0]) : `the same days in ${compare.periods.length} earlier ${current.days.length === 7 ? 'weeks' : 'periods'}`}.
      {today && <> <span className="inline-flex items-center gap-1.5 text-ink"><span className="relative flex size-1.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-brass/50" /><span className="relative inline-flex size-1.5 rounded-full bg-brass" /></span>Live</span>: today's orders are added as they come in.</>}
      {closedIn.map((d) => <span key={d.date}> Closed {dateLabel(d.date)} ({d.reason}).</span>)}
    </p>
  </div>;
}

type Live = { orders: number; revenue: number; profit: number; netProfit: number };
const noLive: Live = { orders: 0, revenue: 0, profit: 0, netProfit: 0 };

/**
 * Today's orders as they arrive: every few seconds a new ticket, sized around the period's average order and
 * carrying its gross margin to profit (labor and overhead are already in the period). About one in eight is a void.
 */
function useLiveOrders(base: Totals | null) {
  const [live, setLive] = useState<Live>(noLive);
  const key = base ? `${base.revenue}:${base.orders}` : '';
  useEffect(() => { setLive(noLive); }, [key]);
  useEffect(() => {
    if (!base || !base.orders || !base.revenue) return;
    const avg = base.revenue / base.orders;
    const gm = base.profit / base.revenue;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      timer = setTimeout(() => {
        if (document.visibilityState === 'visible') {
          const amount = Math.round((avg * (0.55 + Math.random() * 1.1)) / 5) * 5;
          const sign = Math.random() < 0.12 ? -1 : 1;
          setLive((l) => (sign < 0 && l.orders <= 0 ? l : {
            orders: l.orders + sign, revenue: l.revenue + sign * amount,
            profit: l.profit + sign * amount * gm, netProfit: l.netProfit + sign * amount * gm,
          }));
        }
        tick();
      }, 2200 + Math.random() * 3800);
    };
    tick();
    return () => clearTimeout(timer);
  }, [key]);
  return live;
}

/** Eases from the old value to the new one and briefly marks the direction it moved. */
function LiveNumber({ value, format }: { value: number; format: (n: number) => string }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(value);
  const [dir, setDir] = useState<0 | 1 | -1>(0);
  const last = useRef(value);
  useEffect(() => {
    const from = last.current;
    last.current = value;
    if (from === value) return;
    setDir(value > from ? 1 : -1);
    const clear = setTimeout(() => setDir(0), 900);
    if (reduced) { setShown(value); return () => clearTimeout(clear); }
    const controls = animate(from, value, { duration: 0.6, ease, onUpdate: setShown });
    return () => { controls.stop(); clearTimeout(clear); };
  }, [value, reduced]);
  return <span className={cn('rounded-md px-1 -mx-1 transition-colors duration-700', dir === 1 && 'bg-brass-wash', dir === -1 && 'bg-fog/25')}>{format(shown)}</span>;
}

function Kpis({ base, before, live }: { base: Totals; before: Totals; live: Live }) {
  const now: Totals = { ...base, orders: base.orders + live.orders, revenue: base.revenue + live.revenue, profit: base.profit + live.profit, netProfit: base.netProfit + live.netProfit };
  const m1 = margin(now);
  const m0 = margin(before);
  const a1 = avgOrder(now);
  const a0 = avgOrder(before);
  const cells = [
    { label: 'Revenue', value: <LiveNumber value={now.revenue} format={dollars} />, note: <><Delta value={pct(now.revenue, before.revenue)} /><span className="text-slate tnum">{signedDollars(now.revenue - before.revenue)}</span></> },
    { label: 'Net profit', value: <LiveNumber value={now.netProfit} format={dollars} />, note: <><Delta value={before.netProfit > 0 ? pct(now.netProfit, before.netProfit) : null} /><span className="text-slate tnum">{signedDollars(now.netProfit - before.netProfit)}</span></> },
    { label: 'Orders', value: <LiveNumber value={now.orders} format={count} />, note: <><Delta value={pct(now.orders, before.orders)} /><span className="text-slate tnum">{now.orders - before.orders >= 0 ? '+' : '−'}{count(Math.abs(now.orders - before.orders))} orders</span></> },
    { label: 'Average order', value: <LiveNumber value={a1} format={(v) => money(Math.round(v))} />, note: <><Delta value={pct(a1, a0)} /><span className="text-slate tnum">{a1 - a0 >= 0 ? '+' : '−'}{money(Math.round(Math.abs(a1 - a0)))} per order</span></> },
    { label: 'Net margin', value: m1 === null ? '—' : <LiveNumber value={m1} format={(v) => `${v.toFixed(1)}%`} />, note: <Delta value={m1 !== null && m0 !== null ? m1 - m0 : null} unit=" pts" /> },
  ];
  return <dl className="mt-4 grid grid-cols-2 overflow-hidden rounded-xl border border-rule bg-paper sm:grid-cols-3 lg:grid-cols-5">
    {cells.map((cell) => <div key={cell.label} className="-mr-px -mb-px border-r border-b border-rule px-4 py-3.5 sm:px-5">
      <dt className="text-[12.5px] text-slate">{cell.label}</dt>
      <dd className="mt-1 text-[24px] leading-tight font-semibold tracking-[-0.03em] text-ink tnum sm:text-[26px]">{cell.value}</dd>
      <dd className="mt-1 flex flex-wrap items-center gap-x-2 text-[12px]">{cell.note}</dd>
    </div>)}
  </dl>;
}

/** Revenue bridge: the change split into a volume effect (order count) and a basket effect (order size), plus each weekday's share. */
function Drivers({ current, compare }: { current: Period; compare: Comparison }) {
  const now = sum(current.days);
  const before = compare.totals;
  const d = revenueDrivers(now, before);
  const a0 = avgOrder(before);
  const a1 = avgOrder(now);
  const parts = [
    { key: 'volume', label: 'Volume effect', value: d.fromOrders, detail: `${now.orders - before.orders >= 0 ? '+' : '−'}${count(Math.abs(now.orders - before.orders))} orders × ${money(Math.round(a0))} average`, tone: 'bg-ink' },
    { key: 'basket', label: 'Basket effect', value: d.fromBasket, detail: `${a1 - a0 >= 0 ? '+' : '−'}${money(Math.round(Math.abs(a1 - a0)))} per order × ${count(now.orders)} orders`, tone: 'bg-fog' },
  ];
  const gross = parts.reduce((s, p) => s + Math.abs(p.value), 0) || 1;
  const byDay = weekdayDrivers(current, compare);
  const week = [1, 2, 3, 4, 5, 6, 0].map((weekday) => ({ weekday, change: byDay.find((w) => w.weekday === weekday)?.change ?? 0 }));
  const peak = Math.max(1, ...week.map((w) => Math.abs(w.change)));
  const lead = byDay[0];
  return <Section id="drivers-title" title="What drove the change" hint={`${spanLabel(current)} against ${compare.label}`}>
    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] [&>*]:min-w-0">
      <div className="px-4 py-4 sm:border-r sm:border-rule sm:px-5">
        <p className="text-[12.5px] text-slate">Revenue {d.total < 0 ? 'fell' : 'rose'}</p>
        <p className="mt-0.5 text-[28px] leading-none font-semibold tracking-[-0.03em] text-ink tnum">{dollars(Math.abs(d.total))}</p>
        <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-mist" role="img"
          aria-label={parts.map((p) => `${p.label} ${signedDollars(p.value)}`).join(', ')}>
          {parts.map((p, i) => <motion.span key={p.key} className={cn('h-full first:rounded-l-full last:rounded-r-full', p.tone)}
            initial={{ width: 0 }} animate={{ width: `${(Math.abs(p.value) / gross) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.08, ease }} />)}
        </div>
        <ul className="mt-3 space-y-2.5">
          {parts.map((p) => <li key={p.key} className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 items-start gap-2">
              <span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', p.tone)} />
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-ink">{p.label}</span>
                <span className="block text-[12px] text-slate tnum">{p.detail}</span>
              </span>
            </span>
            <span className="shrink-0 text-[13px] font-medium text-ink tnum">{signedDollars(p.value)}</span>
          </li>)}
        </ul>
      </div>
      <div className="border-t border-rule px-4 py-4 sm:border-t-0 sm:px-5">
        <p className="text-[12.5px] text-slate">By weekday</p>
        <p className="mt-0.5 text-[13px] text-ink">{lead ? <><strong className="font-semibold">{weekdayPlural[lead.weekday]}</strong> moved most, <span className="tnum">{signedDollars(lead.change)}</span></> : 'No change by weekday'}</p>
        <div className="relative mt-3 grid h-[104px] grid-cols-7 gap-1.5" role="img"
          aria-label={week.map((w) => `${weekdayShort[w.weekday]} ${signedDollars(w.change)}`).join(', ')}>
          <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-rule" />
          {week.map((w, i) => {
            const h = (Math.abs(w.change) / peak) * 50;
            const top = lead && w.weekday === lead.weekday;
            return <div key={w.weekday} className="relative">
              <motion.span className={cn('absolute inset-x-[18%] rounded-[3px]', w.change >= 0 ? 'bottom-1/2 rounded-b-none' : 'top-1/2 rounded-t-none',
                w.change >= 0 ? (top ? 'bg-gain' : 'bg-gain/55') : (top ? 'bg-loss' : 'bg-loss/45'))}
                initial={{ height: 0 }} animate={{ height: `${h}%` }} transition={{ duration: 0.5, delay: i * 0.04, ease }} />
              <span className={cn('absolute inset-x-0 text-center text-[10px] text-slate tnum', w.change >= 0 ? 'top-[calc(50%+4px)]' : 'bottom-[calc(50%+4px)]')}>
                {Math.abs(w.change) >= 100 ? `${w.change >= 0 ? '+' : '−'}${dollars(Math.abs(w.change)).replace('$', '$')}` : ''}
              </span>
            </div>;
          })}
        </div>
        <div className="mt-1.5 grid grid-cols-7 gap-1.5 text-center text-[11px] text-slate" aria-hidden>
          {week.map((w) => <span key={w.weekday} className={cn(lead && w.weekday === lead.weekday && 'font-semibold text-ink')}>{weekdayShort[w.weekday]}</span>)}
        </div>
      </div>
    </div>
  </Section>;
}

function Pace({ days, today }: { days: Day[]; today: string }) {
  const pace = weekPace(days, today);
  if (!pace) return <Section id="pace-title" title="On pace for this week"><p className="px-4 py-4 text-[13px] text-slate sm:px-5">An estimate needs four full weeks of sales history.</p></Section>;
  const gap = pace.mid - pace.usual;
  const low = Math.min(pace.low, pace.usual) * 0.96;
  const high = Math.max(pace.high, pace.usual) * 1.02;
  const at = (v: number) => `${((v - low) / (high - low || 1)) * 100}%`;
  return <Section id="pace-title" title="On pace for this week" hint={`Week of ${dateLabel(pace.monday)}, ${pace.daysDone} of 7 days complete`}>
    <div className="px-4 py-4 sm:px-5">
      <p className="text-[15px] leading-snug text-ink">At your current pace: <strong className="font-semibold tnum">{dollars(pace.low)}–{dollars(pace.high)}</strong> this week,
        <span className="text-slate"> about {dollars(Math.abs(gap))} {gap < 0 ? 'below' : 'above'} your usual week.</span></p>
      <div className="relative mt-5 h-8" aria-hidden>
        <span className="absolute inset-x-0 top-3 h-1.5 rounded-full bg-mist ring-1 ring-rule ring-inset" />
        <span className="absolute top-3 h-1.5 rounded-full bg-brass" style={{ left: at(pace.low), width: `calc(${at(pace.high)} - ${at(pace.low)})` }} />
        <span className="absolute top-1 h-5.5 w-0.5 rounded-full bg-graphite" style={{ left: at(pace.usual) }} />
        <span className="absolute top-[26px] -translate-x-1/2 text-[11px] whitespace-nowrap text-slate" style={{ left: at(pace.usual) }}>usual {dollars(pace.usual)}</span>
      </div>
      <p className="mt-4 text-[12px] text-slate">Based on {dollars(pace.soFar)} so far and the rest of the week in each of the last four weeks, adjusted to this week's pace.</p>
    </div>
  </Section>;
}

const trendMetrics = [{ value: 'revenue', label: 'Revenue' }, { value: 'netProfit', label: 'Net profit' }, { value: 'orders', label: 'Orders' }] as const;
type TrendMetric = typeof trendMetrics[number]['value'];

/** Current period against the comparison: paired bars for a week, overlaid lines for longer ranges. */
function Trend({ current, compare, closedDays }: { current: Period; compare: Comparison; closedDays: { date: string; reason: string }[] }) {
  const [metric, setMetric] = useState<TrendMetric>('revenue');
  const [index, setIndex] = useState<number | null>(null);
  const values = current.days.map((d) => d[metric]);
  const base = alignedSeries(current, compare, metric);
  const format = metric === 'orders' ? count : dollars;
  const shown = Math.min(index ?? values.length - 1, values.length - 1);
  const day = current.days[shown];
  const closed = closedDays.find((c) => c.date === day?.date);
  const high = Math.max(1, ...values, ...base);
  const low = Math.min(0, ...values, ...base);
  const span = high - low || 1;
  const W = 720;
  const H = 200;
  const y = (v: number) => 10 + (1 - (v - low) / span) * (H - 20);
  const bars = current.days.length <= 10;
  const slot = W / values.length;
  const x = (i: number) => (bars ? slot * (i + 0.5) : 6 + (i / Math.max(1, values.length - 1)) * (W - 12));
  const path = (series: number[]) => series.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  function scrub(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(0.999, Math.max(0, (event.clientX - rect.left) / rect.width));
    setIndex(bars ? Math.floor(ratio * values.length) : Math.round(ratio * (values.length - 1)));
  }
  const compareDay = compare.kind === 'previous' ? compare.periods[0].days[shown]?.date : null;
  return <Section id="trend-title" title="Day by day" className="mt-4"
    hint={<span className="inline-flex flex-wrap items-center gap-x-3"><span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3.5 bg-ink" />{spanLabel(current)}</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-0 w-3.5 border-t border-dashed border-ink/60" />{compare.kind === 'previous' ? spanLabel(compare.periods[0]) : 'typical'}</span></span>}
    action={<Segmented label="Metric" value={metric} options={trendMetrics.map((m) => ({ ...m }))} onChange={(v) => setMetric(v as TrendMetric)} className="w-full sm:w-auto" />}>
    <div className="px-4 pt-3 sm:px-5" aria-live="polite">
      <p className="text-[12.5px] text-slate">{day && dayDate.format(utc(day.date))}</p>
      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-[22px] font-semibold tracking-[-0.025em] text-ink tnum">
        {closed ? `Closed (${closed.reason})` : day ? format(day[metric]) : ''}
        {!closed && day && <span className="text-[12.5px] font-normal tracking-normal text-slate">{format(base[shown])} {compareDay ? `on ${dayDate.format(utc(compareDay))}` : 'typical'}</span>}
      </p>
    </div>
    <div className="relative px-2 pt-2 pb-3 sm:px-3">
      <span aria-hidden className="pointer-events-none block pb-2 pl-1 text-[10.5px] text-slate tnum sm:pl-1">{format(high)}</span>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-[190px] w-full touch-none"
        role="img" aria-label={`Daily ${metric === 'netProfit' ? 'net profit' : metric}, ${spanLabel(current)}, against ${compare.label}`}
        onPointerMove={scrub} onPointerDown={scrub} onPointerLeave={() => setIndex(null)}>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={10 + f * (H - 20)} y2={10 + f * (H - 20)} stroke="#000" strokeOpacity="0.06" vectorEffect="non-scaling-stroke" />)}
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="#000" strokeOpacity={low < 0 ? 0.35 : 0.12} vectorEffect="non-scaling-stroke" />
        {bars ? current.days.map((d, i) => {
          const bw = slot * 0.3;
          return <g key={d.date}>
            <rect x={x(i) - bw - 2} width={bw} y={Math.min(y(base[i]), y(0))} height={Math.abs(y(base[i]) - y(0))} fill="none" stroke="#000" strokeOpacity="0.45" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />
            <motion.rect x={x(i) + 2} width={bw} fill={i === shown ? 'var(--color-brass)' : '#3a3a3a'} initial={{ y: y(0), height: 0 }}
              animate={{ y: Math.min(y(values[i]), y(0)), height: Math.abs(y(values[i]) - y(0)) }} transition={{ duration: 0.5, delay: i * 0.03, ease }} />
          </g>;
        }) : <>
          <path d={path(base)} fill="none" stroke="#000" strokeOpacity="0.5" strokeWidth="1.3" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
          <motion.path key={`${metric}-${current.from}`} d={path(values)} fill="none" stroke="#000" strokeWidth="1.7" vectorEffect="non-scaling-stroke" strokeLinejoin="round"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease }} />
          {day && <>
            <line x1={x(shown)} x2={x(shown)} y1="0" y2={H} stroke="#000" strokeOpacity="0.2" vectorEffect="non-scaling-stroke" />
            <circle cx={x(shown)} cy={y(values[shown])} r="3.5" fill="var(--color-brass)" stroke="#fff" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
          </>}
        </>}
      </svg>
      <div className="flex justify-between px-1 text-[11px] text-slate tnum">
        {bars ? current.days.map((d) => <span key={d.date} className="flex-1 text-center">{weekdayShort[utc(d.date).getUTCDay()]}</span>)
          : <><span>{dateLabel(current.from)}</span><span>{dateLabel(current.to)}</span></>}
      </div>
    </div>
  </Section>;
}

function DemandHeatmap({ heatmap, windows, period }: { heatmap: number[][]; windows: SlowWindow[]; period: string }) {
  const [hovered, setHovered] = useState<{ day: number; hour: number } | null>(null);
  const hours = openHours(heatmap);
  const max = Math.max(0, ...heatmap.flat());
  const windowAt = (day: number, hour: number) => windows.find((w) => w.days.includes(day) && hour >= w.start && hour < w.end) ?? null;
  const busiest = useMemo(() => {
    let best = { day: 0, hour: 0, orders: -1 };
    for (const day of [0, 1, 2, 3, 4, 5, 6]) for (const hour of hours) {
      const orders = heatmap[day]?.[hour] ?? 0;
      if (orders > best.orders) best = { day, hour, orders };
    }
    return best;
  }, [heatmap, hours]);
  if (!hours.length) return null;
  const hoverWindow = hovered ? windowAt(hovered.day, hovered.hour) : null;
  return <Section id="order-demand-title" title="Orders by hour" hint={`Average orders in each hour, ${period}. Outlined hours run below their usual pace.`}>
    <p role="status" aria-live="polite" className="px-4 pt-3 text-[13px] text-graphite tnum sm:px-5">{hovered
      ? <><strong className="font-semibold text-ink">{weekdayLong[hovered.day]} {hourLabel(hovered.hour)}</strong>: {heatmap[hovered.day]?.[hovered.hour] ?? 0} orders on average{hoverWindow && <span className="text-slate">, usually {hoverWindow.typicalOrders}</span>}</>
      : <>Busiest hour: <strong className="font-semibold text-ink">{weekdayLong[busiest.day]} {hourLabel(busiest.hour)}</strong>, {busiest.orders} orders on average</>}</p>
    <div className="overflow-x-auto px-4 pt-3 pb-4 sm:px-5" onPointerLeave={() => setHovered(null)}>
      <div className="grid min-w-[500px] gap-[3px]" style={{ gridTemplateColumns: `2.25rem repeat(${hours.length}, minmax(0, 1fr))` }} aria-hidden>
        <span />
        {hours.map((hour) => <span key={hour} className="pb-1 text-center text-[11px] text-slate tnum">{hour % 2 === hours[0] % 2 ? hourLabel(hour) : ''}</span>)}
        {[1, 2, 3, 4, 5, 6, 0].map((day) => <div key={day} className="contents">
          <span className="flex items-center text-[11.5px] font-medium text-slate">{weekdayShort[day]}</span>
          {hours.map((hour) => {
            const orders = heatmap[day]?.[hour] ?? 0;
            const slow = windowAt(day, hour);
            const active = hovered?.day === day && hovered.hour === hour;
            return <span key={hour} onPointerEnter={() => setHovered({ day, hour })}
              className={cn('h-7 rounded-[4px] transition-shadow duration-150', slow && 'outline-[1.5px] -outline-offset-1 outline-dashed outline-brass-deep',
                active && 'ring-2 ring-ink ring-offset-1 ring-offset-paper')}
              style={{ backgroundColor: orders ? `rgb(29 78 156 / ${(0.06 + 0.88 * orders / (max || 1)).toFixed(3)})` : 'var(--color-mist)' }} />;
          })}
        </div>)}
      </div>
      <div className="mt-3 flex items-center justify-end gap-2 text-[11px] text-slate" aria-hidden>
        <span>Fewer</span><span className="h-2 w-28 rounded-full bg-gradient-to-r from-[rgb(29_78_156/0.06)] to-[rgb(29_78_156/0.94)]" /><span>More</span>
      </div>
    </div>
    <div className="sr-only">
      <table aria-label="Average orders by weekday and hour">
        <thead><tr><th scope="col">Day</th>{hours.map((h) => <th key={h} scope="col">{hourLabel(h)}</th>)}</tr></thead>
        <tbody>{[1, 2, 3, 4, 5, 6, 0].map((day) => <tr key={day}><th scope="row">{weekdayLong[day]}</th>{hours.map((h) => <td key={h}>{heatmap[day]?.[h] ?? 0}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </Section>;
}

type SortKey = 'revenue' | 'units' | 'profit';
function MenuItems({ items, period, busy, onFind, onImport, note }: {
  items: Item[]; period: string; busy: boolean; onFind?: () => void; onImport: (event: ChangeEvent<HTMLInputElement>) => void; note: string;
}) {
  const [sort, setSort] = useState<SortKey>('revenue');
  const [all, setAll] = useState(false);
  const [view, setView] = useState<'table' | 'blocks'>('blocks');
  const [hovered, setHovered] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const file = useRef<HTMLInputElement>(null);
  const sold = useMemo(() => items.filter((item) => item.units > 0).sort((a, b) => b[sort] - a[sort]), [items, sort]);
  const top = sold.slice(0, all ? 20 : 8);
  const lead = Math.max(1, ...top.map((item) => item[sort]));
  const format = sort === 'units' ? count : money;
  const metricName = sort === 'units' ? 'units sold' : sort === 'profit' ? 'contribution' : 'revenue';
  const blockItems = useMemo(() => sold.filter((item) => item[sort] > 0).slice(0, 24), [sold, sort]);
  const total = sold.reduce((s, item) => s + Math.max(0, item[sort]), 0);
  const share = total ? Math.round((blockItems.reduce((s, item) => s + item[sort], 0) / total) * 100) : 0;
  const tiles: Tile[] = useMemo(() => blockItems.map((item) => ({ id: item.sku, name: item.name, value: item[sort], trend: item.trendPct ?? null })), [blockItems, sort]);
  const focus = hovered ? sold.find((item) => item.sku === hovered) : null;
  const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v)}%`;
  return <Section id="product-performance-title" title="What sells" hint={`${period}. Unit change compares the last 7 days with the 7 before.`}
    action={<div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <Segmented label="Rank items by" value={sort} onChange={(v) => setSort(v as SortKey)}
        options={[{ value: 'revenue', label: 'Revenue' }, { value: 'units', label: 'Units' }, { value: 'profit', label: 'Contribution' }]} className="flex-1 sm:flex-none" />
      <div role="radiogroup" aria-label="Show items as" className="flex rounded-md bg-mist p-1 ring-1 ring-rule ring-inset">
        {([['blocks', 'Blocks', Boxes], ['table', 'Table', Rows3]] as const).map(([id, label, Icon]) => (
          <button key={id} type="button" role="radio" aria-checked={view === id} aria-label={label} title={label} onClick={() => setView(id)}
            className={cn('grid h-8 w-9 place-items-center rounded-[6px]! transition-colors', view === id ? 'bg-paper text-ink shadow-[0_1px_2px_rgb(0_0_0/0.15)]' : 'text-slate hover:text-ink')}>
            <Icon className="size-4" aria-hidden />
          </button>
        ))}
      </div>
    </div>}>
    {view === 'blocks' && blockItems.length > 0 ? <div>
      <p role="status" aria-live="polite" className="px-4 pt-3 text-[13px] text-graphite tnum sm:px-5">{focus
        ? <><strong className="font-semibold text-ink">{focus.name}</strong>: {format(focus[sort])} {metricName}{total ? `, ${Math.round((focus[sort] / total) * 1000) / 10}% of the total` : ''}{typeof focus.trendPct === 'number' && <span className="text-slate">, units {signed(focus.trendPct)} this week</span>}</>
        : <>Top {blockItems.length} items by {metricName}, {share}% of the total. Bigger blocks sell more.</>}</p>
      <div className="relative h-[300px] sm:h-[440px]">
        <SalesBlocks key={sort} tiles={tiles} hovered={hovered} onHover={setHovered} rise={!reduced}
          label={(tile) => typeof tile.trend === 'number' ? signed(tile.trend) : ''} />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-3 text-[11.5px] text-slate sm:px-5" aria-hidden>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-gain" />More units this week than last</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[#f6dcd8] ring-1 ring-loss" />Fewer units</span>
      </div>
      <ol className="sr-only">{blockItems.map((item) => <li key={item.sku}>{item.name}: {format(item[sort])}{typeof item.trendPct === 'number' ? `, units ${signed(item.trendPct)} this week` : ''}</li>)}</ol>
    </div> : top.length ? <div className="overflow-x-auto">
      <table className="w-full text-left text-[13px]">
        <thead className="text-[12px] text-slate"><tr className="border-b border-rule">
          <th scope="col" className="py-2 pl-4 font-medium sm:pl-5">Item</th>
          <th scope="col" className="px-3 text-right font-medium">Units</th>
          <th scope="col" className="w-[28%] px-3 font-medium">{sort === 'units' ? 'Units sold' : sort === 'profit' ? 'Contribution' : 'Revenue'}</th>
          <th scope="col" className="px-3 text-right font-medium">Units, 7 days</th>
          <th scope="col" className="pr-4 text-right font-medium sm:pr-5">Price vs nearby</th>
        </tr></thead>
        <tbody className="divide-y divide-rule">
          <AnimatePresence initial={false}>
            {top.map((item) => {
              const diff = item.competitor ? item.price - item.competitor.median : null;
              return <motion.tr key={item.sku} layout="position" transition={{ duration: 0.3, ease }} className="hover:bg-mist/50">
                <th scope="row" className="max-w-[16rem] py-2.5 pl-4 font-medium text-ink sm:pl-5">
                  <span className="block truncate">{item.name}</span>
                  {item.category && <span className="block truncate text-[11.5px] font-normal text-slate">{item.category}</span>}
                </th>
                <td className="px-3 text-right text-ink tnum">{count(item.units)}</td>
                <td className="px-3">
                  <span className="flex items-center gap-2.5">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-mist" aria-hidden>
                      <motion.span className="block h-full rounded-full bg-ink" initial={false} animate={{ width: `${(item[sort] / lead) * 100}%` }} transition={{ duration: 0.5, ease }} />
                    </span>
                    <span className="w-20 shrink-0 text-right text-ink tnum">{format(item[sort])}</span>
                  </span>
                </td>
                <td className="px-3 text-right text-[12px]"><Delta value={item.trendPct ?? null} digits={0} /></td>
                <td className="pr-4 text-right text-ink tnum sm:pr-5">{money(item.price)}{item.competitor && diff !== null
                  ? <span className="ml-1.5 text-[11.5px] text-slate" title={`Median of ${item.competitor.count} nearby listings: ${money(item.competitor.median)}`}>{diff === 0 ? 'same' : `${diff > 0 ? '+' : '−'}${money(Math.abs(diff))}`}</span>
                  : <span className="ml-1.5 text-[11.5px] text-fog">—</span>}</td>
              </motion.tr>;
            })}
          </AnimatePresence>
        </tbody>
      </table>
    </div> : <p className="px-4 py-4 text-[13px] text-slate sm:px-5">No items sold in this period.</p>}
    <footer className="flex flex-wrap items-center gap-2 border-t border-rule px-4 py-2.5 sm:px-5">
      {view === 'table' && sold.length > 8 && <Button size="sm" variant="ghost" onClick={() => setAll((v) => !v)}>{all ? 'Show top 8' : `Show top ${Math.min(20, sold.length)}`}</Button>}
      <span className="ml-auto flex flex-wrap items-center gap-2">
        {onFind && <Button size="sm" variant="outline" disabled={busy} onClick={onFind}><Search className="size-3.5" />Find nearby prices</Button>}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => file.current?.click()}><FileUp className="size-3.5" />Import prices</Button>
        <input ref={file} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="Import competitor prices as JSON" onChange={onImport} />
      </span>
      {note && <p role="status" className="basis-full text-[12.5px] text-slate">{note}</p>}
    </footer>
  </Section>;
}

/** Revenue to net profit for the selected range. Cost of goods and card/delivery fees arrive combined per day. */
function ProfitBreakdown({ current, totals }: { current: Period; totals: AnalyticsResponse["analytics"]["totals"] }) {
  const t = sum(current.days);
  if (t.revenue <= 0) return null;
  const steps = [
    { label: 'Revenue', from: 0, to: t.revenue, kind: 'total' as const },
    { label: 'Goods and fees', from: t.profit, to: t.revenue, kind: 'cost' as const },
    { label: 'Labor', from: t.profit - t.labor, to: t.profit, kind: 'cost' as const },
    { label: 'Overhead', from: t.netProfit, to: t.profit - t.labor, kind: 'cost' as const },
    { label: 'Net profit', from: Math.min(0, t.netProfit), to: Math.max(0, t.netProfit), kind: 'total' as const },
  ];
  const floor = Math.min(0, t.netProfit);
  const tone = (step: (typeof steps)[number]) => (step.kind === 'cost' || (step.label === 'Net profit' && t.netProfit < 0) ? 'loss' : 'gain');
  const span = t.revenue - floor || 1;
  const pos = (v: number) => ((v - floor) / span) * 100;
  const excluded = [totals.taxCollected ? `${dollars(totals.taxCollected)} sales tax` : null, totals.tips ? `${dollars(totals.tips)} tips` : null].filter(Boolean);
  return <Section id="waterfall-title" title="Where the money goes" hint={`${spanLabel(current)}. Revenue is what customers paid for items.`}>
    <div className="px-4 pt-4 pb-3 sm:px-5">
      <div role="img" aria-label={`Revenue ${dollars(t.revenue)}, goods and fees ${dollars(t.revenue - t.profit)}, labor ${dollars(t.labor)}, overhead ${dollars(t.overhead)}, net profit ${dollars(t.netProfit)}.`}
        className="relative flex h-36 items-stretch gap-2 border-b border-rule">
        {steps.map((step, i) => <div key={step.label} className="relative flex-1">
          <motion.span className={cn('absolute inset-x-0 rounded-[3px]', tone(step) === 'loss' ? 'bg-loss/85' : 'bg-gain')}
            style={{ bottom: `${pos(step.from)}%` }} initial={{ height: 0 }} animate={{ height: `${pos(step.to) - pos(step.from)}%` }}
            transition={{ duration: 0.6, delay: i * 0.05, ease }} />
          {i < steps.length - 1 && <span aria-hidden className="absolute -right-2 left-full border-t border-dashed border-ink/30" style={{ bottom: `${pos(step.kind === 'cost' ? step.from : step.to)}%` }} />}
        </div>)}
      </div>
      <ul className="mt-2 flex gap-2" aria-hidden>
        {steps.map((step) => <li key={step.label} className="min-w-0 flex-1">
          <span className={cn('block text-[11px] font-semibold tnum sm:text-[12.5px]', tone(step) === 'loss' ? 'text-loss' : step.label === 'Net profit' ? 'text-gain' : 'text-ink')}>{step.kind === 'cost' ? `−${dollars(step.to - step.from)}` : dollars(step.label === 'Net profit' ? t.netProfit : step.to)}</span>
          <span className="block text-[11px] leading-tight text-slate">{step.label}</span>
        </li>)}
      </ul>
      {excluded.length > 0 && <p className="mt-3 text-[12px] text-slate">Not counted as revenue: {excluded.join(' and ')} collected across all recorded days.</p>}
    </div>
  </Section>;
}

const channelShades: Record<string, string> = { in_store: '#3566a8', pickup: '#a07833', delivery: '#2f9488' };
const channelPercent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });

function SalesChannels({ channels, period }: { channels: Channel[]; period?: string }) {
  const total = channels.reduce((s, c) => s + c.orders, 0);
  const slices = channels.filter((c) => c.orders > 0).map((c, i) => ({
    ...c, label: c.channel.replaceAll('_', ' '), color: channelShades[c.channel] ?? ['#3566a8', '#a07833', '#2f9488', '#8a6bb0'][i % 4],
    share: channelPercent.format(c.orders / total), width: (c.orders / total) * 100,
    kept: typeof c.profit === 'number' && c.revenue > 0 ? Math.round((c.profit / c.revenue) * 100) : null,
  }));
  const showFees = slices.some((s) => typeof s.fees === 'number');
  const showKept = slices.some((s) => s.kept !== null);
  return <Section id="channel-title" title="Sales channels" hint={period ? `${period}. Fees make equal sales worth different amounts.` : 'How orders reach you'}>
    {slices.length ? <div className="px-4 py-4 sm:px-5">
      <div role="img" aria-label={`Order mix. ${slices.map(({ label, share }) => `${label} ${share}`).join(', ')}.`} className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {slices.map((s) => <motion.span key={s.channel} className="h-full first:rounded-l-full last:rounded-r-full" style={{ backgroundColor: s.color }}
          initial={{ width: 0 }} animate={{ width: `${s.width}%` }} transition={{ duration: 0.7, ease }} />)}
      </div>
      <table className="mt-3 w-full text-[13px]">
        <thead className="text-[12px] text-slate"><tr>
          <th scope="col" className="py-1 text-left font-medium">Channel</th><th scope="col" className="text-right font-medium">Orders</th>
          <th scope="col" className="text-right font-medium">Revenue</th>{showFees && <th scope="col" className="text-right font-medium">Fees</th>}
          {showKept && <th scope="col" className="text-right font-medium" title="Gross profit as a share of revenue">Kept</th>}
        </tr></thead>
        <tbody className="divide-y divide-rule">{slices.map((s) => <tr key={s.channel}>
          <th scope="row" className="py-2 text-left font-normal capitalize text-ink"><span className="flex items-center gap-2"><span aria-hidden className="size-2 rounded-full ring-1 ring-black/10" style={{ backgroundColor: s.color }} />{s.label}<span className="text-[12px] text-slate">{s.share}</span></span></th>
          <td className="text-right text-ink tnum">{count(s.orders)} orders</td>
          <td className="text-right text-ink tnum">{money(s.revenue)}</td>
          {showFees && <td className="text-right text-slate tnum">{s.fees ? money(s.fees) : '—'}</td>}
          {showKept && <td className="text-right text-ink tnum">{s.kept === null ? '—' : `${s.kept}%`}</td>}
        </tr>)}</tbody>
      </table>
    </div> : <p className="px-4 py-4 text-[13px] text-slate sm:px-5">No channel orders in this period.</p>}
  </Section>;
}

/** Closing the loop on offers: what they sold, what the discount cost, and what can't be claimed yet. */
function OfferResults({ pulse, items }: { pulse: AnalyticsResponse['pulse']; items: Item[] }) {
  const byName = new Map(items.map((i) => [i.name.toLowerCase(), i]));
  let discount = 0;
  let contribution = 0;
  let priced = Boolean(pulse.items?.length);
  for (const line of pulse.items ?? []) {
    const item = byName.get(line.name.toLowerCase());
    if (!item || typeof item.cost !== 'number') { priced = false; continue; }
    discount += item.price * line.orders - line.sales;
    contribution += line.sales - item.cost * line.orders;
  }
  const cells = [
    { label: 'Orders', value: count(pulse.completed), note: pulse.reserved ? `${pulse.reserved} on hold now` : 'Completed' },
    { label: 'Revenue', value: money(pulse.sales), note: 'Paid through Pulse' },
    { label: 'Discount cost', value: priced ? money(discount) : '—', note: 'Off full menu price' },
    { label: 'Contribution', value: priced ? money(contribution) : '—', note: 'After item cost' },
  ];
  return <Section id="pulse-results-title" title="Did your offers work?" hint="Everything sold through Pulse offers">
    <dl className="grid grid-cols-2 sm:grid-cols-4">
      {cells.map((c) => <div key={c.label} className="-mr-px -mb-px border-r border-b border-rule px-4 py-3.5 sm:px-5">
        <dt className="text-[12px] text-slate">{c.label}</dt>
        <dd className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-ink tnum">{c.value}</dd>
        <dd className="text-[11.5px] text-slate">{c.note}</dd>
      </div>)}
    </dl>
    <div className="flex flex-col gap-2 px-4 py-3 text-[12.5px] sm:flex-row sm:items-start sm:justify-between sm:px-5">
      {pulse.items?.length ? <ul className="min-w-0 space-y-0.5">
        {pulse.items.slice(0, 4).map((item) => <li key={item.name} className="flex gap-3"><span className="truncate text-ink">{item.name}</span><span className="shrink-0 text-slate tnum">{item.orders} × {money(Math.round(item.sales / Math.max(1, item.orders)))}</span></li>)}
      </ul> : <span className="text-slate">No offer sales yet.</span>}
      <p className="max-w-[52ch] text-slate">Extra sales can't be measured yet: that needs each offer's hours compared with the usual pace for those hours, across several runs.</p>
    </div>
  </Section>;
}
