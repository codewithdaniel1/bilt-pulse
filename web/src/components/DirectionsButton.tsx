import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Navigation, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * Apple Maps and Google Maps links in the same travel mode as the trip shown in the app.
 * Their URLs take walking, cycling or transit (not subway-only), so a subway trip opens as transit.
 */
export type DirectionsMode = 'walk' | 'transit' | 'bike';
const google = { walk: 'walking', transit: 'transit', bike: 'bicycling' } as const;
const apple = { walk: 'walking', transit: 'transit', bike: 'cycling' } as const;
export const directionsModeLabel = { walk: 'walking', transit: 'transit', bike: 'cycling' } as const;
export function directionsLinks(lat: number, lng: number, mode: DirectionsMode = 'walk') {
  return [
    { name: 'Apple Maps', href: `https://maps.apple.com/directions?destination=${lat},${lng}&mode=${apple[mode]}` },
    { name: 'Google Maps', href: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=${google[mode]}` },
  ];
}

/** "Directions" that opens into Apple Maps and Google Maps choices, rising out of the button. */
export function DirectionsButton({ lat, lng, mode = 'walk', className }: { lat: number; lng: number; mode?: DirectionsMode; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const apps = directionsLinks(lat, lng, mode);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  return (
    <div ref={root} className={cn('relative', className)}
      onKeyDown={(event) => { if (open && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}>
      <AnimatePresence>
        {open && (
          <motion.ul className="absolute bottom-full left-0 z-10 mb-2 flex w-max min-w-full flex-col gap-1.5" role="menu" aria-label={`Open ${directionsModeLabel[mode]} directions in`}>
            {[...apps].reverse().map((app, i) => (
              <motion.li key={app.name} role="none"
                initial={{ opacity: 0, y: 14 + i * 8, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 520, damping: 32, delay: (apps.length - 1 - i) * 0.045 } }}
                exit={{ opacity: 0, y: 10 + i * 6, scale: 0.94, transition: { duration: 0.12, delay: i * 0.03 } }}
                style={{ transformOrigin: 'bottom left' }}>
                <a role="menuitem" href={app.href} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}
                  className="flex h-10 items-center rounded-md bg-ink px-4 text-[13.5px] font-medium whitespace-nowrap text-paper shadow-lift outline-none hover:bg-graphite focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2">
                  {app.name}<span className="ml-1.5 text-fog">{directionsModeLabel[mode]}</span>
                </a>
              </motion.li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
      <Button type="button" variant="outline" className="h-full w-full" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="relative grid size-4 place-items-center">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={open ? 'x' : 'nav'} className="absolute grid place-items-center"
              initial={{ opacity: 0, rotate: -90, scale: 0.6 }} animate={{ opacity: 1, rotate: 0, scale: 1 }} exit={{ opacity: 0, rotate: 90, scale: 0.6 }} transition={{ duration: 0.16 }}>
              {open ? <X className="size-4" /> : <Navigation className="size-4" />}
            </motion.span>
          </AnimatePresence>
        </span>
        Directions
      </Button>
    </div>
  );
}
