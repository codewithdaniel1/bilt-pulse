// shadcn/ui ToggleGroup on Radix: a single-choice row of options with a sliding ink pill.
import * as React from 'react';
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

const GroupValue = React.createContext<{ value?: string; id: string }>({ id: '' });

export function ToggleGroup({ className, value, onValueChange, children, ...props }: Omit<React.ComponentProps<'div'>, 'dir' | 'defaultValue'> & {
  value: string; onValueChange: (value: string) => void;
}) {
  const id = React.useId();
  return (
    <GroupValue.Provider value={{ value, id }}>
      <ToggleGroupPrimitive.Root type="single" data-slot="toggle-group" value={value} onValueChange={(v) => { if (v) onValueChange(v); }}
        className={cn('flex w-fit items-center rounded-md bg-mist p-1 ring-1 ring-rule ring-inset', className)} {...props}>
        {children}
      </ToggleGroupPrimitive.Root>
    </GroupValue.Provider>
  );
}

export function ToggleGroupItem({ className, children, value, ...props }: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  const group = React.useContext(GroupValue);
  const on = group.value === value;
  return (
    <ToggleGroupPrimitive.Item data-slot="toggle-group-item" value={value}
      className={cn('relative inline-flex h-7 items-center gap-1.5 rounded-[6px]! px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ink',
        on ? 'text-paper' : 'text-slate hover:text-ink', className)} {...props}>
      {on && <motion.span layoutId={`toggle-pill-${group.id}`} aria-hidden className="absolute inset-0 rounded-[6px] bg-ink"
        transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.8 }} />}
      <span className="relative inline-flex items-center gap-1.5">{children}</span>
    </ToggleGroupPrimitive.Item>
  );
}
