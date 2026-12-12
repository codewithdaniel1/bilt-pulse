import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { distance, MILE, toScene } from '@/lib/geo';
import { walkingRoute, walkMinutesFrom } from '@/lib/route';
import { intensity, type DayType } from '@/lib/traffic';
import { useNow } from '@/lib/useNow';
import './styles.css';

type Place = { lat: number; lng: number };
type Merchant = Place & { id: string; name: string; address: string; logo?: string };
type Listing = Omit<Merchant, keyof Place> & {
  location: Place & { source?: string };
  source?: string;
  distanceMeters?: number;
};
type MapState = {
  type: 'pulse:map';
  merchant: Merchant | null;
  area: (Place & { radiusMeters: number }) | null;
  listings: Listing[];
  customer: Place | null;
  customers: (Place & { distanceMiles: number })[];
  radius: number;
  merchantView: boolean;
  editable: boolean;
  live: boolean;
};

function markerGroups(listings: Listing[], merchant: Merchant | null) {
  const mapped = new Map(listings.map((listing) => [listing.id, listing]));
  if (merchant) {
    const listing = mapped.get(merchant.id);
    mapped.set(merchant.id, { ...listing, ...merchant, location: listing?.location ?? merchant });
  }
  const groups = new Map<string, Listing[]>();
  for (const listing of mapped.values()) {
    const { lat, lng } = listing.location;
    const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    const neighbors = groups.get(key) ?? [];
    if (listing.id === merchant?.id) neighbors.unshift(listing);
    else neighbors.push(listing);
    groups.set(key, neighbors);
  }
  return groups;
}

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
});
const hourLabel = new Intl.DateTimeFormat('en-US', { hour: 'numeric', timeZone: 'UTC' });
const radiusLabel = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

