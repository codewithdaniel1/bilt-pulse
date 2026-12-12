import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarClock, Clock, Footprints, Pause, Play, Plus, Search, Square, Trash2, Users, Zap } from 'lucide-react';
import { CityMap } from '@/components/map/CityMap';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { NumberStepper } from '@/components/ui/number-stepper';
import { Segmented } from '@/components/ui/segmented';
import { home } from '@/data/merchants';
import { menu, menuCategories, MIN_ITEM_MARGIN } from '@/data/menu';
import { MILE } from '@/lib/geo';
import { money } from '@/lib/format';
import { notify } from '@/lib/toast';
import { bestHours, busiestStreets, formatHour, hourly, intensity, type DayType } from '@/lib/traffic';
import {
  coversHour, deleteRule, discounted, endRule, hourLabel, itemsIn, minutesLeft, ruleStatus, saveRule, scopeLabel, setPaused,
  statusLabel, thinMargins, tick, useWorkspace, whenLabel, type DiscountRule, type RuleDraft, type RuleStatus, type Scope,
} from '@/lib/store';
import { useNow } from '@/lib/useNow';
import { cn } from '@/lib/utils';

const presets = [0.25, 0.5, 1] as const;
const nowHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
const today = (): DayType => ([0, 6].includes(new Date().getDay()) ? 'weekend' : 'weekday');
export const milesLabel = (miles: number) => (Math.abs(miles - 0.25) < 0.005 ? '¼ mi' : Math.abs(miles - 0.5) < 0.005 ? '½ mi' : `${Number(miles.toFixed(2))} mi`);

const blankDraft = (): RuleDraft => ({
  name: '', scope: { kind: 'store' }, discount: 20,
  when: { kind: 'now', minutes: 60, startedAt: 0 }, radius: 0.5, limit: 20,
});

