// The Sales & insights assistant: a dock fixed to the bottom-right corner of the screen (full width on phones). Focusing it offers the ranked
// "what to do next" moves as questions; answers are worked out from the same numbers the page shows.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { BiltMark } from '@/components/ui/bilt-mark';
import { Button } from '@/components/ui/button';
import { PlaceholdersAndVanishInput } from '@/components/ui/placeholders-and-vanish-input';
import { request } from '@/lib/api';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { avgOrder, pct, revenueDrivers, sum, weekdayDrivers, weekPace, type Comparison, type Day, type Opportunity, type Period } from './model';

export type ChatContext = {
  current: Period | null; compare: Comparison | null; days: Day[]; today: string | null; opportunities: Opportunity[];
  items: { name: string; revenue: number; units: number; trendPct?: number | null }[];
  heatmap: number[][]; channels: { channel: string; orders: number; revenue: number; fees?: number; profit?: number }[];
};
type Reply = { text: string; opportunities?: Opportunity[] };
type Pending = { pending?: boolean };
type Message = { id: number; role: 'user' | 'assistant'; text: string; opportunities?: Opportunity[] } & Pending;

const dollars = (cents: number) => `$${Math.round(Math.abs(cents) / 100).toLocaleString('en-US')}`;
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdaysPlural = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const hour = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
export const questionFor = (o: Opportunity) => `How do I fill ${o.window.label}?`;

/** Matches a question to the figure that answers it. Nothing here is guessed: every number comes from the page's data. */
export function answer(question: string, ctx: ChatContext): Reply | null {
  const q = question.toLowerCase();
  const named = ctx.opportunities.find((o) => q.includes(o.window.label.toLowerCase()) || q.includes(o.item.name.toLowerCase()));
  if (named) return { text: `${named.window.label} runs ${Math.round(named.window.gapPct)}% below its usual pace. Here's the offer I'd start with:`, opportunities: [named] };
  if (/\b(next|do|quiet|slow|fill|offer|promo|discount|recommend|suggest|idea)\b/.test(q)) {
    return ctx.opportunities.length
      ? { text: `Your ${ctx.opportunities.length === 1 ? 'quietest stretch' : `${ctx.opportunities.length} quietest stretches`}, ranked by the sales they're missing:`, opportunities: ctx.opportunities }
      : { text: 'Every hour is running at its usual pace, so there is no quiet stretch worth discounting right now.' };
  }
  if (/\b(pace|forecast|this week|on track|expect|projection)\b/.test(q) && ctx.today) {
    const pace = weekPace(ctx.days, ctx.today);
    if (!pace) return { text: 'An estimate for this week needs four full weeks of history.' };
    const gap = pace.mid - pace.usual;
    return { text: `At your current pace this week lands between ${dollars(pace.low)} and ${dollars(pace.high)}, about ${dollars(gap)} ${gap < 0 ? 'below' : 'above'} a usual week of ${dollars(pace.usual)}. That's ${dollars(pace.soFar)} so far plus the rest of the week from the last four weeks, adjusted to this week's pace.` };
  }
  if (/\b(why|drove|driver|cause|change|down|up|drop|fell|rose|compare)\b/.test(q) && ctx.current && ctx.compare) {
    const now = sum(ctx.current.days);
    const d = revenueDrivers(now, ctx.compare.totals);
    const change = pct(now.revenue, ctx.compare.totals.revenue);
    const top = weekdayDrivers(ctx.current, ctx.compare)[0];
    return { text: `Revenue ${d.total < 0 ? 'fell' : 'rose'} ${dollars(d.total)}${change !== null ? ` (${Math.abs(change).toFixed(1)}%)` : ''} against ${ctx.compare.label}: about ${dollars(d.fromOrders)} from ${d.fromOrders < 0 ? 'fewer' : 'more'} orders and ${dollars(d.fromBasket)} from ${d.fromBasket < 0 ? 'smaller' : 'larger'} orders.${top ? ` ${weekdaysPlural[top.weekday]} moved most, ${top.change < 0 ? 'down' : 'up'} ${dollars(top.change)}.` : ''}` };
  }
  if (/\b(best|top|sell|selling|popular|item|menu|product)\b/.test(q)) {
    const top = [...ctx.items].filter((i) => i.units > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 3);
    if (!top.length) return { text: 'No items have sold yet.' };
    return { text: `Your top sellers by revenue: ${top.map((i) => `${i.name} (${dollars(i.revenue)}${typeof i.trendPct === 'number' ? `, units ${i.trendPct >= 0 ? 'up' : 'down'} ${Math.abs(i.trendPct)}% this week` : ''})`).join('; ')}.` };
  }
  if (/\b(busy|busiest|peak|rush|hour|when)\b/.test(q)) {
    let best = { d: 0, h: 0, v: -1 };
    ctx.heatmap.forEach((row, d) => row.forEach((v, h) => { if (v > best.v) best = { d, h, v }; }));
    return { text: best.v > 0 ? `Your busiest hour is ${weekdays[best.d]} ${hour(best.h)}, with ${best.v} orders on average.` : 'There are no orders yet to find a busy hour.' };
  }
  if (/\b(channel|delivery|pickup|in.?store|fees?)\b/.test(q)) {
    const rows = ctx.channels.filter((c) => c.orders > 0);
    const total = rows.reduce((s, c) => s + c.orders, 0);
    return { text: rows.map((c) => `${c.channel.replaceAll('_', ' ')}: ${Math.round((c.orders / total) * 100)}% of orders, ${dollars(c.revenue)}${c.fees ? ` with ${dollars(c.fees)} in fees` : ''}`).join('. ') + '.' };
  }
  if (/\b(profit|margin|cost|labor|overhead|money|keep)\b/.test(q) && ctx.current) {
    const t = sum(ctx.current.days);
    return { text: `From ${dollars(t.revenue)} in revenue you kept ${dollars(t.netProfit)} (${t.revenue ? ((t.netProfit / t.revenue) * 100).toFixed(1) : '0'}%) after ${dollars(t.revenue - t.profit)} for goods and fees, ${dollars(t.labor)} labor and ${dollars(t.overhead)} overhead.` };
  }
  if (/\b(average|ticket|basket|order value)\b/.test(q) && ctx.current) {
    return { text: `Your average order is ${money(Math.round(avgOrder(sum(ctx.current.days))))} for the dates shown.` };
  }
  return null;
}

