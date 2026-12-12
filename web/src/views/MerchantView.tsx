import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Clock, Footprints, Layers, Radio, Send, Square, Users } from 'lucide-react';
import { CityMap } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { NumberStepper } from '@/components/ui/number-stepper';
import { Segmented } from '@/components/ui/segmented';
import { home } from '@/data/merchants';
import { MILE } from '@/lib/geo';
import { money } from '@/lib/format';
import { notify } from '@/lib/toast';
import { bestHours, busiestStreets, formatHour, hourly, intensity, type DayType } from '@/lib/traffic';
import { endOffer, launch, offerStatus, priceFor, statusLabel, tick, updateLive, useWorkspace, type Trigger } from '@/lib/store';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

const presets = [0.25, 0.5, 1] as const;
const nowHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const today = (): DayType => ([0, 6].includes(new Date().getDay()) ? 'weekend' : 'weekday');
export const milesLabel = (miles: number) => (Math.abs(miles - 0.25) < 0.005 ? '¼ mi' : Math.abs(miles - 0.5) < 0.005 ? '½ mi' : `${Number(miles.toFixed(2))} mi`);

export function MerchantView() {
  const workspace = useWorkspace();
  const now = useNow();
  const offer = workspace.offer;
  const status = offerStatus(offer, now);
  const live = status === 'live';

  const [trigger, setTrigger] = useState<Trigger>(offer?.trigger ?? 'Slow foot traffic');
  const [discount, setDiscount] = useState(offer?.discount ?? 25);
  const [quantity, setQuantity] = useState(offer?.quantity ?? 8);
  const [minutes, setMinutes] = useState(offer?.minutes ?? 45);
  const [radius, setRadius] = useState(offer?.radius ?? 0.5);
  const [day, setDay] = useState<DayType>(today);
  const [hour, setHour] = useState(nowHour);
  const [following, setFollowing] = useState(true);
  const [showTraffic, setShowTraffic] = useState(true);
  const [showPeople, setShowPeople] = useState(true);
  const [people, setPeople] = useState(0);
  const peopleRef = useRef(0);

  useEffect(() => { if (following) setHour(nowHour()); }, [now, following]);
  useEffect(() => {
    const timer = setInterval(() => tick(peopleRef.current), 2600);
    return () => clearInterval(timer);
  }, []);

  const onCount = useCallback((count: number) => { peopleRef.current = count; setPeople(count); }, []);
  const price = priceFor(discount);
  const contribution = price - home.cost;
  const validMargin = contribution >= home.minimumContribution;
  const metres = radius * MILE;
  const streets = useMemo(() => busiestStreets(metres, day, hour), [metres, day, hour]);
  const best = useMemo(() => bestHours(day), [day]);
  const perHour = Math.round(people * 11.5 / 10) * 10;
  const members = Math.round(people * 0.11);
  const dirty = live && offer && (offer.trigger !== trigger || offer.discount !== discount || offer.quantity !== quantity || offer.minutes !== minutes || Math.abs(offer.radius - radius) > 0.001);

  function submit() {
    const terms = { trigger, discount, quantity, minutes, radius: Math.round(radius * 100) / 100 };
    if (live) { updateLive(terms); notify('Live offer updated.'); }
    else { launch(terms); notify(`Offer launched to ${members.toLocaleString()} Pulse members in range.`); }
  }

  return (
    <div className="flex flex-col lg:h-full lg:flex-row">
      <section className="relative h-[62dvh] min-h-[420px] lg:h-full lg:flex-1" aria-label="Radius and foot traffic map">
        <CityMap
          className="absolute inset-0"
          ringCenter={[0, 0]} radius={metres}
          onRadiusChange={(m) => setRadius(m / MILE)}
          onRadiusCommit={(m) => setRadius(Math.round((m / MILE) * 20) / 20 || 0.1)}
          radiusLabel={milesLabel(radius)}
          traffic={showTraffic ? { day, hour } : null}
          people={showPeople ? { day, hour, onCount } : null}
          shopLabel={home.merchant} live={live}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 p-4 sm:p-5">
            <div className="pointer-events-auto text-ink">
              <p className="flex items-center gap-1.5 text-[12.5px] text-graphite"><Users className="size-3.5" />People in your radius now</p>
              <p className="font-serif text-[64px] leading-[0.95] tracking-[-0.02em] tnum" aria-live="polite">{people.toLocaleString()}</p>
              <p className="mt-1 text-[13px] text-graphite tnum">{members.toLocaleString()} with Pulse discovery on</p>
            </div>
            <div className="pointer-events-auto flex gap-1 rounded-md bg-paper p-1 shadow-lift">
              <LayerToggle on={showTraffic} onToggle={() => setShowTraffic((v) => !v)} icon={<Footprints className="size-4" />} label="Foot traffic" />
              <LayerToggle on={showPeople} onToggle={() => setShowPeople((v) => !v)} icon={<Layers className="size-4" />} label="People" />
            </div>
          </div>
          <TimeScrubber day={day} onDay={setDay} hour={hour} following={following} best={best}
            onHour={(h) => { setFollowing(false); setHour(h); }} onNow={() => { setFollowing(true); setHour(nowHour()); }} />
          <p className="pointer-events-none absolute top-[68px] right-5 hidden text-[12px] text-graphite sm:block">Drag the ring to set your radius</p>
        </CityMap>
      </section>

      <aside className="w-full shrink-0 border-rule bg-paper lg:h-full lg:w-[400px] lg:overflow-y-auto lg:border-l">
        <div className="px-6 pt-6 pb-5">
          <div className="flex items-center justify-between gap-3">
            <h1 className="font-serif text-[34px] leading-none tracking-[-0.01em]">{home.merchant}</h1>
            <StatusPill status={status} />
          </div>
          <p className="mt-2 text-[13.5px] text-slate">{home.address}, Union Square</p>
          <dl className="mt-5 grid grid-cols-3 divide-x divide-rule border-y border-rule">
            <Metric label="Reserved" value={offer ? `${offer.reserved}/${offer.quantity}` : '0'} />
            <Metric label="Redeemed" value={String(workspace.redeemedToday)} />
            <Metric label="Pulse sales" value={money(workspace.revenueToday)} />
          </dl>
        </div>

        <OfferPreview price={price} discount={discount} minutes={live && offer ? Math.max(0, Math.ceil((offer.expires - now) / 60000)) : minutes} live={live} radius={radius} progress={offer && live ? offer.reserved / offer.quantity : 0} />

        <form className="space-y-5 px-6 py-6" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div className="space-y-2">
            <Label htmlFor="trigger">What’s happening at the shop?</Label>
            <NativeSelect id="trigger" value={trigger} onChange={(event) => setTrigger(event.target.value as Trigger)}>
              <option>Slow foot traffic</option><option>Extra inventory</option><option>Open capacity</option>
            </NativeSelect>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="discount">Discount</Label>
              <NumberStepper id="discount" label="Discount" value={discount} min={5} max={home.maxDiscount} step={5} unit="%" onChange={setDiscount} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="quantity">Quantity</Label>
              <NumberStepper id="quantity" label="Quantity" value={quantity} min={Math.max(1, offer && live ? offer.reserved : 1)} max={home.inventory} unit="items" onChange={setQuantity} />
            </div>
          </div>
          <div className="space-y-2">
            <Label>How long it runs</Label>
            <Segmented label="How long it runs" value={minutes} onChange={setMinutes}
              options={[15, 30, 45, 60, 90].map((m) => ({ value: m, label: `${m}m` }))} />
          </div>
          <div className="space-y-2">
            <div className="flex items-baseline justify-between">
              <Label>Radius</Label>
              <span className="text-[13px] font-medium text-ink tnum">{milesLabel(radius)}</span>
            </div>
            <Segmented label="Radius preset" value={presets.find((p) => Math.abs(p - radius) < 0.001) ?? -1} onChange={(v) => setRadius(v)}
              options={presets.map((p) => ({ value: p as number, label: milesLabel(p) }))} />
            <p className="text-[12.5px] text-slate">Or drag the white ring on the map. About {perHour.toLocaleString()} people pass through it each hour at {formatHour(hour)}.</p>
          </div>

          <div className={cn('flex items-center justify-between border-y px-0 py-3 text-[13.5px]', validMargin ? 'border-rule text-graphite' : 'border-ink font-medium text-ink')}>
            <span>{validMargin ? 'You keep per item' : `Below your ${money(home.minimumContribution)} minimum per item`}</span>
            <strong className="tnum">{money(contribution)}</strong>
          </div>

          <div className="space-y-2">
            <Button type="submit" size="lg" className="h-11 w-full text-[14px]" disabled={!validMargin || (live && !dirty)}>
              {live ? <Radio className="size-4" /> : <Send className="size-4" />}
              {live ? (dirty ? 'Update live offer' : 'Offer is live') : 'Launch offer'}
            </Button>
            {live && (
              <Button type="button" variant="ghost" className="w-full text-slate hover:text-ink" onClick={() => { endOffer(); notify('Offer ended. Reservations already made are kept.'); }}>
                <Square className="size-3.5" />End offer now
              </Button>
            )}
          </div>
        </form>

        <section className="border-t border-rule px-6 py-6" aria-labelledby="streets-title">
          <h2 id="streets-title" className="text-[14px] font-semibold">Busiest streets in your radius</h2>
          <p className="mt-0.5 text-[12.5px] text-slate">{day === 'weekday' ? 'Weekdays' : 'Weekends'} at {formatHour(hour)}, people per hour</p>
          <ol className="mt-3 space-y-2.5">
            {streets.map((street) => (
              <li key={street.name} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-[13.5px]">
                <span className="truncate text-ink">{street.name}</span>
                <span className="text-slate tnum">{street.perHour.toLocaleString()}</span>
                <span className="col-span-2 h-[3px] rounded-full bg-mist">
                  <motion.span className="block h-full rounded-full bg-ink" animate={{ width: `${(street.perHour / (streets[0]?.perHour || 1)) * 100}%` }} transition={{ type: 'spring', bounce: 0, duration: 0.5 }} />
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-4 flex items-center gap-1.5 text-[12.5px] text-slate">
            <Clock className="size-3.5" />Busiest {day === 'weekday' ? 'weekday' : 'weekend'} hours here: {best.map(formatHour).join(', ')}
          </p>
        </section>
      </aside>
    </div>
  );
}

function LayerToggle({ on, onToggle, icon, label }: { on: boolean; onToggle: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onToggle}
      className={cn('flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium transition-colors', on ? 'bg-ink text-paper' : 'text-slate hover:text-ink')}>
      {icon}<span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function TimeScrubber({ day, onDay, hour, onHour, following, onNow, best }: {
  day: DayType; onDay: (d: DayType) => void; hour: number; onHour: (h: number) => void; following: boolean; onNow: () => void; best: number[];
}) {
  const curve = hourly[day];
  return (
    <div className="absolute inset-x-3 bottom-3 rounded-md bg-paper p-3 shadow-sheet sm:inset-x-5 sm:bottom-5 sm:p-4">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2 text-ink">
          <span className="text-[15px] font-semibold tnum">{formatHour(hour)}</span>
          <span className="text-[12.5px] text-slate">{Math.round(intensity(day, hour) * 100)}% of the day’s peak foot traffic</span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onNow} disabled={following}
            className="h-7 rounded-[5px] px-2.5 text-[12px] font-medium text-slate ring-1 ring-rule transition-colors hover:text-ink disabled:bg-ink disabled:text-paper disabled:ring-0">Now</button>
          <div className="flex rounded-[6px] p-0.5 ring-1 ring-rule">
            {(['weekday', 'weekend'] as const).map((d) => (
              <button key={d} type="button" aria-pressed={day === d} onClick={() => onDay(d)}
                className={cn('h-6 rounded-[5px] px-2 text-[12px] font-medium capitalize transition-colors', day === d ? 'bg-ink text-paper' : 'text-slate hover:text-ink')}>{d}</button>
            ))}
          </div>
        </div>
      </div>
      <div className="relative">
        <div className="flex h-12 items-end gap-[3px]" aria-hidden>
          {curve.map((value, h) => (
            <div key={h} className="relative flex-1">
              <div className={cn('rounded-[2px] transition-colors duration-200', Math.floor(hour) === h ? 'bg-ink' : best.includes(h) ? 'bg-fog' : 'bg-rule')} style={{ height: `${Math.max(6, value * 48)}px` }} />
            </div>
          ))}
        </div>
        <input
          type="range" min={0} max={23.75} step={0.25} value={hour} onChange={(event) => onHour(Number(event.target.value))}
          aria-label="Time of day" aria-valuetext={formatHour(hour)}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
        <div className="mt-1.5 flex justify-between text-[11px] text-slate tnum" aria-hidden>
          {['12am', '6am', '12pm', '6pm', '11pm'].map((t) => <span key={t}>{t}</span>)}
        </div>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: ReturnType<typeof offerStatus> }) {
  const live = status === 'live';
  return (
    <span className={cn('inline-flex h-6 items-center gap-1.5 rounded-[4px] px-2 text-[12px] font-medium', live ? 'bg-ink text-paper' : 'text-slate ring-1 ring-rule ring-inset')}>
      {live && <span className="size-1.5 rounded-full bg-paper" />}
      {status === 'draft' ? 'Ready to launch' : statusLabel[status]}
    </span>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-3 py-3 first:pl-0 last:pr-0">
      <dt className="text-[12px] text-slate">{label}</dt>
      <dd className="mt-0.5 text-[17px] font-semibold text-ink tnum">{value}</dd>
    </div>
  );
}

function OfferPreview({ price, discount, minutes, live, radius, progress }: { price: number; discount: number; minutes: number; live: boolean; radius: number; progress: number }) {
  return (
    <div className="mx-6 overflow-hidden rounded-md bg-ink text-paper">
      <div className="flex gap-4 p-3">
        <div className="size-[76px] shrink-0 rounded-md bg-[url(/coffee.jpg)] bg-cover bg-center grayscale" role="img" aria-label="Coffee and croissant on a café table" />
        <div className="min-w-0 flex-1 py-0.5">
          <p className="text-[12.5px] text-fog">{live ? 'Live now to nearby customers' : 'What customers will see'}</p>
          <p className="mt-0.5 truncate text-[15px] font-semibold">{home.item}</p>
          <p className="mt-1 flex items-baseline gap-2 tnum">
            <span className="font-serif text-[26px] leading-none">{money(price)}</span>
            <s className="text-[13px] text-fog">{money(home.price)}</s>
            <span className="ml-auto text-[12px] font-semibold text-paper">{discount}% off</span>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-4 border-t border-white/10 px-3 py-2 text-[12.5px] text-fog tnum">
        <span className="flex items-center gap-1.5"><Clock className="size-3.5" />{minutes} min{live ? ' left' : ''}</span>
        <span>{milesLabel(radius)} radius</span>
        {live && <span className="ml-auto h-1 w-20 overflow-hidden rounded-full bg-white/15"><motion.span className="block h-full bg-paper" animate={{ width: `${progress * 100}%` }} /></span>}
      </div>
    </div>
  );
}