function Neighborhood() {
  const [state, setState] = useState<MapState | null>(null);
  const [layer, setLayer] = useState<'traffic' | 'walk' | 'streets'>('traffic');
  const [previewHour, setPreviewHour] = useState<number | null>(null);
  const [dragRadius, setDragRadius] = useState<number | null>(null);
  const [selectedPin, setSelectedPin] = useState<string | null>(null);
  const [selectedListing, setSelectedListing] = useState<string | null>(null);
  const now = useNow(60_000);
  const time = Object.fromEntries(clock.formatToParts(now).map((part) => [part.type, part.value]));
  const day: DayType = time.weekday === 'Sun' || time.weekday === 'Sat' ? 'weekend' : 'weekday';
  const hour = previewHour ?? Number(time.hour) + Number(time.minute) / 60;
  const trafficLevel = intensity(day, hour);
  const walkingLevel = Math.round(trafficLevel * 20) / 20;

  useEffect(() => {
    function receive(event: MessageEvent<MapState>) {
      if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'pulse:map') return;
      setState(event.data);
    }
    addEventListener('message', receive);
    window.parent.postMessage({ type: 'pulse:map-ready' }, location.origin);
    return () => removeEventListener('message', receive);
  }, []);

  const focus = state?.merchantView ? state.merchant : state?.customer ?? state?.area ?? state?.merchant;
  const centre = useMemo(() => focus && toScene(focus.lat, focus.lng), [focus]);
  const metres = dragRadius ?? (state && !state.merchantView && !state.customer && state.area
    ? state.area.radiusMeters : (state?.radius ?? 0.5) * MILE);
  const groups = useMemo(() => {
    if (!centre || !state || state.merchantView) return new Map<string, Listing[]>();
    const nearby = markerGroups(state.listings, state.merchant);
    for (const [id, [first]] of nearby) {
      if (distance(centre, toScene(first.location.lat, first.location.lng)) > metres) nearby.delete(id);
    }
    return nearby;
  }, [centre, metres, state]);
  const choices = useMemo(() => [...groups].flatMap(([pin, items]) => items.map((item) => ({ pin, item }))), [groups]);
  const selectedGroup = selectedPin ? groups.get(selectedPin) : undefined;
  const listing = selectedGroup?.find((item) => item.id === selectedListing) ?? selectedGroup?.[0];
  const merchant = state?.merchant;
  const merchantInRange = merchant && centre && distance(centre, toScene(merchant.lat, merchant.lng)) <= metres;
  const destination = state?.merchantView ? null : listing?.location ?? (merchantInRange ? merchant : null);
  const start = state?.merchantView ? null : state?.customer;
  const you = useMemo(() => start && toScene(start.lat, start.lng), [start]);
  const target = useMemo(() => destination && toScene(destination.lat, destination.lng), [destination]);
  const walk = useMemo(() => you && target ? walkingRoute(you, target, walkingLevel) : null, [you, target, walkingLevel]);
  const walkTimes = useMemo(() => layer === 'walk' && centre ? walkMinutesFrom(centre, walkingLevel) : null,
    [layer, centre, walkingLevel]);
  const customers = useMemo(() => state?.merchantView
    ? state.customers.filter(({ distanceMiles }) => distanceMiles * MILE <= metres).slice(0, 256).map(({ lat, lng }) => toScene(lat, lng))
    : [], [state, metres]);
  const markers: MapMarker[] = [...groups].map(([id, items]) => {
    const first = items[0];
    return {
      id, position: toScene(first.location.lat, first.location.lng), title: first.name,
      detail: items.length > 1 ? `+${items.length - 1}` : '', logo: first.logo,
      active: selectedPin ? id === selectedPin : first.id === state?.merchant?.id,
    };
  });

  if (!centre || !state) return <p className="p-4 text-sm">Loading neighborhood map…</p>;
  const walkingMinutes = walk ? Math.max(1, Math.round(walk.seconds / 60)) : null;

  function commitRadius(meters: number) {
    const selected = [0.25, 0.5, 1].reduce((nearest, radius) =>
      Math.abs(radius * MILE - meters) < Math.abs(nearest * MILE - meters) ? radius : nearest);
    setDragRadius(null);
    window.parent.postMessage({ type: 'pulse:map-radius', radius: selected }, location.origin);
  }

  return (
    <CityMap key={`${centre[0]},${centre[1]}`} className="relative h-dvh" ringCenter={centre}
      radius={metres} radiusLabel={`${radiusLabel.format(metres / MILE)} mi`}
      onRadiusChange={state.editable ? setDragRadius : undefined}
      onRadiusCommit={state.editable ? commitRadius : undefined}
      traffic={layer === 'traffic' ? { day, hour } : null} route={walk?.points}
      walkTimes={walkTimes} customers={customers} markers={markers} live={state.live}
      onSelect={(id) => { setSelectedPin(id); setSelectedListing(null); }}>
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap gap-1 rounded-md bg-paper p-1 shadow-lift" role="group" aria-label="Map layers">
          <button type="button" aria-pressed={layer === 'traffic'} onClick={() => setLayer(layer === 'traffic' ? 'streets' : 'traffic')}
            className="rounded px-2 py-1.5 text-xs font-semibold aria-pressed:bg-ink aria-pressed:text-paper">Traffic</button>
          {state.merchantView && (
            <button type="button" aria-pressed={layer === 'walk'} onClick={() => setLayer(layer === 'walk' ? 'streets' : 'walk')}
              className="rounded px-2 py-1.5 text-xs font-semibold aria-pressed:bg-ink aria-pressed:text-paper">Walk times</button>
          )}
        </div>
        {walkingMinutes !== null && (
          <p className="rounded-md bg-paper px-3 py-2 text-xs font-semibold shadow-lift">{walkingMinutes} min walk from Bilt HQ</p>
        )}
        {choices.length > 1 && (
          <select aria-label="Find a merchant on the map" value={listing?.id ?? ''}
            onChange={(event) => {
              const choice = choices.find(({ item }) => item.id === event.target.value);
              setSelectedPin(choice?.pin ?? null);
              setSelectedListing(choice?.item.id ?? null);
            }}
            className="pointer-events-auto max-w-full rounded-md bg-paper px-2 py-2 text-xs font-semibold shadow-lift">
            <option value="">Find a merchant</option>
            {choices.map(({ item }) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        )}
      </div>
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-end gap-2">
        {listing && (
          <section className="pointer-events-auto w-60 max-w-full rounded-md bg-paper p-3 text-xs shadow-lift" aria-label="Selected map location">
            <div className="flex items-start justify-between gap-2">
              <strong className="text-sm">{listing.name}</strong>
              <button type="button" className="underline" onClick={() => setSelectedPin(null)}>Close</button>
            </div>
            {selectedGroup && selectedGroup.length > 1 && (
              <select aria-label="Merchants at this location" value={listing.id} onChange={(event) => setSelectedListing(event.target.value)}
                className="mt-1 w-full rounded border border-rule px-1 py-1">
                {selectedGroup.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            )}
            <p className="mt-1">{listing.address}</p>
            <p className="mt-1 text-slate">
              {listing.source === 'bilt_mcp' ? 'Bilt listing' : 'Merchant location'}
              {listing.location.source === 'nyc_geosearch' ? ' · NYC address pin' : listing.location.source === 'market_building' ? ' · Approximate building pin' : ''}
            </p>
          </section>
        )}
        {state.merchantView && layer === 'traffic' && (
          <label className="pointer-events-auto flex w-full flex-wrap items-center gap-2 rounded-md bg-paper px-3 py-2 text-xs shadow-lift">
            Modeled traffic at {hourLabel.format(new Date(Date.UTC(2000, 0, 1, hour)))}
            <input className="min-w-20 flex-1 accent-ink" type="range" min="0" max="23" step="1"
              value={Math.floor(hour)} onChange={(event) => setPreviewHour(Number(event.target.value))} />
            {previewHour !== null && <button className="underline" type="button" onClick={() => setPreviewHour(null)}>Now</button>}
          </label>
        )}
      </div>
    </CityMap>
  );
}

createRoot(document.getElementById('root')!).render(<Neighborhood />);
