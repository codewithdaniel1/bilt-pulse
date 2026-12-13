import { CustomerShops, type CustomerShop } from '@/components/CustomerShops';
import { SidebarAccounts } from '@/components/SidebarAccounts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Apple, Check, ChevronDown, Clock, Coffee, Croissant, Footprints, Globe, IceCreamCone, LocateFixed, Navigation, Phone, Search,
  SlidersHorizontal, Star, UtensilsCrossed, Wine, X, type LucideIcon,
} from 'lucide-react';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DiscountFilter } from '@/components/ui/discount-filter';
import { DistanceSlider } from '@/components/ui/distance-slider';
import { PriceSlider } from '@/components/ui/price-slider';
import { CustomerSettings } from '@/components/CustomerSettings';
import { Onboarding, loadPrefs, savePrefs, type Prefs } from '@/components/Onboarding';
import { CustomerApproaches } from '@/components/ApproachSharing';
import { earnLine, termsOf, usePartners, type DirectoryMerchant, type Partner } from '@/lib/partners';
import { recordPickupOrder, updatePickupOrder } from '@/lib/orders';
import { hasConstraints, parseAsk, type Ask } from '@/lib/ask';
import { benefitFor, memberBenefits, type MemberOffer } from '@/data/benefits';
import { itemReviews, placeDetails } from '@/data/places';
import { photoCredits } from '@/data/photo-credits';
import { Photo, hasPhoto } from '@/components/ui/photo';
import { intensity, type DayType } from '@/lib/traffic';
import { nearbyOffers, type Category } from '@/data/merchants';
import { biltHq, merchantLocations } from '@/data/locations';
import { act, request, useServer, type CustomerLaunch, type ServerState, type ServerTransaction } from '@/lib/api';
import { connect, syncMember, useMember } from '@/lib/member';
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
const shopCategory: Record<string, Category> = { '11th-street-cafe': 'Coffee', 'catch-nyc': 'Lunch', 'kobrick-coffee': 'Coffee' };
type Sort = 'nearest' | 'ending' | 'deal';
type MenuLine = { name: string; price: number; deal: boolean; offerId?: string; sale?: number; availability?: CustomerLaunch['availability'] };
const unavailable = { fully_reserved: 'All remaining items held', discovery_off: 'Location required', out_of_range: 'Outside the offer radius', purchased: 'Already purchased' } as const;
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
/** Main's discovery endpoint accepts the customer's exact radius. */
const serverRadius = (miles: number) => miles;

