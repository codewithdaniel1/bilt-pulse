import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react';
import {
  Apple, Check, Clock, Coffee, Croissant, Footprints, Globe, IceCreamCone, LocateFixed, Navigation, Phone, Search,
  Settings2, SlidersHorizontal, Star, UtensilsCrossed, Wine, X, type LucideIcon,
} from 'lucide-react';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { DiscountFilter } from '@/components/ui/discount-filter';
import { DistanceSlider } from '@/components/ui/distance-slider';
import { Onboarding, loadPrefs, type Prefs } from '@/components/Onboarding';
import { ApproachSharing, CustomerApproaches } from '@/components/ApproachSharing';
import { recordPickupOrder, updatePickupOrder } from '@/lib/orders';
import { hasConstraints, parseAsk, type Ask } from '@/lib/ask';
import { benefitFor, memberBenefits, type MemberOffer } from '@/data/benefits';
import { itemReviews, placeDetails } from '@/data/places';
import { photoCredits } from '@/data/photo-credits';
import { Photo, hasPhoto } from '@/components/ui/photo';
import { intensity, type DayType } from '@/lib/traffic';
import { nearbyOffers, type Category } from '@/data/merchants';
import { biltHq, merchantLocations } from '@/data/locations';
import { act, request, useServer, type ServerState, type ServerTransaction } from '@/lib/api';
import { connect, disconnect, loadOffers, syncMember, useMember } from '@/lib/member';
import { MILE, distance, formatMiles, toScene } from '@/lib/geo';
import { money, time } from '@/lib/format';
import { walkingRoute, type Walk } from '@/lib/route';
import { cancelReservation, discounted, pay, reserve, useWorkspace } from '@/lib/store';
import { notify } from '@/lib/toast';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';
import { cleanName, milesLabel } from '@/views/MerchantView';

const icons: Record<Category, LucideIcon> = { Coffee, Bakery: Croissant, Lunch: UtensilsCrossed, Drinks: Wine, Dessert: IceCreamCone, Grocery: Apple };
const categories = Object.keys(icons) as Category[];
const loadedAt = Date.now();
/** Category for each server shop, for the filters and icons. */
const shopCategory: Record<string, Category> = { '11th-street-cafe': 'Coffee', 'catch-nyc': 'Lunch' };
type Sort = 'best' | 'nearest' | 'ending' | 'deal';
type MenuLine = { name: string; price: number; deal: boolean; offerId?: string; sale?: number };
type Row = {
  id: string; merchant: string; headline: string; category: Category; address: string; lat: number; lng: number;
  position: [number, number]; discount: number; fromPrice: number; available: number; quantity: number; expires: number;
  menu: MenuLine[]; rating: number;
  /** Set for shops served by the Pulse server: reservations go through the API. */
  server?: { merchantId: string; logo?: string; mapUrl?: string; gpsSource?: string };
};
const dayType = (): DayType => ([0, 6].includes(new Date().getDay()) ? 'weekend' : 'weekday');
const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const mins = (seconds: number) => Math.max(1, Math.round(seconds / 60));
const shopIds = Object.keys(merchantLocations);
/** The server takes ¼, ½ or 1 mile for discovery; ask for the next size up and trim to the exact distance here. */
const serverRadius = (miles: number) => (miles <= 0.25 ? 0.25 : miles <= 0.5 ? 0.5 : 1);

