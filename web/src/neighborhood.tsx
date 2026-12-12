import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Footprints, MapPin, Search, Timer, UserRound, X } from 'lucide-react';
import { Shape, Vector2, DoubleSide } from 'three';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { DistanceSlider } from '@/components/ui/distance-slider';
import harborLand from '@/data/city/ny-harbor-land.json';
import { distance, MILE, toScene } from '@/lib/geo';
import { walkingRoute, walkMinutesFrom } from '@/lib/route';
import { intensity, streets, type DayType } from '@/lib/traffic';
import { useNow } from '@/lib/useNow';
import './styles.css';

type Region = 'bilt-hq-local' | 'bilt-hq';
type Place = { lat: number; lng: number };
type Merchant = Place & { id: string; name: string; address: string | null; logo?: string | null };
type Listing = Omit<Merchant, keyof Place> & {
  location: Place & { source?: string };
  source?: string;
  distanceMeters?: number;
  cuisine?: string | null;
  rating?: number | null;
  priceRange?: string | null;
  diningPartner?: boolean | null;
};
type MapState = {
  type: 'pulse:map';
  merchant: Merchant | null;
  region: Region;
  area: (Place & { radiusMeters: number }) | null;
  loading: boolean;
  listings: Listing[];
  customer: Place | null;
  customers: (Place & { distanceMiles: number })[];
  radius: number;
  merchantView: boolean;
  simulated: boolean;
  editable: boolean;
  live: boolean;
};

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
});
const hourLabel = new Intl.DateTimeFormat('en-US', { hour: 'numeric', timeZone: 'UTC' });
const radiusLabel = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const offerAreas = [
  { miles: 0.25, name: 'Nearby', label: '¼ mi' },
  { miles: 0.5, name: 'Neighborhood', label: '½ mi' },
  { miles: 1, name: 'Wider area', label: '1 mi' },
];
const nearestOfferArea = (miles: number) => offerAreas.reduce((best, area) =>
  Math.abs(area.miles - miles) < Math.abs(best.miles - miles) ? area : best);
const mapControl = 'pointer-events-auto rounded-md bg-paper px-3 py-2 text-[13px] font-semibold text-graphite shadow-lift';
const layerButton = 'flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-semibold text-graphite hover:text-ink aria-pressed:bg-ink aria-pressed:text-paper';
const pinLabels: Record<string, string> = {
  nyc_geosearch: 'NYC address pin',
  us_census_geocoder: 'Estimated street pin',
  market_building: 'Approximate building pin',
};

function markerGroups(state: MapState, centre: [number, number], metres: number, cluster: boolean, coversDirectory: boolean) {
  const mapped = new Map(state.listings.map((listing) => [listing.id, listing]));
  const { merchant } = state;
  if (merchant && !mapped.has(merchant.id) && distance(centre, toScene(merchant.lat, merchant.lng)) <= metres) {
    mapped.set(merchant.id, { ...merchant, location: merchant });
  }
  const groups = new Map<string, Listing[]>();
  for (const listing of mapped.values()) {
    const { lat, lng } = listing.location;
    const position = toScene(lat, lng);
    if (!coversDirectory && distance(centre, position) > metres) continue;
    // The wide overview groups crowded areas. The local map stacks only shared address pins.
    const key = cluster ? position.map((metre) => Math.floor(metre / 750)).join(',')
      : `${lat.toFixed(5)},${lng.toFixed(5)}`;
    const neighbors = groups.get(key) ?? [];
    if (listing.id === merchant?.id) neighbors.unshift(listing);
    else neighbors.push(listing);
    groups.set(key, neighbors);
  }
  return groups;
}

const harborShapes = harborLand.polygons.map(([exterior, ...holes]) => {
  const points = (ring: number[][]) => ring.map(([lng, lat]) => new Vector2(...toScene(lat, lng)));
  const shape = new Shape(points(exterior));
  for (const ring of holes) shape.holes.push(new Shape(points(ring)));
  return shape;
});

