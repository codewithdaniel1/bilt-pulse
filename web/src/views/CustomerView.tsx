import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Apple, Check, Clock, Coffee, Croissant, Footprints, Globe, IceCreamCone, LocateFixed, Navigation, Phone, Search,
  Star, UtensilsCrossed, Wine, X, type LucideIcon,
} from 'lucide-react';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { DiscountFilter } from '@/components/ui/discount-filter';
import { hasConstraints, parseAsk, type Ask } from '@/lib/ask';
import { benefitFor, memberBenefits, type MemberOffer } from '@/data/benefits';
import { placeDetails } from '@/data/places';
import { intensity, type DayType } from '@/lib/traffic';
import { customerHome, home, nearbyOffers, type Category } from '@/data/merchants';
import { MILE, distance, formatMiles, shop, toScene } from '@/lib/geo';
import { money, time } from '@/lib/format';
import { walkingRoute, type Walk } from '@/lib/route';
import { cancelReservation, discounted, itemsIn, minutesLeft, pay, reserve, ruleStatus, scopeLabel, useWorkspace } from '@/lib/store';
import { notify } from '@/lib/toast';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';
import { milesLabel } from '@/views/MerchantView';

const icons: Record<Category, LucideIcon> = { Coffee, Bakery: Croissant, Lunch: UtensilsCrossed, Drinks: Wine, Dessert: IceCreamCone, Grocery: Apple };
const categories = Object.keys(icons) as Category[];
const loadedAt = Date.now();
type Sort = 'best' | 'nearest' | 'ending' | 'deal';
type MenuLine = { name: string; price: number; deal: boolean };
type Row = {
  id: string; merchant: string; headline: string; category: Category; address: string; lat: number; lng: number;
  position: [number, number]; discount: number; fromPrice: number; available: number; quantity: number; expires: number;
  menu: MenuLine[]; rating: number; mine?: boolean;
};
const dayType = (): DayType => ([0, 6].includes(new Date().getDay()) ? 'weekend' : 'weekday');
const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const mins = (seconds: number) => Math.max(1, Math.round(seconds / 60));