export function CustomerView() {
  const workspace = useWorkspace();
  const server = useServer(shopIds);
  const member = useMember();
  const now = useNow(15_000);
  const you = useMemo(() => toScene(biltHq.lat, biltHq.lng), []);
  const [prefs, setPrefs] = useState<Prefs | null>(loadPrefs);
  const [editingPrefs, setEditingPrefs] = useState(false);
  const [budget, setBudget] = useState<number | null>(prefs?.budget ?? null);
  const [chosenRadius, setChosenRadius] = useState(prefs?.radius ?? 0.5);
  const [radiusSet, setRadiusSet] = useState(Boolean(prefs));
  const [autoRadius, setAutoRadius] = useState<number | null>(null);
  const radius = !radiusSet && autoRadius ? Math.max(chosenRadius, autoRadius) : chosenRadius;
  const setRadius = (miles: number) => { setChosenRadius(miles); setRadiusSet(true); setAutoRadius(null); };
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<Category>>(new Set(prefs?.categories ?? []));
  const [minDiscount, setMinDiscount] = useState(prefs?.minDiscount ?? 0);
  const applyPrefs = (p: Prefs) => {
    setPrefs(p); setEditingPrefs(false); setPicked(new Set(p.categories)); setMinDiscount(p.minDiscount); setBudget(p.budget);
    setChosenRadius(p.radius); setRadiusSet(true); setAutoRadius(null);
  };
  const [benefitOnly, setBenefitOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [showTraffic, setShowTraffic] = useState(true);
  const [sort, setSort] = useState<Sort>('best');
  const [selected, setSelected] = useState<string | null>(null);
  const mapSection = useRef<HTMLElement>(null);
  const openOffer = (id: string) => {
    setSelected(id);
    if (window.innerWidth < 1024) mapSection.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  useEffect(() => {
    for (const reservation of workspace.reservations) {
      if (reservation.status === 'reserved' && reservation.expires <= now) cancelReservation(reservation.id);
    }
  }, [workspace.reservations, now]);
  const primary = server.get(shopIds[0]);

  // Start discovery from Bilt HQ once, and follow the distance filter afterwards.
  useEffect(() => {
    if (!primary || primary.mode !== 'demo') return;
    if (!primary.discovery && !primary.demoDiscoveryOff) void act('discovery', { source: 'hq', radius: serverRadius(radius), initialize: true }, shopIds[0]).catch(() => {});
  }, [primary?.mode, Boolean(primary?.discovery)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const wanted = serverRadius(radius);
    if (!primary?.discovery || primary.discovery.radius === wanted) return;
    const source = primary.discovery.source === 'gps' ? 'hq' : primary.discovery.source;
    const timer = setTimeout(() => { void act('discovery', { source, radius: wanted }, shopIds[0]).catch(() => {}); }, 150);
    return () => clearTimeout(timer);
  }, [serverRadius(radius)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (primary) syncMember(primary.memberEnabled, primary.memberConnected); }, [primary?.memberEnabled, primary?.memberConnected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const merchantId of shopIds) {
      const state = server.get(merchantId);
      if (!state?.claim) continue;
      if (state.claim.status === 'completed') { updatePickupOrder(state.claim.id, { status: 'paid' }); continue; }
      if (!state.offer) continue;
      recordPickupOrder({ id: state.claim.id, merchantId, merchant: state.merchantLocation?.name ?? state.offer.merchant,
        item: cleanName(state.offer.name), total: state.offer.price, expires: state.claim.expires, mode: state.mode });
    }
  }, [server.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const benefits = member.connected ? member.offers ?? [] : memberBenefits;

  const rows = useMemo<Row[]>(() => {
    const list: Row[] = [];
    for (const id of shopIds) {
      const state = server.get(id);
      const location = state?.merchantLocation ?? merchantLocations[id];
      const offers = (state?.customerOffers ?? []).filter((o) => o.status === 'live');
      const heldOffer = state?.claim && state.claim.status !== 'completed' ? state.offer : null;
      if (heldOffer && !offers.some((o) => o.id === heldOffer.id)) offers.push(heldOffer);
      if (!offers.length) continue;
      const discount = Math.max(...offers.map((o) => o.discount));
      list.push({
        id: `server:${id}`, merchant: location.name, headline: offers.length === 1 ? cleanName(offers[0].name) : `${offers.length} items on offer`,
        category: shopCategory[id] ?? 'Lunch', address: location.address, lat: location.lat, lng: location.lng, position: toScene(location.lat, location.lng),
        discount, fromPrice: Math.min(...offers.map((o) => o.price)),
        available: offers.reduce((sum, o) => sum + o.available, 0), quantity: offers.reduce((sum, o) => sum + o.quantity, 0),
        expires: Math.max(...offers.map((o) => o.expires)),
        menu: offers.map((o) => ({ name: cleanName(o.name), price: o.original, deal: true, offerId: o.id, sale: o.price })), rating: 0,
        server: { merchantId: id, logo: location.logo, mapUrl: location.mapUrl, gpsSource: location.gpsSource },
      });
    }
    for (const offer of nearbyOffers) {
      // Customers only ever see what is discounted; regular menu items never reach this view.
      const menu = (offer.menu ?? [{ name: offer.item, price: offer.original, deal: true }]).filter((m) => m.deal).map((m) => ({ ...m, deal: true }));
      list.push({
        id: offer.id, merchant: offer.merchant, headline: offer.item, category: offer.category, address: offer.address,
        lat: offer.lat, lng: offer.lng, position: toScene(offer.lat, offer.lng), discount: offer.discount,
        fromPrice: Math.min(...menu.filter((m) => m.deal).map((m) => discounted(m.price, offer.discount))),
        available: Math.max(0, offer.available - (workspace.claimedNearby[offer.id] ?? 0)), quantity: offer.quantity,
        expires: loadedAt + offer.minutesLeft * 60_000, menu, rating: offer.rating,
      });
    }
    return list;
  }, [server.version, workspace.claimedNearby, now]); // eslint-disable-line react-hooks/exhaustive-deps

  const level = intensity(dayType(), hourNow());
  const levelKey = Math.round(level * 20);
  const walks = useMemo(() => {
    const out = new Map<string, Walk>();
    for (const row of rows) out.set(row.id, walkingRoute(you, row.position, levelKey / 20));
    return out;
  }, [rows.map((r) => r.id).join(), levelKey, you]); // eslint-disable-line react-hooks/exhaustive-deps
  const approachRoutes = useMemo(() => {
    const routes = new Map([...walks].map(([id, walk]) => [id.replace(/^server:/, ''), walk.points]));
    for (const [id, location] of Object.entries(merchantLocations)) {
      if (!routes.has(id)) routes.set(id, walkingRoute(you, toScene(location.lat, location.lng), levelKey / 20).points);
    }
    return routes;
  }, [walks, levelKey, you]);

  const metres = radius * MILE;
  const inRange = useMemo(() => rows.filter((row) => distance(row.position, you) <= metres && row.expires > now), [rows, you, metres, now]);
  const ask = useMemo(() => parseAsk(query), [query]);
  const matching = useMemo(() => rows
    .map((row) => ({ ...row, distance: distance(row.position, you), walk: walks.get(row.id)! }))
    .map((row) => ({ ...row, fit: fitFor(row, row.walk, ask, now, benefits) }))
    .filter((row) => row.expires > now && row.walk)
    .filter((row) => !picked.size || picked.has(row.category))
    .filter((row) => !ask.categories.length || ask.categories.includes(row.category))
    .filter((row) => ask.maxPrice === null || row.fromPrice <= ask.maxPrice)
    .filter((row) => budget === null || ask.maxPrice !== null || row.fromPrice <= budget)
    .filter((row) => ask.maxWalk === null || mins(row.walk.seconds) <= ask.maxWalk)
    .filter((row) => row.discount >= minDiscount)
    .filter((row) => !benefitOnly || Boolean(benefitFor(benefits, row.merchant)))
    .filter((row) => !ask.text || `${row.merchant} ${row.headline} ${row.category} ${row.menu.map((m) => m.name).join(' ')}`.toLowerCase().includes(ask.text))
    .sort((a, b) => sort === 'best' ? b.fit.score - a.fit.score : sort === 'nearest' ? a.walk.seconds - b.walk.seconds : sort === 'ending' ? a.expires - b.expires : b.discount - a.discount),
  [rows, you, picked, minDiscount, ask, sort, now, walks, benefitOnly, benefits, budget]);

  // A search with nothing in range widens the distance to the nearest match, unless the customer set it.
  const searching = Boolean(ask.text) || hasConstraints(ask);
  useEffect(() => {
    if (radiusSet || !searching) { setAutoRadius(null); return; }
    if (matching.some((row) => row.distance <= chosenRadius * MILE)) { setAutoRadius(null); return; }
    const nearest = Math.min(...matching.map((row) => row.distance));
    setAutoRadius(Number.isFinite(nearest) && nearest <= 1.5 * MILE ? Math.ceil((nearest / MILE + 0.05) * 20) / 20 : null);
  }, [matching, searching, radiusSet, chosenRadius]);

  // Fog of war: places that just came into range are flagged for a few seconds and listed first.
  const seen = useRef<Map<string, number>>(new Map());
  const inside = matching.filter((row) => row.distance <= metres);
  const nowMs = Date.now();
  for (const row of inside) if (!seen.current.has(row.id)) seen.current.set(row.id, seen.current.size ? nowMs : 0);
  for (const id of [...seen.current.keys()]) if (!inside.some((r) => r.id === id)) seen.current.delete(id);
  const fresh = (id: string) => nowMs - (seen.current.get(id) ?? 0) < 6000;
  const visible = [...inside].sort((a, b) => Number(fresh(b.id)) - Number(fresh(a.id)));
  const [, bump] = useState(0);
  useEffect(() => { if (inside.some((r) => fresh(r.id))) { const t = setTimeout(() => bump((n) => n + 1), 6100); return () => clearTimeout(t); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const active = rows.find((row) => row.id === selected) ?? null;
  const route = active ? walks.get(active.id) ?? null : null;
  const markers: MapMarker[] = rows.map((row) => ({
    id: row.id, position: row.position, title: money(row.fromPrice), detail: row.merchant, logo: row.server?.logo, photo: hasPhoto(row.id) ? row.id : undefined,
    active: row.id === selected, hidden: !visible.some((v) => v.id === row.id), fresh: fresh(row.id),
  }));
  const toggle = (category: Category) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(category)) next.delete(category); else next.add(category);
    return next;
  });
  const filterCount = (budget !== null ? 1 : 0) + (minDiscount ? 1 : 0) + (benefitOnly ? 1 : 0) + (sort !== 'best' ? 1 : 0);
  const held = workspace.reservations.filter((r) => r.status === 'reserved');
  const serverClaims = shopIds.map((id) => ({ id, state: server.get(id) })).filter(({ state }) => state?.claim && state.claim.status !== 'completed');

  return (
    <div className="flex flex-col-reverse lg:h-full lg:flex-row">
      {(!prefs || editingPrefs) && <Onboarding icons={icons} initial={prefs} onDone={applyPrefs} onCancel={() => setEditingPrefs(false)} />}
      <aside className="w-full shrink-0 border-rule bg-paper lg:h-full lg:w-[420px] lg:overflow-y-auto lg:border-r">
        <div className="sticky top-0 z-10 space-y-3 border-b border-rule bg-paper px-5 pt-6 pb-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h1 className="text-[28px] leading-none font-bold tracking-[-0.03em]">Nearby offers</h1>
              <p className="mt-2 flex items-center gap-1.5 text-[13.5px] text-slate"><LocateFixed className="size-3.5" />From Bilt HQ, West 14th St</p>
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setEditingPrefs(true)} aria-label="Preferences" title="Preferences"
                className="grid size-9 place-items-center rounded-lg text-slate ring-1 ring-rule ring-inset transition-colors hover:text-ink hover:ring-fog"><Settings2 className="size-4" /></button>
              <PointsBadge fallback={workspace.points} />
            </div>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search within ${milesLabel(radius)}: lunch under $15, 10 min walk`} aria-label={`Search places within ${milesLabel(radius)}`}
              className="h-10 rounded-md border-0 bg-mist pr-9 pl-9 text-[14px] shadow-none ring-1 ring-rule ring-inset placeholder:text-slate focus-visible:ring-2 focus-visible:ring-ink" />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-[4px] text-slate hover:text-ink"><X className="size-3.5" /></button>}
          </div>
          {hasConstraints(ask) && (
            <div className="flex flex-wrap gap-1.5 text-[12.5px]" aria-live="polite">
              {ask.maxPrice !== null && <span className="rounded-[4px] bg-ink px-2 py-1 font-medium text-paper">Under {money(ask.maxPrice)}</span>}
              {ask.maxWalk !== null && <span className="rounded-[4px] bg-ink px-2 py-1 font-medium text-paper">{ask.maxWalk} min walk or less</span>}
              {ask.categories.map((c) => <span key={c} className="rounded-[4px] bg-ink px-2 py-1 font-medium text-paper">{c}</span>)}
            </div>
          )}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Categories">
            <Chip on={!picked.size} onClick={() => setPicked(new Set())}>All</Chip>
            {categories.map((category) => {
              const Icon = icons[category];
              return <Chip key={category} on={picked.has(category)} onClick={() => toggle(category)}><Icon className="size-3.5" />{category}</Chip>;
            })}
          </div>
          <DistanceSlider value={radius} onChange={setRadius} />
          {autoRadius && !radiusSet && radius > chosenRadius && (
            <p className="-mt-1 text-[12.5px] text-graphite" aria-live="polite">Nothing matched within {milesLabel(chosenRadius)}, so the search widened to {milesLabel(radius)}. Move the slider to set it yourself.</p>
          )}
          <div className="flex items-center justify-between pt-1">
            <p className="text-[13px] text-slate" aria-live="polite">{visible.length} {visible.length === 1 ? 'place' : 'places'} within {milesLabel(radius)}</p>
            <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}
              className={cn('flex h-8 items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-medium ring-1 ring-inset transition-colors', filtersOpen || filterCount ? 'bg-ink text-paper ring-ink' : 'text-ink ring-rule hover:ring-fog')}>
              <SlidersHorizontal className="size-3.5" />Filters{filterCount ? `, ${filterCount}` : ''}
            </button>
          </div>
          <AnimatePresence initial={false}>
            {filtersOpen && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', bounce: 0, duration: 0.3 }} className="overflow-hidden">
                <div className="space-y-4 pt-2 pb-1">
                  <DiscountFilter value={minDiscount} onChange={setMinDiscount} discounts={inRange.filter((r) => !picked.size || picked.has(r.category)).map((r) => r.discount)} />
                  <Segmented label="Sort" value={sort} onChange={setSort}
                    options={[{ value: 'best', label: 'Best for me' }, { value: 'nearest', label: 'Nearest' }, { value: 'ending', label: 'Ending' }, { value: 'deal', label: 'Biggest %' }]} />
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Budget">
                    {[null, 500, 1000, 1500].map((b) => <Chip key={String(b)} on={budget === b} onClick={() => setBudget(b)}>{b ? `Under $${b / 100}` : 'Any price'}</Chip>)}
                  </div>
                  <Chip on={benefitOnly} onClick={() => setBenefitOnly((v) => !v)}><Check className="size-3.5" />Only places with a Bilt benefit</Chip>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {(held.length > 0 || serverClaims.length > 0) && (
          <section className="space-y-2 border-b border-rule px-5 py-4" aria-label="Your reservations">
            {serverClaims.map(({ id, state }) => (
              <ClaimCard key={id} merchantId={id} state={state!} now={now} />
            ))}
            {held.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-md bg-ink p-3 text-paper">
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] text-fog">Held for {Math.max(0, Math.ceil((r.expires - now) / 60000))} min</p>
                  <p className="truncate text-[14px] font-semibold">{r.item}, {r.merchant}</p>
                </div>
                <Button size="sm" className="bg-paper text-ink hover:bg-mist" onClick={() => { try { pay(r.id); notify('Demo order complete. No payment was taken.'); } catch (error) { notify((error as Error).message, true); } }}>Pay {money(r.price)}</Button>
                <button type="button" aria-label={`Release ${r.item}`} onClick={() => cancelReservation(r.id)} className="grid size-8 place-items-center rounded-[4px] text-fog hover:bg-white/10 hover:text-paper"><X className="size-4" /></button>
              </div>
            ))}
          </section>
        )}

        <CustomerApproaches routeFor={(merchantId) => approachRoutes.get(merchantId) ?? null} />
        <ul className="divide-y divide-rule">
          {visible.map((row) => {
            const Icon = icons[row.category];
            const left = Math.max(0, Math.ceil((row.expires - now) / 60000));
            return (
              <li key={row.id}>
                <button type="button" onClick={() => { if (row.id === selected) setSelected(null); else openOffer(row.id); }} aria-pressed={row.id === selected}
                  className={cn('group flex w-full gap-3.5 px-5 py-4 text-left transition-colors', row.id === selected ? 'bg-mist' : 'hover:bg-mist/60')}>
                  <span className="size-[76px] shrink-0 overflow-hidden rounded-lg"><OfferThumbnail row={row} /></span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2 text-[14.5px] font-semibold text-ink">
                      <Icon className="size-4 shrink-0 text-slate" strokeWidth={1.75} aria-label={row.category} />
                      <span className="truncate">{row.merchant}</span>
                    </span>
                    <span className="shrink-0 text-[13px] text-slate tnum">from <span className="text-[15px] font-semibold text-ink">{money(row.fromPrice)}</span></span>
                  </span>
                  <span className="truncate pl-6 text-[13.5px] text-graphite">{row.headline}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-[12.5px] text-slate tnum">
                    {fresh(row.id) && <span className="animate-[pop-in_420ms_cubic-bezier(0.34,1.56,0.64,1)] rounded-[4px] bg-ink px-1.5 py-px text-[11.5px] font-semibold text-paper">New in range</span>}
                    <span className="font-semibold text-ink">{row.discount}% off</span>
                    {benefitFor(benefits, row.merchant) && <span className="rounded-[4px] px-1.5 py-px text-[11.5px] font-medium text-ink ring-1 ring-ink ring-inset">Bilt benefit</span>}
                    <span className="flex items-center gap-1"><Footprints className="size-3.5" />{mins(row.walk.seconds)} min walk{row.walk.crowdSeconds > 45 ? ', busy' : ''}</span>
                    <span className={cn('flex items-center gap-1', left <= 20 && 'font-medium text-ink')}><Clock className="size-3.5" />{left} min left</span>
                  </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!visible.length && (
          <div className="px-5 py-12 text-center">
            <p className="text-[15px] font-semibold text-ink">No offers match</p>
            <p className="mx-auto mt-1 max-w-[30ch] text-[13.5px] text-slate">Widen the distance or clear a filter to see more of the neighborhood.</p>
            <Button variant="outline" className="mt-4" onClick={() => { setPicked(new Set()); setMinDiscount(0); setBudget(null); setQuery(''); setRadius(1.5); setBenefitOnly(false); }}>Show everything nearby</Button>
          </div>
        )}

        <BenefitsSection benefits={benefits} />
        <OrdersSection local={workspace.transactions} revision={server.version} />
      </aside>

      <section ref={mapSection} className="relative h-[64dvh] min-h-[440px] lg:h-full lg:flex-1" aria-label="Map of nearby offers">
        <CityMap className="absolute inset-0" ringCenter={you} radius={metres} radiusLabel={milesLabel(radius)} you={you} maxZoomOut={6500}
          paused={!prefs || editingPrefs}
          onRadiusChange={(m) => setRadius(Math.min(1.5, Math.max(0.1, m / MILE)))} onRadiusCommit={(m) => setRadius(Math.round(Math.min(1.5, Math.max(0.1, m / MILE)) * 20) / 20)}
          traffic={showTraffic ? { day: dayType(), hour: hourNow() } : null}
          markers={markers} onSelect={(id) => setSelected((cur) => (cur === id ? null : id))} route={route?.points ?? null}>
          <div className="pointer-events-none absolute top-4 left-4">
            <button type="button" aria-pressed={showTraffic} onClick={() => setShowTraffic((v) => !v)}
              className={cn('pointer-events-auto flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium shadow-lift transition-colors', showTraffic ? 'bg-ink text-paper' : 'bg-paper text-graphite hover:text-ink')}>
              <Footprints className="size-4" />Busy sidewalks
            </button>
          </div>
          {!active && visible.length > 0 && <OfferCarousel rows={visible} onOpen={openOffer} />}
          <AnimatePresence>
            {active && route && (
              <StorePanel key={active.id} row={active} walk={route} ask={ask} benefits={benefits} onClose={() => setSelected(null)}
                pickup={pickupFor(active, server.get(active.server?.merchantId ?? '__none'), workspace.reservations)} />
            )}
          </AnimatePresence>
        </CityMap>
      </section>
    </div>
  );
}

/**
 * Live offers as a stack of cards. Grab the top card and fling it: left for the next offer,
 * right for the previous one. A bar along the top runs down and deals the next card on its own.
 */
const SLIDE_MS = 6000;
type CarouselRow = Row & { walk: Walk };

function OfferThumbnail({ row }: { row: Pick<Row, 'id' | 'merchant' | 'headline' | 'category' | 'server'> }) {
  if (hasPhoto(row.id)) return <Photo id={row.id} alt={row.headline} className="size-full transition-transform duration-300 ease-out group-hover:scale-110" />;
  const Icon = icons[row.category];
  return (
    <span role="img" aria-label={row.server?.logo ? `${row.merchant} logo` : row.category} className="grid size-full place-items-center bg-mist p-2">
      {row.server?.logo ? <span className="size-full bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url(${row.server.logo})` }} aria-hidden /> : <Icon className="size-7 text-slate" aria-hidden />}
    </span>
  );
}

