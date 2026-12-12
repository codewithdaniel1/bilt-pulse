import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CityMap, type MapMarker } from '@/components/map/CityMap';
import { MILE, toScene } from '@/lib/geo';
import { walkingRoute } from '@/lib/route';
import { intensity, type DayType } from '@/lib/traffic';
import './styles.css';

type Place = { lat: number; lng: number };
type MapState = {
  type: 'pulse:map';
  merchant: Place & { name: string };
  customer: Place | null;
  radius: number;
  merchantView: boolean;
  editable: boolean;
  live: boolean;
};

function Neighborhood() {
  const [state, setState] = useState<MapState | null>(null);
  const [traffic, setTraffic] = useState(true);
  const [previewHour, setPreviewHour] = useState<number | null>(null);
  const [dragRadius, setDragRadius] = useState<number | null>(null);
  const now = new Date();
  const day: DayType = now.getDay() === 0 || now.getDay() === 6 ? 'weekend' : 'weekday';
  const hour = previewHour ?? now.getHours() + now.getMinutes() / 60;
  useEffect(() => {
    function receive(event: MessageEvent<MapState>) {
      if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'pulse:map') return;
      setState(event.data);
    }
    addEventListener('message', receive);
    window.parent.postMessage({ type: 'pulse:map-ready' }, location.origin);
    return () => removeEventListener('message', receive);
  }, []);

  const merchant = state?.merchant;
  const start = state?.customer;
  const destination = useMemo(() => merchant && toScene(merchant.lat, merchant.lng), [merchant]);
  const you = useMemo(() => start && toScene(start.lat, start.lng), [start]);
  const walk = useMemo(() => you && destination ? walkingRoute(you, destination, intensity(day, hour)) : null,
    [you, destination, day, hour]);
  const walkingMinutes = walk ? Math.max(1, Math.round(walk.seconds / 60)) : null;
  useEffect(() => {
    window.parent.postMessage({ type: 'pulse:walking-minutes', minutes: walkingMinutes }, location.origin);
  }, [state, walkingMinutes]);

  if (!merchant || !destination || !state) return null;
  const markers: MapMarker[] = [{
    id: 'merchant', position: destination, title: merchant.name, detail: 'Merchant', active: state.live,
  }];
  function commitRadius(meters: number) {
    const selected = [0.25, 0.5, 1].reduce((nearest, radius) =>
      Math.abs(radius * MILE - meters) < Math.abs(nearest * MILE - meters) ? radius : nearest);
    setDragRadius(null);
    window.parent.postMessage({ type: 'pulse:map-radius', radius: selected }, location.origin);
  }
  return (
    <CityMap className="relative h-dvh" ringCenter={state.merchantView ? destination : you ?? destination}
      radius={dragRadius ?? state.radius * MILE} radiusLabel={`${((dragRadius ?? state.radius * MILE) / MILE).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')} mi`}
      onRadiusChange={state.editable ? setDragRadius : undefined}
      onRadiusCommit={state.editable ? commitRadius : undefined}
      traffic={traffic ? { day, hour } : null} you={you} route={walk?.points}
      markers={markers} live={state.live}>
      <div className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-pressed={traffic} onClick={() => setTraffic(!traffic)}
          className="pointer-events-auto rounded-md bg-paper px-3 py-2 text-xs font-semibold shadow-lift">
          {traffic ? 'Hide traffic' : 'Show traffic'}
        </button>
        {walkingMinutes !== null && (
          <p className="rounded-md bg-paper px-3 py-2 text-xs font-semibold shadow-lift">{walkingMinutes} min walk from Bilt HQ</p>
        )}
        {state.editable && (
          <p className="rounded-md bg-paper px-3 py-2 text-xs shadow-lift">Drag the ring to set the offer radius</p>
        )}
      </div>
      {state.merchantView && traffic && (
        <label className="absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-2 rounded-md bg-paper px-3 py-2 text-xs shadow-lift">
          Modeled traffic at {new Intl.DateTimeFormat('en-US', {hour: 'numeric', timeZone: 'UTC'}).format(new Date(Date.UTC(2000, 0, 1, hour)))}
          <input className="min-w-20 flex-1 accent-ink" type="range" min="0" max="23" step="1"
            value={Math.floor(hour)} onChange={(event) => setPreviewHour(Number(event.target.value))} />
          {previewHour !== null && <button className="underline" type="button" onClick={() => setPreviewHour(null)}>Now</button>}
        </label>
      )}
    </CityMap>
  );
}

createRoot(document.getElementById('root')!).render(<Neighborhood />);
