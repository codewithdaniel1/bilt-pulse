// shadcn/ui Popover on Radix, themed to the ink/paper scale.
import * as React from 'react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export function PopoverContent({ className, align = 'center', sideOffset = 6, ...props }: React.ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content data-slot="popover-content" data-ui-motion="surface" align={align} sideOffset={sideOffset}
        className={cn('z-[400] rounded-xl border border-rule bg-paper p-3 text-ink shadow-sheet outline-none', className)} {...props} />
    </PopoverPrimitive.Portal>
  );
}