function OfferCarousel({ rows, onOpen }: { rows: CarouselRow[]; onOpen: (id: string) => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState<{ id: string; dir: number } | null>(null);
  const n = rows.length;
  const at = (i: number) => rows[((i % n) + n) % n];
  const top = at(index);
  const next = at(index + 1);
  const deal = (dir: number) => {
    // dir -1 = flung left (next), +1 = flung right (previous)
    setLeaving({ id: top.id, dir });
    setIndex((i) => i + (dir < 0 ? 1 : -1));
  };
  return (
    <div className="absolute top-4 right-4 left-4 z-30 sm:left-auto sm:w-[500px]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="relative h-[540px] max-h-[calc(100dvh-10rem)]">
        {n > 1 && (
          <div className="absolute inset-0 translate-y-3 scale-[0.95] overflow-hidden rounded-2xl bg-paper opacity-80 shadow-lift ring-1 ring-rule" aria-hidden>
            <CardFace row={next} />
          </div>
        )}
        <AnimatePresence initial={false} custom={leaving?.dir ?? -1}>
          <SwipeCard key={`${top.id}-${index}`} row={top} total={n} position={((index % n) + n) % n} paused={paused}
            onTimeout={() => deal(-1)} onFling={deal} onOpen={() => onOpen(top.id)} />
        </AnimatePresence>
      </div>
      <p className="mx-auto mt-3 w-fit rounded-md bg-paper/95 px-2.5 py-1 text-[12px] text-graphite shadow-lift">Swipe the card for more offers</p>
    </div>
  );
}

function SwipeCard({ row, total, position, paused, onTimeout, onFling, onOpen }: {
  row: CarouselRow; total: number; position: number; paused: boolean; onTimeout: () => void; onFling: (dir: number) => void; onOpen: () => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-320, 0, 320], [-14, 0, 14]);
  const [dragging, setDragging] = useState(false);
  const moved = useRef(false);
  return (
    <motion.div
      className="absolute inset-0 cursor-grab touch-none overflow-hidden rounded-2xl bg-paper shadow-sheet ring-1 ring-rule select-none active:cursor-grabbing"
      style={{ x, rotate }}
      custom={0}
      initial={{ scale: 0.95, y: 12, opacity: 0.8 }}
      animate={{ scale: 1, y: 0, opacity: 1, transition: { type: 'spring', stiffness: 420, damping: 30 } }}
      exit={{ x: x.get() <= 0 ? -560 : 560, rotate: x.get() <= 0 ? -24 : 24, opacity: 0, transition: { duration: 0.32, ease: [0.32, 0.72, 0, 1] } }}
      drag={total > 1 ? 'x' : false}
      dragSnapToOrigin
      dragElastic={0.9}
      onDragStart={() => { setDragging(true); moved.current = true; }}
      onDragEnd={(_, info) => {
        setDragging(false);
        const flung = Math.abs(info.offset.x) > 110 || Math.abs(info.velocity.x) > 650;
        if (flung) onFling(info.offset.x < 0 ? -1 : 1);
        setTimeout(() => { moved.current = false; }, 0);
      }}
      onTap={() => { if (!moved.current) onOpen(); }}
      role="button" tabIndex={0} aria-label={`${row.merchant}, ${row.discount}% off. Swipe for more offers, or press Enter to open.`}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen();
        else if (e.key === 'ArrowLeft') onFling(-1);
        else if (e.key === 'ArrowRight') onFling(1);
      }}
    >
      <div className="absolute inset-x-0 top-0 z-10 h-[3px] bg-white/40" aria-hidden>
        <div className="h-full origin-left bg-ink"
          style={{ animation: `pulse-slide ${SLIDE_MS}ms linear forwards`, animationPlayState: paused || dragging ? 'paused' : 'running' }}
          onAnimationEnd={onTimeout} />
      </div>
      <CardFace row={row} position={position} total={total} />
    </motion.div>
  );
}