const FALLBACK = 'I can explain what changed and why, how this week is pacing, what sells, your busiest hours, channels and profit, or suggest offers for your quiet hours.';

/** The figures the page shows, compact enough to send with a question. */
export function factsFor(ctx: ChatContext) {
  const out: Record<string, unknown> = {};
  if (ctx.current && ctx.compare) {
    const now = sum(ctx.current.days);
    const before = ctx.compare.totals;
    const d = revenueDrivers(now, before);
    out.period = { dates: `${ctx.current.from} to ${ctx.current.to}`, comparedWith: ctx.compare.label };
    out.kpis = {
      revenue: dollars(now.revenue), revenueBefore: dollars(before.revenue), revenueChangePct: pct(now.revenue, before.revenue)?.toFixed(1),
      netProfit: dollars(now.netProfit), netProfitBefore: dollars(before.netProfit), orders: Math.round(now.orders), ordersBefore: Math.round(before.orders),
      averageOrder: money(Math.round(avgOrder(now))), averageOrderBefore: money(Math.round(avgOrder(before))),
      netMarginPct: now.revenue ? ((now.netProfit / now.revenue) * 100).toFixed(1) : null,
    };
    out.drivers = { revenueChange: `${d.total < 0 ? '-' : '+'}${dollars(d.total)}`, fromOrderCount: `${d.fromOrders < 0 ? '-' : '+'}${dollars(d.fromOrders)}`, fromOrderSize: `${d.fromBasket < 0 ? '-' : '+'}${dollars(d.fromBasket)}`,
      weekdays: weekdayDrivers(ctx.current, ctx.compare).slice(0, 3).map((w) => `${weekdaysPlural[w.weekday]} ${w.change < 0 ? '-' : '+'}${dollars(w.change)}`) };
    out.profit = { goodsAndFees: dollars(now.revenue - now.profit), labor: dollars(now.labor), overhead: dollars(now.overhead) };
  }
  if (ctx.today) {
    const p = weekPace(ctx.days, ctx.today);
    if (p) out.thisWeekPace = { range: `${dollars(p.low)} to ${dollars(p.high)}`, usualWeek: dollars(p.usual), soFar: dollars(p.soFar), daysDone: p.daysDone };
  }
  out.topItems = [...ctx.items].filter((i) => i.units > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 6)
    .map((i) => ({ name: i.name, revenue: dollars(i.revenue), units: i.units, unitsChangeLast7DaysPct: i.trendPct ?? null }));
  out.opportunities = ctx.opportunities.map((o) => ({ when: o.window.label, belowUsualPct: Math.round(o.window.gapPct), salesGapPerWeek: dollars(o.upside),
    offer: `${o.discount}% off ${o.item.name} at ${money(o.offerPrice)}`, discountCostPerWeek: money(Math.round(o.discountCost)), breakEvenExtraSalesPerWeek: o.breakEven }));
  out.channels = ctx.channels.map((c) => ({ channel: c.channel.replaceAll('_', ' '), orders: c.orders, revenue: dollars(c.revenue), fees: c.fees ? dollars(c.fees) : '$0' }));
  return out;
}

