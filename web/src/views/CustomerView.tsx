import { CustomerShops, type CustomerShop } from '@/components/CustomerShops';
import { SidebarAccounts } from '@/components/SidebarAccounts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion, useMotionValue, useTransform } from 'motion/react';
import {
  Apple, ArrowRight, Bike, Bus, Check, ChevronDown, ChevronRight, Clock, Coffee, Croissant, Footprints, Globe, IceCreamCone, Phone, Search,
  ShoppingBag, SlidersHorizontal, Star, TrainFront, UtensilsCrossed, Wine, X, type LucideIcon,
} from 'lucide-react';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { BiltMark } from '@/components/ui/bilt-mark';
import { BackgroundGradient } from '@/components/ui/background-gradient';
import { StatefulButton } from '@/components/ui/stateful-button';
import { DirectionsButton } from '@/components/DirectionsButton';
import { Segmented } from '@/components/ui/segmented';
import { Input } from '@/components/ui/input';
import { DiscountFilter } from '@/components/ui/discount-filter';
import { DistanceSlider } from '@/components/ui/distance-slider';
import { PriceSlider } from '@/components/ui/price-slider';
import { CustomerSettings } from '@/components/CustomerSettings';
import { LocationControl, headquartersLocation, type BrowsingLocation } from '@/components/LocationControl';
import { Onboarding, loadPrefs, savePrefs, type Prefs } from '@/components/Onboarding';
import { CustomerApproaches, NearbyButton } from '@/components/ApproachSharing';
import { earnLine, termsOf, usePartners, type Partner } from '@/lib/partners';
import { useShopResearch, type ResearchedShop } from '@/lib/shop-research';
import { getPickupOrders, isOwnPickup, pickupStatus, recordPickupOrder, updatePickupOrder, usePickupOrders, type PickupOrder } from '@/lib/orders';
import { reserveNeighborhoodOrder } from '@/lib/neighborhood-checkout';
import { hasConstraints, parseAsk, type Ask } from '@/lib/ask';
import { benefitFor, hasBiltBenefit, type BiltRewardType, type MemberOffer } from '@/data/benefits';
import { Photo, hasPhoto } from '@/components/ui/photo';
import { menuPhoto } from '@/data/menu-photos';
import { intensity, type DayType } from '@/lib/traffic';
import type { Category } from '@/data/merchants';
import { nearbyOffers } from '@/data/neighborhood-offers';
import { neighborhoodReviews } from '@/data/neighborhood-reviews';
import { publicShopMenus } from '@/data/public-shop-menus';
import { customerMapMarkers } from '@/lib/map-markers';
import { assignOfferPhotos, offerPhoto, offerPhotoCandidates } from '@/lib/offer-photos';
import { createApproachPlan } from '@/lib/approach';
import { neighborhoodMenu, neighborhoodCategory } from '@/data/neighborhood-menus';
import { merchantLocations } from '@/data/locations';
import { act, cardLabel, refresh, request, useServer, type ServerState, type ServerTransaction } from '@/lib/api';
import { connect, disconnect, loadOffers, syncMember, useMember } from '@/lib/member';
import { MILE, distance, formatMiles, toScene } from '@/lib/geo';
import { money, time } from '@/lib/format';
import { travelRoute, tripLabel, tripMode, type TravelMode, type Trip } from '@/lib/transit';
const discounted = (price: number, discount: number) => price - Math.round((price * discount) / 100);
import { notify } from '@/lib/toast';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';
import { cleanName, milesLabel, PhotoCredits } from '@/views/MerchantView';

const icons: Record<Category, LucideIcon> = { Coffee, Bakery: Croissant, Lunch: UtensilsCrossed, Drinks: Wine, Dessert: IceCreamCone, Grocery: Apple };
const categories = Object.keys(icons) as Category[];
const loadedAt = Date.now();
/** Category for each server shop, for the filters and icons. */
const shopCategory: Record<string, Category> = { '11th-street-cafe': 'Coffee', 'catch-nyc': 'Lunch', 'kobrick-coffee': 'Coffee' };
type Sort = 'nearest' | 'ending' | 'deal' | 'points';
/** Furthest the customer map's camera may pull back, in metres: about a mile around you, never the whole city. */
const CUSTOMER_MAX_ZOOM_OUT = 6000;
const TRAVEL_MODE_KEY = 'pulse.travelMode';
const TRAVEL_MODES: { value: TravelMode; label: string }[] = [
  { value: 'best', label: 'Fastest' }, { value: 'walk', label: 'Walk' }, { value: 'subway', label: 'Subway' }, { value: 'bike', label: 'Bike' },
];
function loadTravelMode(): TravelMode {
  try { const saved = localStorage.getItem(TRAVEL_MODE_KEY); if (TRAVEL_MODES.some((m) => m.value === saved)) return saved as TravelMode; } catch { /* Default below. */ }
  return 'best';
}
type MenuLine = { name: string; price: number; deal: boolean; offerId?: string; sale?: number; available?: number; photo?: string | null; source?: string };
type Row = {
  id: string; merchant: string; headline: string; category: Category; address: string; lat: number; lng: number;
  position: [number, number]; discount: number; fromPrice: number; available: number; quantity: number; expires: number;
  menu: MenuLine[]; rating: number;
  simulated?: boolean;
  photo?: string | null;
  /** Set for shops served by the Pulse server: reservations go through the API. */
  server?: { merchantId: string; logo?: string; mapUrl?: string; gpsSource?: string };
};
const dayType = (): DayType => ([0, 6].includes(new Date().getDay()) ? 'weekend' : 'weekday');
const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const mins = (seconds: number) => Math.max(1, Math.round(seconds / 60));
/** Main's discovery endpoint accepts the customer's exact radius. */
const serverRadius = (miles: number) => miles;

