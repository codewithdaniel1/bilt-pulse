import { useState } from 'react';
import { motion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DistanceSlider } from '@/components/ui/distance-slider';
import type { Category } from '@/data/merchants';
import { cn } from '@/lib/utils';

export type Prefs = { categories: Category[]; radius: number; minDiscount: number; budget: number | null };
const KEY = 'bilt-pulse:customer-prefs:v1';
export const loadPrefs = (): Prefs | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } };
export const savePrefs = (prefs: Prefs) => localStorage.setItem(KEY, JSON.stringify(prefs));

export function Onboarding({ icons, initial, onDone }: { icons: Record<Category, LucideIcon>; initial: Prefs | null; onDone: (p: Prefs) => void }) {
  const [prefs, setPrefs] = useState<Prefs>(initial ?? { categories: [], radius: 0.5, minDiscount: 0, budget: null });
  const toggle = (c: Category) => setPrefs((p) => ({ ...p, categories: p.categories.includes(c) ? p.categories.filter((x) => x !== c) : [...p.categories, c] }));
  const finish = (p: Prefs) => { savePrefs(p); onDone(p); };
  return (
    <div className="fixed inset-0 z-[200] grid place-items-center overflow-y-auto bg-ink/50 p-4">
      <motion.div initial={{ opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        className="w-full max-w-[560px] rounded-2xl bg-paper p-7 shadow-sheet" role="dialog" aria-modal="true" aria-labelledby="prefs-title">
        <h1 id="prefs-title" className="text-[30px] leading-tight font-bold tracking-[-0.03em]">What are you after?</h1>
        <p className="mt-1.5 text-[14.5px] text-graphite">Pick what you like and we’ll show those deals first. You can change this any time.</p>

        <p className="mt-6 mb-2 text-[14px] font-semibold text-ink">Food you like</p>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(icons) as Category[]).map((c) => {
            const Icon = icons[c]; const on = prefs.categories.includes(c);
            return (
              <button key={c} type="button" aria-pressed={on} onClick={() => toggle(c)}
                className={cn('flex h-16 flex-col items-center justify-center gap-1 rounded-xl text-[13.5px] font-semibold ring-1 transition-[transform,background-color] ring-inset active:scale-95', on ? 'bg-ink text-paper ring-ink' : 'text-ink ring-rule hover:ring-fog')}>
                <Icon className="size-5" strokeWidth={1.75} />{c}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-[12px] text-slate">Leave all off to see everything.</p>

        <p className="mt-6 mb-2 text-[14px] font-semibold text-ink">How far will you walk?</p>
        <DistanceSlider value={prefs.radius} onChange={(radius) => setPrefs((p) => ({ ...p, radius }))} />

        <p className="mt-6 mb-2 text-[14px] font-semibold text-ink">Smallest discount worth it</p>
        <div className="grid grid-cols-4 gap-2">
          {[0, 15, 25, 35].map((d) => (
            <button key={d} type="button" aria-pressed={prefs.minDiscount === d} onClick={() => setPrefs((p) => ({ ...p, minDiscount: d }))}
              className={cn('h-11 rounded-lg text-[14px] font-semibold ring-1 ring-inset active:scale-95', prefs.minDiscount === d ? 'bg-ink text-paper ring-ink' : 'text-ink ring-rule hover:ring-fog')}>
              {d ? `${d}%+` : 'Any'}
            </button>
          ))}
        </div>

        <p className="mt-6 mb-2 text-[14px] font-semibold text-ink">Usual budget</p>
        <div className="grid grid-cols-4 gap-2">
          {[null, 500, 1000, 1500].map((b) => (
            <button key={String(b)} type="button" aria-pressed={prefs.budget === b} onClick={() => setPrefs((p) => ({ ...p, budget: b }))}
              className={cn('h-11 rounded-lg text-[14px] font-semibold ring-1 ring-inset active:scale-95', prefs.budget === b ? 'bg-ink text-paper ring-ink' : 'text-ink ring-rule hover:ring-fog')}>
              {b ? `Under $${b / 100}` : 'Any'}
            </button>
          ))}
        </div>

        <div className="mt-7 grid grid-cols-[auto_1fr] gap-2">
          <Button variant="outline" className="h-12 px-5" onClick={() => finish({ categories: [], radius: 0.5, minDiscount: 0, budget: null })}>Skip</Button>
          <Button className="h-12 text-[15px]" onClick={() => finish(prefs)}>Show my deals</Button>
        </div>
      </motion.div>
    </div>
  );
}
