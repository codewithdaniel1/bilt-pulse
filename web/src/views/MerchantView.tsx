import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Footprints, Plus, Search } from 'lucide-react';
import { CityMap } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { NumberStepper } from '@/components/ui/number-stepper';
import { home } from '@/data/merchants';
import { menu, menuCategories, MIN_ITEM_MARGIN } from '@/data/menu';
import { MILE } from '@/lib/geo';
import { money } from '@/lib/format';
import { notify } from '@/lib/toast';
import { formatHour, hourly, intensity, type DayType } from '@/lib/traffic';
import {
  coversHour, deleteRule, discounted, endRule, hourLabel, itemsIn, minutesLeft, ruleStatus, saveRule, scopeLabel, setPaused,
  thinMargins, tick, useWorkspace, whenLabel, type DiscountRule, type RuleDraft, type Scope,
} from '@/lib/store';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

export const milesLabel = (miles: number) => (Math.abs(miles - 0.25) < 0.005 ? '¼ mi' : Math.abs(miles - 0.5) < 0.005 ? '½ mi' : `${Number(miles.toFixed(2))} mi`);
const nowHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const today = (): DayType => ([0, 6].includes(new Date().getDay()) ? 'weekend' : 'weekday');
const areas = [{ miles: 0.25, label: 'A few blocks' }, { miles: 0.5, label: 'Neighborhood' }, { miles: 1, label: 'About a mile' }];