function CardFace({ row, position, total }: { row: CarouselRow; position?: number; total?: number }) {
  const left = Math.max(0, Math.ceil((row.expires - Date.now()) / 60000));
  return (
    <div className="pointer-events-none flex h-full flex-col">
      {hasPhoto(row.id) ? <Photo id={row.id} alt={row.headline} className="h-[300px] w-full shrink-0" />
        : <div className="grid h-[300px] shrink-0 place-items-center bg-mist">{row.server?.logo && <span className="size-24 rounded-xl bg-paper bg-contain bg-center bg-no-repeat ring-1 ring-rule" style={{ backgroundImage: `url(${row.server.logo})` }} />}</div>}
      <div className="flex flex-1 flex-col p-6">
        <div className="flex items-center justify-between text-[12px] text-slate">
          {total !== undefined && position !== undefined ? (
            <span className="flex items-center gap-1">
              {Array.from({ length: Math.min(total, 12) }, (_, i) => <span key={i} className={cn('h-1.5 rounded-full', i === position ? 'w-4 bg-ink' : 'w-1.5 bg-rule')} />)}
            </span>
          ) : <span />}
          <span className="tnum">{left} min left</span>
        </div>
        <p className="mt-3 truncate text-[30px] leading-tight font-bold tracking-[-0.03em] text-ink">{row.merchant}</p>
        <p className="mt-0.5 truncate text-[16px] text-graphite">{row.headline}</p>
        <div className="mt-auto flex items-baseline gap-3 text-[13px] tnum">
          <span className="text-[40px] leading-none font-bold tracking-[-0.035em] text-ink">{row.discount}% off</span>
          <span className="text-[14px] text-slate">from {money(row.fromPrice)}</span>
          <span className="ml-auto text-[14px] text-slate">{mins(row.walk.seconds)} min walk</span>
        </div>
      </div>
    </div>
  );
}

