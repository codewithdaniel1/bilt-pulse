// Adapted from Watermelon UI "stepper": per-digit spring roll with a blur hand-off,
// rebuilt as an accessible spinbutton with Lucide glyphs and a unit suffix.
import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

const roll = {
  enter: (dir: number) => ({ y: dir > 0 ? 14 : -14, opacity: 0, filter: 'blur(3px)' }),
  center: { y: 0, opacity: 1, filter: 'blur(0px)' },
  exit: (dir: number) => ({ y: dir > 0 ? -14 : 14, opacity: 0, filter: 'blur(3px)' }),
};

export function NumberStepper({
  id, label, value, min, max, step = 1, unit, onChange, disabled,
}: {
  id: string; label: string; value: number; min: number; max: number; step?: number;
  unit: string; onChange: (value: number) => void; disabled?: boolean;
}) {
  const [direction, setDirection] = useState(0);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledEdit = useRef(false);
  const set = (next: number) => {
    const clamped = Math.min(max, Math.max(min, next));
    if (clamped === value) return;
    setDirection(Math.sign(clamped - value));
    onChange(clamped);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const moves: Record<string, number> = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step, PageUp: step * 5, PageDown: -step * 5 };
    if (event.key === 'Home') set(min);
    else if (event.key === 'End') set(max);
    else if (moves[event.key]) set(value + moves[event.key]);
    else return;
    event.preventDefault();
  };
  const beginEdit = (event: MouseEvent<HTMLDivElement>) => {
    if (disabled || event.detail < 2) return;
    cancelledEdit.current = false;
    setDraft(String(value));
    setEditing(true);
    requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select(); });
  };
  const finishEdit = (commit: boolean) => {
    cancelledEdit.current = !commit;
    setEditing(false);
    if (!commit || !/^\d+$/.test(draft)) return;
    set(Number(draft));
  };
  const digits = String(value).split('');
  const button = 'grid size-8 place-items-center rounded-[6px] text-ink transition-colors hover:bg-paper active:scale-95 disabled:pointer-events-none disabled:text-fog';

  return (
    <div className={cn('flex h-10 items-center justify-between rounded-md bg-mist p-1 ring-1 ring-rule ring-inset', disabled && 'opacity-50')}>
      <button type="button" className={button} onClick={() => set(value - step)} disabled={disabled || value <= min} aria-label={`Decrease ${label.toLowerCase()}`} tabIndex={-1}>
        <Minus className="size-3.5" strokeWidth={2.25} />
      </button>
      <div
        id={id} role="spinbutton" tabIndex={disabled ? -1 : 0} aria-label={label}
        aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} aria-valuetext={`${value} ${unit}`}
        aria-disabled={disabled || undefined} onKeyDown={disabled ? undefined : onKeyDown}
        onDoubleClick={beginEdit} title={disabled ? undefined : 'Double-click to enter a number'}
        className="flex min-w-16 items-center justify-center gap-1 rounded-[4px] px-1 text-ink"
      >
        {editing ? <input ref={inputRef} aria-label={`Enter ${label.toLowerCase()}`} inputMode="numeric" type="text" pattern="[0-9]*" value={draft}
          onChange={(event) => setDraft(event.target.value)} onBlur={() => { if (cancelledEdit.current) return; finishEdit(true); }}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); finishEdit(true); } if (event.key === 'Escape') { event.preventDefault(); finishEdit(false); } event.stopPropagation(); }}
          className="w-12 bg-transparent text-center text-[17px] font-semibold outline-none tnum" /> : <span className="flex text-[17px] font-semibold tnum" aria-hidden>
          {digits.map((digit, i) => (
            <span key={`${i}-${digits.length}`} className="relative inline-block h-6 w-[0.62em] overflow-hidden">
              <AnimatePresence mode="wait" initial={false} custom={direction}>
                <motion.span
                  key={digit} custom={direction} variants={roll} initial="enter" animate="center" exit="exit"
                  transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                  className="absolute inset-0 grid place-items-center"
                >
                  {digit}
                </motion.span>
              </AnimatePresence>
            </span>
          ))}
        </span>}
        <span className="text-[13px] leading-none text-slate" aria-hidden>{unit}</span>
      </div>
      <button type="button" className={button} onClick={() => set(value + step)} disabled={disabled || value >= max} aria-label={`Increase ${label.toLowerCase()}`} tabIndex={-1}>
        <Plus className="size-3.5" strokeWidth={2.25} />
      </button>
    </div>
  );
}