export function MerchantView() {
  const workspace = useWorkspace();
  const now = useNow();
  const [draft, setDraft] = useState<RuleDraft | null>(null);
  const [editingId, setEditingId] = useState<string | undefined>();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [day, setDay] = useState<DayType>(today);
  const [hour, setHour] = useState(nowHour);
  const [following, setFollowing] = useState(true);
  const [showTraffic, setShowTraffic] = useState(true);
  const [people, setPeople] = useState(0);
  const peopleRef = useRef(0);

  useEffect(() => { if (following) setHour(nowHour()); }, [now, following]);
  useEffect(() => {
    const timer = setInterval(() => tick(peopleRef.current), 2600);
    return () => clearInterval(timer);
  }, []);
  const onCount = useCallback((count: number) => { peopleRef.current = count; setPeople(count); }, []);

  const rules = workspace.rules;
  const liveRules = rules.filter((r) => ruleStatus(r, now) === 'live');
  const focused = rules.find((r) => r.id === focusId) ?? liveRules[0] ?? null;
  const radius = draft?.radius ?? focused?.radius ?? 0.5;
  const setRadius = (miles: number) => {
    if (draft) setDraft({ ...draft, radius: miles });
    else if (focused) saveRule({ ...focused, radius: Math.round(miles * 100) / 100 }, focused.id);
  };
  const metres = radius * MILE;
  const streets = useMemo(() => busiestStreets(metres, day, hour), [metres, day, hour]);
  const best = useMemo(() => bestHours(day), [day]);
  const perHour = Math.round((people * 11.5) / 10) * 10;
  const members = Math.round(people * 0.11);
  const reservedNow = liveRules.reduce((sum, r) => sum + r.reserved, 0);

  function startNew() { setEditingId(undefined); setDraft(blankDraft()); }
  function edit(rule: DiscountRule) { setEditingId(rule.id); setDraft({ name: rule.name, scope: rule.scope, discount: rule.discount, when: rule.when, radius: rule.radius, limit: rule.limit }); }
  function submit(next: RuleDraft) {
    const when = next.when.kind === 'now' ? { ...next.when, startedAt: editingId && next.when.startedAt ? next.when.startedAt : Date.now() } : next.when;
    const name = next.name.trim() || `${next.discount}% off ${scopeLabel(next.scope).toLowerCase()}`;
    const id = saveRule({ ...next, when, name, radius: Math.round(next.radius * 100) / 100 }, editingId);
    setFocusId(id);
    setDraft(null);
    notify(editingId ? 'Discount updated.' : when.kind === 'now' ? `Discount live for ${members.toLocaleString()} Pulse members in range.` : `Discount scheduled: ${whenLabel(when)}.`);
  }

  return (
    <div className="flex flex-col lg:h-full lg:flex-row">
      <section className="relative h-[62dvh] min-h-[420px] lg:h-full lg:flex-1" aria-label="Radius and foot traffic map">
        <CityMap
          className="absolute inset-0"
          ringCenter={[0, 0]} radius={metres}
          onRadiusChange={(m) => (draft ? setDraft({ ...draft, radius: m / MILE }) : setRadius(m / MILE))}
          onRadiusCommit={(m) => setRadius(Math.max(0.1, Math.round((m / MILE) * 20) / 20))}
          radiusLabel={milesLabel(radius)}
          traffic={showTraffic ? { day, hour } : null}
          people={{ day, hour, onCount }}
          shopLabel={home.merchant} live={liveRules.length > 0}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-4 p-4 sm:p-5">
            <div className="pointer-events-auto text-ink">
              <p className="flex items-center gap-1.5 text-[13px] text-graphite"><Users className="size-3.5" />People near your shop right now</p>
              <p className="font-serif text-[64px] leading-[0.95] tracking-[-0.02em] tnum" aria-live="polite">{people.toLocaleString()}</p>
              <p className="mt-1 text-[13px] text-graphite tnum">{members.toLocaleString()} of them would see your discount</p>
            </div>
            <div className="pointer-events-auto flex flex-col items-end gap-2">
              <div className="flex gap-1 rounded-md bg-paper p-1 shadow-lift">
                <LayerToggle on={showTraffic} onToggle={() => setShowTraffic((v) => !v)} icon={<Footprints className="size-4" />} label="Busy streets" />
              </div>
              <p className="hidden text-[12.5px] text-graphite sm:block">Drag the white circle to choose how far</p>
            </div>
          </div>
          <TimeScrubber day={day} onDay={setDay} hour={hour} following={following} best={best} rules={rules}
            onHour={(h) => { setFollowing(false); setHour(h); }} onNow={() => { setFollowing(true); setHour(nowHour()); }} />
        </CityMap>
      </section>

      <aside className="w-full shrink-0 border-rule bg-paper lg:h-full lg:w-[420px] lg:overflow-y-auto lg:border-l">
        <div className="px-6 pt-6 pb-5">
          <h1 className="font-serif text-[34px] leading-none tracking-[-0.01em]">{home.merchant}</h1>
          <p className="mt-2 text-[13.5px] text-slate">{home.address}, Union Square</p>
          <dl className="mt-5 grid grid-cols-2 divide-x divide-rule border-y border-rule">
            <Metric label="Sold with discounts today" value={String(workspace.redeemedToday + reservedNow * 0)} />
            <Metric label="Money made today" value={money(workspace.revenueToday)} />
          </dl>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          {draft ? (
            <motion.div key="composer" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }}>
              <Composer draft={draft} onChange={setDraft} onCancel={() => setDraft(null)} onSubmit={submit} editing={Boolean(editingId)} perHour={perHour} hour={hour} />
            </motion.div>
          ) : (
            <motion.div key="rules" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: 0.2 }}>
              <section className="px-6 pb-6" aria-labelledby="discounts-title">
                <div className="flex items-center justify-between">
                  <h2 id="discounts-title" className="text-[15px] font-semibold">Your discounts</h2>
                </div>
                <Button size="lg" className="mt-3 h-12 w-full text-[15px]" onClick={startNew}><Plus className="size-4" />Start a discount</Button>
                {rules.length ? (
                  <ul className="mt-3 divide-y divide-rule border-y border-rule">
                    {rules.map((rule) => (
                      <RuleRow key={rule.id} rule={rule} now={now} focused={focused?.id === rule.id}
                        onFocus={() => setFocusId(rule.id)} onEdit={() => edit(rule)} />
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-[13.5px] text-slate">No discounts yet. Start one when the shop is quiet and nearby customers get told right away.</p>
                )}
              </section>
              <MenuSection />
            </motion.div>
          )}
        </AnimatePresence>

        <details className="border-t border-rule px-6 py-5">
          <summary className="cursor-pointer list-none text-[14px] font-semibold text-ink">Busiest streets near you</summary>
          <h2 id="streets-title" className="sr-only">Busiest streets near you</h2>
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
        </details>
      </aside>
    </div>
  );
}