export function CustomerView() {
  const workspace = useWorkspace();
  const [benefitOnly, setBenefitOnly] = useState(false);
  const now = useNow(15_000);
  const you = useMemo(() => toScene(customerHome.lat, customerHome.lng), []);
  const [radius, setRadius] = useState(0.5);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<Category>>(new Set());
  const [minDiscount, setMinDiscount] = useState(0);
  const [showTraffic, setShowTraffic] = useState(true);
  const [sort, setSort] = useState<Sort>('best');
  const [selected, setSelected] = useState<string | null>(null);

  const rows = useMemo<Row[]>(() => {
    const list: Row[] = nearbyOffers.map((offer) => {
      const menu = (offer.menu ?? [{ name: offer.item, price: offer.original, deal: true }]).map((m) => ({ ...m, deal: Boolean(m.deal) }));
      const deals = menu.filter((m) => m.deal);
      return {
        id: offer.id, merchant: offer.merchant, headline: offer.item, category: offer.category, address: offer.address,
        lat: offer.lat, lng: offer.lng, position: toScene(offer.lat, offer.lng), discount: offer.discount,
        fromPrice: Math.min(...deals.map((m) => discounted(m.price, offer.discount))),
        available: Math.max(0, offer.available - (workspace.claimedNearby[offer.id] ?? 0)), quantity: offer.quantity,
        expires: loadedAt + offer.minutesLeft * 60_000, menu, rating: offer.rating,
      };
    });
    for (const rule of workspace.rules) {
      if (ruleStatus(rule, now) !== 'live') continue;
      const covered = new Set(itemsIn(rule.scope).map((item) => item.id));
      const menu = itemsIn({ kind: 'store' }).map((item) => ({ name: item.name, price: item.price, deal: covered.has(item.id) }));
      list.unshift({
        id: rule.id, merchant: home.merchant, headline: `${rule.discount}% off ${scopeLabel(rule.scope).toLowerCase()}`, category: 'Coffee',
        address: home.address, lat: shop.lat, lng: shop.lng, position: [0, 0], discount: rule.discount,
        fromPrice: Math.min(...menu.filter((m) => m.deal).map((m) => discounted(m.price, rule.discount))),
        available: rule.limit - rule.reserved, quantity: rule.limit, expires: now + minutesLeft(rule, now) * 60_000, menu, rating: 4.8, mine: true,
      });
    }
    return list;
  }, [workspace.rules, workspace.claimedNearby, now]);

  const level = intensity(dayType(), hourNow());
  const levelKey = Math.round(level * 20);
  const walks = useMemo(() => {
    const out = new Map<string, Walk>();
    for (const row of rows) out.set(row.id, walkingRoute(you, row.position, levelKey / 20));
    return out;
  }, [rows.map((r) => r.id).join(), levelKey, you]); // eslint-disable-line react-hooks/exhaustive-deps

  const metres = radius * MILE;
  const inRange = useMemo(() => rows.filter((row) => distance(row.position, you) <= metres && row.expires > now), [rows, you, metres, now]);
  const ask = useMemo(() => parseAsk(query), [query]);
  const visible = useMemo(() => {
    const q = ask.text;
    return rows
      .map((row) => ({ ...row, distance: distance(row.position, you), walk: walks.get(row.id)! }))
      .map((row) => ({ ...row, fit: fitFor(row, row.walk, ask, now) }))
      .filter((row) => row.distance <= metres && row.expires > now && row.walk)
      .filter((row) => !picked.size || picked.has(row.category))
      .filter((row) => !ask.categories.length || ask.categories.includes(row.category))
      .filter((row) => ask.maxPrice === null || row.fromPrice <= ask.maxPrice)
      .filter((row) => ask.maxWalk === null || mins(row.walk.seconds) <= ask.maxWalk)
      .filter((row) => row.discount >= minDiscount)
      .filter((row) => !benefitOnly || Boolean(benefitFor(memberBenefits, row.merchant)))
      .filter((row) => !q || `${row.merchant} ${row.headline} ${row.category} ${row.menu.map((m) => m.name).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => sort === 'best' ? b.fit.score - a.fit.score : sort === 'nearest' ? a.walk.seconds - b.walk.seconds : sort === 'ending' ? a.expires - b.expires : b.discount - a.discount);
  }, [rows, you, metres, picked, minDiscount, ask, sort, now, walks, benefitOnly]);

  const active = rows.find((row) => row.id === selected) ?? null;
  const route = active ? walks.get(active.id) ?? null : null;
  const markers: MapMarker[] = rows.map((row) => ({
    id: row.id, position: row.position, title: money(row.fromPrice), detail: row.merchant,
    active: row.id === selected, muted: !visible.some((v) => v.id === row.id),
  }));
  const toggle = (category: Category) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(category)) next.delete(category); else next.add(category);
    return next;
  });
  const held = workspace.reservations.filter((r) => r.status === 'reserved');

  return (
    <div className="flex flex-col-reverse lg:h-full lg:flex-row">
      <aside className="w-full shrink-0 border-rule bg-paper lg:h-full lg:w-[420px] lg:overflow-y-auto lg:border-r">
        <div className="sticky top-0 z-10 space-y-4 border-b border-rule bg-paper px-5 pt-6 pb-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h1 className="text-[28px] leading-none font-bold tracking-[-0.03em]">Nearby offers</h1>
              <p className="mt-2 flex items-center gap-1.5 text-[13.5px] text-slate"><LocateFixed className="size-3.5" />Near Union Square</p>
            </div>
            <PointsBadge fallback={workspace.points} />
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try: lunch under $15, 10 min walk" aria-label="Search or describe what you want"
              className="h-10 rounded-md border-0 bg-mist pr-9 pl-9 text-[14px] shadow-none ring-1 ring-rule ring-inset placeholder:text-slate focus-visible:ring-2 focus-visible:ring-ink" />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-[4px] text-slate hover:text-ink"><X className="size-3.5" /></button>}
          </div>
          {hasConstraints(ask) && (
            <div className="-mt-2 flex flex-wrap gap-1.5 text-[12.5px]" aria-live="polite">
              {ask.maxPrice !== null && <span className="rounded-[4px] bg-ink px-2 py-1 font-medium text-paper">Under {money(ask.maxPrice)}</span>}
              {ask.maxWalk !== null && <span className="rounded-[4px] bg-ink px-2 py-1 font-medium text-paper">{ask.maxWalk} min walk or less</span>}
              {ask.categories.map((c) => <span key={c} className="rounded-[4px] bg-ink px-2 py-1 font-medium text-paper">{c}</span>)}
              {ask.text && <span className="rounded-[4px] px-2 py-1 text-graphite ring-1 ring-rule ring-inset">“{ask.text}”</span>}
            </div>
          )}
          <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-0.5" role="group" aria-label="Categories">
            <Chip on={!picked.size} onClick={() => setPicked(new Set())}>All</Chip>
            {categories.map((category) => {
              const Icon = icons[category];
              return <Chip key={category} on={picked.has(category)} onClick={() => toggle(category)}><Icon className="size-3.5" />{category}</Chip>;
            })}
          </div>
          <Segmented label="Distance" value={radius} onChange={setRadius} options={[0.25, 0.5, 1].map((m) => ({ value: m, label: `Within ${milesLabel(m)}` }))} />
          <DiscountFilter value={minDiscount} onChange={setMinDiscount} discounts={inRange.filter((r) => !picked.size || picked.has(r.category)).map((r) => r.discount)} />
          <Chip on={benefitOnly} onClick={() => setBenefitOnly((v) => !v)}><Check className="size-3.5" />Only places with a Bilt benefit</Chip>
          <div className="flex items-center justify-between">
            <p className="text-[13px] text-slate" aria-live="polite">{visible.length} {visible.length === 1 ? 'place' : 'places'} within {milesLabel(radius)}</p>
          </div>
          <Segmented label="Sort" value={sort} onChange={setSort}
            options={[{ value: 'best', label: 'Best for me' }, { value: 'nearest', label: 'Nearest' }, { value: 'ending', label: 'Ending' }, { value: 'deal', label: 'Biggest %' }]} />
        </div>

        {held.length > 0 && (
          <section className="space-y-2 border-b border-rule px-5 py-4" aria-label="Your reservations">
            {held.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-md bg-ink p-3 text-paper">
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] text-fog">Held for {Math.max(0, Math.ceil((r.expires - now) / 60000))} min</p>
                  <p className="truncate text-[14px] font-semibold">{r.item}, {r.merchant}</p>
                </div>
                <Button size="sm" className="bg-paper text-ink hover:bg-mist" onClick={() => { pay(r.id); notify(`Paid with Bilt. About ${Math.round((r.price / 100) * 3)} points once it posts.`); }}>Pay {money(r.price)}</Button>
                <button type="button" aria-label={`Release ${r.item}`} onClick={() => cancelReservation(r.id)} className="grid size-8 place-items-center rounded-[4px] text-fog hover:bg-white/10 hover:text-paper"><X className="size-4" /></button>
              </div>
            ))}
          </section>
        )}

        <ul className="divide-y divide-rule">
          {visible.map((row) => {
            const Icon = icons[row.category];
            const left = Math.max(0, Math.ceil((row.expires - now) / 60000));
            return (
              <li key={row.id}>
                <button type="button" onClick={() => setSelected(row.id === selected ? null : row.id)} aria-pressed={row.id === selected}
                  className={cn('flex w-full flex-col gap-1 px-5 py-4 text-left transition-colors', row.id === selected ? 'bg-mist' : 'hover:bg-mist/60')}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2 text-[14.5px] font-semibold text-ink">
                      <Icon className="size-4 shrink-0 text-slate" strokeWidth={1.75} aria-label={row.category} />
                      <span className="truncate">{row.merchant}</span>
                    </span>
                    <span className="shrink-0 text-[13px] text-slate tnum">from <span className="text-[15px] font-semibold text-ink">{money(row.fromPrice)}</span></span>
                  </span>
                  <span className="truncate pl-6 text-[13.5px] text-graphite">{row.headline}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pl-6 text-[12.5px] text-slate tnum">
                    <span className="font-semibold text-ink">{row.discount}% off</span>
                    {benefitFor(memberBenefits, row.merchant) && <span className="rounded-[4px] px-1.5 py-px text-[11.5px] font-medium text-ink ring-1 ring-ink ring-inset">Bilt benefit</span>}
                    <span className="flex items-center gap-1"><Footprints className="size-3.5" />{mins(row.walk.seconds)} min walk{row.walk.crowdSeconds > 45 ? ', busy' : ''}</span>
                    <span className={cn('flex items-center gap-1', left <= 20 && 'font-medium text-ink')}><Clock className="size-3.5" />{left} min left</span>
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
            <Button variant="outline" className="mt-4" onClick={() => { setPicked(new Set()); setMinDiscount(0); setQuery(''); setRadius(1); }}>Show everything nearby</Button>
          </div>
        )}

        <BenefitsSection />

        {workspace.transactions.length > 0 && (
          <section className="border-t border-rule px-5 py-6" aria-labelledby="orders-title">
            <h2 id="orders-title" className="text-[14px] font-semibold">Recent orders</h2>
            <p className="mt-0.5 text-[12.5px] text-slate tnum">You saved {money(workspace.transactions.reduce((sum, t) => sum + t.saved, 0))} with Pulse. Points show once Bilt confirms them.</p>
            <ul className="mt-3 divide-y divide-rule">
              {workspace.transactions.slice(0, 6).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
                  <span className="min-w-0"><span className="block truncate font-medium text-ink">{t.item}</span><span className="text-slate">{t.merchant}, {time.format(t.at)}</span></span>
                  <span className="text-right tnum"><span className="block font-medium text-ink">{money(t.amount)}</span><span className="text-[12px] text-slate">saved {money(t.saved)}, about {t.points} pts</span></span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>

      <section className="relative h-[64dvh] min-h-[440px] lg:h-full lg:flex-1" aria-label="Map of nearby offers">
        <CityMap className="absolute inset-0" ringCenter={you} radius={metres} radiusLabel={milesLabel(radius)} you={you}
          traffic={showTraffic ? { day: dayType(), hour: hourNow() } : null}
          markers={markers} onSelect={(id) => setSelected((cur) => (cur === id ? null : id))} route={route?.points ?? null}>
          <div className="pointer-events-none absolute top-4 left-4 flex flex-col items-start gap-2">
            <div className="pointer-events-auto flex gap-1 rounded-md bg-paper p-1 shadow-lift">
              <button type="button" aria-pressed={showTraffic} onClick={() => setShowTraffic((v) => !v)}
                className={cn('flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12.5px] font-medium transition-colors', showTraffic ? 'bg-ink text-paper' : 'text-slate hover:text-ink')}>
                <Footprints className="size-4" />Foot traffic
              </button>
            </div>
            <p className="rounded-md bg-paper/90 px-2 py-1 text-[12px] text-graphite tnum">Sidewalks at {Math.round(level * 100)}% of today’s peak. Walk times include it.</p>
          </div>
          <AnimatePresence>
            {active && route && (
              <StorePanel key={active.id} row={active} walk={route} ask={ask} onClose={() => setSelected(null)}
                reserved={workspace.reservations.some((r) => r.offerId === active.id && r.status === 'reserved')} />
            )}
          </AnimatePresence>
        </CityMap>
      </section>
    </div>
  );
}

type PanelTab = 'offer' | 'menu' | 'reviews' | 'info';

function StorePanel({ row, walk, ask, onClose, reserved }: { row: Row; walk: Walk; ask: Ask; onClose: () => void; reserved: boolean }) {
  const details = useMemo(() => placeDetails(row.mine ? 'juniper' : row.id, row.merchant, row.category, row.rating), [row.id, row.merchant, row.category, row.rating, row.mine]);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${row.lat},${row.lng}&travelmode=walking`;
  const deals = row.menu.filter((m) => m.deal);
  const [tab, setTab] = useState<PanelTab>('offer');
  const [pick, setPick] = useState(deals[0]?.name ?? '');
  const chosen = deals.find((m) => m.name === pick) ?? deals[0];
  const soldOut = row.available <= 0;
  const left = Math.max(0, Math.ceil((row.expires - Date.now()) / 60000));
  const slower = walk.crowdSeconds > 45;
  const benefit = benefitFor(memberBenefits, row.merchant);

  return (
    <motion.aside
      initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 32 }} transition={{ type: 'spring', bounce: 0, duration: 0.4 }}
      className="absolute inset-x-3 top-3 bottom-3 z-[100] flex flex-col overflow-hidden rounded-xl bg-paper shadow-sheet ring-1 ring-rule sm:inset-x-auto sm:top-4 sm:right-4 sm:bottom-4 sm:w-[420px]"
      role="dialog" aria-label={row.merchant}
    >
      {details.photo && <div className="h-36 shrink-0 bg-cover bg-center grayscale" style={{ backgroundImage: `url(${details.photo})` }} role="img" aria-label={`${row.merchant}`} />}

      <header className="shrink-0 px-5 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[24px] leading-[1.1] font-bold tracking-[-0.025em]">{row.merchant}</h2>
            <p className="mt-1.5 text-[13px] text-slate">{row.category}, {'$'.repeat(details.priceLevel)}, {row.address}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-md text-slate hover:bg-mist hover:text-ink"><X className="size-[18px]" /></button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
          <Rating label="Google" rating={details.google.rating} count={details.google.count} />
          <Rating label="Yelp" rating={details.yelp.rating} count={details.yelp.count} />
        </div>

        <dl className="mt-4 grid grid-cols-2 border-y border-rule">
          <div className="py-3 pr-3">
            <dt className="text-[12px] text-slate">Walk</dt>
            <dd className="mt-0.5 text-[20px] leading-tight font-semibold text-ink tnum">{mins(walk.seconds)} min</dd>
            <dd className="text-[12px] text-slate tnum">{formatMiles(walk.metres)}{slower ? `, busy on ${walk.busiest ?? 'the way'}` : ', clear sidewalks'}</dd>
          </div>
          <div className="border-l border-rule py-3 pl-4">
            <dt className="text-[12px] text-slate">Offer</dt>
            <dd className="mt-0.5 text-[20px] leading-tight font-semibold text-ink tnum">{row.discount}% off</dd>
            <dd className="text-[12px] text-slate tnum">{soldOut ? 'All claimed' : `${left} min left, ${row.available} left`}</dd>
          </div>
        </dl>

        <div className="mt-3 flex gap-5 border-b border-rule text-[13.5px]" role="tablist">
          {(['offer', 'menu', 'reviews', 'info'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn('-mb-px border-b-2 pb-2.5 font-medium capitalize transition-colors', tab === t ? 'border-ink text-ink' : 'border-transparent text-slate hover:text-ink')}>
              {t === 'offer' ? 'On offer' : t}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-3">
        {tab === 'offer' && <WhyThis row={row} walk={walk} ask={ask} />}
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
                      {details.itemPhotos?.[m.name] && <span className="size-11 shrink-0 rounded-md bg-cover bg-center grayscale" style={{ backgroundImage: `url(${details.itemPhotos[m.name]})` }} aria-hidden />}
                      <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{m.name}</span>
                      <span className="text-right tnum">
                        <span className="block text-[14px] font-semibold text-ink">{money(discounted(m.price, row.discount))}</span>
                        <s className="text-[12px] text-slate">{money(m.price)}</s>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        {tab === 'menu' && (
          <ul className="divide-y divide-rule">
            {row.menu.map((m) => (
              <li key={m.name} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
                <span className="text-ink">{m.name}{m.deal && <span className="ml-2 text-[12px] font-medium text-slate">{row.discount}% off</span>}</span>
                <span className="text-slate tnum">{money(m.deal ? discounted(m.price, row.discount) : m.price)}</span>
              </li>
            ))}
          </ul>
        )}
        {tab === 'reviews' && (
          <ul className="divide-y divide-rule">
            {details.reviews.map((r) => (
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
        )}
        {tab === 'info' && (
          <div>
            <dl className="divide-y divide-rule text-[13.5px]">
              <div className="flex items-center gap-3 py-3"><Clock className="size-4 text-slate" /><dt className="sr-only">Hours</dt><dd className="text-ink">Open today, {details.hours}</dd></div>
              <div className="flex items-center gap-3 py-3"><Phone className="size-4 text-slate" /><dt className="sr-only">Phone</dt><dd><a href={`tel:${details.phone.replace(/\D/g, '')}`} className="text-ink">{details.phone}</a></dd></div>
              <div className="flex items-center gap-3 py-3"><Globe className="size-4 text-slate" /><dt className="sr-only">Website</dt><dd className="text-ink">{details.website}</dd></div>
            </dl>
            <p className="mt-3 text-[13px] text-slate">{details.highlights.join('. ')}.</p>
          </div>
        )}
      </div>

      <footer className="grid shrink-0 grid-cols-[auto_1fr] gap-2 border-t border-rule bg-paper p-3">
        <Button asChild variant="outline" className="h-11 px-4">
          <a href={directions} target="_blank" rel="noopener noreferrer"><Navigation className="size-4" />Directions</a>
        </Button>
        <Button className="h-11 text-[14px]" disabled={soldOut || reserved || !chosen}
          onClick={() => {
            if (!chosen) return;
            reserve({ offerId: row.id, merchant: row.merchant, item: chosen.name, price: discounted(chosen.price, row.discount), original: chosen.price });
            notify(`${chosen.name} reserved at ${row.merchant}. Pay within 20 minutes.`);
          }}>
          {reserved ? <><Check className="size-4" />Reserved</> : soldOut ? 'All claimed' : chosen ? `Reserve for ${money(discounted(chosen.price, row.discount))}` : 'Reserve'}
        </Button>
      </footer>
    </motion.aside>
  );
}

type Fit = { score: number; reason: string };
function fitFor(row: Row, walk: Walk, ask: Ask, now: number): Fit {
  const walkMin = mins(walk.seconds);
  const left = Math.max(0, Math.ceil((row.expires - now) / 60000));
  const benefit = benefitFor(memberBenefits, row.merchant);
  const score = row.discount * 1.2 - walkMin * 2.4 + (benefit ? 14 : 0) + (left < 10 ? -8 : 0) - (walk.crowdSeconds > 45 ? 3 : 0)
    + (ask.maxPrice !== null ? (ask.maxPrice - row.fromPrice) / 100 : 0);
  const parts = [`${row.discount}% off`, `${walkMin} min walk`];
  if (benefit) parts.push('Bilt benefit');
  if (ask.maxPrice !== null) parts.push(`${money(ask.maxPrice - row.fromPrice)} under budget`);
  return { score, reason: parts.join(', ') };
}

function WhyThis({ row, walk, ask }: { row: Row; walk: Walk; ask: Ask }) {
  const left = Math.max(0, Math.ceil((row.expires - Date.now()) / 60000));
  const benefit = benefitFor(memberBenefits, row.merchant);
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
  return (
    <div className="text-right">
      <p className="text-[12px] text-slate">Bilt Points</p>
      <p className="text-[17px] font-semibold text-ink tnum">{fallback.toLocaleString()}</p>
    </div>
  );
}

function BenefitsSection() {
  const general = memberBenefits.filter((o) => !nearbyOffers.some((n) => benefitFor([o], n.merchant)) && !benefitFor([o], home.merchant));
  const places = memberBenefits.filter((o) => !general.includes(o));
  return (
    <section className="border-t border-rule px-5 py-6" aria-labelledby="benefits-title">
      <h2 id="benefits-title" className="text-[14px] font-semibold">Your Bilt dining benefits</h2>
      <ul className="mt-2 divide-y divide-rule">{general.map((o) => <BenefitItem key={o.title} offer={o} />)}</ul>
      {places.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer list-none py-1.5 text-[12.5px] font-medium text-slate hover:text-ink">At places near you, {places.length}</summary>
          <ul className="divide-y divide-rule">{places.map((o) => <BenefitItem key={o.title} offer={o} />)}</ul>
        </details>
      )}
    </section>
  );
}

function BenefitItem({ offer }: { offer: MemberOffer }) {
  return (
    <li className="py-2.5">
      <p className="text-[13.5px] font-medium text-ink">{offer.title}</p>
      {offer.description && <p className="mt-0.5 line-clamp-2 text-[13px] text-slate">{offer.description}</p>}
      {offer.ends && <p className="mt-0.5 text-[12px] text-slate">{offer.ends}</p>}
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
