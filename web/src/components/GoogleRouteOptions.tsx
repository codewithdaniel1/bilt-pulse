import { useEffect, useState } from 'react';
import { Bike, Car, Footprints, TrainFront } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

type Point = { lat: number; lng: number };
type Mode = 'walk' | 'bike' | 'transit' | 'drive';
type Step = { instruction: string; mode: string; line?: string; from?: string; to?: string; departureTime?: string | null };
type Route = { mode: Mode; status: 'ok'; seconds: number; metres: number; steps: Step[]; url: string }
  | { mode: Mode; status: 'unavailable' }
  | { mode: Mode; status: 'error'; error: string };
type Comparison = { source: 'Google Maps'; checkedAt: string; fastest: Mode | null; routes: Route[] };
type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: Comparison };
const modes = [{ mode: 'walk', name: 'Walk', icon: Footprints }, { mode: 'bike', name: 'Bike', icon: Bike },
  { mode: 'transit', name: 'Transit', icon: TrainFront }, { mode: 'drive', name: 'Drive', icon: Car }] satisfies { mode: Mode; name: string; icon: typeof Bike }[];

export function GoogleRouteOptions({ origin, destination }: { origin: Point; destination: Point }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [choice, setChoice] = useState<Mode | 'best'>('best');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: 'loading' });
    const timer = setTimeout(() => {
      void fetch('/api/routes/compare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ origin, destination }) }).then(async (response) => {
        if (!response.ok) {
          const data: { error?: string } = await response.json();
          throw new Error(data.error ?? 'Google Maps could not load routes.');
        }
        const data: Comparison = await response.json();
        if (!controller.signal.aborted) setLoad({ status: 'ready', data });
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: 'error', message: error instanceof Error ? error.message : 'Google Maps could not load routes.' });
      });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [origin.lat, origin.lng, destination.lat, destination.lng, attempt]);
  const selected = load.status === 'ready' ? load.data.routes.find((route) => route.mode === (choice === 'best' ? load.data.fastest : choice)) : null;
  const providerError = load.status === 'ready' ? load.data.routes.find((route): route is Extract<Route, { status: 'error' }> => route.status === 'error')?.error : null;
  const available = load.status === 'ready' && load.data.routes.some((route) => route.status === 'ok');
  return <section className="mb-4 rounded-xl border border-rule p-3" aria-label="Google Maps route comparison">
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="text-[14px] font-semibold">How to get there</h3>
      <a href="https://maps.google.com/" target="_blank" rel="noopener noreferrer" className="text-[12px] font-medium text-slate underline">Google Maps</a>
    </div>
    {load.status === 'loading' && <p role="status" className="text-[13px] text-slate">Comparing routes for departure now…</p>}
    {load.status === 'error' && <p role="alert" className="text-[13px] text-slate">{load.message}</p>}
    {load.status === 'ready' && <>
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Travel method">
        {modes.map(({ mode, name, icon: Icon }) => {
          const route = load.data.routes.find((route) => route.mode === mode);
          const on = selected?.mode === mode;
          return <button type="button" key={mode} aria-pressed={on} disabled={route?.status !== 'ok'} onClick={() => setChoice(mode)}
            className={cn('flex min-h-20 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-[12px] disabled:opacity-40', on ? 'border-ink bg-mist' : 'border-rule hover:bg-mist')}>
            <Icon className="size-4" /><span>{name}</span>
            <span className="font-semibold tnum">{route?.status === 'ok' ? `${Math.max(1, Math.ceil(route.seconds / 60))} min` : 'Unavailable'}</span>
            {load.data.fastest === mode && <span className="text-[10px] text-slate">Fastest estimate</span>}
          </button>;
        })}
      </div>
      {selected?.status === 'ok' && <>
        <a href={selected.url} target="_blank" rel="noopener noreferrer" className="mt-3 flex min-h-10 items-center justify-center rounded-md bg-ink px-3 text-[13px] font-medium text-paper">Directions in Google Maps</a>
        {selected.steps.length > 0 && <details className="mt-3 text-[12px] text-graphite"><summary className="cursor-pointer font-medium">Route steps</summary>
          <ol className="mt-2 list-decimal space-y-2 pl-4">{selected.steps.map((step, index) => <li key={index}>{step.instruction || (step.line ? `Take ${step.line}` : 'Continue')}
            {step.from && <span className="block text-slate">{step.from} → {step.to}{step.departureTime && ` · departs ${new Date(step.departureTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}</span>}
          </li>)}</ol>
        </details>}
        <p className="mt-2 text-[11px] text-slate">{selected.mode === 'drive' ? 'Driving time excludes finding parking.' : selected.mode === 'bike' ? 'Cycling time excludes finding or unlocking a bike.' : 'Times can change with service and conditions.'}</p>
      </>}
      {!available && <p role="alert" className="mt-3 text-[12px] text-slate">{providerError ?? 'No routes are available for this trip.'}</p>}
    </>}
    {load.status !== 'loading' && <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAttempt((value) => value + 1)}>Refresh routes</Button>}
  </section>;
}
