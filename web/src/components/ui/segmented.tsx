// Adapted from Watermelon UI "continuous-tabs": the sliding ink pill, rebuilt as a
// controlled, keyboard-accessible radio group.
import { useId, useRef, type KeyboardEvent } from 'react';
import { LayoutGroup, motion } from 'motion/react';
import { cn } from '@/lib/utils';

export type SegmentedOption<T extends string | number> = { value: T; label: string };

export function Segmented<T extends string | number>({
  value, options, onChange, label, disabled, className,
}: {
  value: T; options: SegmentedOption<T>[]; onChange: (value: T) => void;
  label: string; disabled?: boolean; className?: string;
}) {
  const group = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = options.findIndex((option) => option.value === value);

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (Math.max(0, index) + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <LayoutGroup id={group}>
      <div
        role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} onKeyDown={onKeyDown}
        className={cn('flex rounded-md bg-mist p-1 ring-1 ring-rule ring-inset', disabled && 'opacity-50', className)}
      >
        {options.map((option, i) => {
          const active = i === index;
          return (
            <button
              key={String(option.value)} ref={(node) => { refs.current[i] = node; }}
              type="button" role="radio" aria-checked={active} tabIndex={active || (index < 0 && i === 0) ? 0 : -1} disabled={disabled}
              onClick={() => onChange(option.value)}
              className={cn(
                'relative h-8 flex-1 rounded-[6px] px-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-200 focus-visible:outline-offset-0',
                active ? 'text-paper' : 'text-slate hover:text-ink',
              )}
            >
              {active && (
                <motion.span
                  layoutId="pill" aria-hidden
                  transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.8 }}
                  className="absolute inset-0 rounded-[6px] bg-ink shadow-[0_1px_2px_rgb(0_0_0/0.3)]"
                />
              )}
              <span className="relative">{option.label}</span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