/** A reservation held by the Pulse server: finish it (demo) or open checkout (staging). */
function ClaimCard({ merchantId, state, now }: { merchantId: string; state: ServerState; now: number }) {
  const claim = state.claim!;
  const name = state.merchantLocation?.name ?? merchantLocations[merchantId]?.name;
  const [busy, setBusy] = useState(false);
  const run = async (path: string, message: string) => {
    setBusy(true);
    try {
      const data = await act<{ redirect?: string }>(path, { id: claim.id }, merchantId);
      if (data.redirect) location.assign(data.redirect);
      else if (message) notify(message);
    } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center gap-3 rounded-md bg-ink p-3 text-paper">
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] text-fog">{claim.status === 'checkout' ? 'Checkout open' : `Held for ${Math.max(0, Math.ceil((claim.expires - now) / 60000))} min`}</p>
        <p className="truncate text-[14px] font-semibold">{name}</p>
      </div>
      {state.mode === 'demo'
        ? <Button size="sm" disabled={busy} className="bg-paper text-ink hover:bg-mist" onClick={() => void run('claims/demo-complete', 'Order complete. The shop can see it now.')}>Complete order</Button>
        : claim.status === 'checkout'
          ? <Button size="sm" disabled={busy} className="bg-paper text-ink hover:bg-mist" onClick={() => void run('checkout/status', '')}>Check status</Button>
          : <Button size="sm" disabled={busy} className="bg-paper text-ink hover:bg-mist" onClick={() => void run('checkout/open', '')}>Pay with Bilt</Button>}
    </div>
  );
}

