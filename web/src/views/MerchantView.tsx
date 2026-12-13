import { navigate } from '@/lib/navigation';
import { SidebarAccounts } from '@/components/SidebarAccounts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Select } from 'radix-ui';
import { ArrowLeft, BarChart3, Check, ChevronDown, Coffee, Croissant, CupSoda, EggFried, Fish, MapPin, Plus, Salad, Sandwich, Search, UserRound, UtensilsCrossed } from 'lucide-react';
import { menuPhoto, menuPhotoCandidates } from '@/data/menu-photos';
import { photoCredits } from '@/data/photo-credits';
import { Photo, hasPhoto } from '@/components/ui/photo';
import { useShopResearch, type ResearchedItem } from '@/lib/shop-research';
import { offerPhoto, offerPhotoCandidates } from '@/lib/offer-photos';
import { CityMap } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { ScheduleStartPicker } from '@/components/ScheduleStartPicker';
import { NumberStepper } from '@/components/ui/number-stepper';
import { IncomingOrders } from '@/components/IncomingOrders';
import { MerchantTransactions } from '@/components/MerchantTransactions';
import { CustomerCircle } from '@/components/CustomerCircle';
import { messageFor, useMerchantEvents } from '@/lib/notify';
import { Bell, BellRing } from 'lucide-react';
import { MerchantAnalytics } from '@/components/MerchantAnalytics';
import { syncMember } from '@/lib/member';
import { approachLocation, hasFreshLocation, pickupStatus, usePickupOrders } from '@/lib/orders';
import { approachAt } from '@/lib/approach';
import { merchantLocations } from '@/data/locations';
import { act, refresh, request, useServer, type MenuEntry, type ServerOffer, type ServerState } from '@/lib/api';
import { MILE, toScene } from '@/lib/geo';
import { money } from '@/lib/format';
import { walkingRoute, walkMinutesFrom } from '@/lib/route';
import { notify } from '@/lib/toast';
import { formatHour, hourly, intensity, streets, type DayType } from '@/lib/traffic';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

type DirectoryListing = {
  id: string; name: string; address: string | null;
  location: { lat: number; lng: number }; logo?: string | null; mapUrl?: string | null;
};

export const milesLabel = (miles: number) => (Math.abs(miles - 0.25) < 0.005 ? '¼ mi' : Math.abs(miles - 0.5) < 0.005 ? '½ mi' : `${Number(miles.toFixed(2))} mi`);
const nowHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const today = (): DayType => ([0, 6].includes(new Date().getDay()) ? 'weekend' : 'weekday');
const discounted = (price: number, discount: number) => price - Math.round((price * discount) / 100);
const hourLabel = (h: number) => `${Math.floor(h) % 12 || 12}${h % 1 ? ':30' : ''}${h < 12 || h === 24 ? 'am' : 'pm'}`;
/** The server accepts these offer radii; the map drags freely and settles on the nearest. */
/** The map's circle moves freely: any radius from 0.1 to 1 mile, in steps of 0.05. */
const freeRadius = (miles: number) => Math.min(1, Math.max(0.1, Math.round(miles * 20) / 20));
/** Share of nearby customers expected to buy: a 4% base, rising 0.6 points per percent off, capped at 40%. */
const takeUp = (discount: number) => Math.min(0.4, 0.04 + 0.006 * discount);
const predictBuyers = (customersInside: number, discount: number, cap: number) => Math.min(cap, Math.round(customersInside * takeUp(discount)));
const areas = [{ miles: 0.25, label: 'Nearby', sub: '¼ mile' }, { miles: 0.5, label: 'Neighborhood', sub: '½ mile' }, { miles: 1, label: 'Wider area', sub: '1 mile' }];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Menu names come straight from the café's site; drop phone numbers and stray dashes for display. */
export const cleanName = (name: string) => {
  let out = name;
  // Remove bracketed text with digits, innermost first, so "( call (646) 692- 4455)" goes entirely.
  for (let i = 0; i < 4 && /\([^()]*\d[^()]*\)/.test(out); i++) out = out.replace(/\([^()]*\d[^()]*\)/g, '');
  return out.replace(/\(\s*\)/g, '').replace(/\s*-\s*$/, '').replace(/\s+-\s+/g, ', ').replace(/\s{2,}/g, ' ').trim();
};