function RuleRow({ rule, now, focused, onFocus, onEdit }: { rule: DiscountRule; now: number; focused: boolean; onFocus: () => void; onEdit: () => void }) {
  const status = ruleStatus(rule, now);
  const items = itemsIn(rule.scope);
  return (
    <li className={cn('py-3.5 transition-colors', focused && '-mx-6 bg-mist px-6')}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={onFocus} className="min-w-0 flex-1 text-left">
          <span className="flex items-center gap-2">
            <span className="truncate text-[14px] font-semibold text-ink">{rule.name}</span>
            <StatusTag status={status} />
          </span>
          <span className="mt-0.5 block text-[13px] text-graphite">{rule.discount}% off {scopeLabel(rule.scope).toLowerCase()}</span>
          <span className="mt-1 flex flex-wrap gap-x-3 text-[12.5px] text-slate tnum">
            <span className="flex items-center gap-1">{rule.when.kind === 'now' ? <Zap className="size-3.5" /> : <CalendarClock className="size-3.5" />}
              {status === 'live' ? `${minutesLeft(rule, now)} min left` : whenLabel(rule.when)}</span>
            <span>{rule.reserved} sold</span>
          </span>
        </button>
        <div className="flex shrink-0 gap-0.5">
          {status !== 'ended' && (
            <IconButton label={rule.paused ? 'Resume' : 'Pause'} onClick={() => { setPaused(rule.id, !rule.paused); notify(rule.paused ? 'Discount resumed.' : 'Discount paused.'); }}>
              {rule.paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
            </IconButton>
          )}
          {status === 'live' && <IconButton label="End now" onClick={() => { endRule(rule.id); notify('Discount ended. Reservations already made are kept.'); }}><Square className="size-3.5" /></IconButton>}
          {status === 'ended' && <IconButton label="Delete" onClick={() => deleteRule(rule.id)}><Trash2 className="size-3.5" /></IconButton>}
        </div>
      </div>
      {status !== 'ended' && <button type="button" onClick={onEdit} className="mt-2 text-[12.5px] font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Edit</button>}
    </li>
  );
}

function Composer({ draft, onChange, onCancel, onSubmit, editing, perHour, hour }: {
  draft: RuleDraft; onChange: (d: RuleDraft) => void; onCancel: () => void; onSubmit: (d: RuleDraft) => void; editing: boolean; perHour: number; hour: number;
}) {
  const [itemQuery, setItemQuery] = useState('');
  const set = (patch: Partial<RuleDraft>) => onChange({ ...draft, ...patch });
  const scope = draft.scope;
  const items = itemsIn(scope);
  const thin = thinMargins(scope, draft.discount);
  const when = draft.when;
  const valid = items.length > 0 && thin.length === 0 && (when.kind === 'now' || (when.days.length > 0 && when.end > when.start));
  const kinds = [
    { value: 'store', label: 'Everything' }, { value: 'categories', label: 'A type' },
    { value: 'specials', label: 'Specials' }, { value: 'items', label: 'Pick items' },
  ] as const;
  const setKind = (kind: Scope['kind']) => set({
    scope: kind === 'categories' ? { kind, categories: ['Pastries'] } : kind === 'items' ? { kind, itemIds: [] } : { kind },
  });
  const q = itemQuery.trim().toLowerCase();
  const sample = items.slice(0, 3);

  return (
    <form className="space-y-5 px-6 pb-6" onSubmit={(event) => { event.preventDefault(); if (valid) onSubmit(draft); }}>
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">{editing ? 'Change discount' : 'Start a discount'}</h2>
        <button type="button" onClick={onCancel} className="text-[13px] font-medium text-slate hover:text-ink">Cancel</button>
      </div>

      <div className="space-y-2">
 <Label className="text-[14px]">What’s on sale?</Label>
        <Segmented label="What’s on sale" value={scope.kind} onChange={setKind} options={kinds.map((k) => ({ value: k.value, label: k.label }))} />
        {scope.kind === 'categories' && (
          <div className="flex flex-wrap gap-1.5 pt-1" role="group" aria-label="Item types">
            {menuCategories.map((category) => {
              const on = scope.categories.includes(category);
              const count = menu.items.filter((i) => i.category === category).length;
              return (
                <button key={category} type="button" aria-pressed={on}
                  onClick={() => set({ scope: { kind: 'categories', categories: on ? scope.categories.filter((c) => c !== category) : [...scope.categories, category] } })}
                  className={cn('h-8 rounded-[6px] px-3 text-[13px] font-medium ring-1 transition-colors ring-inset', on ? 'bg-ink text-paper ring-ink' : 'text-graphite ring-rule hover:ring-fog')}>
                  {category} <span className={on ? 'text-fog' : 'text-slate'}>{count}</span>
                </button>
              );
            })}
          </div>
        )}
        {scope.kind === 'specials' && (
          <p className="text-[12.5px] text-slate">{items.map((i) => i.name).join(', ')}. New specials join automatically when your menu syncs.</p>
        )}
        {scope.kind === 'items' && (
          <div className="rounded-md ring-1 ring-rule ring-inset">
            <div className="relative border-b border-rule">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-slate" />
              <input value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} placeholder="Find an item" aria-label="Find an item"
                className="h-9 w-full bg-transparent pr-3 pl-8 text-[13.5px] outline-none placeholder:text-slate" />
            </div>
            <ul className="max-h-56 overflow-y-auto py-1">
              {menu.items.filter((i) => !q || `${i.name} ${i.category}`.toLowerCase().includes(q)).map((item) => {
                const on = scope.itemIds.includes(item.id);
                return (
                  <li key={item.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-1.5 text-[13.5px] hover:bg-mist">
                      <input type="checkbox" checked={on} className="size-4 accent-black"
                        onChange={() => set({ scope: { kind: 'items', itemIds: on ? scope.itemIds.filter((x) => x !== item.id) : [...scope.itemIds, item.id] } })} />
                      <span className="min-w-0 flex-1 truncate text-ink">{item.name}{item.special && <span className="ml-1.5 text-[12px] text-slate">Special</span>}</span>
                      <span className="text-slate tnum">{money(item.price)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label className="text-[14px]">How much off?</Label>
        <Segmented label="How much off" value={draft.discount} onChange={(discount) => set({ discount })}
          options={[10, 15, 20, 25, 30, 40].map((d) => ({ value: d, label: `${d}%` }))} />
      </div>

      <div className="space-y-2">
        <Label className="text-[14px]">When?</Label>
        <Segmented label="When" value={when.kind} onChange={(kind) => set({ when: kind === 'now' ? { kind, minutes: 60, startedAt: 0 } : { kind, days: [1, 2, 3, 4, 5], start: 14, end: 16 } })}
          options={[{ value: 'now', label: 'Right now' }, { value: 'schedule', label: 'Every week' }]} />
        {when.kind === 'now' ? (
          <Segmented label="For how long" value={when.minutes} onChange={(minutes) => set({ when: { ...when, minutes } })}
            options={[[30, '30 min'], [60, '1 hour'], [120, '2 hours'], [180, '3 hours']].map(([m, l]) => ({ value: m as number, label: l as string }))} />
        ) : (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-7 gap-1" role="group" aria-label="Days">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((letter, d) => {
                const on = when.days.includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on} aria-label={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]}
                    onClick={() => set({ when: { ...when, days: on ? when.days.filter((x) => x !== d) : [...when.days, d] } })}
                    className={cn('h-8 rounded-[6px] text-[12.5px] font-medium ring-1 transition-colors ring-inset', on ? 'bg-ink text-paper ring-ink' : 'text-slate ring-rule hover:text-ink')}>
                    {letter}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <NativeSelect aria-label="Starts" value={when.start} onChange={(e) => set({ when: { ...when, start: Number(e.target.value) } })}>
                {Array.from({ length: 18 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </NativeSelect>
              <span className="text-[13px] text-slate">to</span>
              <NativeSelect aria-label="Ends" value={when.end} onChange={(e) => set({ when: { ...when, end: Number(e.target.value) } })}>
                {Array.from({ length: 18 }, (_, i) => i + 7).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </NativeSelect>
            </div>
            {when.end <= when.start && <p className="text-[12.5px] font-medium text-ink">The end time must come after the start.</p>}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label className="text-[14px]">How far away should people hear about it?</Label>
        <Segmented label="How far" value={presets.find((p) => Math.abs(p - draft.radius) < 0.001) ?? -1} onChange={(radius) => set({ radius })}
          options={[{ value: 0.25, label: 'A few blocks' }, { value: 0.5, label: 'The area' }, { value: 1, label: 'A mile' }]} />
        <p className="text-[12.5px] text-slate">About {perHour.toLocaleString()} people walk through {milesLabel(draft.radius) === '¼ mi' ? 'those few blocks' : 'that area'} every hour around now. You can also drag the white circle on the map.</p>
      </div>

      <details className="group">
        <summary className="cursor-pointer list-none text-[13px] font-medium text-slate hover:text-ink">More options</summary>
        <div className="mt-3 space-y-2">
          <Label htmlFor="limit">Stop after this many sales</Label>
          <NumberStepper id="limit" label="Stop after this many sales" value={draft.limit} min={1} max={99} unit="sales" onChange={(limit) => set({ limit })} />
        </div>
      </details>

      <div className="rounded-md bg-ink p-3 text-paper">
        <p className="text-[12.5px] text-fog">What customers will see</p>
        <p className="mt-0.5 text-[15px] font-semibold">{draft.discount}% off {scopeLabel(scope).toLowerCase()}</p>
        <ul className="mt-2 space-y-1 text-[13px] tnum">
          {sample.map((item) => (
            <li key={item.id} className="flex gap-2"><span className="min-w-0 flex-1 truncate">{item.name}</span><s className="text-fog">{money(item.price)}</s><span className="w-14 text-right font-semibold">{money(discounted(item.price, draft.discount))}</span></li>
          ))}
          {items.length > sample.length && <li className="text-fog">and {items.length - sample.length} more</li>}
        </ul>
      </div>

      {thin.length > 0 && (
        <p className="border-y border-ink py-3 text-[13px] text-ink">
          <span className="font-semibold">{thin.map((i) => i.name).join(', ')}</span> would sell for less than {money(MIN_ITEM_MARGIN)} over what {thin.length === 1 ? 'it costs' : 'they cost'} you. Pick a smaller discount or leave {thin.length === 1 ? 'it' : 'them'} out.
        </p>
      )}

      <Button type="submit" size="lg" className="h-11 w-full text-[14px]" disabled={!valid}>
        {when.kind === 'now' ? <Zap className="size-4" /> : <CalendarClock className="size-4" />}
        {editing ? 'Save changes' : when.kind === 'now' ? 'Start the discount' : 'Save the schedule'}
      </Button>
    </form>
  );
}

function MenuSection() {
  const synced = Math.round((Date.now() - menu.syncedAt) / 3_600_000);
  return (
    <section className="border-t border-rule px-6 py-6" aria-labelledby="menu-title">
      <div className="flex items-baseline justify-between">
        <h2 id="menu-title" className="text-[14px] font-semibold">Menu</h2>
        <span className="text-[12.5px] text-slate">{menu.items.length} items</span>
      </div>
      <p className="mt-0.5 text-[12.5px] text-slate">Copied from {menu.source} {synced ? `${synced} hours ago` : 'just now'}</p>
      <div className="mt-3">
        {menuCategories.map((category) => {
          const items = menu.items.filter((i) => i.category === category);
          return (
            <details key={category} className="border-b border-rule last:border-0">
              <summary className="flex cursor-pointer list-none items-center justify-between py-2.5 text-[13.5px] font-medium text-ink">
                {category}<span className="text-[12.5px] font-normal text-slate">{items.length}</span>
              </summary>
              <ul className="pb-2">
                {items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-1.5 text-[13px]">
                    <span className="text-graphite">{item.name}{item.special && <span className="ml-1.5 text-[12px] text-slate">Special</span>}</span>
                    <span className="text-slate tnum">{money(item.price)}</span>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick}
      className="grid size-8 place-items-center rounded-[6px] text-slate transition-colors hover:bg-paper hover:text-ink">
      {children}
    </button>
  );
}

function StatusTag({ status }: { status: RuleStatus }) {
  return (
    <span className={cn('inline-flex h-5 shrink-0 items-center gap-1 rounded-[4px] px-1.5 text-[11.5px] font-medium',
      status === 'live' ? 'bg-ink text-paper' : 'text-slate ring-1 ring-rule ring-inset')}>
      {status === 'live' && <span className="size-1.5 rounded-full bg-paper" />}
      {statusLabel[status]}
    </span>
  );
}

function LayerToggle({ on, onToggle, icon, label }: { on: boolean; onToggle: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onToggle}
      className={cn('flex h-8 items-center gap-1.5 rounded-[6px] px-2.5 text-[12.5px] font-medium transition-colors', on ? 'bg-ink text-paper' : 'text-slate hover:text-ink')}>
      {icon}<span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function TimeScrubber({ day, onDay, hour, onHour, following, onNow, best, rules }: {
  day: DayType; onDay: (d: DayType) => void; hour: number; onHour: (h: number) => void; following: boolean; onNow: () => void; best: number[]; rules: DiscountRule[];
}) {
  const curve = hourly[day];
  const scheduled = curve.map((_, h) => rules.some((r) => coversHour(r, h, day === 'weekend')));
  return (
    <div className="absolute inset-x-3 bottom-3 rounded-md bg-paper p-3 shadow-sheet sm:inset-x-5 sm:bottom-5 sm:p-4">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2 text-ink">
          <span className="text-[15px] font-semibold tnum">{formatHour(hour)}</span>
          <span className="text-[12.5px] text-slate">{intensity(day, hour) > 0.8 ? 'Busy' : intensity(day, hour) > 0.5 ? 'Steady' : 'Quiet'} on the street</span>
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
        <div className="flex h-[3px] gap-[3px]" aria-hidden>
          {scheduled.map((on, h) => <div key={h} className={cn('flex-1 rounded-full', on ? 'bg-ink' : 'bg-transparent')} />)}
        </div>
        <div className="mt-1 flex h-12 items-end gap-[3px]" aria-hidden>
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
      {scheduled.some(Boolean) && <p className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-slate"><span className="h-[3px] w-3 rounded-full bg-ink" />Scheduled discounts</p>}
    </div>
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