function OrdersSection({ local, revision }: { local: { id: string; merchant: string; item: string; amount: number; saved: number; points: number; at: number }[]; revision: number }) {
  const [serverRows, setServerRows] = useState<ServerTransaction[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => request<{ transactions: ServerTransaction[] }>('customer/transactions').then((d) => alive && setServerRows(d.transactions)).catch(() => {});
    load();
    const timer = setInterval(load, 8000);
    return () => { alive = false; clearInterval(timer); };
  }, [revision]);
  const rows = [
    ...serverRows.map((t, i) => ({ id: `s${i}`, merchant: t.merchant, item: t.item, amount: t.amount, saved: 0, at: t.completedAt ?? Date.now() })),
    ...local.map((t) => ({ id: t.id, merchant: t.merchant, item: t.item, amount: t.amount, saved: t.saved, at: t.at })),
  ].sort((a, b) => b.at - a.at);
  if (!rows.length) return null;
  const saved = rows.reduce((sum, t) => sum + t.saved, 0);
  return (
    <section className="border-t border-rule px-5 py-6" aria-labelledby="orders-title">
      <h2 id="orders-title" className="text-[14px] font-semibold">Recent orders</h2>
      {saved > 0 && <p className="mt-0.5 text-[12.5px] text-slate tnum">You saved {money(saved)} with Pulse.</p>}
      <ul className="mt-3 divide-y divide-rule">
        {rows.slice(0, 6).map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
            <span className="min-w-0"><span className="block truncate font-medium text-ink">{t.item}</span><span className="text-slate">{t.merchant}, {time.format(t.at)}</span></span>
            <span className="text-right font-medium text-ink tnum">{money(t.amount)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type PanelTab = 'offer' | 'reviews' | 'info';

type Pickup = { id: string; item: string; price: number; expires: number; confirm: () => Promise<boolean>; phase: 'demo' | 'payment' | 'checkout' } | null;

/** What the customer is on their way to collect at this place, if anything. */
function pickupFor(row: Row, state: ServerState | null, reservations: { id: string; offerId: string; item: string; price: number; expires: number; status: string }[]): Pickup {
  if (row.server && state?.claim && state.claim.status !== 'completed') {
    const claim = state.claim;
    const offer = state.offer;
    return {
      id: claim.id, item: offer ? cleanName(offer.name) : 'Your item', price: offer?.price ?? row.fromPrice, expires: claim.expires,
      phase: state.mode === 'demo' ? 'demo' : claim.status === 'checkout' ? 'checkout' : 'payment',
      confirm: async () => {
        const merchantId = row.server!.merchantId;
        if (state.mode === 'demo') { await act('claims/demo-complete', { id: claim.id }, merchantId); return true; }
        else {
          const data = await act<ServerState & { redirect?: string }>(claim.status === 'checkout' ? 'checkout/status' : 'checkout/open', { id: claim.id }, merchantId);
          if (data.redirect) location.assign(data.redirect);
          return data.claim?.status === 'completed';
        }
      },
    };
  }
  const held = reservations.find((r) => r.offerId === row.id && r.status === 'reserved' && r.expires > Date.now());
  return held ? { id: held.id, item: held.item, price: held.price, expires: held.expires, phase: 'demo', confirm: async () => { pay(held.id); return true; } } : null;
}

function StorePanel({ row, walk, ask, benefits, onClose, pickup }: { row: Row; walk: Walk; ask: Ask; benefits: MemberOffer[]; onClose: () => void; pickup: Pickup }) {
  const reserved = Boolean(pickup);
  // Server shops are real businesses: show their own details only, never generated ratings or reviews.
  const details = useMemo(() => (row.server ? null : placeDetails(row.id, row.merchant, row.category, row.rating)), [row.id, row.merchant, row.category, row.rating, row.server]);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${row.lat},${row.lng}&travelmode=walking`;
  const deals = row.menu.filter((m) => m.deal);
  const [tab, setTab] = useState<PanelTab>('offer');
  const [pick, setPick] = useState(deals[0]?.name ?? '');
  const [reserving, setReserving] = useState(false);
  const reservePending = useRef(false);
  const chosen = deals.find((m) => m.name === pick) ?? deals[0];
  const soldOut = row.available <= 0;
  const left = Math.max(0, Math.ceil((row.expires - Date.now()) / 60000));
  const slower = walk.crowdSeconds > 45;
  const benefit = benefitFor(benefits, row.merchant);

  if (pickup) return <PickupPanel row={row} walk={walk} pickup={pickup} directions={directions} onClose={onClose} />;
  return (
    <motion.aside
      initial={{ opacity: 0, x: 48, scale: 0.94 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 36, scale: 0.96 }} transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.9 }}
      className="absolute inset-x-3 top-3 bottom-3 z-[100] flex origin-right flex-col overflow-hidden rounded-2xl bg-paper shadow-sheet ring-1 ring-rule sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-4 sm:w-[500px]"
      role="dialog" aria-label={row.merchant} onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}
    >
      {hasPhoto(row.id) && <Photo id={row.id} alt={row.headline} className="h-64 w-full shrink-0" />}

      <header className="shrink-0 px-5 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {row.server?.logo && <span className="mb-2 block size-10 rounded-md bg-cover bg-center ring-1 ring-rule" style={{ backgroundImage: `url(${row.server.logo})` }} aria-hidden />}
            <h2 className="text-[32px] leading-[1.05] font-bold tracking-[-0.03em]">{row.merchant}</h2>
            <p className="mt-1.5 text-[13px] text-slate">{row.category}{details ? `, ${'$'.repeat(details.priceLevel)}` : ''}, {row.address}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-md text-slate hover:bg-mist hover:text-ink"><X className="size-[18px]" /></button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          {details ? <>
            <Rating label="Google" rating={details.google.rating} count={details.google.count} />
            <Rating label="Yelp" rating={details.yelp.rating} count={details.yelp.count} />
          </> : row.server?.gpsSource && <span className="text-slate">{row.server.gpsSource === 'Bilt Member MCP' ? 'Location checked with Bilt' : `Location from ${row.server.gpsSource.toLowerCase()}`}</span>}
        </div>

        <dl className="mt-4 grid grid-cols-2 border-y border-rule">
          <div className="py-3 pr-3">
            <dt className="text-[12px] text-slate">Walk</dt>
            <dd className="mt-0.5 text-[26px] leading-tight font-bold tracking-[-0.02em] text-ink tnum">{mins(walk.seconds)} min</dd>
            <dd className="text-[12px] text-slate tnum">{formatMiles(walk.metres)}{slower ? `, busy on ${walk.busiest ?? 'the way'}` : ', clear sidewalks'}</dd>
          </div>
          <div className="border-l border-rule py-3 pl-4">
            <dt className="text-[12px] text-slate">Offer</dt>
            <dd className="mt-0.5 text-[26px] leading-tight font-bold tracking-[-0.02em] text-ink tnum">{row.discount}% off</dd>
            <dd className="text-[12px] text-slate tnum">{soldOut ? 'All claimed' : `${left} min left, ${row.available} left`}</dd>
          </div>
        </dl>

        <div className="mt-3 flex gap-5 border-b border-rule text-[13.5px]" role="tablist">
          {(details ? (['offer', 'reviews', 'info'] as const) : (['offer', 'info'] as const)).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn('-mb-px border-b-2 pb-2.5 font-medium capitalize transition-colors', tab === t ? 'border-ink text-ink' : 'border-transparent text-slate hover:text-ink')}>
              {t === 'offer' ? 'On offer' : t}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-3">
        {photoCredits[row.id] && tab === 'info' && (
          <p className="mb-3 text-[11.5px] text-slate">Photo: <a href={photoCredits[row.id].page} target="_blank" rel="noopener noreferrer" className="underline decoration-rule underline-offset-2 hover:text-ink">{photoCredits[row.id].title}</a>, {photoCredits[row.id].author}, {photoCredits[row.id].license}</p>
        )}
        {tab === 'offer' && <WhyThis row={row} walk={walk} ask={ask} benefits={benefits} />}
        {tab === 'offer' && benefit && <BenefitNote offer={benefit} />}
        {tab === 'offer' && (
          <fieldset>
            <legend className="sr-only">Choose an item to reserve</legend>
            <ul className="divide-y divide-rule">
              {deals.map((m) => {
                const on = chosen?.name === m.name;
                return (
                  <li key={m.name}>
                    <label className="flex cursor-pointer items-center gap-3 py-3">
                      <input type="radio" name="item" checked={on} onChange={() => setPick(m.name)} className="peer sr-only" />
                      <span className={cn('grid size-[18px] shrink-0 place-items-center rounded-full ring-1 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-ink', on ? 'bg-ink ring-ink' : 'ring-fog')}>
                        {on && <span className="size-1.5 rounded-full bg-paper" />}
                      </span>
                      {details?.itemPhotos?.[m.name] && <span className="size-11 shrink-0 rounded-md bg-cover bg-center grayscale" style={{ backgroundImage: `url(${details?.itemPhotos?.[m.name]})` }} aria-hidden />}
                      <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{m.name}</span>
                      <span className="text-right tnum">
                        <span className="block text-[14px] font-semibold text-ink">{money(m.sale ?? discounted(m.price, row.discount))}</span>
                        <s className="text-[12px] text-slate">{money(m.price)}</s>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        {tab === 'reviews' && details && chosen && (() => {
          const item = itemReviews(row.id, chosen.name, row.rating);
          return (
            <div>
              {deals.length > 1 && (
                <div className="flex flex-wrap gap-1.5 pt-1 pb-3" role="tablist" aria-label="Discounted items">
                  {deals.map((m) => (
                    <button key={m.name} type="button" role="tab" aria-selected={m.name === chosen.name} onClick={() => setPick(m.name)}
                      className={cn('rounded-[6px] px-2.5 py-1 text-[12.5px] font-medium ring-1 ring-inset transition-colors', m.name === chosen.name ? 'bg-ink text-paper ring-ink' : 'text-graphite ring-rule hover:ring-fog')}>
                      {m.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-baseline gap-2 pb-1">
                <span className="text-[22px] font-bold tracking-[-0.02em] text-ink tnum">{item.rating.toFixed(1)}</span>
                <Stars rating={Math.round(item.rating)} />
                <span className="text-[12.5px] text-slate tnum">{item.count} reviews of the {chosen.name.toLowerCase()}</span>
              </div>
              <ul className="divide-y divide-rule">
                {item.reviews.map((r) => (
                  <li key={r.author + r.when} className="py-3">
                    <div className="flex items-center gap-2 text-[12.5px]">
                      <span className="font-medium text-ink">{r.author}</span>
                      <Stars rating={r.rating} />
                      <span className="ml-auto text-slate">{r.source}, {r.when}</span>
                    </div>
                    <p className="mt-1 text-[13.5px] leading-relaxed text-graphite">{r.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          );
        })()}
        {tab === 'info' && (details ? (
          <div>
            <dl className="divide-y divide-rule text-[13.5px]">
              <div className="flex items-center gap-3 py-3"><Clock className="size-4 text-slate" /><dt className="sr-only">Hours</dt><dd className="text-ink">Open today, {details.hours}</dd></div>
              <div className="flex items-center gap-3 py-3"><Phone className="size-4 text-slate" /><dt className="sr-only">Phone</dt><dd><a href={`tel:${details.phone.replace(/\D/g, '')}`} className="text-ink">{details.phone}</a></dd></div>
              <div className="flex items-center gap-3 py-3"><Globe className="size-4 text-slate" /><dt className="sr-only">Website</dt><dd className="text-ink">{details.website}</dd></div>
            </dl>
            <p className="mt-3 text-[13px] text-slate">{details.highlights.join('. ')}.</p>
          </div>
        ) : (
          <dl className="divide-y divide-rule text-[13.5px]">
            <div className="py-3"><dt className="text-[12px] text-slate">Address</dt><dd className="text-ink">{row.address}</dd></div>
            {row.server?.mapUrl && <div className="py-3"><dt className="text-[12px] text-slate">Map</dt><dd><a href={row.server.mapUrl} target="_blank" rel="noopener noreferrer" className="text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Open the listing</a></dd></div>}
          </dl>
        )        )}
      </div>

      <footer className="grid shrink-0 grid-cols-[auto_1fr] gap-2 border-t border-rule bg-paper p-3">
        <Button asChild variant="outline" className="h-11 px-4">
          <a href={directions} target="_blank" rel="noopener noreferrer"><Navigation className="size-4" />Directions</a>
        </Button>
        <Button className="h-11 text-[14px]" disabled={soldOut || reserved || !chosen || reserving}
          onClick={() => {
            if (!chosen || reservePending.current) return;
            if (row.server && chosen.offerId) {
              reservePending.current = true;
              setReserving(true);
              act('claims', { id: chosen.offerId }, row.server.merchantId)
                .then((data) => {
                  if (data.claim) recordPickupOrder({ id: data.claim.id, merchantId: row.server!.merchantId, merchant: row.merchant,
                    item: chosen.name, total: chosen.sale ?? discounted(chosen.price, row.discount), expires: data.claim.expires, mode: data.mode });
                  notify(`${chosen.name} reserved at ${row.merchant}. Finish the order from your reservations.`);
                })
                .catch((error: Error) => notify(error.message, true))
                .finally(() => { reservePending.current = false; setReserving(false); });
              return;
            }
            const id = reserve({ offerId: row.id, merchant: row.merchant, item: chosen.name, price: discounted(chosen.price, row.discount), original: chosen.price });
            recordPickupOrder({ id, merchantId: row.id, merchant: row.merchant, item: chosen.name,
              total: discounted(chosen.price, row.discount), expires: Date.now() + 20 * 60_000, mode: 'demo' });
            notify(`${chosen.name} reserved at ${row.merchant}. Pay within 20 minutes.`);
          }}>
          {reserving ? 'Reserving…' : reserved ? <><Check className="size-4" />Reserved</> : soldOut ? 'All claimed' : chosen ? `Reserve for ${money(chosen.sale ?? discounted(chosen.price, row.discount))}` : 'Reserve'}
        </Button>
      </footer>
    </motion.aside>
  );
}

/** After reserving: the route is on the map; walk there, then confirm the pickup. */
function PickupPanel({ row, walk, pickup, directions, onClose }: { row: Row; walk: Walk; pickup: NonNullable<Pickup>; directions: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const left = Math.max(0, Math.ceil((pickup.expires - Date.now()) / 60000));
  return (
    <motion.aside
      initial={{ opacity: 0, x: 48, scale: 0.94 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 36, scale: 0.96 }} transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.9 }}
      className="absolute inset-x-3 bottom-3 z-[100] origin-right overflow-hidden rounded-2xl bg-paper shadow-sheet ring-1 ring-rule sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-auto sm:w-[480px]"
      role="dialog" aria-label={`Reservation at ${row.merchant}`} onKeyDown={(event) => { if (event.key === 'Escape' && !busy) onClose(); }}
    >
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <div>
          <p className="text-[12.5px] font-medium text-slate">{pickup.phase === 'checkout' ? 'Checkout opened, awaiting payment confirmation' : `Reserved, held for ${left} min`}</p>
          {hasPhoto(row.id) && <Photo id={row.id} alt={pickup.item} className="mb-4 h-40 w-full rounded-xl" />}
          <h2 className="mt-1 text-[30px] leading-tight font-bold tracking-[-0.03em]">{pickup.item}</h2>
          <p className="mt-0.5 text-[13.5px] text-graphite">at {row.merchant}, {row.address}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-md text-slate hover:bg-mist hover:text-ink"><X className="size-[18px]" /></button>
      </div>
      <div className="mx-5 mt-4 grid grid-cols-2 border-y border-rule">
        <div className="py-3 pr-3"><p className="text-[12px] text-slate">Walk</p><p className="text-[28px] font-bold tracking-[-0.03em] text-ink tnum">{mins(walk.seconds)} min</p><p className="text-[12px] text-slate tnum">{formatMiles(walk.metres)}, route on the map</p></div>
        <div className="border-l border-rule py-3 pl-4"><p className="text-[12px] text-slate">Order total</p><p className="text-[28px] font-bold tracking-[-0.03em] text-ink tnum">{money(pickup.price)}</p><p className="text-[12px] text-slate">{pickup.phase === 'demo' ? 'Demo, no payment taken' : 'Bilt staging checkout'}</p></div>
      </div>
      <p className="px-5 pt-3 text-[13px] text-slate">{pickup.phase === 'demo' ? 'This is a demo reservation. Complete the demo order to see it in your order history.' : pickup.phase === 'checkout' ? 'Check whether checkout has completed. Your reservation stays here while payment is pending.' : 'Complete checkout before collecting your order.'}</p>
      <div className="px-5"><ApproachSharing orderId={pickup.id} route={walk.points} /></div>
      <div className="grid grid-cols-[auto_1fr] gap-2 p-4">
        <Button asChild variant="outline" className="h-12 px-4"><a href={directions} target="_blank" rel="noopener noreferrer"><Navigation className="size-4" />Directions</a></Button>
        <Button className="h-12 text-[15px]" disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const completed = await pickup.confirm();
              if (completed) { notify(`Order complete at ${row.merchant}.`); onClose(); }
              else if (pickup.phase === 'checkout') notify('Payment is still pending. Check again after completing checkout.');
            }
            catch (error) { notify((error as Error).message, true); }
            finally { setBusy(false); }
          }}>
          <Check className="size-4" />{busy ? 'Checking…' : pickup.phase === 'demo' ? 'Complete demo order' : pickup.phase === 'checkout' ? 'Check payment status' : 'Pay with Bilt'}
        </Button>
      </div>
    </motion.aside>
  );
}

type Fit = { score: number; reason: string };
function fitFor(row: Row, walk: Walk, ask: Ask, now: number, benefits: MemberOffer[]): Fit {
  const walkMin = mins(walk.seconds);
  const left = Math.max(0, Math.ceil((row.expires - now) / 60000));
  const benefit = benefitFor(benefits, row.merchant);
  const score = row.discount * 1.2 - walkMin * 2.4 + (benefit ? 14 : 0) + (left < 10 ? -8 : 0) - (walk.crowdSeconds > 45 ? 3 : 0)
    + (ask.maxPrice !== null ? (ask.maxPrice - row.fromPrice) / 100 : 0);
  const parts = [`${row.discount}% off`, `${walkMin} min walk`];
  if (benefit) parts.push('Bilt benefit');
  if (ask.maxPrice !== null) parts.push(`${money(ask.maxPrice - row.fromPrice)} under budget`);
  return { score, reason: parts.join(', ') };
}

function WhyThis({ row, walk, ask, benefits }: { row: Row; walk: Walk; ask: Ask; benefits: MemberOffer[] }) {
  const left = Math.max(0, Math.ceil((row.expires - Date.now()) / 60000));
  const benefit = benefitFor(benefits, row.merchant);
  const fits = [
    ask.maxPrice !== null && `under your ${money(ask.maxPrice)} budget`,
    ask.maxWalk !== null && `within your ${ask.maxWalk} minute walk`,
    ask.categories.length > 0 && ask.categories.join(' or ').toLowerCase(),
  ].filter(Boolean) as string[];
  return (
    <div className="mb-3 rounded-md bg-mist p-3 text-[13px]">
      <p className="font-semibold text-ink">Why this deal</p>
      <ul className="mt-1.5 space-y-1 text-graphite tnum">
        <li>{money(row.fromPrice)} and up after {row.discount}% off</li>
        <li>{mins(walk.seconds)} minute walk, offer ends in {left} min</li>
        {benefit && <li>Your Bilt benefit: {benefit.title}</li>}
        {fits.length > 0 && <li>Fits your request: {fits.join(', ')}</li>}
      </ul>
    </div>
  );
}

function PointsBadge({ fallback }: { fallback: number }) {
  const member = useMember();
  if (member.enabled && !member.connected) {
    return <Button size="sm" variant="outline" onClick={() => void connect()} disabled={member.busy}>Connect Bilt</Button>;
  }
  const value = member.connected ? member.points : fallback;
  return (
    <div className="text-right">
      <p className="text-[12px] text-slate">Bilt Points</p>
      <p className="text-[17px] font-semibold text-ink tnum">{value === null ? member.error ? 'Unavailable' : 'Loading' : value.toLocaleString()}</p>
    </div>
  );
}

function BenefitsSection({ benefits }: { benefits: MemberOffer[] }) {
  const member = useMember();
  const dining = benefits.filter((o) => o.dining);
  const other = benefits.filter((o) => !o.dining);
  return (
    <section className="border-t border-rule px-5 py-6" aria-labelledby="benefits-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="benefits-title" className="text-[14px] font-semibold">Your Bilt dining benefits</h2>
        {member.connected && <button type="button" onClick={() => void loadOffers()} disabled={member.loadingOffers} className="text-[12.5px] font-medium text-slate hover:text-ink disabled:opacity-50">{member.loadingOffers ? 'Checking' : 'Refresh'}</button>}
      </div>
      {dining.length ? <ul className="mt-2 divide-y divide-rule">{dining.slice(0, 5).map((o) => <BenefitItem key={o.title} offer={o} />)}</ul>
        : <p className="mt-2 text-[13.5px] text-slate">{member.loadingOffers ? 'Checking your Bilt benefits…' : member.error && member.connected ? 'Could not load your benefits. Try Refresh.' : 'No dining benefits right now.'}</p>}
      {member.error && <p role="alert" className="mt-2 text-[13px] text-ink">{member.error}</p>}
      {other.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer list-none py-1.5 text-[12.5px] font-medium text-slate hover:text-ink">More benefits, {other.length}</summary>
          <ul className="divide-y divide-rule">{other.slice(0, 10).map((o) => <BenefitItem key={o.title} offer={o} />)}</ul>
        </details>
      )}
      {member.enabled && !member.connected && <Button variant="outline" className="mt-3" onClick={() => void connect()} disabled={member.busy}>Connect Bilt to see yours</Button>}
      {member.connected && <button type="button" disabled={member.busy} onClick={() => void disconnect()} className="mt-3 text-[12.5px] text-slate underline decoration-rule underline-offset-4 hover:text-ink">{member.busy ? 'Disconnecting…' : 'Disconnect Bilt'}</button>}
    </section>
  );
}

function BenefitItem({ offer }: { offer: MemberOffer }) {
  return (
    <li className="py-2.5">
      <p className="text-[13.5px] font-medium text-ink">{offer.title}</p>
      {offer.description && <p className="mt-0.5 line-clamp-2 text-[13px] text-slate">{offer.description}</p>}
      {offer.ends && <p className="mt-0.5 text-[12px] text-slate">{offer.ends}</p>}
      {offer.url && <a href={offer.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-[12.5px] font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Terms on Bilt</a>}
    </li>
  );
}

function BenefitNote({ offer }: { offer: MemberOffer }) {
  return (
    <div className="mb-2 rounded-md p-3 ring-1 ring-ink ring-inset">
      <p className="text-[12px] font-medium text-slate">Bilt benefit here too</p>
      <p className="mt-0.5 text-[13.5px] font-semibold text-ink">{offer.title}</p>
      {offer.description && <p className="mt-0.5 line-clamp-3 text-[12.5px] text-graphite">{offer.description}</p>}
      {offer.ends && <p className="mt-1 text-[12px] text-slate">{offer.ends}. Paid with your Bilt Card.</p>}
    </div>
  );
}

function Rating({ label, rating, count }: { label: string; rating: number; count: number }) {
  return (
    <span className="flex items-center gap-1.5">
      <Star className="size-3.5 fill-ink text-ink" />
      <span className="font-semibold text-ink tnum">{rating.toFixed(1)}</span>
      <span className="text-slate tnum">{label}, {count.toLocaleString()}</span>
    </span>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="flex" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={cn('size-3', i <= rating ? 'fill-ink text-ink' : 'text-rule')} />)}
    </span>
  );
}

function Chip({ on, onClick, children, className }: { on: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] px-3 text-[13px] font-medium whitespace-nowrap ring-1 transition-colors ring-inset',
        on ? 'bg-ink text-paper ring-ink' : 'bg-paper text-graphite ring-rule hover:ring-fog', className)}>
      {children}
    </button>
  );
}