export function MerchantView() {
  const workspace = useWorkspace();
  const now = useNow(15_000);
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [editingId, setEditingId] = useState<string | undefined>();
  const [mapRadius, setMapRadius] = useState(0.5);
  const [previewHour, setPreviewHour] = useState<number | null>(null);
  const [showTraffic, setShowTraffic] = useState(true);
  const [people, setPeople] = useState(0);
  const peopleRef = useRef(0);
  const day = today();
  const hour = previewHour ?? nowHour();

  useEffect(() => {
    const timer = setInterval(() => tick(peopleRef.current), 2600);
    return () => clearInterval(timer);
  }, []);
  const onCount = useCallback((count: number) => { peopleRef.current = count; setPeople(count); }, []);

  const rules = workspace.rules;
  const live = rules.filter((r) => ruleStatus(r, now) === 'live');
  const saved = rules.filter((r) => ['scheduled', 'paused', 'sold_out'].includes(ruleStatus(r, now)));
  const past = rules.filter((r) => ruleStatus(r, now) === 'ended');
  const radius = draft?.radius ?? live[0]?.radius ?? mapRadius;
  const setRadius = (miles: number) => (draft ? setDraft({ ...draft, radius: miles }) : setMapRadius(miles));

  function startNew() {
    setEditingId(undefined);
    setDraft({ name: '', scope: { kind: 'store' }, discount: 20, when: { kind: 'now', minutes: 60, startedAt: 0 }, radius: Math.round(radius * 100) / 100, limit: 20 });
  }
  function edit(rule: DiscountRule) {
    setEditingId(rule.id);
    setDraft({ name: rule.name, scope: rule.scope, discount: rule.discount, when: rule.when, radius: rule.radius, limit: rule.limit });
  }
  function submit(next: RuleDraft) {
    const when = next.when.kind === 'now' ? { ...next.when, startedAt: editingId && next.when.startedAt ? next.when.startedAt : Date.now() } : next.when;
    saveRule({ ...next, when, name: `${next.discount}% off ${scopeLabel(next.scope).toLowerCase()}`, radius: Math.round(next.radius * 100) / 100 }, editingId);
    setDraft(null);
    notify(editingId ? 'Discount updated.' : when.kind === 'now' ? 'Your discount is live. Nearby customers are being told now.' : `Saved. It runs ${whenLabel(when).toLowerCase()}.`);
  }

  const busyness = intensity(day, nowHour()) / Math.max(...hourly[day]);
  const status = busyness > 0.8 ? 'Busy right now' : busyness > 0.5 ? 'Steady right now' : 'Quiet right now';

  return (
    <div className="flex flex-col-reverse lg:h-full lg:flex-row">
      <aside className="w-full shrink-0 border-rule bg-paper lg:h-full lg:w-[440px] lg:overflow-y-auto lg:border-r">
        <AnimatePresence mode="wait" initial={false}>
          {draft ? (
            <motion.div key="wizard" className="h-full" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
              <Wizard draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSubmit={submit} editing={Boolean(editingId)} people={people} />
            </motion.div>
          ) : (
            <motion.div key="home" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.18 }}>
              <section className="px-6 pt-7 pb-6">
                <h1 className="text-[28px] leading-tight font-bold tracking-[-0.03em]">{status}</h1>
                <p className="mt-1.5 text-[14.5px] text-graphite">
                  {people.toLocaleString()} people are within {milesLabel(radius)} of your shop.{' '}
                  {live.length ? 'Your discount is reaching them.' : busyness > 0.8 ? 'A discount can wait for a slower hour.' : 'A good time to bring some of them in.'}
                </p>
                {!live.length && <Button size="lg" className="mt-5 h-12 w-full text-[15px]" onClick={startNew}><Plus className="size-4" />Start a discount</Button>}
              </section>

              {live.map((rule) => <LiveCard key={rule.id} rule={rule} now={now} onEdit={() => edit(rule)} />)}
              {live.length > 0 && (
                <div className="px-6 pb-6"><Button variant="outline" className="h-11 w-full" onClick={startNew}><Plus className="size-4" />Start another discount</Button></div>
              )}

              <section className="border-t border-rule px-6 py-5">
                <dl className="grid grid-cols-2 gap-4">
                  <div><dt className="text-[12.5px] text-slate">Sold with discounts today</dt><dd className="mt-0.5 text-[22px] font-bold tracking-[-0.02em] text-ink tnum">{workspace.redeemedToday}</dd></div>
                  <div><dt className="text-[12.5px] text-slate">Money made from them</dt><dd className="mt-0.5 text-[22px] font-bold tracking-[-0.02em] text-ink tnum">{money(workspace.revenueToday)}</dd></div>
                </dl>
              </section>

              {saved.length > 0 && (
                <section className="border-t border-rule px-6 py-5" aria-labelledby="saved-title">
                  <h2 id="saved-title" className="text-[15px] font-semibold">Saved discounts</h2>
                  <ul className="mt-2 divide-y divide-rule">
                    {saved.map((rule) => <SavedRow key={rule.id} rule={rule} onEdit={() => edit(rule)} />)}
                  </ul>
                </section>
              )}

              <BusyHours day={day} hour={hour} preview={previewHour !== null} rules={rules} onPick={setPreviewHour} onNow={() => setPreviewHour(null)} />
              <MenuSection />

              {past.length > 0 && (
                <details className="border-t border-rule px-6 py-4">
                  <summary className="cursor-pointer list-none text-[13.5px] font-medium text-slate hover:text-ink">Finished discounts, {past.length}</summary>
                  <ul className="mt-2 divide-y divide-rule">
                    {past.map((rule) => (
                      <li key={rule.id} className="flex items-center justify-between gap-3 py-2.5 text-[13.5px]">
                        <span className="text-graphite">{rule.name}, {rule.reserved} sold</span>
                        <button type="button" onClick={() => deleteRule(rule.id)} className="text-[12.5px] text-slate hover:text-ink">Remove</button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </aside>

      <section className="relative h-[58dvh] min-h-[400px] lg:h-full lg:flex-1" aria-label="Map around your shop">
        <CityMap
          className="absolute inset-0" ringCenter={[0, 0]} radius={radius * MILE}
          onRadiusChange={(m) => setRadius(m / MILE)}
          onRadiusCommit={(m) => setRadius(Math.max(0.1, Math.round((m / MILE) * 20) / 20))}
          radiusLabel={milesLabel(radius)}
          traffic={showTraffic ? { day, hour } : null}
          people={{ day, hour, onCount }}
          shopLabel={home.merchant} live={live.length > 0}
        >
          <div className="pointer-events-none absolute inset-x-4 top-4 flex items-start justify-between gap-3">
            <p className="rounded-md bg-paper px-3 py-2 text-[13px] text-graphite shadow-lift tnum">
              <span className="font-semibold text-ink">{people.toLocaleString()}</span> people inside the circle{previewHour !== null ? ` at ${formatHour(previewHour)}` : ' now'}
            </p>
            <button type="button" aria-pressed={showTraffic} onClick={() => setShowTraffic((v) => !v)}
              className={cn('pointer-events-auto flex h-9 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium shadow-lift transition-colors', showTraffic ? 'bg-ink text-paper' : 'bg-paper text-graphite hover:text-ink')}>
              <Footprints className="size-4" />Busy streets
            </button>
          </div>
          <p className="pointer-events-none absolute bottom-4 left-1/2 hidden -translate-x-1/2 rounded-md bg-paper/90 px-3 py-1.5 text-[12.5px] whitespace-nowrap text-graphite sm:block">
            Drag the white circle to change how far your discount reaches
          </p>
        </CityMap>
      </section>
    </div>
  );
}

function LiveCard({ rule, now, onEdit }: { rule: DiscountRule; now: number; onEdit: () => void }) {
  return (
    <section className="mx-6 mb-6 rounded-lg bg-ink p-5 text-paper" aria-label="Running discount">
      <p className="flex items-center gap-2 text-[12.5px] font-medium text-fog"><span className="size-1.5 rounded-full bg-paper" />Running now</p>
      <p className="mt-1 text-[20px] leading-snug font-bold tracking-[-0.02em]">{rule.discount}% off {scopeLabel(rule.scope).toLowerCase()}</p>
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div><p className="text-[30px] leading-none font-bold tracking-[-0.03em] tnum">{minutesLeft(rule, now)}</p><p className="mt-1 text-[12.5px] text-fog">minutes left</p></div>
        <div><p className="text-[30px] leading-none font-bold tracking-[-0.03em] tnum">{rule.reserved}<span className="text-[16px] text-fog">/{rule.limit}</span></p><p className="mt-1 text-[12.5px] text-fog">sold</p></div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-10 border-white/25 bg-transparent text-paper hover:border-white/60" onClick={onEdit}>Change</Button>
        <Button className="h-10 bg-paper text-ink hover:bg-mist" onClick={() => { endRule(rule.id); notify('Discount ended. Orders already placed still count.'); }}>End now</Button>
      </div>
    </section>
  );
}

function SavedRow({ rule, onEdit }: { rule: DiscountRule; onEdit: () => void }) {
  const on = !rule.paused;
  return (
    <li className="flex items-center gap-3 py-3">
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 text-left">
        <p className="truncate text-[14px] font-medium text-ink">{rule.name}</p>
        <p className="text-[12.5px] text-slate">{rule.when.kind === 'schedule' ? whenLabel(rule.when) : 'Ran once'}</p>
      </button>
      <button type="button" role="switch" aria-checked={on} aria-label={`${rule.name}, ${on ? 'on' : 'off'}`}
        onClick={() => { setPaused(rule.id, on); notify(on ? 'Turned off.' : 'Turned on.'); }}
        className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors', on ? 'bg-ink' : 'bg-rule')}>
        <span className={cn('absolute top-0.5 size-5 rounded-full bg-paper shadow-lift transition-[left] duration-150', on ? 'left-[18px]' : 'left-0.5')} />
      </button>
    </li>
  );
}

function BusyHours({ day, hour, preview, rules, onPick, onNow }: {
  day: DayType; hour: number; preview: boolean; rules: DiscountRule[]; onPick: (h: number) => void; onNow: () => void;
}) {
  const hours = Array.from({ length: 16 }, (_, i) => i + 7);
  const curve = hourly[day];
  const peak = Math.max(...hours.map((h) => curve[h]));
  return (
    <section className="border-t border-rule px-6 py-5" aria-labelledby="hours-title">
      <div className="flex items-baseline justify-between">
        <h2 id="hours-title" className="text-[15px] font-semibold">When your street is busiest</h2>
        {preview && <button type="button" onClick={onNow} className="text-[12.5px] font-medium text-ink underline underline-offset-4">Back to now</button>}
      </div>
      <p className="mt-0.5 text-[12.5px] text-slate">{day === 'weekday' ? 'Weekdays' : 'Weekends'}. Tap an hour to see it on the map. Dots mark saved discounts.</p>
      <div className="mt-3 flex h-20 items-end gap-[3px]">
        {hours.map((h) => {
          const scheduled = rules.some((r) => coversHour(r, h, day === 'weekend'));
          return (
            <button key={h} type="button" onClick={() => onPick(h + 0.5)} aria-label={`${formatHour(h)}, ${Math.round((curve[h] / peak) * 100)}% busy${scheduled ? ', discount saved' : ''}`}
              className="group relative flex h-full flex-1 flex-col justify-end">
              <span className={cn('block w-full rounded-[2px] transition-colors', Math.floor(hour) === h ? 'bg-ink' : 'bg-rule group-hover:bg-fog')} style={{ height: `${Math.max(8, (curve[h] / peak) * 100)}%` }} />
              {scheduled && <span className="absolute -bottom-2 left-1/2 size-1 -translate-x-1/2 rounded-full bg-ink" />}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex justify-between text-[11px] text-slate"><span>7am</span><span>12pm</span><span>5pm</span><span>10pm</span></div>
    </section>
  );
}

function MenuSection() {
  return (
    <details className="border-t border-rule px-6 py-4">
      <summary className="cursor-pointer list-none text-[13.5px] font-medium text-slate hover:text-ink">Your menu, {menu.items.length} items</summary>
      <div className="mt-2">
        {menuCategories.map((category) => (
          <div key={category} className="py-2">
            <p className="text-[12.5px] font-medium text-slate">{category}</p>
            <ul>
              {menu.items.filter((i) => i.category === category).map((item) => (
                <li key={item.id} className="flex justify-between py-1 text-[13.5px]">
                  <span className="text-ink">{item.name}{item.special && <span className="ml-1.5 text-[12px] text-slate">Special</span>}</span>
                  <span className="text-slate tnum">{money(item.price)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="pt-2 text-[12px] text-slate">From {menu.source}</p>
      </div>
    </details>
  );
}

// The three-step "Start a discount" flow.
function Wizard({ draft, onChange, onCancel, onSubmit, editing, people }: {
  draft: RuleDraft; onChange: (d: RuleDraft) => void; onCancel: () => void; onSubmit: (d: RuleDraft) => void; editing: boolean; people: number;
}) {
  const [step, setStep] = useState(editing ? 2 : 0);
  const set = (patch: Partial<RuleDraft>) => onChange({ ...draft, ...patch });
  const items = itemsIn(draft.scope);
  const thin = thinMargins(draft.scope, draft.discount);
  const when = draft.when;
  const whenOk = when.kind === 'now' || (when.days.length > 0 && when.end > when.start);
  const titles = ['What’s on sale?', 'How much, and when?', 'Check and start'];
  const duration = when.kind === 'now' ? (when.minutes >= 60 ? `${when.minutes / 60} hour${when.minutes > 60 ? 's' : ''}` : `${when.minutes} minutes`) : '';

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex items-center justify-between px-6 pt-5">
        <button type="button" onClick={() => (step ? setStep(step - 1) : onCancel())} className="flex items-center gap-1.5 text-[13.5px] font-medium text-slate hover:text-ink">
          <ArrowLeft className="size-4" />{step ? 'Back' : 'Cancel'}
        </button>
        <span className="text-[12.5px] text-slate">Step {step + 1} of 3</span>
      </div>
      <h1 className="px-6 pt-4 text-[26px] leading-tight font-bold tracking-[-0.03em]">{titles[step]}</h1>

      <div className="flex-1 px-6 pt-5 pb-6">
        {step === 0 && <ScopeStep scope={draft.scope} onScope={(scope) => set({ scope })} />}
        {step === 1 && (
          <div className="space-y-6">
            <Field label="How much off?">
              <div className="grid grid-cols-3 gap-2">
                {[10, 15, 20, 25, 30, 40].map((d) => <Tile key={d} big on={draft.discount === d} onClick={() => set({ discount: d })}>{d}%</Tile>)}
              </div>
            </Field>
            <Field label="When?">
              <div className="grid grid-cols-2 gap-2">
                <Tile on={when.kind === 'now'} onClick={() => set({ when: { kind: 'now', minutes: 60, startedAt: 0 } })}>Right now</Tile>
                <Tile on={when.kind === 'schedule'} onClick={() => set({ when: { kind: 'schedule', days: [1, 2, 3, 4, 5], start: 14, end: 16 } })}>Every week</Tile>
              </div>
              {when.kind === 'now' ? (
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {([[30, '30 min'], [60, '1 hour'], [120, '2 hours'], [180, '3 hours']] as const).map(([m, l]) => (
                    <Tile key={m} small on={when.minutes === m} onClick={() => set({ when: { ...when, minutes: m } })}>{l}</Tile>
                  ))}
                </div>
              ) : (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-7 gap-1" role="group" aria-label="Days">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d, i) => (
                      <Tile key={d} small on={when.days.includes(i)} onClick={() => set({ when: { ...when, days: when.days.includes(i) ? when.days.filter((x) => x !== i) : [...when.days, i] } })}>{d}</Tile>
                    ))}
                  </div>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                    <NativeSelect aria-label="From" value={when.start} onChange={(e) => set({ when: { ...when, start: Number(e.target.value) } })}>
                      {Array.from({ length: 17 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </NativeSelect>
                    <span className="text-[13px] text-slate">to</span>
                    <NativeSelect aria-label="Until" value={when.end} onChange={(e) => set({ when: { ...when, end: Number(e.target.value) } })}>
                      {Array.from({ length: 17 }, (_, i) => i + 7).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </NativeSelect>
                  </div>
                  {when.end <= when.start && <p className="text-[12.5px] font-medium text-ink">Pick an end time after the start.</p>}
                </div>
              )}
            </Field>
            <Field label="Who hears about it?">
              <div className="grid grid-cols-3 gap-2">
                {areas.map((a) => <Tile key={a.miles} small on={Math.abs(draft.radius - a.miles) < 0.01} onClick={() => set({ radius: a.miles })}>{a.label}</Tile>)}
              </div>
              <p className="mt-2 text-[12.5px] text-slate">Or drag the white circle on the map.</p>
            </Field>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-5">
            <p className="text-[16px] leading-relaxed text-ink">
              <strong>{draft.discount}% off {scopeLabel(draft.scope).toLowerCase()}</strong>,{' '}
              {when.kind === 'now' ? `starting now for ${duration}` : whenLabel(when).toLowerCase()}, for people within {milesLabel(draft.radius)} (about {people.toLocaleString()} right now).
            </p>
            <div className="rounded-md bg-mist p-4">
              <p className="text-[12.5px] text-slate">Customers see</p>
              <ul className="mt-2 space-y-1.5 text-[14px] tnum">
                {items.slice(0, 4).map((item) => (
                  <li key={item.id} className="flex gap-2"><span className="min-w-0 flex-1 truncate text-ink">{item.name}</span><s className="text-slate">{money(item.price)}</s><span className="w-16 text-right font-semibold text-ink">{money(discounted(item.price, draft.discount))}</span></li>
                ))}
                {items.length > 4 && <li className="text-[13px] text-slate">and {items.length - 4} more</li>}
              </ul>
            </div>
            {thin.length > 0 && (
              <p className="border-l-2 border-ink pl-3 text-[13.5px] text-ink">
                <strong>{thin.map((i) => i.name).join(', ')}</strong> would make less than {money(MIN_ITEM_MARGIN)} over cost at this discount. Go back and pick a smaller discount or fewer items.
              </p>
            )}
            <details>
              <summary className="cursor-pointer list-none text-[13px] font-medium text-slate hover:text-ink">Stop after a number of sales</summary>
              <div className="mt-2"><NumberStepper id="limit" label="Stop after this many sales" value={draft.limit} min={1} max={99} unit="sales" onChange={(limit) => set({ limit })} /></div>
            </details>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 border-t border-rule bg-paper p-4">
        {step < 2 ? (
          <Button size="lg" className="h-12 w-full text-[15px]" disabled={(step === 0 && !items.length) || (step === 1 && !whenOk)} onClick={() => setStep(step + 1)}>Next</Button>
        ) : (
          <Button size="lg" className="h-12 w-full text-[15px]" disabled={thin.length > 0 || !items.length || !whenOk} onClick={() => onSubmit(draft)}>
            {editing ? 'Save changes' : when.kind === 'now' ? 'Start the discount' : 'Save it'}
          </Button>
        )}
      </div>
    </div>
  );
}

function ScopeStep({ scope, onScope }: { scope: Scope; onScope: (s: Scope) => void }) {
  const [query, setQuery] = useState('');
  const picking = scope.kind === 'items';
  const isCategory = (c: string) => scope.kind === 'categories' && scope.categories.length === 1 && scope.categories[0] === c;
  const q = query.trim().toLowerCase();
  const count = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Tile on={scope.kind === 'store'} onClick={() => onScope({ kind: 'store' })} sub={count(menu.items.length)}>Everything</Tile>
        <Tile on={scope.kind === 'specials'} onClick={() => onScope({ kind: 'specials' })} sub={count(menu.items.filter((i) => i.special).length)}>Specials</Tile>
        {menuCategories.map((c) => (
          <Tile key={c} on={isCategory(c)} onClick={() => onScope({ kind: 'categories', categories: [c] })} sub={count(menu.items.filter((i) => i.category === c).length)}>{c}</Tile>
        ))}
      </div>
      <Tile on={picking} onClick={() => onScope({ kind: 'items', itemIds: picking ? scope.itemIds : [] })} sub="Choose one or more">Pick items myself</Tile>
      {picking && (
        <div className="rounded-md ring-1 ring-rule ring-inset">
          <div className="relative border-b border-rule">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an item" aria-label="Find an item"
              className="h-10 w-full bg-transparent pr-3 pl-8 text-[14px] outline-none placeholder:text-slate" />
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {menu.items.filter((i) => !q || `${i.name} ${i.category}`.toLowerCase().includes(q)).map((item) => {
              const on = scope.itemIds.includes(item.id);
              return (
                <li key={item.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[14px] hover:bg-mist">
                    <input type="checkbox" checked={on} className="size-4 accent-black"
                      onChange={() => onScope({ kind: 'items', itemIds: on ? scope.itemIds.filter((x) => x !== item.id) : [...scope.itemIds, item.id] })} />
                    <span className="min-w-0 flex-1 truncate text-ink">{item.name}</span>
                    <span className="text-slate tnum">{money(item.price)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><p className="mb-2 text-[14px] font-semibold text-ink">{label}</p>{children}</div>;
}

function Tile({ on, onClick, children, sub, big, small }: { on: boolean; onClick: () => void; children: React.ReactNode; sub?: string; big?: boolean; small?: boolean }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn('w-full rounded-md px-3 text-left ring-1 transition-colors ring-inset',
        big ? 'h-14 text-center text-[18px] font-bold' : small ? 'h-10 text-center text-[13px] font-medium' : 'py-3 text-[14.5px] font-semibold',
        on ? 'bg-ink text-paper ring-ink' : 'bg-paper text-ink ring-rule hover:ring-fog')}>
      {children}
      {sub && <span className={cn('block text-[12px] font-normal', on ? 'text-fog' : 'text-slate')}>{sub}</span>}
    </button>
  );
}