export function InsightsChat({ ctx, onReview, chatReady, shop }: { ctx: ChatContext; onReview: (o: Opportunity) => void; chatReady: boolean; shop?: string }) {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const nextId = useRef(1);
  const valueRef = useRef('');
  valueRef.current = value;
  const log = useRef<HTMLDivElement>(null);
  const suggestions = [...ctx.opportunities.map(questionFor), 'Why did sales change?', 'How is this week pacing?'];
  const placeholders = [...ctx.opportunities.map(questionFor), 'What sells best?', 'When am I busiest?', 'Where does the money go?'];

  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' }); }, [messages]);

  // Escape closes the chat one layer at a time (suggestions, then the conversation) before the page
  // sees it. Capture phase plus preventDefault, so Sales & insights only closes once the chat is shut.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const inChat = document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-insights-chat]') ? document.activeElement : null;
      if (focused && inChat) { inChat.blur(); setFocused(false); }
      else if (messages.length) { setMessages([]); inChat?.blur(); }
      else if (open) { setOpen(false); inChat?.blur(); }
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focused, messages.length, open]);

  function ask(text: string) {
    setFocused(false);
    const reply = answer(text, ctx);
    const user: Message = { id: nextId.current++, role: 'user', text };
    if (reply || !chatReady) {
      setMessages((m) => [...m, user, { id: nextId.current++, role: 'assistant', ...(reply ?? { text: FALLBACK }) }]);
      return;
    }
    const id = nextId.current++;
    const history = messages.filter((m) => !m.pending).map(({ role, text: t }) => ({ role, text: t }));
    setMessages((m) => [...m, user, { id, role: 'assistant', text: '', pending: true }]);
    request<{ answer: string }>('merchant/chat', { question: text, facts: factsFor(ctx), history }, shop)
      .then((r) => setMessages((m) => m.map((x) => (x.id === id ? { ...x, text: r.answer, pending: false } : x))))
      .catch((error: Error) => setMessages((m) => m.map((x) => (x.id === id ? { ...x, text: `${error.message} ${FALLBACK}`, pending: false } : x))));
  }

  const showSuggestions = focused && !value;
  // Closed, the assistant is a single round button; hovering widens it to say what it does, clicking opens the input.
  if (!open) return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[150] sm:right-6 sm:bottom-6">
      <motion.button data-insights-chat type="button" onClick={() => setOpen(true)} aria-label="Ask about your sales"
        initial="rest" whileHover="hover" whileFocus="hover" animate="rest"
        className="group pointer-events-auto flex h-14 items-center overflow-hidden rounded-full! bg-ink text-paper shadow-[0_1px_2px_rgb(0_0_0/0.2),0_14px_34px_-12px_rgb(0_0_0/0.55)] outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2">
        <span className="grid size-14 shrink-0 place-items-center"><BiltMark className="size-6 bg-paper text-[13px] text-ink" /></span>
        <motion.span variants={{ rest: { width: 0, opacity: 0 }, hover: { width: 'auto', opacity: 1 } }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="block overflow-hidden pr-0 text-[14.5px] font-medium whitespace-nowrap">
          <span className="block pr-6">Ask about your sales</span>
        </motion.span>
      </motion.button>
    </div>
  );
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[150] flex justify-end px-3 pb-4 sm:left-auto sm:px-0 sm:pr-6 sm:pb-6">
      <motion.div data-insights-chat initial={{ opacity: 0, scale: 0.92, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        style={{ transformOrigin: 'bottom right' }} className="pointer-events-auto w-full sm:w-[min(600px,calc(100vw-3rem))]">
        <AnimatePresence>
          {messages.length > 0 && !showSuggestions && <motion.section key="log" aria-label="Assistant conversation"
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.2 }}
            className="mb-2 overflow-hidden rounded-2xl bg-paper ring-1 ring-rule shadow-[0_1px_2px_rgb(0_0_0/0.06),0_16px_40px_-16px_rgb(0_0_0/0.4)]">
            <header className="flex items-center justify-between border-b border-rule px-5 py-3">
              <span className="flex items-center gap-2 text-[14px] font-medium text-ink"><BiltMark className="size-4 text-[8px]" />Insights</span>
              <button type="button" onClick={() => { setMessages([]); setOpen(false); }} aria-label="Close conversation" className="grid size-8 place-items-center rounded-md! text-slate hover:bg-mist hover:text-ink"><X className="size-4" /></button>
            </header>
            <div ref={log} role="log" aria-live="polite" className="max-h-[min(70vh,720px)] space-y-4 overflow-y-auto px-5 py-4">
              {messages.map((m) => <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div className={cn('text-[15px] leading-relaxed', m.role === 'user' ? 'max-w-[88%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-paper' : 'w-full text-graphite')}>
                  {m.pending ? <span className="inline-flex gap-1 py-1.5" aria-label="Thinking">{[0, 1, 2].map((i) => <motion.span key={i} className="size-1.5 rounded-full bg-fog" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />)}</span> : <p>{m.text}</p>}
                  {m.opportunities?.map((o, i) => <OpportunityCard key={o.window.id} o={o} rank={m.opportunities!.length > 1 ? i + 1 : null} onReview={() => onReview(o)} />)}
                </div>
              </div>)}
            </div>
          </motion.section>}
          {showSuggestions && <motion.ul key="suggestions" aria-label="Suggested questions"
            initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="mb-2 overflow-hidden rounded-2xl bg-paper p-1.5 ring-1 ring-rule shadow-[0_1px_2px_rgb(0_0_0/0.06),0_16px_40px_-16px_rgb(0_0_0/0.4)]">
            {suggestions.map((s, i) => <motion.li key={s} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
              <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => ask(s)}
                className="flex w-full items-center gap-3 rounded-xl! px-3.5 py-3 text-left text-[15px] text-ink hover:bg-mist focus-visible:bg-mist">
                <BiltMark className="size-4 text-[8px]" />{s}
              </button>
            </motion.li>)}
          </motion.ul>}
        </AnimatePresence>
        <PlaceholdersAndVanishInput label="Ask about your sales" placeholders={placeholders} value={value} onValueChange={setValue} autoFocus
          onFocus={() => setFocused(true)} onSubmit={ask} className="h-14"
          onBlur={() => { setFocused(false); setTimeout(() => setOpen((o) => (o && !messages.length && !valueRef.current ? false : o)), 120); }} />
      </motion.div>
    </div>
  );
}

