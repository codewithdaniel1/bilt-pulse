import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Apple, ArrowUpRight, Check, Clock, Coffee, Croissant, Footprints, IceCreamCone, LocateFixed, Navigation, Percent, Search,
  UtensilsCrossed, Wine, X, type LucideIcon,
} from 'lucide-react';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { benefits, customerHome, home, nearbyOffers, type Category } from '@/data/merchants';
import { MILE, distance, formatMiles, shop, toScene, walkMinutes } from '@/lib/geo';
import { money, time } from '@/lib/format';
import { walkingRoute } from '@/lib/route';
import { cancelReservation, discounted, itemsIn, minutesLeft, pay, reserve, ruleStatus, scopeLabel, useWorkspace } from '@/lib/store';
import { notify } from '@/lib/toast';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';
import { milesLabel } from '@/views/MerchantView';

const icons: Record<Category, LucideIcon> = { Coffee, Bakery: Croissant, Lunch: UtensilsCrossed, Drinks: Wine, Dessert: IceCreamCone, Grocery: Apple };
const categories = Object.keys(icons) as Category[];
const loadedAt = Date.now();
type Sort = 'nearest' | 'ending' | 'deal';
type MenuLine = { name: string; price: number; deal: boolean };
type Row = {
  id: string; merchant: string; headline: string; category: Category; address: string; lat: number; lng: number;
  position: [number, number]; discount: number; fromPrice: number; available: number; quantity: number; expires: number;
  menu: MenuLine[]; mine?: boolean;
};