export function CustomerView({ activeView = true }: { activeView?: boolean }) {
  const workspace = useWorkspace();
  const primaryServer = useServer(activeView ? [''] : []);
  const primary = primaryServer.get();
  const shopIds = primary?.merchants.map((shop) => shop.id) ?? [];
  const server = useServer(activeView ? shopIds.filter((id) => id !== primary?.merchantId) : []);
  const getShop = (id: string) => id === primary?.merchantId ? primary : server.get(id);
  const member = useMember();
  const now = useNow(15_000, activeView);
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  const you = useMemo(() => toScene((gps ?? biltHq).lat, (gps ?? biltHq).lng), [gps]);
  const [prefs, setPrefs] = useState<Prefs | null>(loadPrefs);
  const [editingPrefs, setEditingPrefs] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catalogueScrolling, setCatalogueScrolling] = useState(false);
  const catalogueScrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (catalogueScrollTimer.current) clearTimeout(catalogueScrollTimer.current);
  }, []);
  const scrollCatalogue = () => {
    if (!catalogueScrollTimer.current) setCatalogueScrolling(true);
    else clearTimeout(catalogueScrollTimer.current);
    catalogueScrollTimer.current = setTimeout(() => {
      catalogueScrollTimer.current = null;
      setCatalogueScrolling(false);
    }, 160);
  };
  const [shopProfile, setShopProfile] = useState<string | null>(null);
  const [selectedMerchant, setSelectedMerchant] = useState<string | null>(null);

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
  const [sort, setSort] = useState<Sort>('nearest');
  const [selected, setSelected] = useState<string | null>(null);
  const mapSection = useRef<HTMLElement>(null);
  const [mobileMap, setMobileMap] = useState(false);
  const resetVersion = useRef<string | null>(null);
  useEffect(() => {
    const version = primary?.demoResetVersion ?? null;
    if (resetVersion.current && version && resetVersion.current !== version) {
      setGps(null);
      setSelected(null);
      setSelectedMerchant(null);
      setShopProfile(null);
    }
    resetVersion.current = version;
  }, [primary?.demoResetVersion]);
  const openOffer = (id: string) => {
    setSelectedMerchant(null);
    setSelected(id);
    if (window.innerWidth < 1024) setMobileMap(true);
  };
  useEffect(() => {
    for (const reservation of workspace.reservations) {
      if (reservation.status === 'reserved' && reservation.expires <= now) cancelReservation(reservation.id);
    }
  }, [workspace.reservations, now]);
  const { partnerFor, partners, merchants: directory, status: directoryStatus, needsConnect } =
    usePartners(activeView && primary?.memberConnected ? primary.memberRevision : null, radius > 1.5 ? 'bilt-hq' : 'bilt-hq-local');

  // Start discovery from Bilt HQ once, and follow the distance filter afterwards.
  useEffect(() => {
    if (!primary || primary.mode !== 'demo') return;
    if (!primary.discovery && !primary.demoDiscoveryOff) void act('discovery', { source: 'hq', radius: serverRadius(radius), initialize: true }).catch(() => {});
  }, [primary?.mode, Boolean(primary?.discovery)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const wanted = serverRadius(radius);
    if (!primary?.discovery || primary.discovery.radius === wanted) return;
    const timer = setTimeout(() => { void act('discovery/radius', { radius: wanted }).catch(() => {}); }, 150);
    return () => clearTimeout(timer);
  }, [radius, primary?.discovery?.radius]);
  useEffect(() => { if (activeView && primary) syncMember(primary.memberEnabled, primary.memberConnected); }, [activeView, primary?.memberEnabled, primary?.memberConnected]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const merchantId of shopIds) {
      const state = getShop(merchantId);
      if (!state?.claim) continue;
      if (state.claim.status === 'completed') { updatePickupOrder(state.claim.id, { status: 'paid' }); continue; }
      if (!state.offer) continue;
      recordPickupOrder({ id: state.claim.id, merchantId, merchant: state.merchantLocation?.name ?? state.offer.merchant,
        item: cleanName(state.offer.name), total: state.offer.price, expires: state.claim.expires, mode: state.mode });
    }
  }, [primaryServer.version, server.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const benefits = member.enabled ? member.offers ?? [] : memberBenefits;

  function useLocation() {
    if (!navigator.geolocation) { notify('Location is unavailable in this browser.', true); return; }
    navigator.geolocation.getCurrentPosition(({ coords, timestamp }) => {
      const { latitude: lat, longitude: lng, accuracy } = coords;
      void act('discovery', { source: 'gps', radius, lat, lng, accuracy, timestamp })
        .then(() => setGps({ lat, lng })).catch((error: Error) => notify(error.message, true));
    }, () => notify('Allow location access to see offers near you.', true), { enableHighAccuracy: true, timeout: 10_000 });
  }

  const rows = useMemo<Row[]>(() => {
    const list: Row[] = [];
    for (const id of shopIds) {
      const state = getShop(id);
      const location = state?.merchantLocation ?? merchantLocations[id];
      if (!location) continue;
      const offers = [...(state?.customerLaunches ?? [])];
      const heldOffer = state?.claim && state.claim.status !== 'completed' ? state.offer : null;
      if (heldOffer && !offers.some((o) => o.id === heldOffer.id)) offers.push({ ...heldOffer, availability: 'fully_reserved' });
      if (!offers.length) continue;
      const discount = Math.max(...offers.map((o) => o.discount));
      list.push({
        id: `server:${id}`, merchant: location.name, headline: offers.length === 1 ? cleanName(offers[0].name) : `${offers.length} items on offer`,
        category: shopCategory[id] ?? 'Lunch', address: location.address, lat: location.lat, lng: location.lng, position: toScene(location.lat, location.lng),
        discount, fromPrice: Math.min(...offers.map((o) => o.price)),
        available: offers.reduce((sum, o) => sum + o.available, 0), quantity: offers.reduce((sum, o) => sum + o.quantity, 0),
        expires: Math.max(...offers.map((o) => o.expires)),
        menu: offers.map((o) => ({ name: cleanName(o.name), price: o.original, deal: true, offerId: o.id, sale: o.price, availability: o.availability })), rating: 0,
        server: { merchantId: id, logo: location.logo, mapUrl: location.mapUrl, gpsSource: location.gpsSource },
      });
    }
    for (const offer of !primary && primaryServer.offline ? nearbyOffers : []) {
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
  }, [primaryServer.version, server.version, workspace.claimedNearby, primaryServer.offline]); // eslint-disable-line react-hooks/exhaustive-deps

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
    .filter((row) => row.expires > now && row.walk)
    .filter((row) => !picked.size || picked.has(row.category))
    .filter((row) => !ask.categories.length || ask.categories.includes(row.category))
    .filter((row) => ask.maxPrice === null || row.fromPrice <= ask.maxPrice)
    .filter((row) => budget === null || ask.maxPrice !== null || row.fromPrice <= budget)
    .filter((row) => ask.maxWalk === null || mins(row.walk.seconds) <= ask.maxWalk)
    .filter((row) => row.discount >= minDiscount)
    .filter((row) => !benefitOnly || Boolean(benefitFor(benefits, row.merchant)
      || partnerFor(row.merchant, row.server?.merchantId, row.address)?.diningPartner))
    .filter((row) => !ask.text || `${row.merchant} ${row.headline} ${row.category} ${row.menu.map((m) => m.name).join(' ')}`.toLowerCase().includes(ask.text))
    .sort((a, b) => sort === 'nearest' ? a.walk.seconds - b.walk.seconds : sort === 'ending' ? a.expires - b.expires : b.discount - a.discount),
  [rows, you, picked, minDiscount, ask, sort, now, walks, benefitOnly, benefits, budget, partnerFor]);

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
  const [preview, setPreview] = useState<{ id: string; top: number } | null>(null);
  const [tab, setTab] = useState<'offers' | 'activity'>('offers');
  const previewRow = preview && !active ? visible.find((r) => r.id === preview.id) ?? null : null;
  // Escape backs out of whatever is on top, one layer per press. Settings is a dialog and handles its own.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || settingsOpen) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!prefs) { const skip = { categories: [], radius: 0.5, minDiscount: 0, budget: null }; savePrefs(skip); applyPrefs(skip); }
      else if (editingPrefs) setEditingPrefs(false);
      else if (selected) setSelected(null);
      else if (selectedMerchant) setSelectedMerchant(null);
      else if (shopProfile) setShopProfile(null);
      else if (filtersOpen) setFiltersOpen(false);
      else if (preview) setPreview(null);
      else if (mobileMap) setMobileMap(false);
      else if (tab === 'activity') setTab('offers');
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const markers: MapMarker[] = rows.map((row) => ({
    id: row.id, position: row.position, title: money(row.fromPrice), detail: row.merchant, logo: row.server?.logo, photo: hasPhoto(row.id) ? row.id : undefined,
    active: row.id === selected || row.id === previewRow?.id, hidden: !visible.some((v) => v.id === row.id), fresh: fresh(row.id),
  }));
  const neighborhoodShops: CustomerShop[] = shopIds.flatMap((id) => {
    const state = getShop(id);
    const location = state?.merchantLocation ?? merchantLocations[id];
    return location ? [{ ...location, offers: state?.customerLaunches?.length ?? 0 }] : [];
  });
  const selectShop = (id: string) => {
    setSelectedMerchant(null);
    if (rows.some((row) => row.server?.merchantId === id)) openOffer(`server:${id}`);
    else { setSelected(null); setShopProfile(id); }
  };
  for (const shop of neighborhoodShops) {
    if (visible.some((row) => row.server?.merchantId === shop.id)) continue;
    markers.push({ id: `shop:${shop.id}`, position: toScene(shop.lat, shop.lng), title: shop.name,
      detail: 'View shop', logo: shop.logo, active: shopProfile === shop.id });
  }
  const nearbyDirectory = directory.filter((merchant) =>
    (gps ? distance(toScene(merchant.lat, merchant.lng), you) : merchant.distanceMeters ?? Infinity) <= Math.round(metres));
  const directoryPlace = nearbyDirectory.find(({ id }) => id === selectedMerchant);
  const selectDirectory = (id: string) => {
    setSelected(null);
    setSelectedMerchant(id);
    if (window.innerWidth < 1024) setMobileMap(true);
  };
  for (const merchant of nearbyDirectory) {
    if (neighborhoodShops.some((shop) => shop.id === merchant.id) && merchant.id !== selectedMerchant) continue;
    markers.push({ id: `bilt:${merchant.id}`, position: toScene(merchant.lat, merchant.lng), title: merchant.name,
      detail: merchant.multiplier ? `+${merchant.multiplier}× points` : '', compact: true, active: selectedMerchant === merchant.id });
  }
  const toggle = (category: Category) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(category)) next.delete(category); else next.add(category);
    return next;
  });
  const filterCount = (budget !== null ? 1 : 0) + (minDiscount ? 1 : 0) + (benefitOnly ? 1 : 0) + (sort !== 'nearest' ? 1 : 0);
  const held = workspace.reservations.filter((r) => r.status === 'reserved');
  const serverClaims = shopIds.map((id) => ({ id, state: getShop(id) })).filter(({ state }) => state?.claim && state.claim.status !== 'completed');
  const returnedFromCheckout = useRef(false);
  useEffect(() => {
    if (!activeView || returnedFromCheckout.current || new URLSearchParams(location.search).get('checkout') !== 'return') return;
    const pending = serverClaims.find(({ state }) => state?.claim?.status === 'checkout');
    if (!pending?.state?.claim) return;
    returnedFromCheckout.current = true;
    setTab('activity');
    void act<{ checkoutStatus: string }>('checkout/status', { id: pending.state.claim.id }, pending.id)
      .then(({ checkoutStatus }) => notify(checkoutStatus === 'completed' ? 'Payment confirmed.' : 'Check your order status in Activity.'))
      .catch((error: Error) => notify(error.message, true));
  }, [activeView, primaryServer.version, server.version]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden lg:flex-row">
      <CustomerSettings open={activeView && settingsOpen} onOpenChange={setSettingsOpen} onPreferences={() => { setSettingsOpen(false); setEditingPrefs(true); }} />
      {activeView && (!prefs || editingPrefs) && <Onboarding icons={icons} initial={prefs} onDone={applyPrefs} onCancel={() => setEditingPrefs(false)} />}
      <aside className="relative flex h-full min-h-0 w-full shrink-0 flex-col overflow-hidden border-rule bg-paper lg:h-full lg:w-[600px] xl:w-[700px] 2xl:w-[760px] lg:overflow-hidden lg:border-r">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="shrink-0 space-y-3 border-b border-rule bg-paper px-5 pt-6 pb-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h1 className="text-[28px] leading-none font-bold tracking-[-0.03em]">{tab === 'offers' ? 'Nearby offers' : 'Your activity'}</h1>
              <p className="mt-2 flex items-center gap-1.5 text-[13.5px] text-slate"><LocateFixed className="size-3.5" />From Bilt HQ, West 14th St</p>
            </div>
            <div className="flex items-center gap-3">
              <Button variant="outline" className="lg:hidden" onClick={() => setMobileMap(true)}>Map</Button>
              {tab === 'offers' && <Button type="button" variant="outline" className="h-11 gap-2 px-3" onClick={() => setFiltersOpen((open) => !open)} aria-label="Filters" aria-expanded={filtersOpen} aria-controls="customer-filters">
                <SlidersHorizontal className="size-4" />Filters{filterCount > 0 && <span className="rounded bg-ink px-1.5 py-0.5 text-[11px] text-paper">{filterCount}</span>}
              </Button>}

            </div>
          </div>
          <SidebarTabs tab={tab} onTab={(t) => { setTab(t); setPreview(null); }} activeCount={held.length + serverClaims.length} />
          {tab === 'offers' && (<>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search within ${milesLabel(radius)}: lunch under $15, 10 min walk`} aria-label={`Search places within ${milesLabel(radius)}`}
              className="h-10 rounded-md border-0 bg-mist pr-12 pl-9 text-[14px] shadow-none ring-1 ring-rule ring-inset placeholder:text-slate focus-visible:ring-2 focus-visible:ring-ink" />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 place-items-center rounded-[4px] text-slate hover:text-ink"><X className="size-3.5" /></button>}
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
          <DistanceSlider value={radius} onChange={setRadius} max={5} />
          {primary?.mode === 'staging' && <Button size="sm" variant="outline" onClick={useLocation}><LocateFixed className="size-4" />Use my location</Button>}
          {autoRadius && !radiusSet && radius > chosenRadius && (
            <p className="-mt-1 text-[12.5px] text-graphite" aria-live="polite">Nothing matched within {milesLabel(chosenRadius)}, so the search widened to {milesLabel(radius)}. Move the slider to set it yourself.</p>
          )}
          <AnimatePresence initial={false}>
            {filtersOpen && (
              <motion.div id="customer-filters" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', bounce: 0, duration: 0.3 }} className="overflow-hidden">
                <div className="mt-1 divide-y divide-rule rounded-xl bg-paper ring-1 ring-rule">
                  <FilterRow label="Discount">
                    <DiscountFilter value={minDiscount} onChange={setMinDiscount} discounts={inRange.filter((r) => !picked.size || picked.has(r.category)).map((r) => r.discount)} />
                  </FilterRow>
                  <FilterRow label="Price">
                    <PriceSlider value={budget} onChange={setBudget} prices={inRange.filter((r) => !picked.size || picked.has(r.category)).map((r) => r.fromPrice)} />
                  </FilterRow>
                  <FilterRow label="Sort by">
                    <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Sort by">
                      {([['nearest', 'Nearest'], ['ending', 'Ending soon'], ['deal', 'Biggest %']] as const).map(([v, l]) => (
                        <PickButton key={v} on={sort === v} onClick={() => setSort(v)}>{l}</PickButton>
                      ))}
                    </div>
                    <p className="mt-2 text-[12.5px] text-slate">{{
                      nearest: 'Shortest walk first, counting how busy the sidewalks are.',
                      ending: 'Offers that end soonest first.',
                      deal: 'Biggest discount first.',
                    }[sort]}</p>
                  </FilterRow>
                  <label className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3.5">
                    <span>
                      <span className="block text-[14px] font-semibold text-ink">Bilt benefit only</span>
                      <span className="block text-[12.5px] text-slate">Places with a Bilt dining or member benefit</span>
                    </span>
                    <button type="button" role="switch" aria-checked={benefitOnly} aria-label="Bilt benefit only" onClick={() => setBenefitOnly((v) => !v)}
                      className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors', benefitOnly ? 'bg-ink' : 'bg-rule')}>
                      <span className={cn('absolute top-0.5 size-5 rounded-full bg-paper shadow-lift transition-[left] duration-150', benefitOnly ? 'left-[18px]' : 'left-0.5')} />
                    </button>
                  </label>
                  {filterCount > 0 && (
                    <div className="px-4 py-3">
                      <button type="button" className="text-[13px] font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink"
                        onClick={() => { setMinDiscount(0); setBudget(null); setSort('nearest'); setBenefitOnly(false); }}>Clear filters</button>
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          </>)}
        </div>

        {tab === 'activity' ? (
          <ActivityView now={now} onBrowse={() => setTab('offers')}
            claims={serverClaims.map(({ id, state }) => <ClaimCard key={id} merchantId={id} state={state!} now={now} onCheckout={() => openOffer(`server:${id}`)} />)}
            held={held} onOpenHeld={(offerId) => openOffer(offerId)} onRelease={cancelReservation}
            approaches={activeView ? <CustomerApproaches routeFor={(merchantId) => approachRoutes.get(merchantId) ?? null} /> : null}
            shops={<CustomerShops shops={neighborhoodShops} selected={activeView ? shopProfile : null} onSelect={selectShop} onClose={() => setShopProfile(null)} />}
            benefits={benefits} local={primary ? [] : workspace.transactions}
            points={member.enabled ? member.points : workspace.points} revision={primaryServer.version + server.version}
            partners={partners} needsConnect={needsConnect || Boolean(primary?.memberEnabled && !primary.memberConnected)} canConnect={Boolean(primary?.memberEnabled)} onConnect={() => void connect()}
            offerAt={(name) => rows.find((r) => r.merchant.toLowerCase() === name.toLowerCase() || name.toLowerCase().includes(r.merchant.toLowerCase()))?.id ?? null}
            onOpenOffer={(id) => { setTab('offers'); openOffer(id); }} />
        ) : (<>
        <OfferCatalogue partnerFor={partnerFor} onScroll={scrollCatalogue} rows={visible} selected={selected} preview={preview?.id ?? null} benefits={benefits} fresh={fresh}
          onOpen={(id) => { setPreview(null); if (id === selected) setSelected(null); else openOffer(id); }}
          onPreview={(id, rect) => {
            const area = mapSection.current?.getBoundingClientRect();
            if (!id || !rect || !area || window.innerWidth < 1024) return setPreview(null);
            const height = 470;
            setPreview({ id, top: Math.max(12, Math.min(rect.top - area.top - 8, area.height - height - 12)) });
          }} />
        {!visible.length && (
          <div className="px-5 py-12 text-center">
            <p className="text-[15px] font-semibold text-ink">No offers match</p>
            <p className="mx-auto mt-1 max-w-[30ch] text-[13.5px] text-slate">Widen the distance or clear a filter to see more of the neighborhood.</p>
            <Button variant="outline" className="mt-4" onClick={() => { setPicked(new Set()); setMinDiscount(0); setBudget(null); setQuery(''); setRadius(1.5); setBenefitOnly(false); }}>Show everything nearby</Button>
          </div>
        )}
        </>)}
        {tab === 'offers' && <DirectoryList merchants={nearbyDirectory} status={directoryStatus} enabled={Boolean(primary?.memberEnabled)}
          query={ask.text} onSelect={selectDirectory} />}

        </div>
        {activeView && <SidebarAccounts view="customer" enabled={primary?.memberEnabled ?? false} connected={primary?.memberConnected ?? false} onSettings={() => setSettingsOpen(true)} />}
      </aside>

      <section ref={mapSection} className={cn("absolute inset-0 z-40 min-h-0 bg-paper lg:relative lg:inset-auto lg:z-auto lg:block lg:h-full lg:flex-1", !mobileMap && "hidden")} aria-label="Map of nearby offers">
        <Button variant="outline" className="absolute right-3 top-3 z-[110] bg-paper lg:hidden" onClick={() => { setMobileMap(false); setSelected(null); }}>Back to offers</Button>
        {activeView && <CityMap className="absolute inset-0" ringCenter={you} radius={metres} radiusLabel={milesLabel(radius)} you={you} maxZoomOut={18_000}
          paused={!prefs || editingPrefs || settingsOpen || catalogueScrolling || (window.innerWidth < 1024 && !mobileMap)}
          onRadiusChange={(m) => setRadius(Math.min(5, Math.max(0.1, m / MILE)))} onRadiusCommit={(m) => setRadius(Math.round(Math.min(5, Math.max(0.1, m / MILE)) * 20) / 20)}
          traffic={showTraffic ? { day: dayType(), hour: hourNow() } : null}
          markers={markers} onSelect={(id) => {
            if (id.startsWith('bilt:')) selectDirectory(id.slice(5));
            else if (id.startsWith('shop:')) selectShop(id.slice(5));
            else { setSelectedMerchant(null); setSelected((cur) => (cur === id ? null : id)); }
          }} route={route?.points ?? null}>
          <div className="pointer-events-none absolute top-4 left-4">
            <button type="button" aria-pressed={showTraffic} onClick={() => setShowTraffic((v) => !v)}
              className={cn('pointer-events-auto flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium shadow-lift transition-colors', showTraffic ? 'bg-ink text-paper' : 'bg-paper text-graphite hover:text-ink')}>
              <Footprints className="size-4" />Busy sidewalks
            </button>
          </div>
          <AnimatePresence>{previewRow && <OfferPreview key="preview" row={previewRow} top={preview!.top} now={now} benefits={benefits} partner={partnerFor(previewRow.merchant)} />}</AnimatePresence>
          <AnimatePresence>
            {active && route && (
              <StorePanel key={active.id} row={active} walk={route} ask={ask} benefits={benefits} partner={partnerFor(active.merchant, active.server?.merchantId, active.address)} onClose={() => setSelected(null)}
                pickup={pickupFor(active, getShop(active.server?.merchantId ?? '__none'), workspace.reservations)} />
            )}
          </AnimatePresence>
          {directoryPlace && <aside className="absolute inset-x-3 bottom-3 z-[100] rounded-xl border border-rule bg-paper p-4 shadow-lift sm:left-auto sm:w-80" aria-label="Bilt merchant details">
            <div className="flex items-start justify-between gap-2">
              <div><h2 className="font-semibold">{directoryPlace.name}</h2><p className="text-[13px] text-slate">{directoryPlace.address}</p></div>
              <Button size="sm" variant="ghost" aria-label="Close merchant details" onClick={() => setSelectedMerchant(null)}><X className="size-4" /></Button>
            </div>
            {directoryPlace.diningPartner && <p className="mt-2 text-[13px]">{earnLine(directoryPlace)}</p>}
            {termsOf(directoryPlace) && <p className="mt-1 text-[12px] text-slate">{termsOf(directoryPlace)}</p>}
            {neighborhoodShops.some(({ id }) => id === directoryPlace.id) && <Button size="sm" className="mt-3" onClick={() => selectShop(directoryPlace.id)}>View shop offers</Button>}
          </aside>}
        </CityMap>}
      </section>
    </div>
  );
}

function DirectoryList({ merchants, status, enabled, query, onSelect }: {
  merchants: DirectoryMerchant[]; status: string; enabled: boolean; query: string; onSelect: (id: string) => void;
}) {
  if (!enabled) return null;
  const filtered = merchants.filter((merchant) => `${merchant.name} ${merchant.address ?? ''}`.toLowerCase().includes(query.toLowerCase()));
  return <details open={query ? true : undefined} className="border-t border-rule bg-paper px-4 py-3">
    <summary className="cursor-pointer text-[14px] font-semibold">Bilt merchants on the map{merchants.length > 0 ? ` (${merchants.length})` : ''}</summary>
    {status === 'connect_bilt' ? <Button size="sm" variant="outline" className="mt-2" onClick={() => void connect()}>Connect Bilt</Button>
      : status === 'loading' ? <p className="mt-2 text-[13px] text-slate">Loading Bilt merchants…</p>
      : status === 'unavailable' ? <p className="mt-2 text-[13px] text-slate">Bilt merchant listings are temporarily unavailable.</p>
      : <>
        {status === 'partial' && <p className="mt-2 text-[13px] text-slate">Some Bilt searches did not finish.</p>}
        {filtered.length === 0 && <p className="mt-2 text-[13px] text-slate">No matching merchants in this radius.</p>}
        <ul className="mt-2 max-h-64 overflow-y-auto divide-y divide-rule">
          {filtered.map((merchant) => <li key={merchant.id}>
            <button type="button" onClick={() => onSelect(merchant.id)} className="flex w-full items-center justify-between gap-3 py-2 text-left text-[13px] hover:bg-mist">
              <span>{merchant.name}</span>
              {merchant.multiplier && <span className="shrink-0 text-slate">+{merchant.multiplier}× points</span>}
            </button>
          </li>)}
        </ul>
      </>}
  </details>;
}


/**
 * The offer list. Rows never change size; hovering or focusing one reports it (with its position)
 * so the page can show a larger preview beside the list and highlight the place on the map.
 */
function SidebarTabs({ tab, onTab, activeCount }: { tab: 'offers' | 'activity'; onTab: (t: 'offers' | 'activity') => void; activeCount: number }) {
  return (
    <div className="grid grid-cols-2 rounded-xl bg-mist p-1" role="tablist" aria-label="Sidebar">
      {([['offers', 'Offers'], ['activity', 'Activity']] as const).map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTab(id)}
          className={cn('flex h-9 items-center justify-center gap-2 rounded-lg! text-[13.5px] font-semibold transition-[background-color,color,box-shadow] duration-150',
            tab === id ? 'bg-paper text-ink shadow-lift' : 'text-slate hover:text-ink')}>
          {label}
          {id === 'activity' && activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-ink text-[11px] text-paper tnum" aria-label={`${activeCount} active`}>{activeCount}</span>}
        </button>
      ))}
    </div>
  );
}

type LocalOrder = { id: string; merchant: string; item: string; amount: number; saved: number; points: number; at: number };

/** Everything about the customer rather than the neighborhood's offers, as one connected page. */
function ActivityView({ now, onBrowse, claims, held, onOpenHeld, onRelease, approaches, shops, benefits, local, points, revision, partners, needsConnect, canConnect, onConnect, offerAt, onOpenOffer }: {
  partners: Partner[]; needsConnect: boolean; canConnect: boolean; onConnect: () => void;
  offerAt: (merchant: string) => string | null; onOpenOffer: (id: string) => void;
  now: number; onBrowse: () => void; claims: React.ReactNode[]; held: { id: string; offerId: string; item: string; merchant: string; price: number; expires: number }[];
  onOpenHeld: (offerId: string) => void; onRelease: (id: string) => void; approaches: React.ReactNode; shops: React.ReactNode;
  benefits: MemberOffer[]; local: LocalOrder[]; points: number | null; revision: number;
}) {
  const [serverRows, setServerRows] = useState<ServerTransaction[]>([]);
  useEffect(() => {
    let alive = true;
    request<{ transactions: ServerTransaction[] }>('customer/transactions').then((d) => alive && setServerRows(d.transactions)).catch(() => {});
    return () => { alive = false; };
  }, [revision]);
  const orders = [
    ...serverRows.map((t, i) => ({ id: `s${i}`, merchant: t.merchant, item: t.item, amount: t.amount, saved: 0, at: t.completedAt ?? now, payment: t.paymentMethod })),
    ...local.map((t) => ({ id: t.id, merchant: t.merchant, item: t.item, amount: t.amount, saved: t.saved, at: t.at, payment: undefined })),
  ].sort((a, b) => b.at - a.at);
  const saved = orders.reduce((sum, o) => sum + o.saved, 0);
  const activeCount = claims.length + held.length;
  // Perks: Bilt benefits and nearby partners, one list. A perk at a place with a live offer links to it.
  const perks = [
    ...partners.slice(0, 6).map((p) => ({ key: `p:${p.name}`, title: p.name, detail: earnLine(p), note: termsOf(p), merchant: p.name, tag: p.multiplier ? `${p.multiplier}x` : 'Partner' })),
    ...benefits.filter((b) => b.dining).map((b) => ({ key: `b:${b.title}`, title: b.title, detail: b.description, note: b.ends ?? null, merchant: b.title.split(':')[0], tag: null as string | null })),
  ];

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-mist/60 p-4">
      <section className="overflow-hidden rounded-2xl bg-ink text-paper" aria-label="Your Bilt rewards">
        <div className="flex items-end justify-between gap-4 p-5">
          <div>
            <p className="text-[12.5px] text-fog">Bilt Points</p>
            <p className="text-[34px] leading-none font-bold tracking-[-0.03em] tnum">{points?.toLocaleString() ?? '—'}</p>
          </div>
          <dl className="flex gap-6 text-right">
            <div><dt className="text-[12px] text-fog">Saved with Pulse</dt><dd className="text-[17px] font-semibold tnum">{money(saved)}</dd></div>
            <div><dt className="text-[12px] text-fog">Orders</dt><dd className="text-[17px] font-semibold tnum">{orders.length}</dd></div>
          </dl>
        </div>
        {needsConnect && (
          <div className="flex items-center justify-between gap-4 border-t border-white/15 px-5 py-3.5">
            <p className="text-[12.5px] leading-snug text-fog"><span className="font-semibold text-paper">Earn at Bilt partners with any card.</span> Link a card to Bilt and the points add up on top of that card’s own rewards.</p>
            {canConnect
              ? <Button size="sm" className="shrink-0 bg-paper text-ink hover:bg-mist" onClick={onConnect}>Connect Bilt</Button>
              : <span className="shrink-0 text-[12px] text-fog">Sign-in off</span>}
          </div>
        )}
      </section>

      <section aria-labelledby="now-title" className="space-y-2">
        <h2 id="now-title" className="px-1 text-[14px] font-semibold text-ink">Right now</h2>
        {activeCount === 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3.5">
            <p className="text-[13.5px] text-slate">Nothing reserved. Reserved offers show here with a timer.</p>
            <button type="button" onClick={onBrowse} className="shrink-0 text-[13px] font-semibold text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Browse offers</button>
          </div>
        ) : (
          <div className="space-y-2">
            {claims}
            {held.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-2xl bg-paper p-3.5 ring-1 ring-ink">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-ink">{r.item}</p>
                  <p className="truncate text-[12.5px] text-slate tnum">{r.merchant}, {money(r.price)}, held for {Math.max(0, Math.ceil((r.expires - now) / 60000))} min</p>
                </div>
                <Button size="sm" onClick={() => onOpenHeld(r.offerId)}>View</Button>
                <button type="button" aria-label={`Release ${r.item}`} onClick={() => onRelease(r.id)} className="grid size-9 place-items-center rounded-lg text-slate hover:bg-mist hover:text-ink"><X className="size-4" /></button>
              </div>
            ))}
          </div>
        )}
        {approaches}
      </section>

      {orders.length > 0 && (
        <section aria-labelledby="orders-title" className="space-y-2">
          <h2 id="orders-title" className="px-1 text-[14px] font-semibold text-ink">Recent orders</h2>
          <ul className="divide-y divide-rule rounded-2xl bg-paper px-4">
            {orders.slice(0, 6).map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 py-3 text-[13.5px]">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink">{o.item}</span>
                  <span className="text-[12.5px] text-slate">{o.merchant}, {time.format(o.at)}</span>
                  {o.payment?.simulated && <span className="block text-[12px] text-slate">{o.payment.cardholderName} · Test {o.payment.brand} •••• {o.payment.last4}</span>}
                </span>
                <span className="shrink-0 text-right tnum">
                  <span className="block font-semibold text-ink">{money(o.amount)}</span>
                  {o.saved > 0 && <span className="text-[12px] text-slate">saved {money(o.saved)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {perks.length > 0 && (
        <section aria-labelledby="perks-title" className="space-y-2">
          <h2 id="perks-title" className="px-1 text-[14px] font-semibold text-ink">Your Bilt perks</h2>
          <ul className="divide-y divide-rule rounded-2xl bg-paper px-4">
            {perks.map((perk) => {
              const offer = offerAt(perk.merchant);
              return (
                <li key={perk.key} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
                      <span className="truncate">{perk.title}</span>
                      {perk.tag && <span className="shrink-0 rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-semibold text-paper tnum">{perk.tag}</span>}
                    </p>
                    {perk.detail && <p className="mt-0.5 text-[12.5px] text-graphite">{perk.detail}</p>}
                    {perk.note && <p className="mt-0.5 text-[12px] text-slate">{perk.note}</p>}
                  </div>
                  {offer && <button type="button" onClick={() => onOpenOffer(offer)} className="shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-ink ring-1 ring-rule ring-inset hover:bg-mist">See offer</button>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div>{shops}</div>
    </div>
  );
}


function OfferCatalogue({ rows, selected, preview, benefits, fresh, onOpen, onScroll, onPreview, partnerFor }: {
  partnerFor: (name: string) => Partner | null;
  rows: (Row & { walk: Walk })[]; selected: string | null; preview: string | null; benefits: MemberOffer[];
  fresh: (id: string) => boolean; onOpen: (id: string) => void; onScroll: () => void;
  onPreview: (id: string | null, rect?: DOMRect) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // A short delay keeps the preview from flickering while the pointer passes over rows.
  const show = (id: string | null, el?: HTMLElement, delay = 70) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onPreview(id, el?.getBoundingClientRect()), delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <ul onScroll={() => { onScroll(); show(null, undefined, 0); }} onPointerLeave={() => show(null, undefined, 140)}
      className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain bg-mist/60 p-3 [overflow-anchor:none]" aria-label="Nearby offers">
      {rows.map((row) => {
        const on = row.id === preview || row.id === selected;
        const benefit = benefitFor(benefits, row.merchant);
        return (
          <li key={row.id} data-offer-id={row.id}>
            <button type="button" onClick={() => onOpen(row.id)} aria-pressed={row.id === selected}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') show(row.id, e.currentTarget); }}
              onFocus={(e) => show(row.id, e.currentTarget, 0)} onBlur={() => show(null, undefined, 120)}
              className={cn('flex w-full items-center gap-4 rounded-2xl border p-3 text-left transition-[background-color,border-color,box-shadow] duration-150',
                on ? 'border-ink/15 bg-paper shadow-lift' : 'border-transparent bg-paper/80 hover:bg-paper')}>
              <span className="size-20 shrink-0 overflow-hidden rounded-xl outline-1 -outline-offset-1 outline-black/10"><OfferThumbnail row={row} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[16.5px] leading-tight font-semibold text-ink">{row.merchant}</span>
                  <span className="shrink-0 text-[16px] font-semibold text-ink tnum">{money(row.fromPrice)}</span>
                </span>
                <span className="mt-0.5 block truncate text-[13.5px] text-graphite">{row.headline}</span>
                <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-slate tnum">
                  <span className="font-semibold text-ink">{row.discount}% off</span>
                  <span>{mins(row.walk.seconds)} min walk</span>
                  {partnerFor(row.merchant)?.diningPartner ? <span className="font-medium text-ink">Bilt partner</span> : benefit && <span>Bilt benefit</span>}
                  {fresh(row.id) && <span className="font-semibold text-ink">New nearby</span>}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Larger look at the hovered offer, beside the list over the map. Read-only; the row itself is the button. */
function OfferPreview({ row, top, now, benefits, partner }: { row: Row & { walk: Walk }; top: number; now: number; benefits: MemberOffer[]; partner: Partner | null }) {
  const left = Math.max(0, Math.ceil((row.expires - now) / 60000));
  const benefit = benefitFor(benefits, row.merchant);
  const items = row.menu.filter((m) => m.deal).slice(0, 3);
  return (
    <motion.div
      className="pointer-events-none absolute left-4 z-[300] w-[360px] overflow-hidden rounded-2xl border border-ink/10 bg-paper shadow-sheet"
      initial={{ opacity: 0, x: -8, top }} animate={{ opacity: 1, x: 0, top }} exit={{ opacity: 0, x: -8, transition: { duration: 0.12 } }}
      transition={{ opacity: { duration: 0.16 }, x: { duration: 0.2, ease: [0.2, 0, 0, 1] }, top: { type: 'spring', stiffness: 420, damping: 40 } }}
      aria-hidden
    >
      <div className="relative h-40 bg-mist">
        <OfferThumbnail row={row} />
        <span className="absolute bottom-3 left-3 rounded-md bg-ink px-2 py-1 text-[14px] font-bold text-paper tnum">{row.discount}% off</span>
      </div>
      <div className="p-4">
        <p className="truncate text-[20px] leading-tight font-bold tracking-[-0.02em] text-ink">{row.merchant}</p>
        <p className="mt-0.5 truncate text-[13.5px] text-slate">{row.address}</p>
        <ul className="mt-3 space-y-1.5 border-t border-rule pt-3">
          {items.map((m) => (
            <li key={m.name} className="flex items-baseline gap-2 text-[13.5px]">
              <span className="min-w-0 flex-1 truncate text-ink">{m.name}</span>
              <s className="text-[12px] text-slate tnum">{money(m.price)}</s>
              <span className="w-14 text-right font-semibold text-ink tnum">{money(m.sale ?? discounted(m.price, row.discount))}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-rule pt-3 text-[11.5px] text-slate">
          <div><dt>Walk</dt><dd className="text-[15px] font-semibold text-ink tnum">{mins(row.walk.seconds)} min</dd></div>
          <div><dt>Ends in</dt><dd className="text-[15px] font-semibold text-ink tnum">{left} min</dd></div>
          <div><dt>Left</dt><dd className="text-[15px] font-semibold text-ink tnum">{row.available}</dd></div>
        </dl>
        {partner?.diningPartner && <p className="mt-3 rounded-lg bg-ink px-3 py-2 text-[12.5px] text-paper"><span className="font-semibold">Bilt partner.</span> {earnLine(partner)}, on top of the discount.</p>}
        {benefit && <p className="mt-3 rounded-lg bg-mist px-3 py-2 text-[12.5px] text-ink"><span className="font-semibold">Bilt benefit:</span> {benefit.title}</p>}
        <p className="mt-3 text-[12px] text-slate">Click to see the offer and reserve</p>
      </div>
    </motion.div>
  );
}

function OfferThumbnail({ row }: { row: Pick<Row, 'id' | 'merchant' | 'headline' | 'category' | 'server'> }) {
  if (hasPhoto(row.id)) return <Photo id={row.id} alt={row.headline} className="size-full transition-transform duration-300 ease-out group-hover:scale-110" />;
  const Icon = icons[row.category];
  return (
    <span role="img" aria-label={row.server?.logo ? `${row.merchant} logo` : row.category} className="grid size-full place-items-center bg-mist p-2">
      {row.server?.logo ? <span className="size-full bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url(${row.server.logo})` }} aria-hidden /> : <Icon className="size-7 text-slate" aria-hidden />}
    </span>
  );
}





