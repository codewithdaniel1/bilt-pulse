import { useEffect, useMemo, useState } from 'react';
import { Dialog } from 'radix-ui';
import { Check, ChevronDown, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { biltHq } from '@/data/locations';
import { searchNycLocations, type LocationResult } from '@/lib/location-search';

const browseLocations = [
  { label: 'Astoria', lat: 40.7644, lng: -73.9235 },
  { label: 'Bedford-Stuyvesant', lat: 40.6872, lng: -73.9418 },
  { label: 'Brooklyn', lat: 40.6782, lng: -73.9442 },
  { label: 'Bushwick', lat: 40.6944, lng: -73.9213 },
  { label: 'Chelsea', lat: 40.7465, lng: -73.9940 },
  { label: 'DUMBO', lat: 40.7033, lng: -73.9881 },
  { label: 'Downtown Brooklyn', lat: 40.6926, lng: -73.9903 },
  { label: 'East Village', lat: 40.7265, lng: -73.9815 },
  { label: 'Financial District', lat: 40.7075, lng: -74.0113 },
  { label: 'Flushing', lat: 40.7654, lng: -73.8171 },
  { label: 'Greenpoint', lat: 40.7305, lng: -73.9515 },
  { label: 'Harlem', lat: 40.8116, lng: -73.9465 },
  { label: 'Jackson Heights', lat: 40.7557, lng: -73.8831 },
  { label: 'Long Island City', lat: 40.7441, lng: -73.9480 },
  { label: 'Lower East Side', lat: 40.7185, lng: -73.9882 },
  { label: 'Manhattan', lat: 40.7831, lng: -73.9712 },
  { label: 'Midtown', lat: 40.7549, lng: -73.9840 },
  { label: 'Park Slope', lat: 40.6720, lng: -73.9770 },
  { label: 'Prospect Heights', lat: 40.6774, lng: -73.9668 },
  { label: 'Queens', lat: 40.7282, lng: -73.7949 },
  { label: 'SoHo', lat: 40.7233, lng: -73.9985 },
  { label: 'Staten Island', lat: 40.5795, lng: -74.1502 },
  { label: 'The Bronx', lat: 40.8448, lng: -73.8648 },
  { label: 'Union Square', lat: 40.7359, lng: -73.9911 },
  { label: 'Upper East Side', lat: 40.7736, lng: -73.9566 },
  { label: 'Upper West Side', lat: 40.7870, lng: -73.9754 },
  { label: 'West Village', lat: 40.7358, lng: -74.0076 },
  { label: 'Williamsburg', lat: 40.7081, lng: -73.9571 },
];

export type BrowsingLocation = {
  lat: number; lng: number; label: string; source: 'hq' | 'gps' | 'search'; accuracy: number; timestamp: number;
};
export const headquartersLocation = (): BrowsingLocation => ({ ...biltHq, label: 'Bilt HQ, West 14th St', source: 'hq', accuracy: 0, timestamp: Date.now() });

export function LocationControl({ value, onChange, allowHeadquarters = true }: {
  value: BrowsingLocation; onChange: (location: BrowsingLocation) => Promise<void>; allowHeadquarters?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [remote, setRemote] = useState<{ query: string; locations: LocationResult[] }>({ query: '', locations: [] });
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const trimmedSearch = search.trim();
  useEffect(() => {
    if (!open || trimmedSearch.length < 3) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchNycLocations(trimmedSearch, controller.signal)
        .then((locations) => { setRemote({ query: trimmedSearch, locations }); setSearchError(false); })
        .catch((error) => { if (!controller.signal.aborted) setSearchError(true); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 450);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, trimmedSearch]);
  const { matches, googleMatches } = useMemo(() => {
    const query = trimmedSearch.toLocaleLowerCase();
    const local = query ? browseLocations.filter((location) => location.label.toLocaleLowerCase().includes(query)) : browseLocations;
    const found = remote.query === trimmedSearch ? remote.locations : [];
    const googleMatches = found.filter((location) => !local.some((item) => item.label.toLocaleLowerCase() === location.label.toLocaleLowerCase()));
    return { matches: [...local, ...googleMatches], googleMatches };
  }, [trimmedSearch, remote]);
  const choose = async (location: BrowsingLocation) => {
    setBusy(true); setError(null);
    try { await onChange(location); setOpen(false); setSearch(''); }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not change your location. Try again.'); }
    finally { setBusy(false); }
  };
  const locate = () => {
    if (!navigator.geolocation) { setError('Your browser does not support location.'); return; }
    setBusy(true); setError(null);
    navigator.geolocation.getCurrentPosition((position) => {
      if (position.coords.accuracy > 100) {
        setBusy(false); setError('Your location is not accurate enough yet. Try again near a window or outdoors.'); return;
      }
      void choose({ lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy,
        timestamp: position.timestamp, source: 'gps', label: 'Current location' });
    }, (error) => {
      setBusy(false);
      setError(error.code === 1 ? 'Location access is off. Allow location in your browser settings, then try again.'
        : 'Your location could not be found. Please try again.');
    }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 10000 });
  };
  return <Dialog.Root open={open} onOpenChange={(next) => { if (!busy) { setOpen(next); setError(null); if (!next) setSearch(''); } }}>
    <div className="min-w-0">
      <h1 className="text-[17px] leading-tight font-semibold tracking-[-0.02em]">Explore nearby</h1>
      <Dialog.Trigger className="mt-1 flex max-w-full items-center gap-1.5 rounded-md text-left text-[12px] text-slate hover:text-ink" aria-label={`Change location, currently ${value.label}`}>
        <MapPin className="size-3.5 shrink-0" /><span className="truncate">{value.label}</span><ChevronDown className="size-3.5 shrink-0" />
      </Dialog.Trigger>
    </div>
    <Dialog.Portal>
      <Dialog.Overlay data-ui-motion="overlay" className="fixed inset-0 z-[260] bg-ink/35" />
      <Dialog.Content data-ui-motion="sheet" className="fixed top-1/2 left-1/2 z-[261] w-[calc(100%-2rem)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-rule bg-paper p-6 shadow-sheet">
        <div className="flex items-start justify-between gap-4">
          <Dialog.Title className="text-[22px] font-semibold tracking-tight">Choose location</Dialog.Title>
          <Dialog.Close asChild><Button variant="ghost" size="icon-sm" disabled={busy} aria-label="Close location chooser"><X className="size-4" /></Button></Dialog.Close>
        </div>
        <Dialog.Description className="mt-2 text-[13px] leading-relaxed text-slate">Choose where to browse nearby offers.</Dialog.Description>
        <div className="mt-5 space-y-2">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
            <Input value={search} onChange={(event) => { setSearch(event.target.value); setSearching(event.target.value.trim().length >= 3); setSearchError(false); }} placeholder="Search address, place or neighborhood"
              aria-label="Search address, place or neighborhood" className="h-11 pl-9" disabled={busy}
              onKeyDown={(event) => { if (event.key === 'Enter' && matches.length && !busy) { event.preventDefault(); void choose({ ...matches[0], accuracy: 0, timestamp: Date.now(), source: 'search' }); } }} />
          </label>
          {trimmedSearch && <div className="max-h-48 space-y-1 overflow-y-auto" role="list" aria-label="Matching locations">
            {matches.map((location) => <Button key={`${location.label}:${location.lat}:${location.lng}`} variant="outline" disabled={busy}
              className="h-auto min-h-11 w-full justify-start gap-3 py-2.5 text-left"
              onClick={() => void choose({ ...location, accuracy: 0, timestamp: Date.now(), source: 'search' })}>
              <MapPin className="size-4 shrink-0" /><span className="flex-1">{location.label}<span className="mt-0.5 block text-[12px] font-normal text-slate">{'detail' in location && typeof location.detail === 'string' ? location.detail : 'Browse nearby'}</span></span>
              {value.source === 'search' && value.label === location.label && <Check className="size-4" />}
            </Button>)}
            {!matches.length && <p className="px-3 py-2 text-[13px] text-slate">{searching ? 'Searching New York City…' : searchError ? 'Location search is unavailable. Try again.' : trimmedSearch.length < 3 ? 'Type at least 3 characters to search addresses and places.' : 'No matching locations in New York City.'}</p>}
            {googleMatches.length > 0 && <p className="px-3 py-1 text-[11px] text-slate">Google Maps</p>}
          </div>}
          <Button variant="outline" disabled={busy} className="h-auto w-full justify-start gap-3 py-3 text-left" onClick={locate}>
            <LocateFixed className="size-4 shrink-0" /><span>{busy ? 'Updating location…' : 'Use current location'}</span>
          </Button>
          {allowHeadquarters && <Button variant="outline" disabled={busy} className="h-auto w-full justify-start gap-3 py-3 text-left" onClick={() => void choose(headquartersLocation())}>
            <MapPin className="size-4 shrink-0" /><span className="flex-1">Bilt HQ<span className="mt-0.5 block text-[12px] font-normal text-slate">837 Washington St, New York</span></span>{value.source === 'hq' && <Check className="size-4" />}
          </Button>}
        </div>
        {error && <p role="alert" className="mt-3 text-[13px] leading-relaxed text-ink">{error}</p>}
        <p className="mt-4 text-[12px] leading-relaxed text-slate">Your browser asks permission before sharing your location. It is used for nearby offers and pickup routes. Refresh after five minutes to keep availability current.</p>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