type Scope = { kind: 'store' } | { kind: 'category'; category: string } | { kind: 'items'; skus: string[] };
type When = { kind: 'now'; minutes: number } | { kind: 'once'; startsAt: string; minutes: number } | { kind: 'schedule'; days: number[]; start: number; end: number };
const durationOptions = [[30, '30 min'], [60, '1 hour'], [90, '90 min'], [120, '2 hours']] as const;
const DURATION_MIN = 5, DURATION_MAX = 120; // the server accepts whole minutes in this range
const durationLabel = (minutes: number) => durationOptions.find(([value]) => minutes === value)?.[1]
  ?? (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}`);
const dateTimeLabel = (date: string) => new Date(date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
type Draft = { scope: Scope; discount: number; when: When; radius: number; limit: number; replaces?: string[] };
type Schedule = Draft & { id: string; on: boolean; lastRun: string | null; result?: 'started' | 'failed' };

const itemsIn = (menu: MenuEntry[], scope: Scope) =>
  scope.kind === 'store' ? menu : scope.kind === 'category' ? menu.filter((i) => i.category === scope.category) : menu.filter((i) => scope.skus.includes(i.sku));
/** Items the server would refuse at this discount: over their limit or under their minimum margin. */
const tooDeep = (items: MenuEntry[], discount: number) =>
  items.filter((i) => discount > i.maxDiscount || discounted(i.price, discount) - i.cost < i.minimumContribution);
const scopeLabel = (menu: MenuEntry[], scope: Scope) => {
  if (scope.kind === 'store') return 'everything';
  if (scope.kind === 'category') return scope.category.toLowerCase();
  const names = itemsIn(menu, scope).map((i) => cleanName(i.name));
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
};
const daysLabel = (days: number[]) => {
  const d = [...days].sort().join();
  return d === '0,1,2,3,4,5,6' ? 'Every day' : d === '1,2,3,4,5' ? 'Weekdays' : d === '0,6' ? 'Weekends' : [...days].sort().map((x) => DAYS[x]).join(', ');
};

function scheduledMinutes(when: When, now: number) {
  if (when.kind === 'now') return 0;
  if (when.kind === 'once') {
    const start = Date.parse(when.startsAt);
    if (!Number.isFinite(start) || now < start || !(when.minutes >= DURATION_MIN && when.minutes <= DURATION_MAX)) return 0;
    const remaining = Math.floor((start + when.minutes * 60_000 - now) / 60_000);
    return remaining >= 5 ? remaining : 0;
  }
  const date = new Date(now), hour = date.getHours() + date.getMinutes() / 60;
  if (!when.days.includes(date.getDay()) || hour < when.start || hour >= when.end) return 0;
  return Math.min(120, Math.max(5, Math.round((when.end - hour) * 60)));
}

// ponytail: schedules run in the open merchant tab; move to a server job if they must run while it is closed.
const scheduleKey = (merchant: string) => `bilt-pulse:schedules:${merchant}`;
const loadSchedules = (merchant: string): Schedule[] => { try { return JSON.parse(localStorage.getItem(scheduleKey(merchant)) ?? '[]'); } catch { return []; } };

export function MerchantView({ activeView = true }: { activeView?: boolean }) {
  const merchantId = new URLSearchParams(location.search).get('merchant') ?? '';
  const server = useServer(activeView ? [merchantId] : []);
  const backendState = server.get(merchantId);
  useEffect(() => {
    if (activeView && backendState) syncMember(backendState.memberEnabled, backendState.memberConnected, backendState.memberRevision);
  }, [activeView, backendState?.memberEnabled, backendState?.memberConnected, backendState?.memberRevision]); // eslint-disable-line react-hooks/exhaustive-deps
  const research = useShopResearch(activeView ? backendState?.memberRevision : null);
  const researchedMenu = research.shops.find((shop) => shop.id === backendState?.merchantId)?.menu ?? [];
  const [directory, setDirectory] = useState<DirectoryListing[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/merchants/bilt-hq', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { merchants?: DirectoryListing[] } | null) => {
        if (Array.isArray(data?.merchants)) setDirectory(data.merchants);
      }).catch(() => {});
    return () => controller.abort();
  }, [backendState?.memberConnected]);
  const listing = directory.find((entry) => entry.id === backendState?.merchantId);
  const state = backendState && listing && backendState.merchantLocation ? {
    ...backendState,
    merchantLocation: { ...backendState.merchantLocation, name: listing.name,
      address: listing.address ?? backendState.merchantLocation.address,
      lat: listing.location.lat, lng: listing.location.lng,
      logo: listing.logo ?? backendState.merchantLocation.logo,
      mapUrl: listing.mapUrl ?? backendState.merchantLocation.mapUrl },
  } : backendState;
  const pickupOrders = usePickupOrders();
  const now = useNow(pickupOrders.some((order) => order.journey && !approachAt(order.journey).arrived && ['reserved', 'paid'].includes(pickupStatus(order))) ? 1000 : 15_000, activeView);
  const [focusedPickup, setFocusedPickup] = useState<string | null>(null);
  const seenPickups = useRef<{ merchant: string; ids: Set<string> }>({ merchant: '', ids: new Set() });
  const merchantMap = useRef<HTMLElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [analyticsOpen, setAnalyticsOpen] = useState(() => new URLSearchParams(location.search).get('panel') === 'analytics');
  const [mapRadius, setMapRadius] = useState(0.5);
  const [previewHour, setPreviewHour] = useState<number | null>(null);
  const [schedules, setSchedules] = useState<Schedule[]>(() => loadSchedules(merchantId));
  const alerts = useMerchantEvents(merchantId, activeView && Boolean(backendState?.merchantAccess));
  const day = today();
  const hour = previewHour ?? nowHour();

  useEffect(() => {
    try { localStorage.setItem(scheduleKey(merchantId), JSON.stringify(schedules)); }
    catch { if (schedules.length) notify('Schedules could not be saved in this browser. Keep this tab open.', true); }
  }, [schedules, merchantId]);
  useEffect(() => {
    if (state && !state.merchantAccess && !state.merchantNeedsCode) void act('merchant/access', {}, merchantId).catch(() => {});
  }, [state?.merchantAccess, state?.merchantNeedsCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const menu = state?.menu ?? [];
  const location_ = state?.merchantLocation ?? null;
  const center = useMemo<[number, number]>(() => (location_ ? toScene(location_.lat, location_.lng) : [0, 0]), [location_?.lat, location_?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveOffers = (state?.merchantOffers ?? []).filter((o) => o.status === 'live');
  const groups = useMemo(() => groupOffers(liveOffers), [liveOffers.map((o) => `${o.id}${o.available}${o.held}${o.completed}`).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const radius = draft?.radius ?? groups[0]?.radius ?? mapRadius;
  const setRadius = (miles: number) => (draft ? setDraft({ ...draft, radius: miles }) : setMapRadius(miles));

  // Start any schedule whose window is open now, once per day.
  useEffect(() => {
    if (!activeView || !state?.merchantAccess || !menu.length) return;
    const stamp = new Date(now).toDateString();
    for (const s of schedules) {
      if (!s.on || s.lastRun === (s.when.kind === 'once' ? s.when.startsAt : stamp)) continue;
      const minutes = scheduledMinutes(s.when, now);
      if (!minutes) continue;
      const lastRun = s.when.kind === 'once' ? s.when.startsAt : stamp;
      setSchedules((all) => all.map((x) => (x.id === s.id ? { ...x, lastRun } : x)));
      void publish(state, merchantId, menu, { ...s, when: { kind: 'now', minutes } })
        .then((n) => {
          setSchedules((all) => all.map((x) => x.id === s.id ? { ...x, result: n ? 'started' : 'failed' } : x));
          notify(n ? `Your scheduled offer started: ${scopeLabel(menu, s.scope)}.` : 'Your scheduled offer could not start.', !n);
        }).catch((error) => {
          setSchedules((all) => all.map((x) => x.id === s.id ? { ...x, result: 'failed' } : x));
          notify(error instanceof Error ? error.message : 'Could not start the scheduled offer.', true);
        });
    }
  }, [activeView, now, state?.merchantAccess, menu.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Walk times from the shop at the chosen hour; quiet stretches inside the circle.
  const level = intensity(day, hour);
  const levelKey = Math.round(level * 20);
  // One shortest-path pass per hour; dragging the circle only re-reads it.
  const walkField = useMemo(() => walkMinutesFrom(center, levelKey / 20), [center, levelKey]);
  const reach = useMemo(() => edgeAndQuiet(center, radius * MILE, level, walkField), [center, radius, walkField]); // eslint-disable-line react-hooks/exhaustive-deps

  const customers = state?.demoCustomers ?? [];
  // The server spreads demo customers in rings around the shop, some over the river; show each on the nearest street.
  const customerPoints = useMemo(() => customers.map((c) => onStreet(toScene(c.lat, c.lng))), [customers.length, location_?.lat]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each customer's walk to the shop at the selected hour, from the street network and sidewalk crowding.
  const customerOutside = useMemo(() => customers.map((c) => c.distanceMiles > radius), [customers.length, radius]); // eslint-disable-line react-hooks/exhaustive-deps
  const customerWalks = useMemo(() => customerPoints.map((p) => walkAt(p, walkField)), [customerPoints, walkField]);
  const inside = customers.filter((c) => c.distanceMiles <= radius).length;
  const busyness = intensity(day, nowHour()) / Math.max(...hourly[day]);
  const shopOrders = pickupOrders.filter((order) => order.merchantId === (state?.merchantId ?? merchantId));
  const arrivalLevel = Math.round(intensity(today(), nowHour()) * 20) / 20;
  const routedArrivals = useMemo(() => shopOrders.filter((order) => ['reserved', 'paid'].includes(pickupStatus(order)) && (order.location || order.journey))
    .map((order) => {
      const fix = approachLocation(order)!;
      const position = order.journey?.points[0] ?? toScene(fix.lat, fix.lng);
      const walk = order.journey ? { points: order.journey.points, seconds: order.journey.durationSeconds, metres: approachAt(order.journey, order.journey.startedAt).metresRemaining }
        : walkingRoute(position, center, arrivalLevel);
      return { order, position, walk, minutes: walk.metres < 30 ? 0 : Math.ceil(walk.seconds / 60) };
    }), [shopOrders.map((order) => `${order.id}:${order.status}:${order.journey?.startedAt ?? ''}:${order.location ? `${order.location.lat.toFixed(4)},${order.location.lng.toFixed(4)}` : ''}`).join('|'), state?.merchantId, merchantId, center, arrivalLevel]); // eslint-disable-line react-hooks/exhaustive-deps
  const arrivals = routedArrivals.filter(({ order }) => hasFreshLocation(order, now)).map((arrival) => ({
    ...arrival,
    position: (() => { const fix = approachLocation(arrival.order, now); return fix ? toScene(fix.lat, fix.lng) : arrival.position; })(),
    minutes: arrival.order.journey ? Math.ceil(approachAt(arrival.order.journey, now).secondsRemaining / 60) : arrival.minutes,
  }));
  const eta = new Map(arrivals.map((arrival) => [arrival.order.id, arrival.minutes]));
  const focusPickup = (id: string) => {
    setFocusedPickup(id);
    const arrival = arrivals.find((arrival) => arrival.order.id === id);
    if (arrival && window.innerWidth < 1024) merchantMap.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  useEffect(() => {
    if (focusedPickup && !shopOrders.some((order) => order.id === focusedPickup && ['reserved', 'paid'].includes(pickupStatus(order)))) {
      setFocusedPickup(null);
    }
  }, [pickupOrders, focusedPickup, now]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const merchant = state?.merchantId ?? merchantId;
    const previous = seenPickups.current.merchant === merchant ? seenPickups.current.ids : new Set<string>();
    const incoming = shopOrders.find((order) => !previous.has(order.id) && ['reserved', 'paid'].includes(pickupStatus(order, now)));
    seenPickups.current = { merchant, ids: new Set(shopOrders.map((order) => order.id)) };
    if (incoming) setFocusedPickup(incoming.id);
  }, [pickupOrders, state?.merchantId, merchantId]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickupMarkers = arrivals.map(({ order, position, minutes }) => ({
    id: order.id, position, title: `Pickup #${order.id.slice(-6).toUpperCase()}`,
    detail: `${minutes === 0 ? 'Arrived' : `${minutes} min away`}`,
    active: focusedPickup === order.id,
  }));
  // Your own shop is the centre of the circle (drawn with shopLabel); the rest are labelled pins.
  const shopMarkers = state?.merchantId === '11th-street-cafe' ? [] : Object.values(merchantLocations).filter((merchant) => merchant.id !== state?.merchantId).map((merchant) => {
    const entry = directory.find((item) => item.id === merchant.id);
    const listing = entry ? { ...merchant, name: entry.name, lat: entry.location.lat, lng: entry.location.lng,
      logo: entry.logo ?? merchant.logo } : merchant;
    return { id: `shop:${merchant.id}`, position: toScene(listing.lat, listing.lng), title: listing.name,
      detail: merchant.id === state?.merchantId ? 'Your shop' : merchant.neighborhood ?? 'Open shop', logo: listing.logo,
      active: merchant.id === state?.merchantId };
  });

  // A suggestion link (/?view=merchant&sku=…&discount=…) opens the flow with that item and discount filled in.
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current || !menu.length) return;
    const params = new URLSearchParams(location.search);
    const sku = params.get('sku'), discount = Number(params.get('discount'));
    if (!sku || !menu.some((i) => i.sku === sku)) return;
    linked.current = true;
    setDraft({ scope: { kind: 'items', skus: [sku] }, discount: Number.isFinite(discount) && discount > 0 ? discount : state?.mode === 'staging' ? 0 : 20, when: { kind: 'now', minutes: 60 }, radius: freeRadius(radius), limit: 10 });
  }, [menu.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape backs out of the discount flow, then a focused pickup.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if ((event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (draft) setDraft(null);
      else if (analyticsOpen) setAnalyticsOpen(false);
      else if (focusedPickup) setFocusedPickup(null);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!state) {
    return <div className="grid h-full place-items-center p-8 text-[14px] text-slate">{server.offline ? 'Bilt Pulse is not responding. Start the server with npm start.' : 'Opening your shop'}</div>;
  }
  if (!state.merchantAccess && state.merchantNeedsCode) return <AccessForm merchantId={merchantId} />;
  if (analyticsOpen && !draft && state.merchantAccess) return <MerchantAnalytics key={state.merchantId} merchantId={merchantId}
    merchantName={location_?.name ?? state.merchantId} memberEnabled={state.memberEnabled} memberConnected={state.memberConnected}
    onBack={() => setAnalyticsOpen(false)}
    onEditSuggestion={({ sku, discount, window, minutes, radius: suggestedRadius, quantity }) => {
      const when: When = window.isNow ? { kind: 'now', minutes }
        : { kind: 'schedule', days: window.days, start: window.start, end: window.start + minutes / 60 };
      setAnalyticsOpen(false);
      setDraft({ scope: { kind: 'items', skus: [sku] }, discount, when, radius: suggestedRadius, limit: quantity });
    }} />;

  function startNew() {
    setDraft({ scope: { kind: 'store' }, discount: state?.mode === 'staging' ? 0 : 20, when: { kind: 'now', minutes: 60 }, radius: freeRadius(radius), limit: 10 });
  }
  async function submit(next: Draft) {
    const settled = { ...next, radius: freeRadius(next.radius) };
    if (settled.when.kind !== 'now') {
      if (settled.when.kind === 'once' && !(Date.parse(settled.when.startsAt) > Date.now())) throw new Error('Choose a future date and time.');
      const when = settled.when.kind === 'once' ? { ...settled.when, startsAt: new Date(settled.when.startsAt).toISOString() } : settled.when;
      setSchedules((all) => [{ ...settled, when, id: crypto.randomUUID(), on: true, lastRun: null }, ...all]);
      setDraft(null);
      notify(`Schedule saved. Keep the merchant workspace open to start the offer.`);
      return;
    }
    let count: number;
    if (settled.replaces?.length) {
      const { minutes } = settled.when;
      const items = itemsIn(menu, settled.scope).filter((item) => !tooDeep([item], settled.discount).length)
        .map((item) => ({ sku: item.sku, trigger: 'Slow foot traffic', discount: settled.discount,
          quantity: Math.min(settled.limit, item.inventory), minutes, radius: settled.radius }));
      try {
        await act('merchant/edit-discount', { replaces: settled.replaces, items }, merchantId);
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Could not update this discount.', true);
        return;
      }
      count = items.length;
    } else {
      count = await publish(state!, merchantId, menu, settled);
    }
    if (count) {
      setDraft(null);
      notify(settled.replaces?.length ? 'Discount updated.' : `Your discount is live on ${count} ${count === 1 ? 'item' : 'items'}. Nearby customers are being told now.`);
    }
  }

  return (
    <div className="flex flex-col-reverse lg:h-full lg:flex-row">
      <aside className="flex w-full shrink-0 flex-col border-rule bg-paper lg:h-full lg:w-[600px] xl:w-[700px] 2xl:w-[760px] lg:overflow-hidden lg:border-r">
        <div className="min-h-0 flex-1 lg:overflow-y-auto">
        <AnimatePresence mode="wait" initial={false}>
          {draft ? (
            <motion.div key="wizard" className="h-full" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}>
              <Wizard menu={menu} allowFixedPrice={state.mode === 'staging'} draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSubmit={submit} inside={(d) => customers.filter((c) => c.distanceMiles <= d).length} quiet={busyness <= 0.5} />
            </motion.div>
          ) : (
            <motion.div key="home" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}>
              <section className="px-6 pt-6 pb-6">
                <ShopHeader state={state} />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" disabled={!state.merchantAccess}
                    onClick={() => setAnalyticsOpen(true)}><BarChart3 className="size-4" />Sales &amp; insights</Button>
                  {alerts.permission === 'default' && <Button size="sm" variant="outline" onClick={() => void alerts.enable()}><Bell className="size-4" />Turn on order alerts</Button>}
                  {alerts.permission === 'granted' && <span className="inline-flex items-center gap-1.5 text-[12.5px] text-slate"><BellRing className="size-3.5" />Order alerts on</span>}
                  {alerts.permission === 'denied' && <span className="text-[12.5px] text-slate">Alerts are blocked in this browser’s site settings</span>}
                </div>
                <h1 className="mt-5 text-[28px] leading-tight font-bold tracking-[-0.03em]">{busyness > 0.8 ? 'Busy right now' : busyness > 0.5 ? 'Steady right now' : 'Quiet right now'}</h1>
                <p className="mt-1.5 text-[14.5px] text-graphite">
                  {inside} customers are within {milesLabel(radius)} of your shop. The farthest are about a {reach.edge} minute walk away at {formatHour(hour)}.
                </p>
                {!groups.length && <Button size="lg" className="mt-5 h-12 w-full text-[15px]" onClick={startNew}><Plus className="size-4" />Start a discount</Button>}
              </section>

              {alerts.recent.length > 0 && <details className="mx-6 mb-5 rounded-lg border border-rule px-4 py-3">
                <summary className="cursor-pointer text-[14px] font-semibold">Order notifications</summary>
                <ul className="mt-2 divide-y divide-rule">
                  {alerts.recent.map((event) => {
                    const message = messageFor(event);
                    return <li key={event.id} className="py-2.5">
                      <p className="text-[13px] font-semibold text-ink">{message.title}</p>
                      <p className="text-[12.5px] text-slate">{message.body}</p>
                    </li>;
                  })}
                </ul>
              </details>}
              <IncomingOrders orders={shopOrders} selected={focusedPickup} onSelect={focusPickup} eta={eta} now={now} />
              {groups.map((g) => <LiveCard key={g.key} group={g} now={now} merchantId={merchantId} menu={menu}
                inside={customers.filter((c) => c.distanceMiles <= g.radius).length}
                onEdit={() => setDraft({ scope: { kind: 'items', skus: g.offers.map((o) => o.sku) }, discount: g.discount, radius: g.radius,
                  when: { kind: 'now', minutes: Math.min(DURATION_MAX, Math.max(DURATION_MIN, Math.round((g.expires - now) / 60_000 / 5) * 5)) },
                  limit: Math.max(1, ...g.offers.map((o) => o.quantity)), replaces: g.offers.map((o) => o.id) })} />)}
              {groups.length > 0 && <div className="px-6 pb-6"><Button variant="outline" className="h-11 w-full" onClick={startNew}><Plus className="size-4" />Start another discount</Button></div>}

              {state.merchantAnalytics && (
                <section className="border-t border-rule px-6 py-5">
                  <h2 className="text-[15px] font-semibold">Discount orders</h2>
                  <dl className="mt-3 grid grid-cols-2 gap-4">
                    <Stat label="Sold" value={String(state.merchantAnalytics.completed)} />
                    <Stat label="Sales" value={money(state.merchantAnalytics.sales)} />
                  </dl>
                  {state.merchantAnalytics.items.length > 0 && (
                    <ul className="mt-4 space-y-1 text-[13px]">
                      {state.merchantAnalytics.items.map((i) => (
                        <li key={i.name} className="flex justify-between"><span className="text-graphite">{cleanName(i.name)}</span><span className="text-slate tnum">{i.orders} sold, {money(i.sales)}</span></li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <MerchantTransactions merchantId={merchantId} completed={state.merchantAnalytics?.completed ?? 0} access={state.merchantAccess} reloadKey={alerts.paidAt} />

              {schedules.length > 0 && (
                <section className="border-t border-rule px-6 py-5" aria-labelledby="saved-title">
                  <h2 id="saved-title" className="text-[15px] font-semibold">Weekly discounts</h2>
                  <ul className="mt-2 divide-y divide-rule">
                    {schedules.map((s) => (
                      <li key={s.id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-medium text-ink">{s.discount}% off {scopeLabel(menu, s.scope)}</p>
                          {s.when.kind === 'schedule' && <p className="text-[12.5px] text-slate">{daysLabel(s.when.days)}, {hourLabel(s.when.start)} to {hourLabel(s.when.end)}</p>}
                          {s.when.kind === 'once' && <p className="text-[12.5px] text-slate">{dateTimeLabel(s.when.startsAt)} · {durationLabel(s.when.minutes)}{s.result === 'started' ? ' · Started' : s.result === 'failed' ? ' · Could not start' : s.lastRun ? ' · Starting…' : ''}</p>}
                        </div>
                        <button type="button" onClick={() => setSchedules((all) => all.filter((x) => x.id !== s.id))} className="text-[12.5px] text-slate hover:text-ink">Remove</button>
                        {!(s.when.kind === 'once' && s.lastRun) && <Switch on={s.on} label={`${s.discount}% off ${scopeLabel(menu, s.scope)}`} onToggle={() => setSchedules((all) => all.map((x) => (x.id === s.id ? { ...x, on: !x.on } : x)))} />}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <BusyHours day={day} hour={hour} preview={previewHour !== null} schedules={schedules} onPick={setPreviewHour} onNow={() => setPreviewHour(null)} />
              <MenuSection menu={menu} researched={researchedMenu} />
              {state.mode === 'demo' && state.demoResetVersion && (
                <div className="border-t border-rule px-6 py-4">
                  <button type="button" className="text-[13px] text-slate underline decoration-rule underline-offset-4 hover:text-ink"
                    onClick={() => act('merchant/reset-demo', { resetVersion: state.demoResetVersion }, merchantId).then(() => notify('Workspace reset. Offers and orders are cleared.')).catch((e: Error) => notify(e.message, true))}>
                    Reset workspace
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        </div>
        {activeView && <SidebarAccounts view="merchant" enabled={state?.memberEnabled ?? false} connected={state?.memberConnected ?? false} />}
      </aside>

      <section ref={merchantMap} className="relative h-[58dvh] min-h-[400px] lg:h-full lg:flex-1" aria-label="Map around your shop">
        {activeView && <CityMap
          className="absolute inset-0" ringCenter={center} radius={radius * MILE}
          onRadiusChange={(m) => setRadius(Math.min(1, m / MILE))}
          onRadiusCommit={(m) => setRadius(freeRadius(m / MILE))}
          radiusLabel={`${milesLabel(radius)}, ${reach.edge} min walk`}
          customers={customerPoints} customerOutside={customerOutside} shopLabel={`Your shop: ${location_?.name ?? ''}`} customerLabels={customerWalks.map((m, i) => (customers[i].distanceMiles <= radius ? `${m} min` : ''))}
          markers={[...shopMarkers, ...pickupMarkers]} onSelect={(id) => {
            if (id.startsWith('shop:')) {
              const merchant = id.slice(5);
              if (merchant !== state.merchantId) navigate(`/?view=merchant&merchant=${encodeURIComponent(merchant)}`);
            } else focusPickup(id);
          }} route={arrivals.find(({ order }) => order.id === focusedPickup)?.walk.points ?? null}
          live={groups.length > 0}
        >
          <CustomerCircle inside={inside} radiusLabel={milesLabel(radius)}
            walks={customerWalks.filter((_, i) => customers[i]?.distanceMiles <= radius)} />
        </CityMap>}
      </section>
    </div>
  );
}

/** Walk minutes at a point: the value at the nearest street point of the walk field. */
function walkAt([x, z]: [number, number], field: Float32Array[]) {
  let best = 99, bestD = Infinity;
  streets.forEach((street, s) => {
    for (let i = 0; i < street.points.length / 2; i++) {
      const d = (street.points[i * 2] - x) ** 2 + (street.points[i * 2 + 1] - z) ** 2;
      if (d < bestD && field[s][i] < 90) { bestD = d; best = field[s][i]; }
    }
  });
  return Math.max(1, Math.round(best));
}

/** Nearest point on a walkable street (used to place demo customers on land). */
let streetPoints: Float32Array | null = null;
function onStreet([x, z]: [number, number]): [number, number] {
  if (!streetPoints) {
    const all: number[] = [];
    for (const s of streets) if (s.weight >= 0.2) for (let i = 0; i < s.points.length; i += 2) all.push(s.points[i], s.points[i + 1]);
    streetPoints = Float32Array.from(all);
  }
  let best = 0, bestD = Infinity;
  for (let i = 0; i < streetPoints.length; i += 2) {
    const d = (streetPoints[i] - x) ** 2 + (streetPoints[i + 1] - z) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  return [streetPoints[best], streetPoints[best + 1]];
}

/** Publish one server offer per item in the scope. Returns how many went live. */
async function publish(state: ServerState, merchantId: string, menu: MenuEntry[], draft: Draft) {
  if (draft.when.kind !== 'now') return 0;
  const items = itemsIn(menu, draft.scope).filter((i) => !tooDeep([i], draft.discount).length);
  const minutes = draft.when.minutes;
  let count = 0, failed = 0;
  // Several requests at a time: a whole-menu discount is one offer per item.
  const queue = [...items];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      try {
        const body = { sku: item.sku, trigger: 'Slow foot traffic', discount: draft.discount, quantity: Math.min(draft.limit, item.inventory), minutes, radius: draft.radius };
        await request('merchant/publish', body, merchantId || undefined);
        count++;
      } catch { failed++; }
    }
  }));
  await refresh(merchantId);
  if (failed) notify(`${failed} ${failed === 1 ? 'item' : 'items'} could not go on sale at this discount.`, true);
  return count;
}

type Group = { key: string; discount: number; radius: number; expires: number; offers: ServerOffer[] };
function groupOffers(offers: ServerOffer[]): Group[] {
  const map = new Map<string, Group>();
  for (const o of offers) {
    const key = `${o.discount}:${o.radius}:${Math.round(o.expires / 300_000)}`;
    const g = map.get(key) ?? { key, discount: o.discount, radius: o.radius, expires: o.expires, offers: [] };
    g.offers.push(o);
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => a.expires - b.expires);
}

/** Median walk to the circle's edge, and named streets inside it with little foot traffic. */
function edgeAndQuiet(center: [number, number], radius: number, level: number, times: Float32Array[]) {
  const edge: number[] = [];
  const quiet = new Map<string, number>();
  streets.forEach((street, s) => {
    for (let i = 0; i < street.points.length / 2; i++) {
      const d = Math.hypot(street.points[i * 2] - center[0], street.points[i * 2 + 1] - center[1]);
      if (Math.abs(d - radius) < 60 && times[s][i] < 90) edge.push(times[s][i]);
      if (d < radius && street.weight * level < 0.12) quiet.set(street.name, (quiet.get(street.name) ?? 0) + 1);
    }
  });
  edge.sort((a, b) => a - b);
  return {
    edge: Math.max(1, Math.round(edge[Math.floor(edge.length / 2)] ?? (radius / 80))),
    quiet: [...quiet.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name),
  };
}

function ShopHeader({ state }: { state: ServerState }) {
  const loc = state.merchantLocation;
  return (
    <div className="flex items-start gap-3">
      {loc?.logo && <span className="size-16 shrink-0 rounded-lg bg-paper bg-contain bg-center bg-no-repeat ring-1 ring-rule" style={{ backgroundImage: `url(${loc.logo})` }} aria-hidden />}
      <div className="min-w-0 flex-1">
        {state.merchants.length > 1 ? (
          <Select.Root value={state.merchantId} onValueChange={(id) => {
            const url = new URL(location.href); url.searchParams.set('merchant', id); navigate(url);
          }}>
            <Select.Trigger aria-label="Switch shop" className="flex min-h-10 w-full items-center justify-between gap-3 border border-rule bg-paper px-3 py-2 text-left text-[18px] font-bold tracking-[-0.02em] text-ink hover:bg-mist">
              <span className="truncate"><Select.Value /></span>
              <Select.Icon><ChevronDown className="size-4 shrink-0 text-slate" /></Select.Icon>
            </Select.Trigger>
            <Select.Portal>
              <Select.Content data-ui-motion="surface" position="popper" sideOffset={6} collisionPadding={12} className="z-[250] max-h-[var(--radix-select-content-available-height)] w-[var(--radix-select-trigger-width)] overflow-y-auto rounded-[2px] border border-rule bg-paper p-1 shadow-sheet">
                <Select.Viewport>
                  {state.merchants.map((m) => <Select.Item key={m.id} value={m.id} className="relative flex min-h-11 cursor-pointer items-center rounded-[2px] py-2 pr-9 pl-3 text-[14px] font-medium text-ink outline-none data-[highlighted]:bg-mist data-[state=checked]:bg-mist">
                    <Select.ItemText>{m.name}</Select.ItemText>
                    <Select.ItemIndicator className="absolute right-3"><Check className="size-4" /></Select.ItemIndicator>
                  </Select.Item>)}
                </Select.Viewport>
              </Select.Content>
            </Select.Portal>
          </Select.Root>
        ) : <p className="text-[22px] font-bold tracking-[-0.02em] text-ink">{loc?.name}</p>}
        <p className="mt-1 flex items-start gap-1.5 text-[14px] text-slate"><MapPin className="mt-0.5 size-4 shrink-0" />{loc?.address}</p>
        <p className="mt-1 text-[12.5px] text-slate">Merchant workspace</p>
      </div>
    </div>
  );
}

/** Name a running group the way the merchant chose it: everything, a category, or the items. */
function groupLabel(group: Group, menu: MenuEntry[]) {
  const skus = new Set(group.offers.map((o) => o.sku));
  if (menu.length && menu.every((i) => skus.has(i.sku))) return 'everything';
  for (const category of new Set(menu.map((i) => i.category))) {
    const inCategory = menu.filter((i) => i.category === category);
    if (inCategory.length === skus.size && inCategory.every((i) => skus.has(i.sku))) return category.toLowerCase();
  }
  const names = group.offers.map((o) => cleanName(o.name));
  return names.length <= 2 ? names.join(' and ') : `${names.length} items`;
}

function LiveCard({ group, now, merchantId, menu, inside, onEdit }: { group: Group; now: number; merchantId: string; menu: MenuEntry[]; inside: number; onEdit: () => void }) {
  const [ending, setEnding] = useState(false);
  const left = Math.max(0, Math.ceil((group.expires - now) / 60_000));
  const sold = group.offers.reduce((sum, o) => sum + (o.completed ?? 0), 0);
  const total = group.offers.reduce((sum, o) => sum + o.quantity, 0);
  const expected = Math.max(sold, predictBuyers(inside, group.discount, total));
  const names = group.offers.map((o) => cleanName(o.name));
  return (
    <section className="mx-6 mb-6 rounded-lg bg-ink p-5 text-paper" aria-label="Running discount">
      <p className="flex items-center gap-2 text-[12.5px] font-medium text-fog"><span className="size-1.5 rounded-full bg-paper" />Running now, {milesLabel(group.radius)}</p>
      <p className="mt-1 text-[20px] leading-snug font-bold tracking-[-0.02em]">{group.discount}% off {groupLabel(group, menu)}</p>
      {names.length > 2 && (
        <details className="mt-1 text-[12.5px] text-fog">
          <summary className="cursor-pointer list-none hover:text-paper">{names.length} items on sale, show them</summary>
          <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-y-auto pr-1">{names.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}
      <div className="mt-4 grid grid-cols-3 gap-3">
        <div><p className="text-[28px] leading-none font-bold tracking-[-0.03em] tnum">{left}</p><p className="mt-1 text-[12px] text-fog">minutes left</p></div>
        <div><p className="text-[28px] leading-none font-bold tracking-[-0.03em] tnum">{sold}<span className="text-[16px] font-semibold text-fog"> / {total}</span></p><p className="mt-1 text-[12px] text-fog">sold</p></div>
        <div><p className="text-[28px] leading-none font-bold tracking-[-0.03em] tnum">~{expected}</p><p className="mt-1 text-[12px] text-fog" title={`${inside} customers within ${milesLabel(group.radius)}, about ${Math.round(takeUp(group.discount) * 100)}% expected to buy at ${group.discount}% off`}>expected buyers</p></div>
      </div>
      <div className="mt-5 grid grid-cols-[auto_1fr] gap-2">
      <Button variant="outline" className="h-10 border-white/25 bg-transparent px-4 text-paper hover:border-white/60 hover:bg-white/5" disabled={ending} onClick={onEdit}>Edit</Button>
      <Button className="h-10 w-full bg-paper text-ink hover:bg-mist" disabled={ending}
        onClick={async () => {
          setEnding(true);
          let failed = 0;
          try {
            for (const o of group.offers) {
              try { await act('merchant/end', { id: o.id }, merchantId); } catch { failed++; }
            }
            if (failed) notify(`${failed} ${failed === 1 ? 'offer is' : 'offers are'} still running. Try ending them again.`, true);
            else notify('Discount ended.');
          } finally { setEnding(false); }
        }}>{ending ? 'Ending…' : 'End now'}</Button>
      </div>
    </section>
  );
}

function AccessForm({ merchantId }: { merchantId: string }) {
  const [code, setCode] = useState('');
  return (
    <form className="mx-auto mt-16 max-w-sm space-y-3 px-6" onSubmit={(e) => { e.preventDefault(); act('merchant/access', { code }, merchantId).catch((err: Error) => notify(err.message, true)); }}>
      <h1 className="text-[24px] font-bold tracking-[-0.03em]">Open your shop</h1>
      <label htmlFor="code" className="block text-[13.5px] text-graphite">Workspace access code</label>
      <input id="code" type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} required
        className="h-11 w-full rounded-md bg-mist px-3 text-[15px] ring-1 ring-rule outline-none ring-inset focus-visible:ring-2 focus-visible:ring-ink" />
      <Button type="submit" size="lg" className="h-11 w-full">Open</Button>
    </form>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-[12px] text-slate">{label}</dt><dd className="mt-0.5 text-[20px] font-bold tracking-[-0.02em] text-ink tnum">{value}</dd></div>;
}

function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle}
      className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors', on ? 'bg-ink' : 'bg-rule')}>
      <span className={cn('absolute top-0.5 size-5 rounded-full bg-paper shadow-lift transition-[left] duration-150', on ? 'left-[18px]' : 'left-0.5')} />
    </button>
  );
}

function BusyHours({ day, hour, preview, schedules, onPick, onNow }: {
  day: DayType; hour: number; preview: boolean; schedules: Schedule[]; onPick: (h: number) => void; onNow: () => void;
}) {
  const hours = Array.from({ length: 16 }, (_, i) => i + 7);
  const curve = hourly[day];
  const peak = Math.max(...hours.map((h) => curve[h]));
  const covered = (h: number) => schedules.some((s) => s.on && s.when.kind === 'schedule' && s.when.days.some((d) => (d === 0 || d === 6) === (day === 'weekend')) && h >= s.when.start && h < s.when.end);
  return (
    <section className="border-t border-rule px-6 py-5" aria-labelledby="hours-title">
      <div className="flex items-baseline justify-between">
        <h2 id="hours-title" className="text-[15px] font-semibold">When your street is busiest</h2>
        {preview && <button type="button" onClick={onNow} className="text-[12.5px] font-medium text-ink underline underline-offset-4">Back to now</button>}
      </div>
      <p className="mt-0.5 text-[12.5px] text-slate">{day === 'weekday' ? 'Weekdays' : 'Weekends'}. Tap an hour to see walk times and quiet streets for it.</p>
      <div className="mt-3 flex h-20 items-end gap-[3px]">
        {hours.map((h) => (
          <button key={h} type="button" onClick={() => onPick(h + 0.5)} aria-label={`${formatHour(h)}, ${Math.round((curve[h] / peak) * 100)}% busy${covered(h) ? ', weekly discount' : ''}`}
            className="group relative flex h-full flex-1 flex-col justify-end">
            <span className={cn('block w-full rounded-[2px] transition-colors', Math.floor(hour) === h ? 'bg-brass' : 'bg-rule group-hover:bg-fog')} style={{ height: `${Math.max(8, (curve[h] / peak) * 100)}%` }} />
            {covered(h) && <span className="absolute -bottom-2 left-1/2 size-1 -translate-x-1/2 rounded-full bg-ink" />}
          </button>
        ))}
      </div>
      <div className="mt-3 flex justify-between text-[11px] text-slate"><span>7am</span><span>12pm</span><span>5pm</span><span>10pm</span></div>
    </section>
  );
}

// Icon for a menu block that has no photo, picked from the item and category names.
function menuIcon(item: MenuEntry) {
  const text = `${item.name} ${item.category}`.toLowerCase();
  if (/iced|cold|smoothie|juice|soda|bottled|lemonade/.test(text)) return CupSoda;
  if (/coffee|espresso|latte|cappuccino|mocha|tea|chai|matcha|hot bev/.test(text)) return Coffee;
  if (/croissant|pastr|muffin|bun|bread|bagel|scone|cookie|cake|pie/.test(text)) return Croissant;
  if (/sushi|sashimi|roll|fish|salmon|tuna|cold/.test(text)) return Fish;
  if (/egg|omelette|breakfast|pancake|waffle/.test(text)) return EggFried;
  if (/sandwich|burger|wrap|lunch|toast|club/.test(text)) return Sandwich;
  if (/snack|side|fries|edamame|salad/.test(text)) return Salad;
  return UtensilsCrossed;
}

const photoForMenuItem = (item: MenuEntry) => menuPhoto(item) ?? offerPhoto({ id: item.sku, headline: item.name, category: item.category });
function MenuSection({ menu, researched = [] }: { menu: MenuEntry[]; researched?: ResearchedItem[] }) {
  const categories = [...new Set(menu.map((i) => i.category))];
  const [category, setCategory] = useState<string | null>(null);
  if (!menu.length) return null;
  const shown = category ? menu.filter((i) => i.category === category) : menu;
  const shownPhotos = new Set<string>();
  let prevPhoto: string | null = null;
  return (
    <details open className="group border-t border-rule px-6 py-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold text-ink">
        <span>Your menu <span className="font-normal text-slate">· {menu.length} items</span></span>
        <ChevronDown className="size-4 text-slate transition-transform group-open:rotate-180" />
      </summary>
      {categories.length > 1 && (
        <div className="-mx-6 mt-3 flex gap-1.5 overflow-x-auto px-6 pb-1" role="group" aria-label="Filter by category">
          {[null, ...categories].map((c) => (
            <button key={c ?? 'all'} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
              className={cn('h-8 shrink-0 rounded-full px-3 text-[12.5px] font-medium ring-1 transition-colors ring-inset',
                category === c ? 'bg-ink text-paper ring-ink' : 'bg-paper text-graphite ring-rule hover:ring-fog')}>
              {c ?? 'All'}
            </button>
          ))}
        </div>
      )}
      <ul className="mt-3 grid grid-cols-2 gap-2.5">
        {shown.map((item) => {
          const Icon = menuIcon(item);
          const actual = researched.find((entry) => entry.name.toLowerCase() === item.name.toLowerCase()
            && entry.photo && /^\/menu-images\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(entry.photo));
          const candidates = [...menuPhotoCandidates(item), ...offerPhotoCandidates({ id: item.sku, headline: item.name, category: item.category })];
          const chosenBundled = candidates.find((k) => hasPhoto(k) && !shownPhotos.has(k))
            ?? candidates.find((k) => hasPhoto(k) && k !== prevPhoto)
            ?? photoForMenuItem(item);
          const source = actual?.photo && !shownPhotos.has(actual.photo) ? actual.photo : chosenBundled;
          const useActual = Boolean(actual?.photo && source === actual.photo);
          const useImage = Boolean(source && (useActual || (hasPhoto(source) && source !== prevPhoto)));
          if (useImage && source) {
            shownPhotos.add(source);
            prevPhoto = source;
          }
          return (
            <li key={item.sku} className="overflow-hidden rounded-lg bg-paper ring-1 ring-rule ring-inset">
              <div className="flex aspect-[4/3] items-center justify-center bg-mist">
                {useImage && useActual ? <img src={actual!.photo!} alt={cleanName(item.name)} loading="lazy" decoding="async" className="size-full object-cover" />
                  : useImage && source && hasPhoto(source) ? <Photo id={source} alt={cleanName(item.name)} className="size-full" />
                  : <span className="flex flex-col items-center gap-2 text-[11px] text-slate"><Icon className="size-8 text-fog" strokeWidth={1.5} aria-hidden /></span>}
              </div>
              <div className="px-3 py-2.5">
                {actual ? <a href={actual.source} target="_blank" rel="noopener noreferrer" className="mb-1 block text-[10px] text-slate underline">Menu photo source</a>
                  : null}
                <p className="truncate text-[13.5px] font-semibold text-ink" title={cleanName(item.name)}>{cleanName(item.name)}</p>
                <div className="mt-0.5 flex items-baseline justify-between gap-2">
                  <span className="text-[13px] text-ink tnum">{money(item.price)}</span>
                  {!category && categories.length > 1 && <span className="truncate text-[11.5px] text-slate">{item.category}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <PhotoCredits keys={[...shownPhotos].filter((k) => hasPhoto(k))} />
    </details>
  );
}

// The licences ask for credit: a quiet, expandable line under the photos that are on screen.
export function PhotoCredits({ keys }: { keys: string[] }) {
  const credits = keys.map((k) => photoCredits[k]).filter(Boolean);
  if (!credits.length) return null;
  return (
    <details className="mt-3 text-[11.5px] text-slate">
      <summary className="cursor-pointer list-none hover:text-ink">Photos from Wikimedia Commons · credits</summary>
      <ul className="mt-1.5 space-y-0.5">
        {credits.map((c) => (
          <li key={c.page}><a href={c.page} target="_blank" rel="noopener noreferrer" className="underline decoration-rule underline-offset-2 hover:text-ink">{c.title}</a> by {c.author}, {c.license} (cropped)</li>
        ))}
      </ul>
    </details>
  );
}

// The three-step "Start a discount" flow. Double-click a choice to pick it and move on.
function recommendSettings(items: MenuEntry[], inside: (miles: number) => number, quiet: boolean, allowFixedPrice: boolean) {
  if (!items.length) return null;
  const ceiling = quiet ? 25 : 15;
  const discount = [25, 20, 15, 10, 5, 4, 3, 2, 1, 0].find((value) => (allowFixedPrice || value > 0) && value <= ceiling && !tooDeep(items, value).length);
  if (discount === undefined) return null;
  const radius = areas.find(({ miles }) => inside(miles) >= 25)?.miles ?? 1;
  const limit = Math.min(50, Math.max(3, Math.ceil(predictBuyers(inside(radius), discount, 999) * 1.25 / items.length)));
  const when = { kind: 'now' as const, minutes: quiet ? 90 : 60 };
  return { discount, radius, limit, when };
}

function Wizard({ menu, draft, onChange, onCancel, onSubmit, inside, quiet, allowFixedPrice }: {
  menu: MenuEntry[]; allowFixedPrice: boolean; draft: Draft; onChange: (d: Draft) => void; onCancel: () => void; onSubmit: (d: Draft) => void | Promise<void>; inside: (miles: number) => number; quiet: boolean;
}) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const presets = [10, 15, 20, 25, 30, 40];
  const minDiscount = allowFixedPrice ? 0 : 1;
  if (allowFixedPrice) presets.unshift(0);
  const [customDiscount, setCustomDiscount] = useState(!presets.includes(draft.discount));
  const [customDuration, setCustomDuration] = useState(draft.when.kind !== 'schedule' && !durationOptions.some(([m]) => m === (draft.when as { minutes: number }).minutes));
  const [customValue, setCustomValue] = useState(String(draft.discount));
  const discountOk = Number.isInteger(draft.discount) && draft.discount >= minDiscount && draft.discount <= 100
    && (!customDiscount || (customValue.trim() !== '' && Number(customValue) === draft.discount));
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const items = itemsIn(menu, draft.scope);
  const blocked = tooDeep(items, draft.discount);
  const usable = items.length - blocked.length;
  const when = draft.when;
  const whenOk = when.kind === 'now' || (when.kind === 'once' ? Date.parse(when.startsAt) > Date.now() : when.days.length > 0 && when.end > when.start);
  const editing = Boolean(draft.replaces?.length);
  const titles = [editing ? 'Edit: what’s on sale?' : 'What’s on sale?', 'How much, and when?', editing ? 'Check and save' : 'Check and start'];
  const people = inside(draft.radius);
  const cap = draft.limit * Math.max(1, usable);
  const expected = predictBuyers(people, draft.discount, cap);
  const suggested = step === 1 ? recommendSettings(items, inside, quiet, allowFixedPrice) : null;
  function recommend() {
    if (!suggested) return;
    setCustomDiscount(!presets.includes(suggested.discount));
    setCustomValue(String(suggested.discount));
    set(suggested);
  }
  const next = () => setStep((s) => Math.min(2, s + 1));
  const timing = when.kind === 'now' ? `starting now for ${durationLabel(when.minutes)}`
    : when.kind === 'once' ? `on ${dateTimeLabel(when.startsAt)} for ${durationLabel(when.minutes)}`
      : `${daysLabel(when.days).toLowerCase()}, ${hourLabel(when.start)} to ${hourLabel(when.end)}`;

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex items-center justify-between px-6 pt-5">
        <button type="button" disabled={busy} onClick={() => (step ? setStep(step - 1) : onCancel())} className="flex items-center gap-1.5 text-[13.5px] font-medium text-slate hover:text-ink">
          <ArrowLeft className="size-4" />{step ? 'Back' : 'Cancel'}
        </button>
        <span className="text-[12.5px] text-slate">Step {step + 1} of 3</span>
      </div>
      <h1 className="px-6 pt-4 text-[26px] leading-tight font-bold tracking-[-0.03em]">{titles[step]}</h1>
      {step === 0 && <p className="px-6 pt-1 text-[12.5px] text-slate">Tap to choose, or double-click to choose and continue.</p>}

      <div className="flex-1 px-6 pt-5 pb-6">
        {step === 0 && <ScopeStep menu={menu} scope={draft.scope} onScope={(scope) => set({ scope })} onConfirm={next} />}
        {step === 1 && (
          <div className="space-y-6">
            {suggested && <button type="button" onClick={recommend}
              className="flex w-full items-center justify-between gap-3 rounded-lg bg-mist px-4 py-3 text-left ring-1 ring-rule ring-inset transition-colors hover:bg-rule/60">
              <span><span className="block text-[14px] font-semibold text-ink">Use recommended settings</span>
                <span className="block text-[12.5px] text-slate">Gold highlights your suggested discount, timing, reach and order limit.</span></span>
              <span className="shrink-0 text-[13px] font-medium text-ink">Apply</span>
            </button>}
            <Field label="How much off?">
              <div className="grid grid-cols-3 gap-2">
                {presets.map((d) => <Tile key={d} big suggested={d === suggested?.discount} on={!customDiscount && draft.discount === d} onClick={() => { setCustomDiscount(false); setCustomValue(String(d)); set({ discount: d }); }}>{d === 0 ? 'Fixed price' : `${d}%`}</Tile>)}
              </div>
              <div className="mt-2">
                <Tile suggested={Boolean(suggested && !presets.includes(suggested.discount))} sub={suggested && !presets.includes(suggested.discount) ? `Suggested: ${suggested.discount}%` : undefined} on={customDiscount} onClick={() => { setCustomDiscount(true); setCustomValue(String(draft.discount)); }}>Custom percentage</Tile>
              </div>
              {customDiscount && (
                <div className="mt-3 space-y-1.5">
                  <label htmlFor="custom-discount" className="text-[13px] font-medium text-ink">Discount percentage</label>
                  <div className="relative">
                    <Input id="custom-discount" type="number" inputMode="numeric" min={minDiscount} max={100} step={1} autoFocus
                      value={customValue} aria-invalid={!discountOk} aria-describedby="custom-discount-help"
                      className="h-12 pr-10 text-[16px]" onFocus={(event) => event.target.select()}
                      onChange={(event) => {
                        const value = event.target.value;
                        setCustomValue(value);
                        const discount = Number(value);
                        if (value.trim() !== '' && Number.isInteger(discount) && discount >= minDiscount && discount <= 100) set({ discount });
                      }} />
                    <span className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-[16px] text-slate" aria-hidden>%</span>
                  </div>
                  <p id="custom-discount-help" className="text-[12.5px] text-slate">Enter a whole percentage from {minDiscount} to 100.{discountOk ? ' Item limits and minimum margins still apply.' : ''}</p>
                </div>
              )}
            </Field>
            <Field label="When should it start?">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Start timing">
                <Tile suggested={Boolean(suggested)} on={when.kind === 'now'} onClick={() => { if (when.kind !== 'now') set({ when: { kind: 'now', minutes: suggested?.when.minutes ?? 60 } }); }} sub="Go live immediately">Start now</Tile>
                {!editing && <Tile on={when.kind === 'once'} onClick={() => { if (when.kind !== 'once') set({ when: { kind: 'once', startsAt: '', minutes: when.kind === 'now' ? when.minutes : 60 } }); }} sub="Pick a date and time">Schedule once</Tile>}
                {!editing && <Tile on={when.kind === 'schedule'} onClick={() => { if (when.kind !== 'schedule') set({ when: { kind: 'schedule', days: [1, 2, 3, 4, 5], start: 14, end: 16 } }); }} sub="Repeat on chosen days">Repeat weekly</Tile>}
              </div>
              {when.kind === 'once' && <ScheduleStartPicker value={when.startsAt} invalid={Boolean(when.startsAt && !whenOk)} onChange={(startsAt) => set({ when: { ...when, startsAt } })} />}
              {when.kind !== 'schedule' ? (
                <div className="mt-3 space-y-2" role="group" aria-label="Offer duration">
                  <p className="text-[13px] font-semibold text-ink">How long should it run?</p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{durationOptions.map(([m, l]) => (
                    <Tile key={m} small suggested={m === suggested?.when.minutes} on={!customDuration && when.minutes === m} onClick={() => { setCustomDuration(false); set({ when: { ...when, minutes: m } }); }}>{l}</Tile>
                  ))}
                    <Tile small on={customDuration} onClick={() => setCustomDuration(true)}>Custom</Tile>
                  </div>
                  {customDuration && (
                    <div className="pt-1">
                      <NumberStepper id="custom-duration" label="Custom length in minutes" value={when.minutes} min={DURATION_MIN} max={DURATION_MAX} step={5} unit="minutes"
                        onChange={(minutes) => set({ when: { ...when, minutes } })} />
                      <p className="mt-1.5 text-[12.5px] text-slate">Anywhere from {DURATION_MIN} minutes to 2 hours. Runs for {durationLabel(when.minutes)}.</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-7 gap-1" role="group" aria-label="Days">
                    {DAYS.map((d, i) => (
                      <Tile key={d} small on={when.days.includes(i)} onClick={() => set({ when: { ...when, days: when.days.includes(i) ? when.days.filter((x) => x !== i) : [...when.days, i] } })}>{d.slice(0, 2)}</Tile>
                    ))}
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <NativeSelect aria-label="From" value={when.start} onChange={(e) => set({ when: { ...when, start: Number(e.target.value) } })}>
                      {Array.from({ length: 48 }, (_, i) => i / 2).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </NativeSelect>
                    <span className="text-[13px] text-slate">to</span>
                    <NativeSelect aria-label="Until" value={when.end} onChange={(e) => set({ when: { ...when, end: Number(e.target.value) } })}>
                      {Array.from({ length: 48 }, (_, i) => (i + 1) / 2).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </NativeSelect>
                  </div>
                  {when.end <= when.start && <p className="text-[12.5px] font-medium text-ink">Pick an end time after the start.</p>}
                </div>
              )}
              {when.kind !== 'now' && <p className="mt-2 text-[12px] text-slate">Times use this device’s time zone. Keep the merchant workspace open at the start time.</p>}
            </Field>
            <Field label="Who hears about it?">
              <div className="grid grid-cols-3 gap-2">
                {areas.map((a) => <Tile key={a.miles} suggested={a.miles === suggested?.radius} on={Math.abs(draft.radius - a.miles) < 0.01} onClick={() => set({ radius: a.miles })} sub={`${a.sub}, ${inside(a.miles)} customers`}>{a.label}</Tile>)}
              </div>
              <p className="mt-2 text-[12.5px] text-slate tnum">Now {milesLabel(draft.radius)}, {people} customers. Drag the circle on the map to set any distance.</p>
            </Field>
            <Field label="How many discounted orders?">
              <div className={cn(suggested && 'rounded-md bg-brass-wash p-1 ring-1 ring-brass ring-inset')}>
                <NumberStepper id="limit" label="How many discounted orders" value={draft.limit} min={1} max={50} unit={usable > 1 ? 'of each item' : 'orders'} onChange={(limit) => set({ limit })} />
                {suggested && <p className="px-2 pt-1 text-[12px] font-medium text-brass-deep">Suggested: {suggested.limit} {usable > 1 ? 'of each item' : 'orders'}</p>}
              </div>
              <p className="mt-2 text-[12.5px] text-slate tnum">Expect about <strong className="font-semibold text-ink">{expected} buyers</strong> from the {people} customers within {milesLabel(draft.radius)}.</p>
            </Field>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-5">
            <p className="text-[16px] leading-relaxed text-ink">
              <strong>{draft.discount === 0 ? 'Fixed-price offer for' : `${draft.discount}% off`} {scopeLabel(menu, draft.scope)}</strong>,{' '}
              {timing}, for the {people} Pulse customers within {milesLabel(draft.radius)}. Up to {cap} discounted {cap === 1 ? 'order' : 'orders'}, about {expected} expected.
            </p>
            <div className="rounded-md bg-mist p-4">
              <p className="text-[12.5px] text-slate">Customers see</p>
              <ul className="mt-2 space-y-1.5 text-[14px] tnum">
                {items.filter((i) => !blocked.includes(i)).slice(0, 5).map((item) => (
                  <li key={item.sku} className="flex gap-2"><span className="min-w-0 flex-1 truncate text-ink">{cleanName(item.name)}</span><s className="text-slate">{money(item.price)}</s><span className="w-16 text-right font-semibold text-ink">{money(discounted(item.price, draft.discount))}</span></li>
                ))}
                {usable > 5 && <li className="text-[13px] text-slate">and {usable - 5} more</li>}
              </ul>
            </div>
            {blocked.length > 0 && (
              <p className="border-l-2 border-ink pl-3 text-[13.5px] text-ink">
                {usable ? 'Left out' : 'Can’t go this low'}: <strong>{blocked.map((i) => cleanName(i.name)).join(', ')}</strong>. At {draft.discount}% off {blocked.length === 1 ? 'it' : 'they'} would sell under your minimum. Pick a smaller discount to include {blocked.length === 1 ? 'it' : 'them'}.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-rule bg-paper p-4">
        {step < 2 ? (
          <Button size="lg" className="h-12 w-full text-[15px]" disabled={(step === 0 && !items.length) || (step === 1 && (!whenOk || !discountOk))} onClick={next}>Next</Button>
        ) : (
          <Button size="lg" className="h-12 w-full text-[15px]" disabled={busy || !usable || !whenOk || !discountOk}
            onClick={async () => { setBusy(true); try { await onSubmit(draft); } catch (error) { notify(error instanceof Error ? error.message : 'Could not start the discount. Try again.', true); } finally { setBusy(false); } }}>
            {busy ? (editing ? 'Saving' : 'Starting') : editing ? 'Save changes' : when.kind === 'now' ? 'Start the offer' : 'Save schedule'}
          </Button>
        )}
      </div>
    </div>
  );
}

function ScopeStep({ menu, scope, onScope, onConfirm }: { menu: MenuEntry[]; scope: Scope; onScope: (s: Scope) => void; onConfirm: () => void }) {
  const [query, setQuery] = useState('');
  const categories = [...new Set(menu.map((i) => i.category))];
  const picking = scope.kind === 'items';
  const q = query.trim().toLowerCase();
  const count = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;
  const choose = (s: Scope) => ({ onClick: () => onScope(s), onDoubleClick: () => { onScope(s); onConfirm(); } });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Tile on={scope.kind === 'store'} {...choose({ kind: 'store' })} sub={count(menu.length)}>Everything</Tile>
        {categories.map((c) => (
          <Tile key={c} on={scope.kind === 'category' && scope.category === c} {...choose({ kind: 'category', category: c })} sub={count(menu.filter((i) => i.category === c).length)}>{c}</Tile>
        ))}
      </div>
      <Tile on={picking} onClick={() => onScope({ kind: 'items', skus: picking ? scope.skus : [] })} sub="Choose one or more">Pick items myself</Tile>
      {picking && (
        <div className="rounded-md ring-1 ring-rule ring-inset">
          <div className="relative border-b border-rule">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an item" aria-label="Find an item"
              className="h-10 w-full bg-transparent pr-3 pl-8 text-[14px] outline-none placeholder:text-slate" />
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {menu.filter((i) => !q || `${i.name} ${i.category}`.toLowerCase().includes(q)).map((item) => {
              const on = scope.skus.includes(item.sku);
              return (
                <li key={item.sku}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[14px] hover:bg-mist">
                    <input type="checkbox" checked={on} className="size-4 accent-black"
                      onChange={() => onScope({ kind: 'items', skus: on ? scope.skus.filter((x) => x !== item.sku) : [...scope.skus, item.sku] })} />
                    <span className="min-w-0 flex-1 truncate text-ink">{cleanName(item.name)}</span>
                    <span className="text-slate tnum">{money(item.price)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-2 text-[14px] font-semibold text-ink">{label}</p>{children}</div>;
}

function Tile({ on, onClick, onDoubleClick, children, sub, big, small, suggested = false }: {
  on: boolean; onClick: () => void; onDoubleClick?: () => void; children: React.ReactNode; sub?: string; big?: boolean; small?: boolean; suggested?: boolean;
}) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} onDoubleClick={onDoubleClick}
      className={cn('w-full rounded-md px-3 text-left whitespace-nowrap ring-1 transition-colors ring-inset',
        big ? 'h-14 text-center text-[18px] font-bold' : small ? 'h-10 text-center text-[13px] font-medium' : 'py-3 text-[14.5px] font-semibold',
        suggested ? on ? 'bg-brass-soft text-ink ring-2 ring-brass-deep' : 'bg-brass-wash text-ink ring-brass hover:ring-brass-deep'
          : on ? 'bg-ink text-paper ring-ink' : 'bg-paper text-ink ring-rule hover:ring-fog')}>
      {children}{suggested && <span className="sr-only"> (suggested)</span>}
      {sub && <span className={cn('block truncate text-[12px] font-normal', suggested ? 'text-brass-deep' : on ? 'text-fog' : 'text-slate')}>{sub}</span>}
    </button>
  );
}