/** One ranked move: the gap it targets, the offer, and its economics, as the assistant shows it. */
export function OpportunityCard({ o, rank, onReview, bare = false }: { o: Opportunity; rank: number | null; onReview: () => void; bare?: boolean }) {
  const filled = Math.max(0, Math.min(1, o.window.avgOrders / (o.window.typicalOrders || 1)));
  return <article className={cn(bare ? 'px-4 py-4 sm:px-5' : 'mt-3 rounded-xl bg-paper p-4 ring-1 ring-rule')}>
    <div className="flex items-start gap-3">
      {rank !== null && <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-[13px] font-semibold text-paper tnum" aria-label={`Rank ${rank}`}>{rank}</span>}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[15px]">
          <span className="font-semibold text-ink">{o.window.label}</span>
          <span className="text-[13px] text-slate tnum">{dollars(o.upside)}/wk below usual</span>
        </p>
        <span className="mt-2.5 flex items-center gap-2.5 text-[12.5px] text-slate tnum">
          <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-mist ring-1 ring-rule ring-inset" aria-hidden>
            <motion.span className="absolute inset-y-0 left-0 rounded-full bg-ink" initial={{ width: 0 }} animate={{ width: `${filled * 100}%` }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
          </span>
          {o.window.avgOrders} of {o.window.typicalOrders} orders/hr
        </span>
        <p className="mt-3 text-[14.5px] text-graphite"><strong className="font-semibold text-ink">{o.discount}% off {o.item.name}</strong> at {money(o.offerPrice)}, its best seller in those hours.</p>
        <dl className="mt-3 grid grid-cols-2 divide-x divide-rule rounded-lg bg-mist/60 text-[13px] tnum">
          <div className="px-3 py-2"><dt className="text-slate">Discount cost</dt><dd className="font-medium text-ink">{money(Math.round(o.discountCost))} a week</dd></div>
          <div className="px-3 py-2"><dt className="text-slate">Pays for itself at</dt><dd className="font-medium text-ink">{o.breakEven === null ? '—' : `${o.breakEven} extra sale${o.breakEven === 1 ? '' : 's'} a week`}</dd></div>
        </dl>
        <Button className="mt-3" onClick={onReview}>Review {o.minutes / 60}-hour offer</Button>
      </div>
    </div>
  </article>;
}