export function CustomerView({ activeView = true }: { activeView?: boolean }) {
  const server = useServer(activeView ? [''] : [], 8000);
  const primary = server.get('');
  const shopIds = primary?.merchants.map(({ id }) => id) ?? [];
  useServer(activeView ? shopIds.filter((id) => id !== primary?.merchantId) : [], 8000);
  const member = useMember();
  const pickupOrders = usePickupOrders();
  const now = useNow(30_000, activeView);
  const [browsingLocation, setBrowsingLocation] = useState(headquartersLocation);
  const changingLocation = useRef(false);
  const you = useMemo(() => toScene(browsingLocation.lat, browsingLocation.lng), [browsingLocation.lat, browsingLocation.lng]);
  const [prefs, setPrefs] = useState<Prefs | null>(loadPrefs);
  const [editingPrefs, setEditingPrefs] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [recommend, setRecommend] = useState(false);
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const [hoveredCatalogue, setHoveredCatalogue] = useState<string | null>(null);
  const hoveredRecommendation = hoveredCard ?? hoveredCatalogue;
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
  const [rewardTypes, setRewardTypes] = useState<Set<BiltRewardType>>(new Set(['dining', 'member_offer']));
  const [rewardTypesOpen, setRewardTypesOpen] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState<Sort>('nearest');
  const [selected, setSelected] = useState<string | null>(null);
  const [carts, setCarts] = useState(readActivityCarts);
  const [placing, setPlacing] = useState<string | null>(null);
  const placingRef = useRef(false);
  useEffect(() => {
    try { localStorage.setItem(ACTIVITY_CARTS, JSON.stringify(carts)); } catch { /* The cart stays available in this tab. */ }
  }, [carts]);
  const [travelMode, setTravelModeState] = useState<TravelMode>(loadTravelMode);
  const setTravelMode = (mode: TravelMode) => { setTravelModeState(mode); try { localStorage.setItem(TRAVEL_MODE_KEY, mode); } catch { /* Session-only choice. */ } };
  const mapSection = useRef<HTMLElement>(null);
  const [mobileMap, setMobileMap] = useState(false);
  const openOffer = (id: string) => {
    setSelected(id);
    if (window.innerWidth < 1024) setMobileMap(true);
  };
  const catalogueExpires = useRef(Date.now() + 60 * 60_000);
  const { partnerFor, partners, places, needsConnect, loading: shopsLoading, error: shopsError, retry: retryShops } = usePartners(primary?.memberRevision);
  const research = useShopResearch(primary?.memberRevision);
  const researchById = useMemo(() => new Map(research.shops.map((shop) => [shop.id, shop])), [research.shops]);
  const [placeId, setPlaceId] = useState<string | null>(null);

  // Start discovery from Bilt HQ once, and follow the distance filter afterwards.
  useEffect(() => {
    if (!primary || primary.mode !== 'demo' || browsingLocation.source !== 'hq' || changingLocation.current) return;
    if (primary.discovery?.source !== 'hq' && !primary.demoDiscoveryOff) void act('discovery', { source: 'hq', radius: serverRadius(radius) }).catch(() => {});
  }, [primary?.mode, primary?.discovery?.source, browsingLocation.source]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const wanted = serverRadius(radius);
    if (!primary?.discovery || primary.discovery.radius === wanted) return;
    const timer = setTimeout(() => { void act('discovery/radius', { radius: wanted }).catch(() => {}); }, 150);
    return () => clearTimeout(timer);
  }, [serverRadius(radius)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (activeView && primary) syncMember(primary.memberEnabled, primary.memberConnected, primary.memberRevision); }, [activeView, primary?.memberEnabled, primary?.memberConnected, primary?.memberRevision]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const merchantId of shopIds) {
      const state = server.get(merchantId);
      if (!state?.claim) continue;
      if (state.claim.status === 'completed') { updatePickupOrder(state.claim.id, { status: 'paid' }); continue; }
      if (!state.offer) continue;
      const destination = state.merchantLocation ?? merchantLocations[merchantId];
      if (!destination) continue;
      const route = travelRoute(you, toScene(destination.lat, destination.lng), Math.round(intensity(dayType(), hourNow()) * 20) / 20, travelMode);
      recordPickupOrder({ id: state.claim.id, merchantId, merchant: state.merchantLocation?.name ?? state.offer.merchant,
        item: orderName(state.claim.order?.lines) ?? cleanName(state.offer.name), total: state.claim.order?.total ?? state.offer.price, expires: state.claim.expires, mode: state.mode,
        journey: state.mode === 'demo' ? createApproachPlan(route.points, route.seconds, undefined, route.times) : null });
    }
  }, [server.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const benefits = member.connected ? member.offers ?? [] : [];

  const rows = useMemo<Row[]>(() => {
    const list: Row[] = [];
    for (const id of shopIds) {
      const state = server.get(id);
      const location = state?.merchantLocation ?? merchantLocations[id];
      if (!location) continue;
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
        menu: offers.map((o) => ({ name: cleanName(o.name), price: o.original, deal: true, offerId: o.id, sale: o.price, available: o.available,
          photo: menuPhoto({ sku: o.sku, category: o.category ?? '', name: o.name }) ?? offerPhoto({ id: o.sku, headline: o.name, category: shopCategory[id] ?? 'Lunch' }) })), rating: 0,
        server: { merchantId: id, logo: location.logo, mapUrl: location.mapUrl, gpsSource: location.gpsSource },
      });
    }
    if (primary?.mode === 'demo') {
      for (const offer of nearbyOffers) {
        list.push({ id: offer.id, merchant: offer.merchant, headline: offer.item, category: offer.category,
          address: offer.address, lat: offer.lat, lng: offer.lng, position: toScene(offer.lat, offer.lng),
          discount: offer.discount, fromPrice: discounted(offer.original, offer.discount), available: offer.available,
          quantity: offer.quantity, expires: catalogueExpires.current, rating: offer.rating, simulated: true,
          menu: (offer.menu ?? [{ name: offer.item, price: offer.original, deal: true }]).map((item) => ({ ...item, deal: item.deal ?? false, sale: item.deal ? discounted(item.price, offer.discount) : item.price })) });
      }
      const controlled = new Set(Object.values(merchantLocations).flatMap((shop) => [shop.name, ...('listingAliases' in shop ? shop.listingAliases ?? [] : [])]).map((name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')));
      for (const place of places) {
        if (controlled.has(place.name.toLowerCase().replace(/[^a-z0-9]/g, ''))) continue;
        const researched = researchById.get(place.id);
        const publicMenu = researched?.menu.length ? researched.menu : publicShopMenus[place.id] ?? neighborhoodMenu(place);
        const menu: MenuLine[] = publicMenu.map((item) => ({ ...item, deal: true, sale: discounted(item.price, 20) }));
        const category = neighborhoodCategory(place);
        list.push({ id: `demo:${place.id}`, merchant: place.name, headline: menu[0].name, category,
          address: place.address ?? '', lat: place.lat!, lng: place.lng!, position: toScene(place.lat!, place.lng!),
          discount: 20, fromPrice: Math.min(...menu.map((item) => item.sale!)), available: 10, quantity: 10,
          expires: Date.now() + 60 * 60_000, menu, photo: menu.find((item) => item.photo)?.photo, rating: place.rating ?? 0, simulated: true });
      }
    }
    return list;
  }, [server.version, places, researchById]); // eslint-disable-line react-hooks/exhaustive-deps

  const level = intensity(dayType(), hourNow());
  const levelKey = Math.round(level * 20);
  // Each shop's trip in the chosen travel mode ('best' rides when that is faster than walking).
  // List timings use estimated station walks; the open shop's trip is routed over streets.
  const walks = useMemo(() => {
    const out = new Map<string, Trip>();
    for (const row of rows) out.set(row.id, travelRoute(you, row.position, levelKey / 20, travelMode, false));
    return out;
  }, [rows.map((r) => r.id).join(), levelKey, you, travelMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const approachRoute = (merchantId: string) => {
    const row = rows.find((r) => r.id === `server:${merchantId}` || r.id === `demo:${merchantId}` || r.id === merchantId);
    const location = server.get(merchantId)?.merchantLocation ?? merchantLocations[merchantId];
    const position = row?.position ?? (location ? toScene(location.lat, location.lng) : null);
    return position ? travelRoute(you, position, levelKey / 20, travelMode) : null;
  };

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
    .filter((row) => !benefitOnly || hasBiltBenefit(benefits, row.merchant, partnerFor(row.merchant), rewardTypes))
    .filter((row) => !ask.text || `${row.merchant} ${row.headline} ${row.category} ${row.menu.map((m) => m.name).join(' ')}`.toLowerCase().includes(ask.text))
    .sort((a, b) => sort === 'nearest' ? a.walk.seconds - b.walk.seconds : sort === 'ending' ? a.expires - b.expires : sort === 'points' ?
      (Number(partnerFor(b.merchant)?.diningPartner ?? false) - Number(partnerFor(a.merchant)?.diningPartner ?? false)) ||
      ((partnerFor(b.merchant)?.multiplier ?? 0) - (partnerFor(a.merchant)?.multiplier ?? 0)) || a.walk.seconds - b.walk.seconds : b.discount - a.discount),
  [rows, you, picked, minDiscount, ask, sort, now, walks, benefitOnly, rewardTypes, benefits, budget, partnerFor]);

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
  const visible = sort === 'nearest' ? [...inside].sort((a, b) => Number(fresh(b.id)) - Number(fresh(a.id))) : inside;
  const rowPhotos = useMemo(() => assignOfferPhotos(visible), [visible]);
  const recommended = useMemo(() => {
    const partnerRows = visible.filter((row) => partnerFor(row.merchant)?.diningPartner);
    return partnerRows.length ? partnerRows : visible;
  }, [visible, partnerFor]);
  const recommendedPhotos = useMemo(() => assignOfferPhotos(recommended), [recommended]);
  const [, bump] = useState(0);
  useEffect(() => { if (inside.some((r) => fresh(r.id))) { const t = setTimeout(() => bump((n) => n + 1), 6100); return () => clearTimeout(t); } }); // eslint-disable-line react-hooks/exhaustive-deps

  const active = rows.find((row) => row.id === selected) ?? null;
  const route = useMemo(() => active ? travelRoute(you, active.position, levelKey / 20, travelMode) : null, [active?.id, you, levelKey, travelMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const [preview, setPreview] = useState<{ id: string; top: number } | null>(null);
  const returnChecked = useRef(false);
  const checkoutReturn = new URLSearchParams(location.search);
  const returnStatus = checkoutReturn.get('checkout');
  const returnedState = server.get(checkoutReturn.get('merchant') ?? '');
  const returnedClaim = returnedState?.checkoutEnabled && returnedState.claim?.status === 'checkout' ? returnedState.claim.id : null;
  const returnedMerchant = returnedState?.merchantId;
  useEffect(() => {
    if (!activeView || !returnStatus || returnChecked.current) return;
    if (returnStatus !== 'return') {
      returnChecked.current = true;
      if (returnStatus === 'completed') notify('Payment verified by Bilt. Your receipt is in Recent orders.');
      else if (returnStatus === 'released') notify('Checkout ended without a completed payment.');
      else if (returnStatus === 'missing') notify('Open Pulse in the same browser you used to place this order. No new order was created.', true);
      else notify('Bilt has not confirmed payment yet. Check payment status in your order.');
      return;
    }
    if (!returnedClaim || !returnedMerchant) return;
    returnChecked.current = true;
    void act<ServerState & { checkoutStatus?: string }>('checkout/status', { id: returnedClaim }, returnedMerchant).then(({ checkoutStatus }) => {
      if (checkoutStatus === 'completed') notify('Payment verified by Bilt.');
      else if (checkoutStatus === 'released') notify('Checkout ended without a completed payment.');
      else notify('Bilt has not confirmed payment yet. Check payment status in your order.');
    }).catch((error) => notify(error instanceof Error ? error.message : 'Could not verify payment with Bilt.', true));
  }, [activeView, returnedClaim, returnedMerchant, returnStatus]);
  const [tab, setTab] = useState<'offers' | 'activity'>(() => {
    if (new URLSearchParams(location.search).has('checkout')) return 'activity';
    try { return localStorage.getItem('pulse.customer-tab') === 'activity' ? 'activity' : 'offers'; }
    catch { return 'offers'; }
  });
  useEffect(() => {
    if (activeView) { try { localStorage.setItem('pulse.customer-tab', tab); } catch { /* Storage unavailable. */ } }
  }, [activeView, tab]);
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
      else if (placeId) setPlaceId(null);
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

  const showActivityCart = () => { setSelected(null); setPlaceId(null); setPreview(null); setMobileMap(false); setTab('activity'); };
  const removeCart = (id: string) => setCarts((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
  const addFromCard = (row: Row, item: MenuLine) => {
    const key = cartItemKey(item);
    setCarts((current) => ({ ...current, [row.id]: { ...current[row.id], [key]: Math.min(50, item.available ?? row.available, (current[row.id]?.[key] ?? 0) + 1) } }));
    showActivityCart();
  };
  async function placeOrder(row: Row, quantities: Quantities) {
    const lines = availableCartLines(row, quantities);
    if (!lines.length || placingRef.current || pickupFor(row, server.get(row.server?.merchantId ?? '__none'), pickupOrders)) return;
    placingRef.current = true;
    setPlacing(row.id);
    try {
      if (!row.server && primary?.sampleCheckoutEnabled) {
        const data = await request<{ redirect: string | null }>('checkout/sample/open', {
          merchant: row.merchant, items: lines.map(({ item, price, quantity }) => ({ name: item.name, price, original: item.price, quantity })),
        });
        removeCart(row.id);
        if (data.redirect) followCheckoutRedirect(data.redirect);
        else { void refresh(); notify('Your order is in Activity. Check the payment status there.'); }
        return;
      }
      const reservation = row.server && await act<ServerState>('claims/cart', { items: lines.map(({ item, quantity }) => ({ id: item.offerId, quantity })) }, row.server.merchantId);
      if (!row.server) reserveNeighborhoodOrder({ merchantId: row.id.replace(/^demo:/, ''), merchant: row.merchant,
        item: orderName(lines.map(({ item, quantity, price }) => ({ name: item.name, quantity, price })))!,
        total: lines.reduce((sum, line) => sum + line.price * line.quantity, 0),
        original: lines.reduce((sum, line) => sum + line.item.price * line.quantity, 0), walk: travelRoute(you, row.position, levelKey / 20, travelMode) });
      removeCart(row.id);
      if (reservation && reservation.checkoutEnabled && reservation.claim) {
        try {
          await payWithBilt(reservation.merchantId, reservation.claim.id, 'checkout/open');
        } catch (error) {
          notify(error instanceof Error ? error.message : 'Bilt checkout could not open. You can retry from your order.', true);
        }
        openOffer(row.id);
        return;
      }
      notify(`Order started at ${row.merchant}.`);
      openOffer(row.id);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not place your order. Your cart is still saved.', true);
    } finally { placingRef.current = false; setPlacing(null); }
  }

  const selectedMarker = active?.id ?? (placeId ? `place:${placeId}` : shopProfile ? `shop:${shopProfile}` : null);
  const offerNames = new Set(rows.map((r) => r.merchant.toLowerCase()));
  const placeMarkers: MapMarker[] = places
    .filter((p) => !offerNames.has(p.name.toLowerCase()))
    .map((p) => ({ id: `place:${p.id}`, position: toScene(p.lat!, p.lng!), title: p.name, detail: p.multiplier ? `${p.multiplier}x points` : p.cuisine ?? (p.diningPartner ? 'Bilt partner' : 'Shop'), muted: true, active: selectedMarker === `place:${p.id}` }));
  const openPlace = places.find((p) => p.id === placeId) ?? null;
  const markers: MapMarker[] = rows.map((row) => ({
    id: row.id, position: row.position, title: money(row.fromPrice), detail: row.merchant, photo: rowPhotos.get(row.id) ?? offerPhoto(row),
    active: row.id === selectedMarker, highlighted: !selectedMarker && row.id === hoveredRecommendation,
    hidden: !visible.some((v) => v.id === row.id), fresh: fresh(row.id),
  }));
  const neighborhoodShops: CustomerShop[] = shopIds.flatMap((id) => {
    const state = server.get(id);
    const shop = state?.merchantLocation ?? merchantLocations[id];
    return shop ? [{ ...shop, offers: state?.customerOffers.filter((offer) => offer.status === 'live').length ?? 0 }] : [];
  });
  const selectShop = (id: string) => {
    if (rows.some((row) => row.server?.merchantId === id)) openOffer(`server:${id}`);
    else { setSelected(null); setShopProfile(id); }
  };
  for (const shop of neighborhoodShops) {
    if (visible.some((row) => row.server?.merchantId === shop.id)) continue;
    markers.push({ id: `shop:${shop.id}`, position: toScene(shop.lat, shop.lng), title: shop.name,
      detail: 'View shop', logo: shop.logo, active: selectedMarker === `shop:${shop.id}` });
  }
  const toggle = (category: Category) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(category)) next.delete(category); else next.add(category);
    return next;
  });
  const filterCount = (budget !== null ? 1 : 0) + (minDiscount ? 1 : 0) + (benefitOnly ? 1 : 0) + (sort !== 'nearest' ? 1 : 0);
  const changeLocation = async (next: BrowsingLocation) => {
    changingLocation.current = true;
    try {
      if (next.source !== 'search') {
        await act('discovery', { source: next.source, radius: serverRadius(radius), lat: next.lat, lng: next.lng,
          accuracy: next.accuracy, timestamp: next.timestamp });
      }
      setBrowsingLocation(next);
      setSelected(null); setPlaceId(null); setPreview(null);
      if (window.innerWidth < 1024) setMobileMap(true);
      if (next.source !== 'search') await Promise.all(shopIds.filter((id) => id !== primary?.merchantId).map((id) => refresh(id)));
    } finally { changingLocation.current = false; }
  };
  const held = pickupOrders.filter((order) => order.id.startsWith('local:') && isOwnPickup(order) && pickupStatus(order, now) === 'reserved')
    .map((order) => ({ id: order.id, offerId: rows.find((row) => !row.server && row.id.replace(/^demo:/, '') === order.merchantId)?.id ?? `demo:${order.merchantId}`,
      item: order.item, merchant: order.merchant, price: order.total, expires: order.expires }));
  const serverClaims = shopIds.map((id) => ({ id, state: server.get(id) })).filter(({ state }) => state?.claim && state.claim.status !== 'completed');

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden lg:flex-row">
      <CustomerSettings open={activeView && settingsOpen} onOpenChange={setSettingsOpen} onPreferences={() => { setSettingsOpen(false); setEditingPrefs(true); }} />
      {activeView && (!prefs || editingPrefs) && <Onboarding icons={icons} initial={prefs} onDone={applyPrefs} onCancel={() => setEditingPrefs(false)} />}
      <aside className="relative flex h-full min-h-0 w-full shrink-0 flex-col overflow-hidden border-rule bg-paper lg:h-full lg:w-[600px] xl:w-[700px] 2xl:w-[760px] lg:overflow-hidden lg:border-r">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="shrink-0 space-y-3 border-b border-rule bg-paper px-4 pt-4 pb-3">
          <div className="flex items-center justify-between gap-3">
            <LocationControl value={browsingLocation} onChange={changeLocation} allowHeadquarters={primary?.mode !== 'staging'} />
            <div className="flex items-center gap-3">
              <Button variant="outline" className="lg:hidden" onClick={() => setMobileMap(true)}>Map</Button>
              {tab === 'offers' && <Button type="button" variant="outline" className="h-9 gap-2 px-3 text-[12px]" onClick={() => setFiltersOpen((open) => !open)} aria-label="Filters" aria-expanded={filtersOpen} aria-controls="customer-filters">
                <SlidersHorizontal className="size-4" />Filters{filterCount > 0 && <span className="rounded bg-ink px-1.5 py-0.5 text-[11px] text-paper">{filterCount}</span>}
              </Button>}

            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-b border-rule">
            <SidebarTabs tab={tab} onTab={(t) => { setTab(t); setPreview(null); }} activeCount={held.length + serverClaims.length} />
            {tab === 'offers' && <button type="button" aria-pressed={recommend} aria-controls="recommended-promotions" onClick={() => { setRecommend((on) => !on); setHoveredCard(null); setHoveredCatalogue(null); if (!recommend) { setSelected(null); setPlaceId(null); if (window.innerWidth < 1024) setMobileMap(true); } setPreview(null); }} className="flex h-10 items-center gap-2 rounded-md px-2 text-[12px] font-medium text-graphite hover:bg-mist focus-visible:outline-2 focus-visible:outline-ink">
              Recommend<span aria-hidden className={cn('relative h-4 w-7 rounded-full', recommend ? 'bg-ink' : 'bg-rule')}><span className={cn('absolute top-0.5 size-3 rounded-full bg-paper', recommend ? 'right-0.5' : 'left-0.5')} /></span>
            </button>}
          </div>
          {(!primary?.memberConnected || shopsError) && <div role="status" className="flex items-center justify-between gap-3 rounded-md bg-mist px-3 py-2 text-[12px] text-slate">
            <span>{!primary?.memberConnected ? 'Connect Bilt to discover nearby rewards.' : shopsError}</span>
            {!primary?.memberConnected ? <Button size="sm" disabled={!primary?.memberEnabled || member.busy} onClick={() => void connect()}>Connect Bilt</Button>
              : <Button size="sm" variant="outline" disabled={shopsLoading} onClick={retryShops}>Retry</Button>}
          </div>}
          {tab === 'offers' && (<>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search merchants, food or rewards" aria-label={`Search places within ${milesLabel(radius)}`}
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
          <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]" role="group" aria-label="Categories">
            <Chip on={!picked.size} onClick={() => setPicked(new Set())}>All</Chip>
            {categories.map((category) => {
              const Icon = icons[category];
              return <Chip key={category} on={picked.has(category)} onClick={() => toggle(category)}><Icon className="size-3.5" />{category}</Chip>;
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-[12px]">
            <button type="button" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} aria-controls="customer-filters" className="flex min-h-8 items-center gap-1.5 rounded-md px-2 text-graphite ring-1 ring-inset ring-rule hover:bg-mist"><Footprints className="size-3.5" />Within {milesLabel(radius)}<ChevronDown className="size-3" /></button>
            <label className="flex items-center gap-2 text-slate">Sort<select aria-label="Sort offers" value={sort} onChange={(event) => { const value = event.target.value; if (value === 'nearest' || value === 'ending' || value === 'deal' || value === 'points') setSort(value); }} className="min-h-8 rounded-md border border-rule bg-paper px-2 text-[12px] text-ink focus-visible:outline-2 focus-visible:outline-ink"><option value="nearest">Nearest</option><option value="ending">Ending soon</option><option value="deal">Biggest discount</option><option value="points">Bilt points</option></select></label>
          </div>
          {autoRadius && !radiusSet && radius > chosenRadius && (
            <p className="-mt-1 text-[12.5px] text-graphite" aria-live="polite">Nothing matched within {milesLabel(chosenRadius)}, so the search widened to {milesLabel(radius)}. Move the slider to set it yourself.</p>
          )}
          <AnimatePresence initial={false}>
            {filtersOpen && (
              <motion.div id="customer-filters" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', bounce: 0, duration: 0.3 }} className="overflow-hidden">
                <div className="mt-1 divide-y divide-rule rounded-xl bg-paper ring-1 ring-rule">
                  <FilterRow label="Walking distance"><DistanceSlider value={radius} onChange={setRadius} max={5} /></FilterRow>
                  <FilterRow label="Discount">
                    <DiscountFilter value={minDiscount} onChange={setMinDiscount} discounts={inRange.filter((r) => !picked.size || picked.has(r.category)).map((r) => r.discount)} />
                  </FilterRow>
                  <FilterRow label="Price">
                    <PriceSlider value={budget} onChange={setBudget} prices={inRange.filter((r) => !picked.size || picked.has(r.category)).map((r) => r.fromPrice)} />
                  </FilterRow>
                  <div className="px-4 py-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <span className="block text-[14px] font-semibold text-ink">Bilt rewards only</span>
                        <span className="block text-[12.5px] text-slate">Show places with the rewards you choose</span>
                      </div>
                      <button type="button" role="switch" aria-checked={benefitOnly} aria-label="Bilt rewards only" onClick={() => {
                        setBenefitOnly((on) => !on);
                        if (!benefitOnly) setRewardTypesOpen(true);
                      }} className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors', benefitOnly ? 'bg-ink' : 'bg-rule')}>
                        <span className={cn('absolute top-0.5 size-5 rounded-full bg-paper shadow-lift transition-[left] duration-150', benefitOnly ? 'left-[18px]' : 'left-0.5')} />
                      </button>
                    </div>
                    <button type="button" aria-expanded={rewardTypesOpen} aria-controls="bilt-reward-types" onClick={() => setRewardTypesOpen((open) => !open)}
                      className="mt-2 flex items-center gap-1 text-[12.5px] font-medium text-graphite hover:text-ink">
                      {rewardTypesOpen ? 'Hide reward types' : 'Choose reward types'}
                      <ChevronDown className={cn('size-3.5 transition-transform', rewardTypesOpen && 'rotate-180')} />
                    </button>
                    {rewardTypesOpen && <fieldset id="bilt-reward-types" className="mt-3 space-y-2 border-t border-rule pt-3">
                      <legend className="sr-only">Bilt reward types</legend>
                      {([['dining', 'Bilt Dining rewards', 'Extra points at participating restaurants'], ['member_offer', 'Member offers', 'Offers available through your Bilt account']] as const).map(([type, label, detail]) => (
                        <label key={type} className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-mist">
                          <input type="checkbox" checked={rewardTypes.has(type)} disabled={rewardTypes.has(type) && rewardTypes.size === 1}
                            onChange={() => setRewardTypes((current) => {
                              const next = new Set(current);
                              if (next.has(type)) next.delete(type); else next.add(type);
                              return next;
                            })} className="mt-0.5 size-4 accent-ink" />
                          <span><span className="block text-[13px] font-medium text-ink">{label}</span><span className="block text-[12px] text-slate">{detail}</span></span>
                        </label>
                      ))}
                      {!member.connected && <p className="px-2 text-[12px] text-slate">Connect your Bilt account to see member offers.</p>}
                    </fieldset>}
                  </div>
                  {filterCount > 0 && (
                    <div className="px-4 py-3">
                      <button type="button" className="text-[13px] font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink"
                        onClick={() => { setMinDiscount(0); setBudget(null); setSort('nearest'); setBenefitOnly(false); setRewardTypes(new Set(['dining', 'member_offer'])); setRewardTypesOpen(false); }}>Clear filters</button>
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
            sampleOrder={primary?.sampleOrder}
            cart={<ActivityCart sampleCheckout={Boolean(primary?.sampleCheckoutEnabled)} carts={carts} rows={rows} placing={placing} onPlace={placeOrder} onEdit={openOffer} onRemove={removeCart} onBrowse={() => setTab('offers')}
              hasOrder={(row) => Boolean(pickupFor(row, server.get(row.server?.merchantId ?? '__none'), pickupOrders))} />}
            claims={serverClaims.map(({ id, state }) => <ClaimCard key={id} merchantId={id} state={state!} now={now} onCheckout={() => openOffer(`server:${id}`)} />)}
            held={held} onOpenHeld={(offerId) => openOffer(offerId)} onRelease={(id) => updatePickupOrder(id, { status: 'cancelled' })}
            approaches={activeView ? <CustomerApproaches routeFor={approachRoute} /> : null}
            shops={<CustomerShops shops={neighborhoodShops} selected={activeView ? shopProfile : null} onSelect={selectShop} onClose={() => setShopProfile(null)} />}
            benefits={benefits} local={pickupOrders.filter((order) => order.id.startsWith('local:') && isOwnPickup(order) && ['paid', 'collected'].includes(order.status)).slice(0, 10)
              .map((order) => ({ id: order.id, merchant: order.merchant, item: order.item, amount: order.total,
                saved: Math.max(0, (order.original ?? order.total) - order.total), at: order.created }))}
            points={member.connected ? member.points : null} revision={server.version}
            connected={member.connected} pointsLoading={member.loadingPoints} pointsError={member.pointsError}
            partners={partners} needsConnect={needsConnect || Boolean(primary?.memberEnabled && !primary.memberConnected)} canConnect={Boolean(primary?.memberEnabled)} onConnect={() => void connect()}
            offerAt={(name) => rows.find((r) => r.merchant.toLowerCase() === name.toLowerCase() || name.toLowerCase().includes(r.merchant.toLowerCase()))?.id ?? null}
            onOpenOffer={(id) => { setTab('offers'); openOffer(id); }} />
        ) : (<>
        <div className="flex shrink-0 items-baseline justify-between gap-3 border-b border-rule bg-paper px-4 pt-3 pb-2.5 sm:px-5">
          <h2 className="text-[14px] leading-tight font-semibold tracking-[-0.015em]">Nearby offers</h2>
          <p className="text-right text-[12px] text-slate tnum" role="status">{shopsLoading ? 'Updating…' : `${visible.length} ${visible.length === 1 ? 'offer' : 'offers'} · ${places.length} nearby ${places.length === 1 ? 'shop' : 'shops'}`}</p>
        </div>
        <OfferCatalogue partnerFor={partnerFor} onScroll={scrollCatalogue} onHighlight={setHoveredCatalogue} rows={visible} photos={rowPhotos} selected={selected} preview={preview?.id ?? null} benefits={benefits} fresh={fresh}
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

        </div>
        {activeView && <SidebarAccounts view="customer" enabled={primary?.memberEnabled ?? false} connected={primary?.memberConnected ?? false} onSettings={() => setSettingsOpen(true)} />}
      </aside>

      <section ref={mapSection} className={cn("absolute inset-0 z-40 min-h-0 bg-paper lg:relative lg:inset-auto lg:z-auto lg:block lg:h-full lg:flex-1", !mobileMap && "hidden")} aria-label="Map of nearby offers">
        <Button variant="outline" className="absolute right-3 top-3 z-[110] bg-paper lg:hidden" onClick={() => { setMobileMap(false); setSelected(null); }}>Back to offers</Button>
        {activeView && <CityMap className="absolute inset-0" ringCenter={you} radius={metres} viewKey="customer" radiusLabel={milesLabel(radius)} radiusMaxViewDistance={3600} you={you} maxZoomOut={CUSTOMER_MAX_ZOOM_OUT}
          paused={!prefs || editingPrefs || settingsOpen || catalogueScrolling || (window.innerWidth < 1024 && !mobileMap)}
          onRadiusChange={(m) => setRadius(Math.min(5, Math.max(0.1, m / MILE)))} onRadiusCommit={(m) => setRadius(Math.round(Math.min(5, Math.max(0.1, m / MILE)) * 20) / 20)}
          traffic={{ day: dayType(), hour: hourNow() }}
          markers={customerMapMarkers([...placeMarkers, ...markers], you, metres, metres)} onSelect={(id) => { if (id.startsWith('place:')) { setSelected(null); setPlaceId((cur) => (cur === id.slice(6) ? null : id.slice(6))); } else if (id.startsWith('shop:')) selectShop(id.slice(5)); else { setPlaceId(null); if (selected === id) setSelected(null); else openOffer(id); } }} route={route?.points ?? null} routeLegs={route?.legs ?? null} routePanel>
          <AnimatePresence>{shopsLoading && <MapProgress key="map-progress" label="Updating nearby merchants" />}</AnimatePresence>
          <AnimatePresence>{openPlace && !active && <PlacePanel key={openPlace.id} place={openPlace} research={researchById.get(openPlace.id)} onClose={() => setPlaceId(null)} />}</AnimatePresence>
          <AnimatePresence>
            {recommend && tab === 'offers' && activeView && !active && !openPlace && recommended.length > 0 && <OfferCarousel key="recommendations" rows={recommended} photos={recommendedPhotos} partnerFor={partnerFor} paused={!prefs || editingPrefs || settingsOpen || (window.innerWidth < 1024 && !mobileMap)} onOpen={openOffer} onAdd={addFromCard} onHighlight={setHoveredCard}
              quickItem={(row) => pickupFor(row, server.get(row.server?.merchantId ?? '__none'), pickupOrders) ? undefined : quickCartItem(row)} />}
          </AnimatePresence>
          <AnimatePresence>{previewRow && <OfferPreview key="preview" row={previewRow} photo={rowPhotos.get(previewRow.id)} top={preview!.top} now={now} benefits={benefits} partner={partnerFor(previewRow.merchant)} />}</AnimatePresence>
          <AnimatePresence>
            {active && route && (
              <StorePanel key={active.id} row={active} photo={rowPhotos.get(active.id)} walk={route} travelMode={travelMode} onTravelMode={setTravelMode} ask={ask} benefits={benefits} partner={partnerFor(active.merchant)} research={researchById.get(active.server?.merchantId ?? active.id.replace(/^demo:/, ''))} onClose={() => setSelected(null)}
                pickup={pickupFor(active, server.get(active.server?.merchantId ?? '__none'), pickupOrders, primary?.sampleCheckoutEnabled)} savedCart={carts[active.id]}
                onSaveCart={(quantities) => { if (Object.keys(quantities).length) setCarts((current) => ({ ...current, [active.id]: quantities })); else removeCart(active.id); showActivityCart(); }} onOrdered={() => setTab('activity')} />
            )}
          </AnimatePresence>
        </CityMap>}
      </section>
    </div>
  );
}


/**
 * The offer list. Rows never change size; hovering or focusing one reports it (with its position)
 * so the page can show a larger preview beside the list and highlight the place on the map.
 */
function SidebarTabs({ tab, onTab, activeCount }: { tab: 'offers' | 'activity'; onTab: (t: 'offers' | 'activity') => void; activeCount: number }) {
  return (
    <div className="flex items-center gap-5" role="tablist" aria-label="Sidebar">
      {([['offers', 'Offers'], ['activity', 'Activity']] as const).map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => onTab(id)}
          className={cn('relative flex h-10 items-center justify-center gap-2 border-b-2 px-1 text-[13px] font-medium transition-colors',
            tab === id ? 'border-ink text-ink' : 'border-transparent text-slate hover:text-ink')}>
          {label}
          {id === 'activity' && activeCount > 0 && <span className="grid size-5 place-items-center rounded-full bg-ink text-[11px] text-paper tnum" aria-label={`${activeCount} active`}>{activeCount}</span>}
        </button>
      ))}
    </div>
  );
}

type LocalOrder = { id: string; merchant: string; item: string; amount: number; saved: number; at: number };

/** Everything about the customer rather than the neighborhood's offers, as one connected page. */
const ACTIVITY_CARTS = 'pulse.activity-carts';
type Quantities = Record<string, number>;
const cartItemKey = (item: MenuLine) => item.offerId ?? item.name;
const cartPrice = (row: Row, item: MenuLine) => item.sale ?? discounted(item.price, row.discount);
const offerDiscountLabel = (discount: number) => discount > 0 ? `${discount}% off` : 'Fixed price';

function readActivityCarts(): Record<string, Quantities> {
  try {
    const value = JSON.parse(localStorage.getItem(ACTIVITY_CARTS) ?? '{}');
    return Object.fromEntries(Object.entries(value).flatMap(([id, items]) => {
      if (!items || typeof items !== 'object' || Array.isArray(items)) return [];
      const entries = Object.entries(items).filter(([, n]) => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 50);
      return entries.length ? [[id, Object.fromEntries(entries)]] : [];
    }));
  } catch { return {}; }
}

function availableCartLines(row: Row, quantities: Quantities) {
  const lines = Object.entries(quantities).filter(([, n]) => n > 0).map(([id, quantity]) => {
    const item = row.menu.find((candidate) => candidate.deal && cartItemKey(candidate) === id);
    return item && Number.isInteger(quantity) && quantity <= Math.min(50, item.available ?? row.available) && (!row.server || item.offerId)
      ? { item, quantity, price: cartPrice(row, item) } : null;
  });
  return lines.every((line) => line !== null) ? lines : [];
}

function ActivityCart({ carts, rows, placing, onPlace, onEdit, onRemove, onBrowse, hasOrder, sampleCheckout = false }: {
  sampleCheckout?: boolean; carts: Record<string, Quantities>; rows: Row[]; placing: string | null; onPlace: (row: Row, quantities: Quantities) => void;
  onEdit: (id: string) => void; onRemove: (id: string) => void; onBrowse: () => void; hasOrder: (row: Row) => boolean;
}) {
  const groups = Object.entries(carts);
  const count = groups.flatMap(([, quantities]) => Object.values(quantities)).reduce((sum, quantity) => sum + quantity, 0);
  return <section aria-label="Cart" className="space-y-3">
    <header className="flex items-center gap-3 px-1">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink text-paper"><ShoppingBag className="size-4" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[19px] leading-tight font-semibold tracking-[-0.025em] text-ink">Your cart</h2>
        <p className="text-[12px] text-slate">Items are only reserved when you place an order.</p>
      </div>
      <span className="shrink-0 rounded-full border border-rule bg-paper px-2.5 py-1 text-[11px] font-medium text-graphite tnum">{count} {count === 1 ? 'item' : 'items'}</span>
    </header>
    {groups.length === 0 && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-paper p-4">
      <div><p className="text-[14px] font-semibold text-ink">Your cart is empty.</p><p className="text-[12px] text-slate">Add an offer to review it here.</p></div>
      <Button variant="outline" size="sm" onClick={onBrowse}>Explore offers <ArrowRight aria-hidden /></Button>
    </div>}
    {groups.map(([id, quantities]) => {
      const row = rows.find((offer) => offer.id === id);
      const lines = row ? availableCartLines(row, quantities) : [];
      const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
      const savings = lines.reduce((sum, { item, quantity, price }) => sum + Math.max(0, item.price - price) * quantity, 0);
      const alreadyOrdered = Boolean(row && hasOrder(row));
      return <article key={id} className="overflow-hidden rounded-xl border border-rule bg-paper shadow-lift">
        <header className="flex items-center justify-between gap-2 px-4 py-2.5">
          <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">{row?.merchant ?? 'Unavailable offer'}</h3>
          {row && <Button variant="ghost" size="sm" disabled={placing !== null} onClick={() => onEdit(id)}>{alreadyOrdered ? 'View order' : 'Edit items'}</Button>}
        </header>
        {lines.length ? <ul className="divide-y divide-rule border-y border-rule px-4 text-[13px] text-ink">{lines.map(({ item, quantity, price }) =>
          <li key={cartItemKey(item)} className="flex justify-between gap-3 py-2.5"><span>{quantity} × {item.name}</span><span className="shrink-0 font-medium tnum">{money(price * quantity)}</span></li>)}</ul>
          : <p className="border-y border-rule px-4 py-3 text-[13px] text-slate">Some items are no longer available. Edit or remove this cart.</p>}
        <footer className="space-y-2.5 bg-mist/50 px-4 py-3">
          {lines.length > 0 && <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-ink">
            <span className="text-[13px] font-medium">Items subtotal {savings > 0 && <span className="ml-1 text-[12px] font-normal text-slate">· You save {money(savings)}</span>}</span>
            <strong className="text-[17px] font-semibold tnum">{money(total)}</strong>
          </div>}
          {sampleCheckout && row && !row.server && <p className="text-[12px] text-slate">Test payment only. No charge or order is sent to the shop.</p>}
          {alreadyOrdered && <p className="text-[13px] text-slate">Finish or release your existing order before placing another.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" size="sm" className="text-slate" disabled={placing !== null} onClick={() => onRemove(id)}>Remove cart</Button>
            {row && <StatefulButton className="ml-auto h-10 min-w-32" loading={placing === id} disabled={!lines.length || alreadyOrdered || placing !== null} onClick={() => onPlace(row, quantities)}>
              {placing === id ? 'Placing order…' : 'Place order'}
            </StatefulButton>}
          </div>
        </footer>
      </article>;
    })}
  </section>;
}

function ActivityView({ now, onBrowse, cart, sampleOrder, claims, held, onOpenHeld, onRelease, approaches, shops, benefits, local, points, revision, partners, needsConnect, canConnect, onConnect, offerAt, onOpenOffer, connected, pointsLoading, pointsError }: {
  cart?: React.ReactNode; sampleOrder?: ServerState['sampleOrder']; connected: boolean; pointsLoading: boolean; pointsError: string | null;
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
    ...serverRows.map((t, i) => ({ id: `s${i}`, merchant: t.merchant, item: t.item, amount: t.amount, saved: t.savings ?? 0, at: t.completedAt ?? now, card: cardLabel(t) })),
    ...local.map((t) => ({ id: t.id, merchant: t.merchant, item: t.item, amount: t.amount, saved: t.saved, at: t.at, card: null as string | null })),
  ].sort((a, b) => b.at - a.at);
  const saved = orders.reduce((sum, o) => sum + o.saved, 0);
  const activeCount = claims.length + held.length + Number(Boolean(sampleOrder));
  // Perks: Bilt benefits and nearby partners, one list. A perk at a place with a live offer links to it.
  const perks = [
    ...partners.slice(0, 6).map((p) => ({ key: `p:${p.name}`, title: p.name, detail: earnLine(p), note: termsOf(p), merchant: p.name, tag: p.multiplier ? `${p.multiplier}x` : 'Partner' })),
    ...benefits.filter((b) => b.dining).map((b) => ({ key: `b:${b.title}`, title: b.title, detail: b.description, note: b.ends ?? null, merchant: b.title.split(':')[0], tag: null as string | null })),
  ];

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-mist/60 p-4">
      <section className="overflow-hidden rounded-2xl bg-ink text-paper" aria-label="Your Bilt rewards">
        <div className="flex flex-wrap items-end justify-between gap-4 p-5">
          <div className="min-w-0 max-w-full">
            <p className="text-[12.5px] text-fog">Bilt Points</p>
            <p className="text-[34px] leading-none font-bold tracking-[-0.03em] tnum">{points === null ? '–' : points.toLocaleString()}</p>
            {points === null && <p className="mt-1 text-[12px] text-fog">{connected ? pointsLoading ? 'Loading your Bilt points…' : pointsError ?? 'Your points balance is unavailable. Refresh to try again.' : 'Connect Bilt to see your points balance'}</p>}
          </div>
          <dl className="flex gap-6 text-right">
            <div><dt className="text-[12px] text-fog">Saved on recent orders</dt><dd className="text-[17px] font-semibold tnum">{money(saved)}</dd></div>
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

      {cart}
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
            {sampleOrder && <SampleCheckoutCard key={sampleOrder.id} order={sampleOrder} />}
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
                  <span className="text-[12.5px] text-slate">{o.merchant}, {time.format(o.at)}{o.card ? `. ${o.card}` : ''}</span>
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


type CarouselRow = Row & { walk: Trip };

function carouselIndex(ids: string[], current: string) {
  return Math.max(0, ids.indexOf(current));
}

function quickCartItem(row: Pick<Row, 'menu' | 'headline' | 'available'>) {
  return row.available > 0 ? row.menu.find((item) => item.deal && item.name === row.headline && (item.available ?? row.available) > 0) : undefined;
}

function OfferCarousel({ rows, photos, partnerFor, onOpen, onHighlight, paused, quickItem, onAdd }: { rows: CarouselRow[]; photos?: Map<string, string>; partnerFor: (name: string) => Partner | null; onOpen: (id: string) => void; onAdd: (row: Row, item: MenuLine) => void; onHighlight: (id: string | null) => void; paused: boolean; quickItem: (row: Row) => MenuLine | undefined }) {
  const reducedMotion = useReducedMotion();
  const present = useIsPresent();
  const [focused, setFocused] = useState(false);
  const [pointerInside, setPointerInside] = useState(false);
  const [selection, setSelection] = useState({ id: rows[0]?.id ?? '', turn: 0 });
  const [direction, setDirection] = useState(-1);
  const ids = rows.map((row) => row.id);
  const n = rows.length;
  const index = carouselIndex(ids, selection.id);
  const top = rows[index];
  const next = rows[(index + 1) % n];
  useEffect(() => {
    if (top && top.id !== selection.id) setSelection((current) => ({ ...current, id: top.id }));
  }, [top?.id, selection.id]);
  useEffect(() => { onHighlight(present && (pointerInside || focused) ? top?.id ?? null : null); }, [top?.id, present, pointerInside, focused, onHighlight]);
  useEffect(() => () => onHighlight(null), [onHighlight]);
  const deal = (dir: number) => {
    if (n < 2) return;
    setDirection(dir);
    setSelection((current) => {
      const at = carouselIndex(ids, current.id);
      return { id: rows[(at + (dir < 0 ? 1 : -1) + n) % n].id, turn: current.turn + 1 };
    });
  };
  if (!top) return null;
  const item = quickItem(top);
  const addToCart = item ? () => onAdd(top, item) : undefined;
  return (
    <motion.section id="recommended-promotions" aria-label="Recommended promotions" aria-hidden={!present} inert={!present}
      initial={reducedMotion ? false : { opacity: 0, x: 24, y: -8, scale: 0.96 }}
      animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
      exit={reducedMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: 16, y: -6, scale: 0.98, transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] } }}
      transition={reducedMotion ? { duration: 0 } : { type: 'spring', bounce: 0, duration: 0.3 }}
      style={{ transformOrigin: 'top right', pointerEvents: present ? 'auto' : 'none' }}
      className="absolute top-16 right-4 left-4 z-[310] sm:left-auto sm:top-4 sm:w-[500px] sm:max-w-[calc(100%-2rem)]"
      onPointerEnter={() => { setPointerInside(true); onHighlight(top.id); }}
      onPointerLeave={(event) => { setPointerInside(false); if (!event.currentTarget.contains(document.activeElement)) onHighlight(null); }}
      onFocusCapture={() => { setFocused(true); onHighlight(top.id); }}
      onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setFocused(false); onHighlight(null); } }}>
      <div className="relative h-[540px] max-h-[calc(100dvh-12rem)] min-h-[180px]">
        {n > 1 && (
          <div className="absolute inset-0 translate-y-3 scale-[0.95] overflow-hidden rounded-2xl bg-paper opacity-80 shadow-lift ring-1 ring-rule" aria-hidden>
            <CardFace row={next} photo={photos?.get(next.id)} partner={partnerFor(next.merchant)} />
          </div>
        )}
        <AnimatePresence initial={false} custom={top.id === selection.id ? direction : 0}>
          <SwipeCard key={`${top.id}-${selection.turn}`} skipEntrance={top.id !== selection.id} row={top} photo={photos?.get(top.id)} total={n} paused={paused || focused || !present} onTimeout={() => deal(-1)}
          onFling={deal} onAdd={addToCart} onOpen={() => onOpen(top.id)} partner={partnerFor(top.merchant)} />
        </AnimatePresence>
      </div>
    </motion.section>
  );
}

function SwipeCard({ row, photo, partner, total, paused, onTimeout, onFling, onAdd, onOpen, skipEntrance = false }: {
  skipEntrance?: boolean;
  row: CarouselRow; photo?: string; partner: Partner | null; total: number; paused: boolean; onTimeout: () => void; onFling: (dir: number) => void; onAdd?: () => void; onOpen: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const present = useIsPresent();
  const reducedMotion = useReducedMotion();
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-320, 0, 320], [-14, 0, 14]);
  const moved = useRef(false);
  return (
    <motion.div
      className="absolute inset-0 cursor-grab touch-pan-y rounded-3xl select-none active:cursor-grabbing"
      style={{ x, rotate }}
      initial={skipEntrance || reducedMotion ? false : { scale: 0.95, y: 12, opacity: 0.8 }}
      animate={{ scale: 1, y: 0, opacity: 1, transition: { type: 'spring', stiffness: 420, damping: 30 } }}
      variants={{ exit: (dir: number) => ({ x: dir * 560, rotate: dir * 24, opacity: 0, transition: { duration: dir === 0 || reducedMotion ? 0 : 0.25 } }) }}
      exit="exit"
      drag={present && (total > 1 || onAdd) ? 'x' : false}
      dragSnapToOrigin
      dragElastic={0.9}
      onPointerCancel={() => { setDragging(false); moved.current = false; x.set(0); }}
      onDragStart={() => { setDragging(true); moved.current = true; }}
      onDragEnd={(_, info) => {
        setDragging(false);
        const flung = Math.abs(info.offset.x) > 110 || Math.abs(info.velocity.x) > 650;
        if (present && flung) {
          const direction = (Math.abs(info.offset.x) > 110 ? info.offset.x : info.velocity.x) < 0 ? -1 : 1;
          if (direction > 0 && onAdd) onAdd(); else onFling(direction);
        }
        setTimeout(() => { moved.current = false; }, 0);
      }}
      onTap={() => { if (present && !moved.current) onOpen(); }}
      role="button" tabIndex={present ? 0 : -1} aria-label={`${row.merchant}, ${offerDiscountLabel(row.discount)}. ${onAdd ? 'Swipe right to add to cart. ' : ''}Press Enter to open.`}
      onKeyDown={(e) => {
        if (!present) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); onFling(-1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); if (!e.repeat) { if (onAdd) onAdd(); else onFling(1); } }
      }}
    >
      <BackgroundGradient containerClassName="h-full" className="h-full overflow-hidden rounded-[22px] bg-white" animate={present}>
      <CardFace row={row} photo={photo} partner={partner} />
      </BackgroundGradient>
      <svg className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible" aria-hidden="true" fill="none">
        <rect x="2" y="2" rx="22" pathLength="100" stroke="black" strokeWidth="3" strokeLinecap="round" strokeDasharray="100" strokeDashoffset={100}
          style={{ width: 'calc(100% - 4px)', height: 'calc(100% - 4px)', animation: reducedMotion || total < 2 ? undefined : 'pulse-perimeter 10000ms linear forwards', animationPlayState: paused || dragging ? 'paused' : 'running' }}
          onAnimationEnd={() => { if (present && total > 1 && !reducedMotion) onTimeout(); }} />
      </svg>
    </motion.div>
  );
}

