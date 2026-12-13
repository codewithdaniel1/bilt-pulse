// The Pulse logo doubles as the emergency reset: click it, confirm, and everything starts fresh.
import { useState, type ReactNode } from 'react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { RotateCcw } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { resetEverything } from '@/lib/reset';

export function ResetMenu({ children }: { children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <Popover>
      <PopoverTrigger className="-mx-1.5 flex items-center gap-2 rounded-md! px-1.5 py-1 text-ink transition-colors hover:bg-mist data-[state=open]:bg-mist" aria-label="Pulse: start over">
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[272px] p-4">
        <p className="text-[14px] font-semibold">Start over?</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-slate">Clears every offer, order and saved setting, then reloads Pulse fresh.</p>
        <div className="mt-3.5 flex justify-end gap-2">
          <PopoverPrimitive.Close disabled={busy} className="h-8 rounded-md! px-3 text-[13px] font-medium text-graphite hover:bg-mist hover:text-ink disabled:opacity-50">Cancel</PopoverPrimitive.Close>
          <button type="button" disabled={busy} onClick={() => { setBusy(true); void resetEverything(); }}
            className="flex h-8 items-center gap-1.5 rounded-md! bg-ink px-3 text-[13px] font-medium text-paper hover:bg-graphite disabled:opacity-70">
            <RotateCcw aria-hidden className={busy ? 'size-3.5 animate-spin [animation-direction:reverse]' : 'size-3.5'} />
            {busy ? 'Resetting…' : 'Reset everything'}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