function HarborGround() {
  return (
    <mesh rotation-x={Math.PI / 2} position-y={-0.1}>
      <shapeGeometry args={[harborShapes]} />
      <meshBasicMaterial color="#eee" side={DoubleSide} />
    </mesh>
  );
}

/** David's walking-time estimate uses the median mapped street point at the edge of the ring. */
function minutesToEdge(centre: [number, number], radius: number, walkField: Float32Array[]) {
  const times: number[] = [];
  streets.forEach(({ points }, index) => {
    const streetTimes = walkField[index];
    for (let i = 0; i < points.length; i += 2) {
      const metres = Math.hypot(points[i] - centre[0], points[i + 1] - centre[1]);
      if (Math.abs(metres - radius) < 60 && streetTimes[i / 2] < 90) times.push(streetTimes[i / 2]);
    }
  });
  times.sort((a, b) => a - b);
  return Math.max(1, Math.round(times[Math.floor(times.length / 2)] ?? radius / 80));
}

function MerchantMap({ state }: { state: MapState }) {
  const [layer, setLayer] = useState<'traffic' | 'walk'>('traffic');
  const [showCustomers, setShowCustomers] = useState(true);
  const [previewHour, setPreviewHour] = useState<number | null>(null);
  const [dragRadius, setDragRadius] = useState<number | null>(null);
  const now = useNow(60_000);
  const time = Object.fromEntries(clock.formatToParts(now).map((part) => [part.type, part.value]));
  const day: DayType = time.weekday === 'Sun' || time.weekday === 'Sat' ? 'weekend' : 'weekday';
  const hour = previewHour ?? Number(time.hour) + Number(time.minute) / 60;
  const walkLevel = Math.round(intensity(day, hour) * 20) / 20;
  const lat = state.merchant?.lat;
  const lng = state.merchant?.lng;
  const centre = useMemo(() => lat !== undefined && lng !== undefined ? toScene(lat, lng) : null, [lat, lng]);
  const metres = dragRadius ?? state.radius * MILE;
  const inside = useMemo(() => state.customers.filter(({ distanceMiles }) => distanceMiles * MILE <= metres), [state.customers, metres]);
  const customers = useMemo(() => inside.map(({ lat, lng }) => toScene(lat, lng)), [inside]);
  const walkField = useMemo(() => centre ? walkMinutesFrom(centre, walkLevel) : null, [centre, walkLevel]);
  const edgeMinutes = useMemo(() => centre && walkField ? minutesToEdge(centre, metres, walkField) : null, [centre, metres, walkField]);
  if (!centre) return <p className="p-4 text-sm">Merchant location is unavailable.</p>;

  const miles = metres / MILE;
  const nearest = nearestOfferArea(miles);

  function commitRadius(radius: number) {
    setDragRadius(null);
    window.parent.postMessage({ type: 'pulse:map-radius', radius }, location.origin);
  }

  return (
    <CityMap className="relative h-dvh" ringCenter={centre} radius={metres} maxRadiusMiles={1}
      radiusLabel={`${radiusLabel.format(miles)} mi · ${edgeMinutes} min walk`}
      onRadiusChange={state.editable ? setDragRadius : undefined}
      onRadiusCommit={state.editable ? (meters) => commitRadius(nearestOfferArea(meters / MILE).miles) : undefined}
      traffic={layer === 'traffic' ? { day, hour } : null} walkTimes={layer === 'walk' ? walkField : null}
      customers={showCustomers ? customers : []} live={state.live}>
      <div className="pointer-events-none absolute inset-x-3 top-3 z-50 grid gap-2 sm:inset-x-4 sm:top-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          {state.simulated && (
            <button type="button" aria-pressed={showCustomers} aria-label="Show simulated customers"
              onClick={() => setShowCustomers((value) => !value)}
              className={`${mapControl} flex items-center gap-2 text-left`}>
              <span aria-hidden className={`grid size-6 place-items-center rounded-full ring-1 ${showCustomers ? 'bg-paper text-ink ring-ink' : 'bg-mist text-fog ring-rule'}`}>
                <UserRound className="size-3.5" strokeWidth={2.5} />
              </span>
              <span><strong>{inside.length}</strong> simulated {inside.length === 1 ? 'customer' : 'customers'}<span className="block text-[11px] font-normal text-slate">{showCustomers ? 'Inside the offer radius' : 'Markers hidden'}</span></span>
            </button>
          )}
          <div className="pointer-events-auto flex flex-wrap gap-1 rounded-md bg-paper p-1 shadow-lift" role="group" aria-label="Map layers">
            <button className={layerButton} type="button" aria-pressed={layer === 'walk'} onClick={() => setLayer('walk')}><Timer aria-hidden className="size-4" />Walk times</button>
            <button className={layerButton} type="button" aria-pressed={layer === 'traffic'} onClick={() => setLayer('traffic')}><Footprints aria-hidden className="size-4" />Busy streets</button>
          </div>
        </div>
        {state.editable && (
          <div className="pointer-events-auto grid w-full max-w-sm grid-cols-3 gap-1 rounded-md bg-paper p-1 shadow-lift" role="group" aria-label="Offer map radius">
            {offerAreas.map(({ miles, name, label }) => (
              <button key={miles} type="button" aria-pressed={nearest.miles === miles} onClick={() => commitRadius(miles)}
                className={`${layerButton} flex-col justify-center gap-0 px-1 py-1`}>
                <span>{name}</span><span className="font-normal">{label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {layer === 'traffic' && (
        <label className={`${mapControl} absolute inset-x-3 bottom-3 z-50 flex flex-wrap items-center gap-2 sm:inset-x-4 sm:bottom-4`}>
          Modeled traffic at {hourLabel.format(new Date(Date.UTC(2000, 0, 1, hour)))}
          <input className="min-w-20 flex-1 accent-ink" type="range" min="0" max="23" step="1"
            value={Math.floor(hour)} onChange={(event) => setPreviewHour(Number(event.target.value))} />
          {previewHour !== null && <button type="button" className="underline" onClick={() => setPreviewHour(null)}>Now</button>}
        </label>
      )}
    </CityMap>
  );
}

function CustomerMap({ state }: { state: MapState }) {
  const [showTraffic, setShowTraffic] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [dragRadius, setDragRadius] = useState<number | null>(null);
  const now = useNow(60_000);
  const time = Object.fromEntries(clock.formatToParts(now).map((part) => [part.type, part.value]));
  const day: DayType = time.weekday === 'Sun' || time.weekday === 'Sat' ? 'weekend' : 'weekday';
  const hour = Number(time.hour) + Number(time.minute) / 60;
  const walkLevel = Math.round(intensity(day, hour) * 20) / 20;
  const wide = state.region === 'bilt-hq';
  const maxMiles = wide ? 5 : 1.5;
  const miles = state.radius;
  const focus = (wide ? state.area ?? state.customer : state.customer ?? state.area) ?? state.merchant;
  const centre = useMemo(() => focus && toScene(focus.lat, focus.lng), [focus]);
  const metres = dragRadius ?? miles * MILE;
  const clustered = wide && metres > 1.5 * MILE;
  const coversDirectory = Boolean(state.area && focus?.lat === state.area.lat &&
    focus.lng === state.area.lng && metres >= state.area.radiusMeters);
  const groups = useMemo(() => centre ? markerGroups(state, centre, metres, clustered, coversDirectory) : new Map<string, Listing[]>(),
    [state, centre, metres, clustered, coversDirectory]);
  const choices = useMemo(() => [...groups].flatMap(([pin, items]) => items.map((item) => ({ pin, item })))
    .sort((a, b) => a.item.name.localeCompare(b.item.name)), [groups]);
  const matches = choices.filter(({ item }) => `${item.name} ${item.address ?? ''} ${item.cuisine ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const selected = choices.find(({ item }) => item.id === selectedId);
  const listing = selected?.item;
  const listingsAtPin = selected && groups.get(selected.pin);
  const start = useMemo(() => state.customer && toScene(state.customer.lat, state.customer.lng), [state.customer]);
  const destination = listing?.location ?? (!state.loading ? state.merchant : null);
  const target = useMemo(() => destination && toScene(destination.lat, destination.lng), [destination]);
  const walk = useMemo(() => !wide && start && target && centre && distance(centre, target) <= metres
    ? walkingRoute(start, target, walkLevel) : null, [wide, start, target, centre, metres, walkLevel]);

  const markers = useMemo<MapMarker[]>(() => [...groups].map(([id, items]) => {
    const active = selected?.pin === id;
    const first = (active && listing) || items[0];
    return {
      id, position: toScene(first.location.lat, first.location.lng),
      title: clustered && items.length > 1 && !active ? String(items.length) + ' merchants' : first.name,
      detail: !clustered && items.length > 1 ? `+${items.length - 1}` : '',
      logo: clustered && items.length > 1 && !active ? undefined : first.logo ?? undefined,
      active: active || (!selected && first.id === state.merchant?.id),
    };
  }), [groups, listing, selected, state.merchant?.id, clustered]);

  if (!centre) return <p className="p-4 text-sm">Loading neighborhood map…</p>;
  const walkingMinutes = walk ? Math.max(1, Math.round(walk.seconds / 60)) : null;

  function setMapRadius(value: number) {
    setDragRadius(null);
    window.parent.postMessage({ type: 'pulse:map-radius', region: state.region, radius: value }, location.origin);
  }

  return (
    <CityMap className={`relative h-dvh ${wide ? 'map-overview' : ''}`}
      ringCenter={centre} radius={metres} radiusLabel={`${radiusLabel.format(metres / MILE)} mi`}
      frameRadius={miles * MILE}
      maxRadiusMiles={maxMiles} onRadiusChange={setDragRadius}
      onRadiusCommit={(meters) => setMapRadius(Math.round(meters / MILE * 20) / 20)}
      maxZoomOut={wide ? 30_000 : 10_000} ground={wide ? <HarborGround /> : undefined}
      you={start} traffic={showTraffic && !wide ? { day, hour } : null}
      markers={markers} route={listing ? walk?.points : undefined}
      onSelect={(id) => setSelectedId((current) => id === selected?.pin ? '' : groups.get(id)?.[0].id ?? current)}>
      <div className="pointer-events-none absolute inset-x-3 top-3 z-50 grid gap-2 sm:inset-x-4 sm:top-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-md bg-paper p-1 shadow-lift" role="group" aria-label="Map area">
            {([['bilt-hq-local', '1.5 mi from Bilt HQ'], ['bilt-hq', '5 mi from Bilt HQ']] as const).map(([region, label]) => (
              <button key={region} className={layerButton} type="button" aria-pressed={state.region === region}
                onClick={() => {
                  if (state.region === region) return;
                  setQuery('');
                  setSelectedId('');
                  setDragRadius(null);
                  window.parent.postMessage({ type: 'pulse:map-area', region }, location.origin);
                }}>{label}</button>
            ))}
          </div>
          {!wide && (
            <button type="button" aria-pressed={showTraffic} onClick={() => setShowTraffic((value) => !value)}
              className={`${mapControl} flex items-center gap-1.5 aria-pressed:bg-ink aria-pressed:text-paper`}>
              <Footprints aria-hidden className="size-4" />Busy sidewalks
            </button>
          )}
        </div>
        <div className="grid max-w-xl grid-cols-2 items-start gap-2">
          <div className={`${mapControl} grid min-w-0 gap-1 p-2`}>
            <label className="flex items-center gap-1.5">
              <Search aria-hidden className="size-4 shrink-0" />
              <input type="search" aria-label="Search merchants on the map" placeholder="Search merchants"
                className="min-w-0 flex-1 rounded-md px-1 py-1 text-[13px]" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <select aria-label="Find a merchant on the map" disabled={!matches.length} value={matches.some(({ item }) => item.id === selectedId) ? selectedId : ''}
              className="w-full rounded-md border border-rule px-2 py-1.5 text-[12px]"
              onChange={(event) => setSelectedId(event.target.value)}>
              <option value="">{state.loading ? 'Loading merchants…' : matches.length ? 'Find a merchant' : 'No merchants found'}</option>
              {matches.map(({ item }) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
          <DistanceSlider value={metres / MILE} max={maxMiles} onChange={setMapRadius} className={`${mapControl} min-w-0`} />
          {walkingMinutes !== null && !listing && <p className={`${mapControl} col-span-2 justify-self-start`}>{walkingMinutes} min walk from Bilt HQ</p>}
        </div>
      </div>
      {wide && !listing && <span className="absolute bottom-2 right-3 text-[10px] text-slate">Made with Natural Earth</span>}
      {listing && (
        <section className="absolute inset-x-3 bottom-3 z-50 max-h-[47%] overflow-y-auto rounded-xl border border-rule bg-paper p-3 shadow-sheet sm:left-auto sm:right-4 sm:w-80 sm:p-4"
          aria-label="Selected map location" tabIndex={-1} onKeyDown={(event) => { if (event.key === 'Escape') setSelectedId(''); }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold text-slate">{[listing.source === 'bilt_mcp' ? 'Bilt listing' : 'Merchant location', pinLabels[listing.location.source ?? '']].filter(Boolean).join(' · ')}</span>
              <h2 className="mt-0.5 text-xl leading-tight font-bold tracking-tight sm:text-2xl">{listing.name}</h2>
            </div>
            <button type="button" className="rounded-md p-1.5 hover:bg-mist" aria-label="Close merchant details" onClick={() => setSelectedId('')}><X aria-hidden className="size-4" /></button>
          </div>
          {listing.address && <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-slate"><MapPin aria-hidden className="size-3.5 shrink-0" />{listing.address}</p>}
          {(listing.cuisine || listing.priceRange || listing.rating !== null && listing.rating !== undefined) && (
            <p className="mt-1 text-[13px]">{[listing.cuisine, listing.priceRange, listing.rating != null ? `★ ${listing.rating}` : null].filter(Boolean).join(' · ')}</p>
          )}
          {walkingMinutes !== null && <p className="mt-1.5 text-[13px]">{walkingMinutes} min walk from Bilt HQ</p>}
          {listingsAtPin && listingsAtPin.length > 1 && (
            <select aria-label={clustered ? 'Merchants near this pin' : 'Merchants at this location'} value={listing.id} onChange={(event) => setSelectedId(event.target.value)}
              className="mt-2 w-full rounded-md border border-rule px-2 py-1.5 text-[12px]">
              {listingsAtPin.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          )}
          <a className="mt-2 inline-block text-[13px] font-semibold underline"
            href={`https://www.google.com/maps/search/?api=1&query=${listing.location.lat},${listing.location.lng}`}
            target="_blank" rel="noopener noreferrer">Open in Maps <span aria-hidden>↗</span></a>
        </section>
      )}
    </CityMap>
  );
}

function Neighborhood() {
  const [state, setState] = useState<MapState | null>(null);
  useEffect(() => {
    function receive(event: MessageEvent<MapState>) {
      if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'pulse:map') return;
      setState(event.data);
    }
    addEventListener('message', receive);
    window.parent.postMessage({ type: 'pulse:map-ready' }, location.origin);
    return () => removeEventListener('message', receive);
  }, []);
  if (!state) return <p className="p-4 text-sm">Loading neighborhood map…</p>;
  return state.merchantView ? <MerchantMap state={state} /> : <CustomerMap state={state} />;
}

createRoot(document.getElementById('root')!).render(<Neighborhood />);