/** A reservation held by the Pulse server: finish it (demo) or open checkout (staging). */
function ClaimCard({ merchantId, state, now, onCheckout }: { merchantId: string; state: ServerState; now: number; onCheckout: () => void }) {
  const claim = state.claim!;
  const name = state.merchantLocation?.name ?? merchantLocations[merchantId]?.name;
  return <div className="flex items-center gap-3 rounded-[2px] bg-ink p-3 text-paper">
    <div className="min-w-0 flex-1">
      <p className="text-[12.5px] text-fog">Held for {Math.max(0, Math.ceil((claim.expires - now) / 60000))} min</p>
      <p className="truncate text-[14px] font-semibold">{name}</p>
    </div>
    <Button size="sm" className="bg-paper text-ink hover:bg-mist" onClick={onCheckout}>View order</Button>
  </div>;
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

function StorePanel({ row, walk, ask, benefits, partner, onClose, pickup }: { row: Row; walk: Walk; ask: Ask; benefits: MemberOffer[]; partner: Partner | null; onClose: () => void; pickup: Pickup }) {
  const reserved = Boolean(pickup);
  // Server shops are real businesses: show their own details only, never generated ratings or reviews.
  const details = useMemo(() => (row.server ? null : placeDetails(row.id, row.merchant, row.category, row.rating)), [row.id, row.merchant, row.category, row.rating, row.server]);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${row.lat},${row.lng}&travelmode=walking`;
  const deals = row.menu.filter((m) => m.deal);
  const [tab, setTab] = useState<PanelTab>('offer');
  const [pick, setPick] = useState('');
  const [reserving, setReserving] = useState(false);
  const reservePending = useRef(false);
  const chosen = deals.find((m) => (m.offerId ?? m.name) === pick) ?? deals.find((m) => !m.availability || m.availability === 'available') ?? deals[0];
  const unavailableReason = chosen?.availability && chosen.availability !== 'available' ? unavailable[chosen.availability] : null;
  const soldOut = row.available <= 0;
  const slower = walk.crowdSeconds > 45;
  const benefit = benefitFor(benefits, row.merchant);

  return (
    <motion.aside
      initial={{ opacity: 0, transform: 'translateX(24px)' }} animate={{ opacity: 1, transform: 'translateX(0)' }} exit={{ opacity: 0, transform: 'translateX(16px)', transition: { duration: 0.14 } }} transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="absolute inset-x-3 top-3 bottom-3 z-[100] flex origin-right flex-col overflow-hidden rounded-2xl bg-paper shadow-sheet ring-1 ring-rule sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-4 sm:w-[500px] sm:max-w-[calc(100%-2rem)]"
      role="dialog" aria-label={row.merchant} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}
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
        {partner?.diningPartner && (
          <p className="mt-3 rounded-xl bg-ink px-3.5 py-2.5 text-[13px] text-paper">
            <span className="font-semibold">Bilt partner.</span> {earnLine(partner)}, on top of this discount and your card’s own rewards.
            {termsOf(partner) && <span className="mt-1 block text-[11.5px] text-fog">{termsOf(partner)}</span>}
          </p>
        )}

        <dl className="mt-4 grid grid-cols-2 border-y border-rule">
          <div className="py-3 pr-3">
            <dt className="text-[12px] text-slate">Walk</dt>
            <dd className="mt-0.5 text-[26px] leading-tight font-bold tracking-[-0.02em] text-ink tnum">{mins(walk.seconds)} min</dd>
            <dd className="text-[12px] text-slate tnum">{formatMiles(walk.metres)}{slower ? `, busy on ${walk.busiest ?? 'the way'}` : ', clear sidewalks'}</dd>
          </div>
          <div className="border-l border-rule py-3 pl-4">
            <dt className="text-[12px] text-slate">Offer</dt>
            <dd className="mt-0.5 text-[26px] leading-tight font-bold tracking-[-0.02em] text-ink tnum">{row.discount}% off</dd>
            <dd className="text-[12px] text-slate tnum">{soldOut ? 'All claimed' : `${row.available} left`}</dd>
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
                const on = chosen === m;
                return (
                  <li key={m.offerId ?? m.name}>
                    <label className="flex cursor-pointer items-center gap-3 py-3">
                      <input type="radio" name="item" checked={on} onChange={() => setPick(m.offerId ?? m.name)} className="peer sr-only" />
                      <span className={cn('grid size-[18px] shrink-0 place-items-center rounded-full ring-1 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-ink', on ? 'bg-ink ring-ink' : 'ring-fog')}>
                        {on && <span className="size-1.5 rounded-full bg-paper" />}
                      </span>
                      {details?.itemPhotos?.[m.name] && <span className="size-11 shrink-0 rounded-md bg-cover bg-center grayscale" style={{ backgroundImage: `url(${details?.itemPhotos?.[m.name]})` }} aria-hidden />}
                      <span className="min-w-0 flex-1 text-[14px] text-ink">{m.name}
                        {m.availability && m.availability !== 'available' && <span className="block text-[12px] text-slate">{unavailable[m.availability]}</span>}
                      </span>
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
        <>{pickup ? <PickupPanel row={row} pickup={pickup} onClose={onClose} /> : <Button className="h-11 text-[14px]" disabled={soldOut || reserved || !chosen || reserving || Boolean(unavailableReason)}
          onClick={() => {
            if (!chosen || reservePending.current) return;
            if (row.server && chosen.offerId) {
              reservePending.current = true;
              setReserving(true);
              reserveServerOffer(chosen.offerId, row.server.merchantId)
                .then((data) => {
                  if (data.claim && data.claim.status !== 'completed') recordPickupOrder({ id: data.claim.id, merchantId: row.server!.merchantId, merchant: row.merchant,
                    item: chosen.name, total: chosen.sale ?? discounted(chosen.price, row.discount), expires: data.claim.expires, mode: data.mode });
                  if (data.claim?.status === 'held') notify(`${chosen.name} reserved at ${row.merchant}. Finish the order from your reservations.`);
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
          {reserving ? 'Reserving…' : unavailableReason ?? (soldOut ? 'All claimed' : chosen ? `Reserve for ${money(chosen.sale ?? discounted(chosen.price, row.discount))}` : 'Reserve')}
        </Button>}</>
      </footer>
    </motion.aside>
  );
}

async function reserveServerOffer(id: string, merchantId: string) {
  const state = await request<ServerState>('state', undefined, merchantId, id);
  const previous = state.offer?.id === id && state.claim?.status === 'completed' ? state.claim.id : undefined;
  return act('claims', { id, ...(state.mode === 'demo' && previous ? { afterClaimId: previous } : {}) }, merchantId);
}

/** Confirm a held order directly in the offer's action bar. */
function PickupPanel({ row, pickup, onClose }: { row: Row; pickup: NonNullable<Pickup>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const expired = pickup.phase !== 'checkout' && pickup.expires <= Date.now();
  const submit = async () => {
    if (pending.current || expired) return;
    pending.current = true;
    setBusy(true);
    try {
      const completed = await pickup.confirm();
      if (completed) { notify(`Order complete at ${row.merchant}.`); onClose(); }
      else if (pickup.phase === 'checkout') notify('Payment is still pending.');
    } catch (error) { notify((error as Error).message, true); }
    finally { pending.current = false; setBusy(false); }
  };
  return <Button className="h-11 text-[14px]" disabled={busy || expired} onClick={() => void submit()}>
    {busy ? 'Confirming…' : expired ? 'Reservation expired' : pickup.phase === 'demo' ? `Place order · ${money(pickup.price)}` : pickup.phase === 'checkout' ? 'Check payment status' : 'Continue to Bilt'}
  </Button>;
}

function WhyThis({ row, walk, ask, benefits }: { row: Row; walk: Walk; ask: Ask; benefits: MemberOffer[] }) {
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
        <li>{mins(walk.seconds)} minute walk</li>
        {benefit && <li>Your Bilt benefit: {benefit.title}</li>}
        {fits.length > 0 && <li>Fits your request: {fits.join(', ')}</li>}
      </ul>
    </div>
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

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3.5">
      <p className="mb-2 text-[12.5px] font-semibold text-slate">{label}</p>
      {children}
    </div>
  );
}

function PickButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={cn('h-10 rounded-lg px-2 text-[13px] font-semibold whitespace-nowrap ring-1 ring-inset transition-[background-color,transform] active:scale-95',
        on ? 'bg-ink text-paper ring-ink' : 'bg-paper text-ink ring-rule hover:ring-fog')}>
      {children}
    </button>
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