function CardFace({ row, photo, partner }: { row: CarouselRow; photo?: string; partner: Partner | null }) {
  return (
    <div className="pointer-events-none flex h-full flex-col">
      <div className="h-[45%] min-h-0 w-full shrink-0 overflow-hidden"><OfferThumbnail row={row} photo={photo} /></div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[24px] leading-tight font-bold tracking-[-0.03em] text-ink">{row.merchant}</p>
          {partner?.diningPartner && <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-mist px-2 py-1 text-[11px] font-semibold text-ink"><BiltMark className="size-4 rounded-sm text-[8px]" />Bilt partner</span>}
        </div>
        <p className="mt-0.5 truncate text-[16px] text-graphite">{row.headline}</p>
        <div className="mt-auto flex items-baseline gap-3 text-[13px] tnum">
          <span className="text-[30px] leading-none font-bold tracking-[-0.035em] text-ink">{offerDiscountLabel(row.discount)}</span>
          <span className="text-[14px] text-slate">from {money(row.fromPrice)}</span>
          <span className="ml-auto text-[14px] text-slate">{tripLabel(row.walk, mins(row.walk.seconds))}</span>
        </div>
      </div>
    </div>
  );
}

function OfferCatalogue({ rows, photos, selected, preview, benefits, fresh, onOpen, onScroll, onPreview, onHighlight, partnerFor }: {
  partnerFor: (name: string) => Partner | null;
  onHighlight: (id: string | null) => void;
  rows: (Row & { walk: Trip })[]; photos?: Map<string, string>; selected: string | null; preview: string | null; benefits: MemberOffer[];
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
      <ul onScroll={() => { onScroll(); show(null, undefined, 0); onHighlight(null); }} onPointerLeave={() => { show(null, undefined, 140); onHighlight(null); }}
      className="min-h-0 flex-1 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain bg-mist/55 px-3 py-3 [overflow-anchor:none] sm:px-4" aria-label="Nearby offers">
      {rows.map((row) => {
        const on = row.id === preview || row.id === selected;
        const benefit = benefitFor(benefits, row.merchant);
        const partner = partnerFor(row.merchant);
        return (
          <li key={row.id} data-offer-id={row.id}>
            <motion.button type="button" onClick={() => onOpen(row.id)} aria-pressed={row.id === selected}
              data-partner={Boolean(partner?.diningPartner)} whileTap={partner?.diningPartner ? { scale: 0.995 } : undefined}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') { onHighlight(row.id); show(row.id, e.currentTarget); } }}
              onFocus={(e) => { onHighlight(row.id); show(row.id, e.currentTarget, 0); }} onBlur={() => { onHighlight(null); show(null, undefined, 120); }}
              data-on={on}
              className="offer-row group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2.5 rounded-xl! border border-rule bg-paper p-2.5 text-left text-ink focus-visible:outline-offset-2 sm:gap-x-3 sm:p-3">
              <span className="size-14 self-center overflow-hidden rounded-md bg-mist ring-1 ring-black/5 sm:size-[4.25rem]"><OfferThumbnail row={row} photo={photos?.get(row.id)} /></span>
              <span className="min-w-0 self-center">
                <span className="block truncate text-[15px] leading-tight font-semibold tracking-[-0.02em] sm:text-[16px]">{row.merchant}</span>
                <span className="mt-0.5 block truncate text-[12.5px] text-slate group-data-[partner=true]:text-[#c9c9cd] sm:text-[13px]">{row.headline}</span>
                <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-tight text-slate group-data-[partner=true]:text-[#c9c9cd] sm:text-[12px]">
                  <span className="rounded-sm bg-mist px-1.5 py-0.5 font-semibold text-ink group-data-[partner=true]:bg-white/12 group-data-[partner=true]:text-paper">{offerDiscountLabel(row.discount)}</span>
                  <span>{tripLabel(row.walk, mins(row.walk.seconds))}</span>
                  {partner?.diningPartner ? <span className="inline-flex items-center gap-1 rounded-sm border border-white/25 px-1.5 py-0.5 font-medium text-paper"><BiltMark className="size-3.5 rounded-sm bg-paper text-[7px] text-ink" />{partner.multiplier ? `${partner.multiplier}× Bilt points` : 'Bilt rewards'}</span> : benefit && <span>Bilt benefit</span>}
                  {fresh(row.id) && <span>New nearby</span>}
                </span>
              </span>
              <span className="flex items-center gap-1 pt-0.5 text-[14px] leading-tight font-semibold tnum sm:gap-2 sm:text-[15px]">
                {money(row.fromPrice)}<ChevronRight aria-hidden className="hidden size-3.5 text-slate group-hover:text-ink group-data-[partner=true]:text-[#c9c9cd] sm:block motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
              </span>
            </motion.button>
          </li>
        );
      })}
    </ul>
  );
}

/** Larger look at the hovered offer, beside the list over the map. Read-only; the row itself is the button. */
/** A Bilt merchant from the MCP directory with no Pulse offer right now: what Bilt knows about it. */
function PlacePanel({ place, research, onClose }: { place: Partner; research?: ResearchedShop; onClose: () => void }) {
  const terms = termsOf(place);
  const googleMapsUrl = research?.googleMapsUrl;
  const reviewsUrl = googleMapsUrl ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${place.address ?? 'New York'}`)}`;
  return (
    <motion.aside
      initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16, transition: { duration: 0.12 } }} transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      className={cn('absolute top-4 right-4 z-[200] max-h-[calc(100%-2rem)] w-[380px] max-w-[calc(100%-2rem)] overflow-y-auto rounded-2xl bg-paper shadow-sheet ring-1', place.diningPartner ? 'ring-2 ring-ink' : 'ring-rule')}
      role="dialog" aria-label={place.name} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
      <div className="flex items-start justify-between gap-3 p-5 pb-3">
        <div className="min-w-0">
          <h2 className="text-[22px] leading-tight font-bold tracking-[-0.02em] text-ink">{place.name}</h2>
          <p className="mt-1 text-[13px] text-slate">{[place.cuisine ?? place.category, place.priceRange, place.address].filter(Boolean).join(', ')}</p>
          {place.rating !== null && <p className="mt-1.5 flex items-center gap-1 text-[13px] text-ink tnum"><Star className="size-3.5 fill-ink" />{place.rating.toFixed(1)} <span className="text-slate">on Bilt</span></p>}
        </div>
        {place.diningPartner && <BiltMark label="Bilt partner" className="ml-auto" />}
        <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-md text-slate hover:bg-mist hover:text-ink"><X className="size-[18px]" /></button>
      </div>
      {place.diningPartner && (
        <p className="mx-5 rounded-xl bg-ink px-3.5 py-2.5 text-[13px] text-paper">
          <span className="font-semibold">Bilt partner.</span> {earnLine(place)}.
          {terms && <span className="mt-1 block text-[11.5px] text-fog">{terms}</span>}
        </p>
      )}
      {place.description && <p className="mx-5 mt-3 text-[13px] leading-relaxed text-graphite">{place.description}</p>}
      {Boolean(research?.menu.some((item) => item.photo)) && <section className="mx-5 mt-4" aria-label="Menu photos">
        <h3 className="text-[14px] font-semibold">Menu photos</h3>
        <div className="mt-2 grid grid-cols-2 gap-2">{research!.menu.filter((item) => item.photo).slice(0, 8).map((item) => <a key={item.name} href={item.imageSource ?? item.source} target="_blank" rel="noopener noreferrer">
          <img src={item.photo!} alt={item.name} loading="lazy" className="aspect-square w-full rounded-lg object-cover" /><span className="mt-1 block text-[12px]">{item.name}</span>
        </a>)}</div>
      </section>}
      <section className="mx-5 mt-4" aria-label="Reviews">
        <h3 className="text-[14px] font-semibold">Reviews</h3>
        {research?.reviews.map((review, index) => <blockquote key={`${review.source}:${index}`} className="mt-2 border-l border-rule pl-3 text-[12.5px] text-slate">
          <p>{review.text}</p><a href={review.source} target="_blank" rel="noopener noreferrer" className="mt-1 block underline">{review.author ?? 'Read review'}{review.rating ? ` · ${review.rating}/5` : ''}</a>
        </blockquote>)}
        <a href={reviewsUrl} target="_blank" rel="noopener noreferrer" className="mt-2 block text-[13px] underline">Read reviews on Google Maps</a>
      </section>
      <p className="mx-5 mt-3 rounded-lg bg-mist px-3 py-2 text-[12.5px] text-slate">Browse offers and explore the menu.</p>
      <div className="flex gap-2 p-5 pt-4">
        {googleMapsUrl && <Button asChild variant="outline" className="h-10 flex-1"><a href={googleMapsUrl} target="_blank" rel="noopener noreferrer">Google Maps</a></Button>}
        {place.lat !== null && place.lng !== null && <DirectionsButton lat={place.lat} lng={place.lng} className="h-10 flex-1" />}
        {place.website && <Button asChild variant="outline" className="h-10 flex-1"><a href={place.website.startsWith('http') ? place.website : `https://${place.website}`} target="_blank" rel="noopener noreferrer"><Globe className="size-4" />Website</a></Button>}
      </div>
    </motion.aside>
  );
}

