import { useEffect, useState, type ChangeEvent } from 'react';
import { ArrowLeft, RefreshCw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { request } from '@/lib/api';
import { money } from '@/lib/format';
import { connect, useMember } from '@/lib/member';
import { cn } from '@/lib/utils';

type Day = { date: string; closed: string | null; orders: number; revenue: number; netProfit: number };
type Channel = { channel: string; orders: number; revenue: number };
type Item = { sku: string; name: string; price: number; units: number; revenue: number; profit: number;
  marginPct: number; maxSafeDiscount: number; competitor: { median: number; count: number } | null };
type SlowWindow = { id: string; label: string; gapPct: number; avgOrders: number; typicalOrders: number;
  laborCost: number; grossProfit: number };
type AnalyticsResponse = {
  analytics: {
    simulated: boolean;
    period: { from: string | null; to: string | null };
    totals: { orders: number; revenue: number; netProfit: number; avgTicket: number; netMarginPct: number;
      weekRevenueChangePct: number | null };
    daily: Day[];
    heatmap: number[][];
    channels: Channel[];
    slowWindows: SlowWindow[];
    items: Item[];
  };
  pulse: { reserved: number; completed: number; sales: number };
  competitorsSimulated: boolean;
  stringReady: boolean;
  modelReady: boolean;
};
type BiltZone = { radiusMiles: number; restaurantListings: number; confirmedBonuses: number; highestObservedBonus: number | null };
type BiltContext = { status: string; zones: BiltZone[]; mayHaveMoreListings?: boolean };
type AdvisorResponse = {
  recommendations: Suggestion[];
  note?: string;
  facts: {
    biltNeighborhood?: BiltContext;
    business: {
      slowWindows: { windowId: string; label: string; belowTypicalPct: number; topItems: { sku: string }[] }[];
      items: { sku: string; name: string; availableQuantity: number }[];
    };
  };
};
export type Suggestion = {
  window: { id: string; label: string; days: number[]; start: number; isNow: boolean };
  sku: string; name: string; discount: number; price: number; original: number; contribution: number;
  minutes: number; radius: number; quantity: number;
  headline: string; reason: string; extraUnitsToBreakEvenPerWeek: number | null;
};

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dateLabel = (date: string) => shortDate.format(new Date(date + 'T00:00:00Z'));
const count = (number: number) => number.toLocaleString('en-US');
const panel = 'rounded-xl border border-rule bg-paper p-4 sm:p-5';

export function MerchantAnalytics({ merchantId, merchantName, memberEnabled, memberConnected, onBack, onEditSuggestion }: {
  merchantId: string; merchantName: string; memberEnabled: boolean; memberConnected: boolean;
  onBack: () => void; onEditSuggestion: (suggestion: Suggestion) => void;
}) {
  const member = useMember();
  const [data, setData] = useState<AnalyticsResponse>();
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [recommendationNote, setRecommendationNote] = useState('');
  const [recommendationError, setRecommendationError] = useState('');
  const [suggesting, setSuggesting] = useState(false);
  const [advisorFacts, setAdvisorFacts] = useState<AdvisorResponse['facts']>();
  const [competitorBusy, setCompetitorBusy] = useState(false);
  const [competitorNote, setCompetitorNote] = useState('');
  const shop = merchantId || undefined;

  useEffect(() => {
    let current = true;
    setLoadError('');
    request<AnalyticsResponse>('merchant/analytics', undefined, shop)
      .then((loaded) => { if (current) setData(loaded); })
      .catch((error: Error) => { if (current) setLoadError(error.message); });
    return () => { current = false; };
  }, [shop, revision]);

  async function suggestOffers() {
    setSuggesting(true);
    setRecommendationError('');
    setRecommendationNote('');
    setSuggestions([]);
    setAdvisorFacts(undefined);
    try {
      const result = await request<AdvisorResponse>('merchant/insights', {}, shop);
      setSuggestions(result.recommendations);
      setRecommendationNote(result.note ?? '');
      setAdvisorFacts(result.facts);
    } catch (error) {
      setRecommendationError((error as Error).message);
    } finally {
      setSuggesting(false);
    }
  }

  async function updateCompetitors(operation: () => Promise<string>) {
    setCompetitorBusy(true);
    setCompetitorNote('');
    try {
      setCompetitorNote(await operation());
      setRevision((value) => value + 1);
      setSuggestions([]);
      setAdvisorFacts(undefined);
      setRecommendationNote('');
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

  const analytics = data?.analytics;
  const comparisons = analytics?.items.flatMap((item) => item.competitor ? [{ ...item, comparison: item.competitor }] : []).slice(0, 8) ?? [];
  const totals = analytics?.totals;
  return <div className="min-h-full bg-mist/60 lg:h-full lg:overflow-y-auto" aria-labelledby="merchant-analytics-title">
    <div className="mx-auto max-w-[1500px] space-y-4 px-4 py-5 sm:px-7 lg:px-9">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Button size="sm" variant="ghost" className="-ml-2 mb-2" onClick={onBack}><ArrowLeft className="size-4" />Back to shop</Button>
          <h1 id="merchant-analytics-title" className="text-[30px] font-bold tracking-[-0.035em] sm:text-[36px]">Sales &amp; insights</h1>
          <p className="mt-1 text-[14px] text-slate">{merchantName}{analytics?.period.from && analytics.period.to && ` · ${analytics.period.from} to ${analytics.period.to}`}</p>
        </div>
        <div className="flex items-center gap-3">
          {analytics?.simulated && <span className="rounded-full border border-rule bg-paper px-3 py-1.5 text-[12px]">Simulated POS history</span>}
          <Button size="sm" variant="outline" onClick={() => setRevision((value) => value + 1)}><RefreshCw className="size-4" />Refresh</Button>
        </div>
      </header>

      {loadError && <p role="alert" className={panel}>{loadError}</p>}
      {!analytics && !loadError && <p role="status" className={panel}>Loading analytics…</p>}
      {data && analytics && totals && <>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Metric label="Revenue" value={money(totals.revenue)} accent="border-t-teal-600" detail={totals.weekRevenueChangePct === null ? undefined
            : `${totals.weekRevenueChangePct >= 0 ? '+' : ''}${totals.weekRevenueChangePct}% vs. previous 7 days`} />
          <Metric label="Net profit" value={money(totals.netProfit)} accent="border-t-indigo-500" detail={`${totals.netMarginPct}% net margin`} />
          <Metric label="POS orders" value={count(totals.orders)} accent="border-t-amber-500" />
          <Metric label="Average ticket" value={money(totals.avgTicket)} accent="border-t-rose-500" />
        </dl>

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(325px,0.48fr)]">
          <div className="min-w-0 space-y-4">
            <SalesTrend days={analytics.daily} />
            <SalesChannels channels={analytics.channels} />
            <DemandHeatmap heatmap={analytics.heatmap} />
          </div>

          <div className="min-w-0 space-y-4">
            <section className="rounded-xl bg-indigo-950 p-5 text-paper" aria-labelledby="offer-advisor-title">
              <div className="flex items-center gap-2"><Sparkles aria-hidden className="size-4 text-indigo-300" />
                <h2 id="offer-advisor-title" className="text-[17px] font-semibold text-paper">AI offer advisor</h2>
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-fog">Get a launch plan based on your slow hours, margins, stock, and nearby Bilt dining data.</p>
              <Button size="sm" className="mt-4 bg-paper text-ink hover:bg-mist" disabled={suggesting || competitorBusy}
                onClick={() => void suggestOffers()}>{suggesting ? 'Analyzing…' : data.modelReady ? 'Get offer suggestions' : 'Analyze offer opportunities'}</Button>
              {memberEnabled && !memberConnected && <Button size="sm" variant="outline" className="mt-4 ml-2 bg-paper text-ink hover:bg-mist"
                disabled={member.busy || suggesting} onClick={() => void connect(shop, 'merchant-analytics')}>Connect Bilt</Button>}
              {member.error && !memberConnected && <p role="alert" className="mt-2 text-[12px] text-fog">{member.error}</p>}
              {!data.modelReady && !recommendationNote && <p className="mt-2 text-[12px] text-fog">Configure the local Claude connection to generate discount suggestions.</p>}
              {recommendationError && <p role="alert" className="mt-3 text-[13px]">{recommendationError}</p>}
              {recommendationNote && <p role="status" className="mt-3 text-[13px] text-fog">{recommendationNote}</p>}
              <div className="mt-3 space-y-2">
                {suggestions.map((suggestion) => <article key={`${suggestion.window.id}:${suggestion.sku}`} className="rounded-lg bg-paper p-4 text-ink">
                  <h3 className="text-[15px] font-semibold">{suggestion.discount}% off {suggestion.name}</h3>
                  <p className="mt-1 text-[13px] text-slate">{suggestion.window.label}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                    <div><dt className="text-slate">Offer price</dt><dd className="font-semibold">{money(suggestion.price)}</dd></div>
                    <div><dt className="text-slate">Contribution per item</dt><dd className="font-semibold">{money(suggestion.contribution)}</dd></div>
                    <div><dt className="text-slate">Duration and radius</dt><dd className="font-semibold">{suggestion.minutes} min · {suggestion.radius} mi</dd></div>
                    <div><dt className="text-slate">Offer quantity</dt><dd className="font-semibold">{suggestion.quantity} items</dd></div>
                  </dl>
                  {suggestion.reason && <p className="mt-3 text-[13px]">{suggestion.reason}</p>}
                  {suggestion.extraUnitsToBreakEvenPerWeek !== null && <p className="mt-1 text-[12px] text-slate">Weekly break-even · {suggestion.extraUnitsToBreakEvenPerWeek} extra sales</p>}
                  <Button size="sm" className="mt-3" onClick={() => onEditSuggestion(suggestion)}>Review offer</Button>
                </article>)}
              </div>
              {advisorFacts && !suggestions.length && advisorFacts.business.slowWindows.length > 0 && (
                <div className="mt-3 rounded-lg bg-paper p-4 text-ink">
                  <h3 className="text-[15px] font-semibold">Slow hours and eligible items</h3>
                  <ul className="mt-2 divide-y divide-rule text-[13px]">
                    {advisorFacts.business.slowWindows.map((window) => (
                      <li key={window.windowId} className="py-2">
                        <p className="font-medium">{window.label} · {Math.round(window.belowTypicalPct)}% below typical</p>
                        <p className="mt-1 text-slate">{window.topItems.slice(0, 3).flatMap(({ sku }) => {
                          const item = advisorFacts.business.items.find((candidate) => candidate.sku === sku);
                          return item ? [`${item.name} (${item.availableQuantity} available)`] : [];
                        }).join(' · ')}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {advisorFacts?.biltNeighborhood && <BiltSignals context={advisorFacts.biltNeighborhood} />}
            </section>

            <section className={panel} aria-labelledby="slow-hours-title">
              <h2 id="slow-hours-title" className="text-[16px] font-semibold">Slow hours to target</h2>
              {analytics.slowWindows.length ? <ul className="mt-2 divide-y divide-rule">
                {analytics.slowWindows.slice(0, 4).map((window) => <li key={window.id} className="py-2.5 text-[13px]">
                  <p className="flex justify-between gap-2"><strong>{window.label}</strong><span className="shrink-0 text-slate">−{Math.round(window.gapPct)}%</span></p>
                  <p className="mt-1 text-slate">{window.avgOrders} orders/hr vs. {window.typicalOrders} typical</p>
                  <p className="text-slate">{money(window.grossProfit)} gross profit · {money(window.laborCost)} labor</p>
                </li>)}
              </ul> : <p className="mt-2 text-[13px] text-slate">No slow windows in this period.</p>}
            </section>
          </div>
        </div>

        <div className="grid items-start gap-4 xl:grid-cols-2">
          <ProductPerformance items={analytics.items} />
          <section className={panel} aria-labelledby="competitor-prices-title">
            <h2 id="competitor-prices-title" className="text-[16px] font-semibold">Competitor prices</h2>
            {data.competitorsSimulated && <p className="mt-1 text-[12px] text-slate">Simulated comparisons</p>}
            {comparisons.length ? <ul className="mt-2 divide-y divide-rule">{comparisons.map((item) => (
              <li key={item.sku} className="flex flex-wrap justify-between gap-x-4 py-2 text-[13px]">
                <span className="font-medium">{item.name}</span>
                <span className="text-slate">{money(item.price)} here · {money(item.comparison.median)} median · {item.comparison.count} listings</span>
              </li>
            ))}</ul> : <p className="mt-2 text-[13px] text-slate">No confirmed price comparisons.</p>}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {data.stringReady && <Button size="sm" variant="outline" disabled={competitorBusy || suggesting} onClick={() => void updateCompetitors(async () => {
                const result = await request<{ discovery: { kept: number } }>('merchant/competitors/discover', {}, shop);
                return `Found ${result.discovery.kept} nearby competitors.`;
              })}>Find competitors</Button>}
              <label className="text-[12px] text-slate">Import prices (JSON)
                <input type="file" accept=".json,application/json" disabled={competitorBusy || suggesting} onChange={importPrices} className="ml-2 max-w-40 text-[12px]" />
              </label>
            </div>
            {competitorBusy && <p role="status" className="mt-2 text-[13px]">Updating prices…</p>}
            {competitorNote && <p role="status" className="mt-2 text-[13px]">{competitorNote}</p>}
          </section>
          <section className={panel} aria-labelledby="pulse-results-title">
            <h2 id="pulse-results-title" className="text-[16px] font-semibold">Pulse offer results</h2>
            <dl className="mt-3 grid grid-cols-3 gap-3 text-[13px]">
              {[['On hold', count(data.pulse.reserved)], ['Completed', count(data.pulse.completed)], ['Sales', money(data.pulse.sales)]].map(([label, value]) => (
                <div key={label}><dt className="text-slate">{label}</dt><dd className="mt-1 text-[17px] font-semibold">{value}</dd></div>
              ))}
            </dl>
          </section>
        </div>
      </>}
    </div>
  </div>;
}

function Metric({ label, value, detail, accent }: { label: string; value: string; detail?: string; accent: string }) {
  return <div className={cn(panel, 'border-t-2', accent)}>
    <dt className="text-[13px] text-slate">{label}</dt>
    <dd className="mt-1 break-words text-[23px] font-bold tracking-tight tnum sm:text-[27px]">{value}</dd>
    {detail && <dd className="mt-1 text-[12px] text-slate">{detail}</dd>}
  </div>;
}

const channelColors: Record<string, string> = { in_store: '#0f766e', pickup: '#4f46e5', delivery: '#d97706' };
const channelPercent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 });

function SalesChannels({ channels }: { channels: Channel[] }) {
  const total = channels.reduce((sum, channel) => sum + channel.orders, 0);
  let ordersBefore = 0;
  const slices = channels.filter((channel) => channel.orders > 0).map((channel) => {
    const start = ordersBefore / total * 100;
    ordersBefore += channel.orders;
    const end = ordersBefore / total * 100;
    const color = channelColors[channel.channel] ?? '#475569';
    return { ...channel, label: channel.channel.replaceAll('_', ' '), color,
      share: channelPercent.format(channel.orders / total), stop: `${color} ${start}% ${end}%` };
  });
  return <section className={panel} aria-labelledby="channel-title">
    <h2 id="channel-title" className="text-[16px] font-semibold">Sales channels</h2>
    <p className="mt-1 text-[12px] text-slate">Share of POS orders by channel</p>
    {slices.length ? <div className="mt-4 grid items-center gap-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
      <div role="img" aria-label={`Order mix. ${slices.map(({ label, share }) => `${label} ${share}`).join(', ')}.`}
        className="mx-auto aspect-square w-36 rounded-full ring-1 ring-rule"
        style={{ backgroundImage: `conic-gradient(${slices.map(({ stop }) => stop).join(', ')})` }} />
      <ul className="min-w-0 divide-y divide-rule">
        {slices.map((slice) => <li key={slice.channel} className="py-2">
          <div className="flex items-center justify-between gap-3 text-[13px] font-semibold">
            <span className="flex items-center gap-2 capitalize"><span aria-hidden className="size-2.5 rounded-full" style={{ backgroundColor: slice.color }} />{slice.label}</span>
            <span>{slice.share}</span>
          </div>
          <p className="mt-0.5 pl-4 text-[12px] text-slate">{count(slice.orders)} orders · {money(slice.revenue)}</p>
        </li>)}
      </ul>
    </div> : <p className="mt-3 text-[13px] text-slate">No channel orders in this period.</p>}
  </section>;
}

function BiltSignals({ context }: { context: BiltContext }) {
  if (context.status === 'connect_bilt') return <p className="mt-3 text-[12px] text-fog">Connect Bilt to include neighborhood dining data.</p>;
  if (!context.zones.length || !['ok', 'partial'].includes(context.status)) {
    return <p className="mt-3 text-[12px] text-fog">Nearby Bilt data was unavailable for this analysis.</p>;
  }
  return <div className="mt-4 border-t border-white/15 pt-3">
    <h3 className="text-[13px] font-semibold">Bilt neighborhood data</h3>
    <ul className="mt-1 space-y-1 text-[12px] text-fog">
      {context.zones.map((zone) => <li key={zone.radiusMiles}>
        {zone.radiusMiles} mi · {zone.restaurantListings} restaurants · {zone.confirmedBonuses} with verified bonuses
        {zone.highestObservedBonus !== null && ` · up to +${zone.highestObservedBonus}× observed`}
      </li>)}
    </ul>
    {(context.mayHaveMoreListings || context.status === 'partial') && <p className="mt-2 text-[12px] text-fog">Bilt results may be incomplete.</p>}
  </div>;
}

const metrics = { revenue: 'Revenue', netProfit: 'Net profit', orders: 'Orders' } as const;
function SalesTrend({ days }: { days: Day[] }) {
  const [metric, setMetric] = useState<keyof typeof metrics>('revenue');
  const [selected, setSelected] = useState<string>();
  const current = days.find((day) => day.date === selected) ?? days.at(-1);
  const high = Math.max(0, ...days.map((day) => day[metric]));
  const low = Math.min(0, ...days.map((day) => day[metric]));
  const span = high - low || 1;
  const baseline = high / span * 100;
  const format = metric === 'orders' ? count : money;
  return <section className={panel} aria-labelledby="sales-trend-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="sales-trend-title" className="text-[16px] font-semibold">Daily performance</h2>
      <NativeSelect aria-label="Daily performance metric" value={metric} onChange={(event) => setMetric(event.target.value as keyof typeof metrics)}>
        {Object.entries(metrics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </NativeSelect>
    </div>
    {current && <>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <NativeSelect aria-label="Day to inspect" value={current.date} onChange={(event) => setSelected(event.target.value)}>
          {days.map((day) => <option key={day.date} value={day.date}>{dateLabel(day.date)}</option>)}
        </NativeSelect>
        <p role="status" className="text-[13px] text-slate">{current.closed ?? format(current[metric])}</p>
      </div>
      <div className="relative mt-3 flex h-32 items-stretch gap-px border-y border-rule sm:h-40 sm:gap-0.5" aria-label={`Daily ${metrics[metric].toLowerCase()}`}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-rule" style={{ top: `${baseline}%` }} />
        {days.map((day) => {
          const value = day[metric];
          const active = day.date === current.date;
          return <button key={day.date} type="button" aria-pressed={active} aria-label={`${dateLabel(day.date)}, ${day.closed ?? format(value)}`}
            className="relative min-w-0 flex-1 rounded-sm outline-offset-1 hover:bg-mist focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ink"
            onClick={() => setSelected(day.date)}>
            <span aria-hidden className={cn('absolute inset-x-0 min-h-px rounded-sm', value < 0 ? (active ? 'bg-rose-700' : 'bg-rose-500/65')
              : active ? 'bg-indigo-700' : 'bg-indigo-500/55')}
              style={{ top: `${value >= 0 ? baseline - value / span * 100 : baseline}%`, height: `${Math.abs(value) / span * 100}%` }} />
          </button>;
        })}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-slate"><span>{dateLabel(days[0].date)}</span><span>{dateLabel(days.at(-1)!.date)}</span></div>
    </>}
  </section>;
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hourLabel = (hour: number) => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
function DemandHeatmap({ heatmap }: { heatmap: number[][] }) {
  const [selected, setSelected] = useState<{ day: number; hour: number }>();
  const max = Math.max(0, ...heatmap.flat());
  const activeHours = Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => heatmap.some((day) => day[hour] > 0));
  if (!activeHours.length) return null;
  const hours = Array.from({ length: activeHours.at(-1)! - activeHours[0] + 1 }, (_, offset) => activeHours[0] + offset);
  return <section className={panel} aria-labelledby="order-demand-title">
    <h2 id="order-demand-title" className="text-[16px] font-semibold">Order demand by hour</h2>
    <p role="status" className="mt-1 text-[12px] text-slate">{selected
      ? `${weekdays[selected.day]} ${hourLabel(selected.hour)} · ${heatmap[selected.day][selected.hour]} average orders`
      : 'Select an hour to see average orders in New York time.'}</p>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-[11px]">
        <thead><tr><th scope="col"><span className="sr-only">Day</span></th>{hours.map((hour) => (
          <th scope="col" className="min-w-8 font-medium text-slate" key={hour}>{hourLabel(hour)}</th>
        ))}</tr></thead>
        <tbody>{[1, 2, 3, 4, 5, 6, 0].map((day) => <tr key={day}>
          <th scope="row" className="pr-2 text-left font-medium text-slate">{weekdays[day]}</th>
          {hours.map((hour) => {
            const orders = heatmap[day][hour];
            const active = selected?.day === day && selected.hour === hour;
            return <td key={hour}><button type="button" aria-label={`${weekdays[day]} ${hourLabel(hour)}, ${orders} average orders`} aria-pressed={active}
              onClick={() => setSelected({ day, hour })} className={cn('h-5 w-full rounded-sm focus-visible:ring-2 focus-visible:ring-ink sm:h-6', active && 'ring-2 ring-ink ring-offset-1')}
              style={{ backgroundColor: `rgba(13, 148, 136, ${0.07 + 0.87 * orders / max})` }} /></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}

function ProductPerformance({ items }: { items: Item[] }) {
  const [sort, setSort] = useState<'revenue' | 'units' | 'profit'>('revenue');
  const top = items.filter((item) => item.units > 0).sort((a, b) => b[sort] - a[sort]).slice(0, 6);
  return <section className={panel} aria-labelledby="product-performance-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 id="product-performance-title" className="text-[16px] font-semibold">Top menu items</h2>
      <NativeSelect aria-label="Sort menu performance" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
        <option value="revenue">Revenue</option><option value="units">Units sold</option><option value="profit">Gross profit</option>
      </NativeSelect>
    </div>
    {top.length ? <div className="mt-2 overflow-x-auto"><table className="w-full text-left text-[13px]">
      <thead className="border-b border-rule text-[12px] text-slate"><tr>
        <th scope="col" className="py-2 font-medium">Item</th><th scope="col" className="px-2 text-right font-medium">Units</th>
        <th scope="col" className="px-2 text-right font-medium">Revenue</th><th scope="col" className="text-right font-medium">Gross profit</th>
      </tr></thead>
      <tbody className="divide-y divide-rule">{top.map((item) => <tr key={item.sku}>
        <th scope="row" className="py-2 font-medium">{item.name}</th>
        <td className="px-2 text-right">{count(item.units)}</td><td className="px-2 text-right">{money(item.revenue)}</td>
        <td className="text-right">{money(item.profit)}</td>
      </tr>)}</tbody>
    </table></div> : <p className="mt-2 text-[13px] text-slate">No items sold in this period.</p>}
  </section>;
}