export function CustomerView() {
  const workspace = useWorkspace();
  const now = useNow();
  const you = useMemo(() => toScene(customerHome.lat, customerHome.lng), []);
  const [radius, setRadius] = useState(0.5);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<Category>>(new Set());
  const [bigDeals, setBigDeals] = useState(false);
  const [sort, setSort] = useState<Sort>('nearest');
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
        expires: loadedAt + offer.minutesLeft * 60_000, menu,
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
        available: rule.limit - rule.reserved, quantity: rule.limit, expires: now + minutesLeft(rule, now) * 60_000, menu, mine: true,
      });
    }
    return list;
  }, [workspace.rules, workspace.claimedNearby, now]);

  const metres = radius * MILE;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .map((row) => ({ ...row, distance: distance(row.position, you) }))
      .filter((row) => row.distance <= metres && row.expires > now)
      .filter((row) => !picked.size || picked.has(row.category))
      .filter((row) => !bigDeals || row.discount >= 30)
      .filter((row) => !q || `${row.merchant} ${row.headline} ${row.category} ${row.menu.map((m) => m.name).join(' ')}`.toLowerCase().includes(q))
      .sort((a, b) => sort === 'nearest' ? a.distance - b.distance : sort === 'ending' ? a.expires - b.expires : b.discount - a.discount);
  }, [rows, you, metres, picked, bigDeals, query, sort, now]);

  const active = rows.find((row) => row.id === selected) ?? null;
  const route = useMemo(() => (active ? walkingRoute(you, active.position) : null), [active?.id, you]); // eslint-disable-line react-hooks/exhaustive-deps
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
              <h1 className="font-serif text-[34px] leading-none tracking-[-0.01em]">Nearby offers</h1>
              <p className="mt-2 flex items-center gap-1.5 text-[13.5px] text-slate"><LocateFixed className="size-3.5" />Near Union Square</p>
            </div>
            <div className="text-right">
              <p className="text-[12px] text-slate">Bilt Points</p>
              <p className="text-[17px] font-semibold text-ink tnum">{workspace.points.toLocaleString()}</p>
            </div>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search a dish, drink or place" aria-label="Search offers and menus"
              className="h-10 rounded-md border-0 bg-mist pl-9 text-[14px] shadow-none ring-1 ring-rule ring-inset placeholder:text-slate focus-visible:ring-2 focus-visible:ring-ink" />
          </div>
          <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-0.5" role="group" aria-label="Categories">
            <Chip on={!picked.size} onClick={() => setPicked(new Set())}>All</Chip>
            {categories.map((category) => {
              const Icon = icons[category];
              return <Chip key={category} on={picked.has(category)} onClick={() => toggle(category)}><Icon className="size-3.5" />{category}</Chip>;
            })}
          </div>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Segmented label="Distance" value={radius} onChange={setRadius} options={[0.25, 0.5, 1].map((m) => ({ value: m, label: milesLabel(m) }))} />
            <Chip on={bigDeals} onClick={() => setBigDeals((v) => !v)} className="h-10 rounded-md"><Percent className="size-3.5" />30+ off</Chip>
          </div>
          <div className="flex items-center justify-between">
            <p className="text-[13px] text-slate" aria-live="polite">{visible.length} {visible.length === 1 ? 'place' : 'places'} within {milesLabel(radius)}</p>
            <Segmented className="w-[236px]" label="Sort" value={sort} onChange={setSort}
              options={[{ value: 'nearest', label: 'Nearest' }, { value: 'ending', label: 'Ending' }, { value: 'deal', label: 'Best deal' }]} />
          </div>
        </div>

        {held.length > 0 && (
          <section className="space-y-2 border-b border-rule px-5 py-4" aria-label="Your reservations">
            {held.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-md bg-ink p-3 text-paper">
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] text-fog">Held for {Math.max(0, Math.ceil((r.expires - now) / 60000))} min</p>
                  <p className="truncate text-[14px] font-semibold">{r.item}, {r.merchant}</p>
                </div>
                <Button size="sm" className="bg-paper text-ink hover:bg-mist" onClick={() => { pay(r.id); notify(`Paid with Bilt. You earned ${Math.round((r.price / 100) * 3)} points.`); }}>Pay {money(r.price)}</Button>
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
                    <span className="flex items-center gap-1"><Footprints className="size-3.5" />{walkMinutes(row.distance)} min, {formatMiles(row.distance)}</span>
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
            <Button variant="outline" className="mt-4" onClick={() => { setPicked(new Set()); setBigDeals(false); setQuery(''); setRadius(1); }}>Show everything nearby</Button>
          </div>
        )}

        <section className="border-t border-rule px-5 py-6" aria-labelledby="benefits-title">
          <h2 id="benefits-title" className="text-[14px] font-semibold">Your Bilt dining benefits</h2>
          <ul className="mt-3 space-y-3">
            {benefits.map((b) => (
              <li key={b.title} className="flex gap-3 text-[13.5px]">
                <Check className="mt-0.5 size-4 shrink-0 text-ink" />
                <span><span className="font-medium text-ink">{b.title}.</span> <span className="text-slate">{b.detail}</span></span>
              </li>
            ))}
          </ul>
        </section>

        {workspace.transactions.length > 0 && (
          <section className="border-t border-rule px-5 py-6" aria-labelledby="orders-title">
            <h2 id="orders-title" className="text-[14px] font-semibold">Recent orders</h2>
            <ul className="mt-3 divide-y divide-rule">
              {workspace.transactions.slice(0, 6).map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
                  <span className="min-w-0"><span className="block truncate font-medium text-ink">{t.item}</span><span className="text-slate">{t.merchant}, {time.format(t.at)}</span></span>
                  <span className="text-right tnum"><span className="block font-medium text-ink">{money(t.amount)}</span><span className="text-[12px] text-slate">+{t.points} pts</span></span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>

      <section className="relative h-[64dvh] min-h-[440px] lg:h-full lg:flex-1" aria-label="Map of nearby offers">
        <CityMap className="absolute inset-0" ringCenter={you} radius={metres} radiusLabel={milesLabel(radius)} you={you}
          markers={markers} onSelect={(id) => setSelected((cur) => (cur === id ? null : id))} route={route?.points ?? null}>
          <div className="pointer-events-none absolute top-4 right-4 rounded-md bg-paper px-3 py-1.5 text-[12.5px] text-graphite shadow-lift tnum">
            {rows.length} places with live offers near you
          </div>
          <AnimatePresence>
            {active && route && (
              <StoreSheet key={active.id} row={active} metres={route.metres} onClose={() => setSelected(null)}
                reserved={workspace.reservations.some((r) => r.offerId === active.id && r.status === 'reserved')} />
            )}
          </AnimatePresence>
        </CityMap>
      </section>
    </div>
  );
}

function StoreSheet({ row, metres, onClose, reserved }: { row: Row; metres: number; onClose: () => void; reserved: boolean }) {
  const minutes = walkMinutes(metres / 1.3);
  const directions = `https://www.google.com/maps/dir/?api=1&destination=${row.lat},${row.lng}&travelmode=walking`;
  const deals = row.menu.filter((m) => m.deal);
  const rest = row.menu.filter((m) => !m.deal);
  const soldOut = row.available <= 0;
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ type: 'spring', bounce: 0, duration: 0.4 }}
      className="absolute inset-x-3 bottom-3 flex max-h-[calc(100%-5rem)] flex-col overflow-hidden rounded-md bg-paper shadow-sheet sm:right-auto sm:bottom-5 sm:left-5 sm:w-[380px]"
      role="dialog" aria-label={row.merchant}
    >
      <div className="flex items-start gap-3 border-b border-rule p-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-[26px] leading-none">{row.merchant}</h2>
          <p className="mt-1.5 text-[13px] text-slate">{row.address}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-[4px] text-slate hover:bg-mist hover:text-ink"><X className="size-4" /></button>
      </div>
      <div className="flex items-center gap-4 border-b border-rule px-4 py-3">
        <div className="flex-1">
          <p className="text-[22px] leading-none font-semibold text-ink tnum">{minutes} min walk</p>
          <p className="mt-1 text-[12.5px] text-slate tnum">{formatMiles(metres)} by the route on the map</p>
        </div>
        <Button asChild variant="outline" className="h-9">
          <a href={directions} target="_blank" rel="noopener noreferrer"><Navigation className="size-4" />Directions<ArrowUpRight className="size-3.5 text-slate" /></a>
        </Button>
      </div>
      <div className="overflow-y-auto px-4 py-3">
        <p className="text-[12.5px] font-medium text-ink">{row.discount}% off these, {soldOut ? 'all claimed' : `${row.available} left`}</p>
        <ul className="mt-1 divide-y divide-rule">
          {deals.map((m) => (
            <li key={m.name} className="flex items-center gap-3 py-2.5 text-[13.5px]">
              <span className="min-w-0 flex-1 truncate text-ink">{m.name}</span>
              <s className="text-[12.5px] text-slate tnum">{money(m.price)}</s>
              <span className="w-14 text-right font-semibold text-ink tnum">{money(discounted(m.price, row.discount))}</span>
              <Button size="sm" className="h-7 px-2.5 text-[12.5px]" disabled={soldOut || reserved}
                onClick={() => {
                  reserve({ offerId: row.id, merchant: row.merchant, item: m.name, price: discounted(m.price, row.discount), original: m.price });
                  notify(`${m.name} reserved at ${row.merchant}. Pay within 20 minutes.`);
                }}>
                {reserved ? <Check className="size-3.5" /> : 'Reserve'}
              </Button>
            </li>
          ))}
        </ul>
        {rest.length > 0 && (
          <details className="group mt-2">
            <summary className="cursor-pointer list-none py-2 text-[12.5px] font-medium text-slate hover:text-ink">Full menu, {rest.length} more items</summary>
            <ul className="divide-y divide-rule">
              {rest.map((m) => (
                <li key={m.name} className="flex justify-between py-2 text-[13px]"><span className="text-graphite">{m.name}</span><span className="text-slate tnum">{money(m.price)}</span></li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </motion.div>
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