function OfferPreview({ row, photo, top, now, benefits, partner }: { row: Row & { walk: Trip }; photo?: string; top: number; now: number; benefits: MemberOffer[]; partner: Partner | null }) {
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
        <OfferThumbnail row={row} photo={photo} />
        <span className="absolute bottom-3 left-3 rounded-md bg-ink px-2 py-1 text-[14px] font-bold text-paper tnum">{offerDiscountLabel(row.discount)}</span>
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
          <div><dt>{row.walk.kind === 'walk' ? 'Walk' : row.walk.kind === 'bike' ? 'Bike' : 'Trip'}</dt><dd className="text-[15px] font-semibold text-ink tnum">{mins(row.walk.seconds)} min</dd></div>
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

function OfferThumbnail({ row, photo }: { row: Pick<Row, 'id' | 'merchant' | 'headline' | 'category' | 'server' | 'photo'> & { menu?: MenuLine[] }; photo?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (row.photo && failed !== row.photo && /^\/menu-images\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(row.photo)) return <img src={row.photo} alt={row.headline} loading="lazy" onError={() => setFailed(row.photo!)} className="size-full object-cover" />;
  return <Photo id={photo ?? offerPhoto(row)} alt={`${row.headline} at ${row.merchant}`} className="size-full" />;
}





/** A reservation held by the Pulse server: finish it (demo) or open checkout (staging). */
function ClaimCard({ merchantId, state, now, onCheckout }: { merchantId: string; state: ServerState; now: number; onCheckout: () => void }) {
  const claim = state.claim!;
  const name = state.merchantLocation?.name ?? merchantLocations[merchantId]?.name;
  return <div className="flex items-center gap-3 rounded-[2px] bg-ink p-3 text-paper">
    <div className="min-w-0 flex-1">
      <p className="text-[12.5px] text-fog">{claim.status === 'checkout' ? 'Bilt checkout pending' : `Held for ${Math.max(0, Math.ceil((claim.expires - now) / 60000))} min`}</p>
      <p className="truncate text-[14px] font-semibold">{name}</p>
    </div>
    <Button size="sm" className="bg-paper text-ink hover:bg-mist" onClick={onCheckout}>View order</Button>
  </div>;
}


type PanelTab = 'offer' | 'reviews' | 'info';

type OrderLine = { name: string; price: number; quantity: number };

function orderName(lines?: OrderLine[]) {
  return lines?.map(({ name, quantity }) => quantity > 1 ? `${quantity} × ${cleanName(name)}` : cleanName(name)).join(', ');
}

function followCheckoutRedirect(redirect: string) {
  const url = new URL(redirect);
  if (url.origin !== 'https://staging.biltrewards.com' || !url.pathname.startsWith('/checkout/')) throw new Error('Bilt did not provide a valid checkout link.');
  location.assign(url.href);
}

function SampleCheckoutCard({ order }: { order: NonNullable<ServerState['sampleOrder']> }) {
  const [checking, setChecking] = useState(false);
  async function check() {
    setChecking(true);
    try {
      const result = await request<{ redirect: string | null; checkoutStatus: string }>('checkout/sample/check', { id: order.id });
      if (result.redirect) { followCheckoutRedirect(result.redirect); return; }
      await refresh();
      notify(result.checkoutStatus === 'completed' ? 'Payment verified by Bilt.' : result.checkoutStatus === 'released' ? 'Checkout ended without a payment.' : 'Bilt has not confirmed payment yet.');
    } catch (error) { notify(error instanceof Error ? error.message : 'Could not check Bilt payment.', true); }
    finally { setChecking(false); }
  }
  return <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rule bg-paper p-3">
    <div><strong className="text-[14px] text-ink">{order.merchant}</strong><p className="text-[12px] text-slate">Test payment · {money(order.order.total)} · Not sent to the shop</p></div>
    <Button size="sm" disabled={checking} onClick={() => void check()}>{checking ? 'Checking…' : order.status === 'held' ? 'Open Bilt checkout' : 'Check payment status'}</Button>
  </div>;
}

async function payWithBilt(merchantId: string, id: string, path: 'checkout/open' | 'checkout/status') {
  const data = await act<ServerState & { redirect?: string; checkoutStatus?: string }>(path, { id }, merchantId);
  if (data.redirect) followCheckoutRedirect(data.redirect);
  if (data.checkoutStatus === 'released') throw new Error('This checkout ended. Reserve your cart again.');
  return data.checkoutStatus === 'completed' || data.claim?.status === 'completed';
}

type Pickup = { id: string; item: string; lines?: OrderLine[]; price: number; expires: number; confirm: () => Promise<boolean>; phase: 'local' | 'demo' | 'payment' | 'checkout' } | null;

/** What the customer is on their way to collect at this place, if anything. */
function pickupFor(row: Row, state: ServerState | null, localOrders: PickupOrder[] = [], sampleCheckout = false): Pickup {
  if (row.server && state?.claim && state.claim.status !== 'completed') {
    const claim = state.claim;
    const offer = state.offer;
    return {
      id: claim.id, lines: claim.order?.lines, item: orderName(claim.order?.lines) ?? (offer ? cleanName(offer.name) : 'Your item'), price: claim.order?.total ?? offer?.price ?? row.fromPrice, expires: claim.expires,
      phase: claim.status === 'checkout' ? 'checkout' : state.checkoutEnabled || state.mode === 'staging' ? 'payment' : 'demo',
      confirm: async () => {
        const merchantId = row.server!.merchantId;
        if (state.mode === 'demo' && !state.checkoutEnabled && claim.status !== 'checkout') { await act('claims/demo-complete', { id: claim.id }, merchantId); return true; }
        const completed = await payWithBilt(merchantId, claim.id, claim.status === 'checkout' ? 'checkout/status' : 'checkout/open');
        if (completed) updatePickupOrder(claim.id, { status: 'paid' });
        return completed;
      },
    };
  }
  if (!row.server) {
    const order = localOrders.find((order) => order.id.startsWith('local:') && order.merchantId === row.id.replace(/^demo:/, '')
      && isOwnPickup(order) && pickupStatus(order) === 'reserved');
    if (order) return { id: order.id, item: order.item, price: order.total, expires: order.expires, phase: sampleCheckout ? 'payment' : 'local',
      confirm: async () => {
        const current = getPickupOrders().find((item) => item.id === order.id);
        if (!current || !isOwnPickup(current)) throw new Error('This order is no longer available.');
        if (current.status === 'paid' || current.status === 'collected') return true;
        if (pickupStatus(current) !== 'reserved') throw new Error('This order is no longer available.');
        if (sampleCheckout) {
          const name = current.item.length <= 120 ? current.item : 'Sample cart';
          const result = await request<{ redirect: string | null }>('checkout/sample/open', { merchant: current.merchant,
            items: [{ name, price: current.total, original: current.original ?? current.total, quantity: 1 }] });
          updatePickupOrder(current.id, { status: 'cancelled' });
          if (result.redirect) followCheckoutRedirect(result.redirect);
          else void refresh();
          return false;
        }
        updatePickupOrder(order.id, { status: 'paid' });
        return true;
      } };
  }
  return null;
}

function StorePanel({ row, photo, walk, travelMode, onTravelMode, ask, benefits, partner, research, onClose, pickup, savedCart, onSaveCart, onOrdered }: { row: Row; photo?: string; walk: Trip; travelMode: TravelMode; onTravelMode: (mode: TravelMode) => void; ask: Ask; benefits: MemberOffer[]; partner: Partner | null; research?: ResearchedShop; onClose: () => void; pickup: Pickup; savedCart?: Quantities; onSaveCart?: (quantities: Quantities) => void; onOrdered?: () => void }) {
  const deals = row.menu.filter((m) => m.deal);
  const [tab, setTab] = useState<PanelTab>('offer');
  const seenPhotos = new Set<string>();
  const itemImages = new Map<MenuLine, string>();
  let prevItemPhoto: string | null = null;
  for (const item of deals) {
    if (item.photo && !seenPhotos.has(item.photo)) {
      seenPhotos.add(item.photo);
      itemImages.set(item, item.photo);
      prevItemPhoto = item.photo;
      continue;
    }
    const candidates = offerPhotoCandidates({ id: `${row.id}:${item.name}`, headline: item.name, category: row.category });
    const chosen = candidates.find((k) => !seenPhotos.has(k)) ?? candidates.find((k) => k !== prevItemPhoto) ?? candidates[0];
    if (chosen) {
      seenPhotos.add(chosen);
      itemImages.set(item, chosen);
      prevItemPhoto = chosen;
    }
  }
  const [quantities, setQuantities] = useState<Quantities>(savedCart ?? {});
  const draft = Object.fromEntries(deals.flatMap((item) => {
    const id = cartItemKey(item);
    const quantity = Math.min(quantities[id] ?? 0, item.available ?? row.available);
    return quantity > 0 ? [[id, quantity]] : [];
  }));
  const canSave = Object.keys(draft).length > 0;
  const soldOut = row.available <= 0;
  const slower = walk.crowdSeconds > 45;
  const benefit = benefitFor(benefits, row.merchant);

  return (
    <motion.aside
      initial={{ opacity: 0, transform: 'translateX(24px)' }} animate={{ opacity: 1, transform: 'translateX(0)' }} exit={{ opacity: 0, transform: 'translateX(16px)', transition: { duration: 0.14 } }} transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className={cn('absolute inset-x-3 top-3 bottom-3 z-[100] flex origin-right flex-col overflow-hidden rounded-2xl bg-paper shadow-sheet ring-1 sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-4 sm:w-[500px] sm:max-w-[calc(100%-2rem)] lg:w-[min(500px,62%)]', partner?.diningPartner ? 'ring-2 ring-ink' : 'ring-rule')}
      role="dialog" aria-label={row.merchant} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}
    >
      <div className="h-[min(23dvh,14rem)] w-full shrink-0 overflow-hidden"><OfferThumbnail row={row} photo={photo} /></div>

      <header className="shrink-0 px-5 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {row.server?.logo && <span className="mb-2 block size-10 rounded-md bg-cover bg-center ring-1 ring-rule" style={{ backgroundImage: `url(${row.server.logo})` }} aria-hidden />}
            <h2 className="text-[32px] leading-[1.05] font-bold tracking-[-0.03em]">{row.merchant}</h2>
            <p className="mt-1.5 text-[13px] text-slate">{row.category}, {row.address}</p>
          </div>
          {partner?.diningPartner && <BiltMark label="Bilt partner" className="ml-auto" />}
          <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-md text-slate hover:bg-mist hover:text-ink"><X className="size-[18px]" /></button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          {row.server?.gpsSource && <span className="text-slate">{row.server.gpsSource === 'Bilt Member MCP' ? 'Location checked with Bilt' : `Location from ${row.server.gpsSource.toLowerCase()}`}</span>}
        </div>
        {partner?.diningPartner && (
          <p className="mt-3 rounded-xl bg-ink px-3.5 py-2.5 text-[13px] text-paper">
            <span className="font-semibold">Bilt partner.</span> {earnLine(partner)}, on top of this discount and your card’s own rewards.
            {termsOf(partner) && <span className="mt-1 block text-[11.5px] text-fog">{termsOf(partner)}</span>}
          </p>
        )}

        <dl className="mt-4 grid grid-cols-2 border-y border-rule">
          <div className="py-3 pr-3">
            <dt className="text-[12px] text-slate">{walk.kind === 'walk' ? 'Estimated walk' : `Estimated ${tripMode(walk)}`}</dt>
            <dd className="mt-0.5 text-[26px] leading-tight font-bold tracking-[-0.02em] text-ink tnum">{mins(walk.seconds)} min</dd>
            <dd className="text-[12px] text-slate tnum">{walk.kind === 'walk'
              ? `${formatMiles(walk.metres)}${slower ? `, busy on ${walk.busiest ?? 'the way'}` : ', clear sidewalks'}`
              : walk.kind === 'bike' ? `${formatMiles(walk.metres)} on streets, including locking up`
              : `${walk.legs.filter((leg) => leg.line).map((leg) => leg.line).join(' → ')}, ${mins(walk.legs.reduce((sum, leg) => sum + (leg.kind === 'walk' ? leg.seconds : 0), 0))} min on foot`}</dd>
          </div>
          <div className="border-l border-rule py-3 pl-4">
            <dt className="text-[12px] text-slate">Offer</dt>
            <dd className="mt-0.5 text-[26px] leading-tight font-bold tracking-[-0.02em] text-ink tnum">{offerDiscountLabel(row.discount)}</dd>
            <dd className="text-[12px] text-slate tnum">{soldOut ? 'All claimed' : `${row.available} left`}</dd>
          </div>
        </dl>

        <Segmented className="mt-3" label="Estimated map preview" value={travelMode} options={TRAVEL_MODES} onChange={onTravelMode} />
        {travelMode === 'subway' && walk.kind === 'walk' && (
          <p className="mt-2 text-[12px] text-slate">No {travelMode} serves this trip within a short walk, so this is the walking route.</p>
        )}

        <div className="mt-3 flex gap-5 border-b border-rule text-[13.5px]" role="tablist">
          {(['offer', 'reviews', 'info'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn('-mb-px border-b-2 pb-2.5 font-medium capitalize transition-colors', tab === t ? 'border-ink text-ink' : 'border-transparent text-slate hover:text-ink')}>
              {t === 'offer' ? 'On offer' : t}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-3">
        {tab === 'offer' && walk.kind === 'transit' && <details className="mb-3 text-[12px] text-slate"><summary>Estimated map route</summary><TripSteps trip={walk} /></details>}
        {tab === 'offer' && <WhyThis row={row} walk={walk} ask={ask} benefits={benefits} />}
        {tab === 'offer' && benefit && <BenefitNote offer={benefit} />}
        {tab === 'offer' && pickup && <section aria-label="Reserved cart" className="space-y-2 py-3">
          <h3 className="text-[14px] font-semibold">Your order</h3>
          {(pickup.lines ?? [{ name: pickup.item, price: pickup.price, quantity: 1 }]).map((line, index) =>
            <div key={index} className="flex justify-between gap-3 text-[13px]">
              <span>{line.quantity} × {cleanName(line.name)}</span><span className="tnum">{money(line.price * line.quantity)}</span>
            </div>)}
        </section>}
        {tab === 'offer' && !pickup && (
          <ul aria-label="Add items to your cart" className="divide-y divide-rule">
            {deals.map((item) => {
              const id = cartItemKey(item);
              const photo = itemImages.get(item);
              const quantity = quantities[id] ?? 0;
              const limit = Math.min(50, item.available ?? row.available);
              const change = (next: number) => setQuantities((previous) => ({ ...previous, [id]: next }));
              return (
                <li key={id} className="flex flex-wrap items-center gap-3 py-3">
                  {photo && /^\/menu-images\/[a-f0-9]{64}\.(jpg|png|webp)$/.test(photo)
                    ? <img src={photo} alt="" loading="lazy" className="size-12 rounded-md object-cover" />
                    : photo && hasPhoto(photo)
                      ? <Photo id={photo} alt="" className="size-12 shrink-0 rounded-md" />
                      : <span className="grid size-12 shrink-0 place-items-center rounded-md bg-mist text-slate" aria-hidden><UtensilsCrossed className="size-4" /></span>}
                  <span className="min-w-0 flex-1 text-[13px] text-ink">
                    <span className="block font-medium">{item.name}</span>
                    <span className="tnum">{money(cartPrice(row, item))} <s className="ml-1 text-slate">{money(item.price)}</s></span>
                  </span>
                  {quantity === 0
                    ? <Button variant="outline" size="sm" aria-label={`Add ${item.name}`} disabled={limit <= 0} onClick={() => change(1)}>{limit <= 0 ? 'Sold out' : 'Add'}</Button>
                    : <div className="flex items-center gap-2" aria-label={`Cart quantity for ${item.name}`}>
                      <Button variant="outline" size="icon-sm" aria-label={`Remove one ${item.name}`} onClick={() => change(quantity - 1)}>−</Button>
                      <span className="min-w-4 text-center text-[13px] tnum">{quantity}</span>
                      <Button variant="outline" size="icon-sm" aria-label={`Add one ${item.name}`} disabled={quantity >= limit} onClick={() => change(quantity + 1)}>+</Button>
                    </div>}
                </li>
              );
            })}
          </ul>
        )}
        {tab === 'offer' && <PhotoCredits keys={[...new Set([photo ?? offerPhoto(row), ...itemImages.values()])]} />}
        {tab === 'reviews' && <section className="space-y-3 py-2" aria-label="Customer reviews">
          {row.rating > 0 && <p className="flex items-center gap-1 text-[14px]"><Star className="size-4 fill-ink" />{row.rating.toFixed(1)}</p>}
          {research?.reviews.map((review, index) => <blockquote key={index} className="border-l border-rule pl-3 text-[13px] leading-relaxed">
            <p>{review.text}</p><a href={review.source} target="_blank" rel="noopener noreferrer" className="mt-1 block text-[12px] text-slate underline">{review.author ?? 'Read review'}{review.rating ? ` · ${review.rating}/5` : ''}</a>
          </blockquote>)}
          {neighborhoodReviews(row.id).map((review) => <blockquote key={review.author} className="border-l border-rule pl-3 text-[13px] leading-relaxed"><p>{review.text}</p><p className="mt-1 text-[12px] text-slate">{review.author} · {review.rating}/5</p></blockquote>)}
          {!neighborhoodReviews(row.id).length && <a href={research?.googleMapsUrl ?? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${row.merchant} ${row.address}`)}`} target="_blank" rel="noopener noreferrer" className="inline-block text-[13px] underline">Read reviews on Google Maps</a>}
        </section>}
        {tab === 'info' && (
          <dl className="divide-y divide-rule text-[13.5px]">
            <div className="py-3"><dt className="text-[12px] text-slate">Address</dt><dd className="text-ink">{row.address}</dd></div>
            {row.server?.mapUrl && <div className="py-3"><dt className="text-[12px] text-slate">Map</dt><dd><a href={row.server.mapUrl} target="_blank" rel="noopener noreferrer" className="text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Open the listing</a></dd></div>}
          </dl>
        )}
      </div>

      <footer className="grid shrink-0 grid-cols-[auto_1fr] gap-2 border-t border-rule bg-paper p-3">
        <DirectionsButton lat={row.lat} lng={row.lng} mode={walk.kind} className="h-11" />
        {pickup
          ? <PickupPanel row={row} pickup={pickup} onClose={onClose} onComplete={onOrdered} />
          : <Button className="h-11 text-[14px]" disabled={!canSave && !savedCart} onClick={() => onSaveCart?.(draft)}>
              {savedCart ? 'Update cart' : 'Add items to order'}
            </Button>}
      </footer>
    </motion.aside>
  );
}

/** Confirm a held order directly in the offer's action bar. */
function PickupPanel({ row, pickup, onClose, onComplete }: { row: Row; pickup: NonNullable<Pickup>; onClose: () => void; onComplete?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const pending = useRef(false);
  const expired = pickup.phase !== 'checkout' && pickup.expires <= Date.now();
  const submit = async () => {
    if (pending.current || (pickup.phase !== 'checkout' && pickup.expires <= Date.now())) return;
    pending.current = true;
    setBusy(true);
    try {
      const completed = await pickup.confirm();
      if (completed) {
        setComplete(true);
        notify(`Order complete at ${row.merchant}.`);
        window.setTimeout(() => { onComplete?.(); onClose(); }, 450);
      }
      else if (pickup.phase === 'checkout') notify('Payment is still pending.');
    } catch (error) { notify((error as Error).message, true); }
    finally { pending.current = false; setBusy(false); }
  };
  return <div className="flex flex-col gap-1.5">
    <div className="flex gap-2">
      <StatefulButton className="h-11 min-w-0 flex-1 text-[14px]" loading={busy} success={complete} disabled={expired || complete} onClick={() => void submit()}>
        {busy ? 'Confirming…' : expired ? 'Reservation expired' : pickup.phase === 'demo' || pickup.phase === 'local' ? `Complete checkout · ${money(pickup.price)}` : pickup.phase === 'checkout' ? 'Check payment status' : 'Continue to Bilt'}
      </StatefulButton>
      {row.server && !expired && !complete && <NearbyButton key={pickup.id} className="size-11" orderId={pickup.id} merchantId={row.server.merchantId} merchant={row.merchant} />}
    </div>
    {pickup.phase === 'demo' && !expired && <span className="text-center text-[12px] text-slate">Pays with Bilt’s test Mastercard ending 1111. No real charge.</span>}
    {(pickup.phase === 'payment' || pickup.phase === 'checkout') && !expired && <span className="text-center text-[12px] text-slate">On Bilt’s site, use the test card 5555 4444 3333 1111, 03/30, CVC 737.</span>}
  </div>;
}

/** A thin pulsing bar across the top of the map while its merchants are refreshing. */
function MapProgress({ label }: { label: string }) {
  return (
    <motion.div role="progressbar" aria-label={label} aria-busy="true" className="map-progress"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }} transition={{ duration: 0.15 }} />
  );
}

/** Step-by-step transit directions: walk to the stop, ride, change, walk to the shop. */
function TripSteps({ trip }: { trip: Trip }) {
  const steps = trip.legs.filter((leg) => leg.kind !== 'walk' || leg.metres >= 40);
  return (
    <ol className="mb-3 space-y-2 rounded-md border border-rule p-3 text-[13px]" aria-label="Directions">
      {steps.map((leg, i) => {
        const next = steps[i + 1];
        const Icon = leg.kind === 'walk' ? Footprints : leg.kind === 'bike' ? Bike : leg.kind === 'subway' ? TrainFront : Bus;
        return (
          <li key={i} className="flex items-start gap-2.5">
            <Icon className="mt-0.5 size-4 shrink-0 text-slate" aria-hidden />
            {leg.kind === 'walk' ? (
              <span className="text-graphite tnum">Walk {mins(leg.seconds)} min {next?.from ? `to ${next.from}` : i === steps.length - 1 ? 'to the shop' : ''}</span>
            ) : (
              <span className="min-w-0 text-graphite tnum">
                <span className="mr-1.5 inline-grid min-w-6 place-items-center rounded-[4px] px-1.5 py-0.5 text-[12px] font-bold text-white" style={{ backgroundColor: leg.color }}>{leg.line}</span>
                {leg.from} → {leg.to}
                <span className="block text-[12px] text-slate">{leg.stops} {leg.stops === 1 ? 'stop' : 'stops'}, {mins(leg.seconds)} min, about {mins(leg.wait ?? 0)} min wait</span>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function WhyThis({ row, walk, ask, benefits }: { row: Row; walk: Trip; ask: Ask; benefits: MemberOffer[] }) {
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
        <li>{money(row.fromPrice)}{row.discount > 0 ? ` and up after ${offerDiscountLabel(row.discount)}` : ' · fixed price'}</li>
        <li>{walk.kind === 'walk' ? `${mins(walk.seconds)} minute walk` : walk.kind === 'bike' ? `${mins(walk.seconds)} minute bike ride` : `${mins(walk.seconds)} minutes by ${tripMode(walk)}, faster than walking`}</li>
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
