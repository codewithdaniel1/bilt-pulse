import { useEffect, useState } from 'react';
import { MapPin, Navigation, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hasFreshLocation, isOwnPickup, pickupStatus, previewApproach, shareApproach, stopApproach, usePickupOrders } from '@/lib/orders';
import { useNow } from '@/lib/useNow';
import { money } from '@/lib/format';
import { notify } from '@/lib/toast';

export function CustomerApproaches({ routeFor }: { routeFor: (merchantId: string) => [number, number][] | null }) {
  const orders = usePickupOrders();
  const now = useNow(1000);
  const active = orders.filter((order) => isOwnPickup(order) && ['reserved', 'paid'].includes(pickupStatus(order, now)));
  if (!active.length) return null;
  return (
    <section className="space-y-3 border-b border-rule px-5 py-4" aria-labelledby="pickup-tracking-title">
      <h2 id="pickup-tracking-title" className="text-[14px] font-semibold">Your pickups</h2>
      {active.map((order) => (
        <div key={order.id} className="rounded-lg border border-rule p-3">
          <div className="w-full text-left">
            <span className="flex justify-between gap-3 text-[13.5px] font-semibold"><span>{order.item}</span><span>{money(order.total)}</span></span>
            <span className="mt-1 block text-[12.5px] text-slate">{order.merchant} · {order.status === 'paid' ? 'Order complete, awaiting pickup' : 'Reserved, not paid'}</span>
          </div>
          <ApproachSharing orderId={order.id} route={routeFor(order.merchantId)} />
        </div>
      ))}
      <p className="text-[11.5px] leading-relaxed text-slate">Frontend preview: orders and location updates are visible to merchant tabs in this browser only. Location sharing is optional and stops when you stop it, close this tab, or the order is collected.</p>
    </section>
  );
}

export function ApproachSharing({ orderId, route }: { orderId: string; route: [number, number][] | null }) {
  const order = usePickupOrders().find((item) => item.id === orderId);
  const [waiting, setWaiting] = useState(false);
  const now = useNow(5000);
  useEffect(() => { if (order?.location) setWaiting(false); }, [order?.location]);
  if (!order) return null;
  const sharing = Boolean(order.location);
  return (
    <div className="mt-3 space-y-2">
      {!sharing && !waiting && <p className="text-[11.5px] text-slate">Optionally share your approach with this shop in this browser. You can stop at any time.</p>}
      {(sharing || waiting) && <p role="status" className="flex items-center gap-1.5 text-[12px] text-ink"><MapPin className="size-3.5" />{waiting ? 'Waiting for location permission or a GPS fix…' : order.location?.source === 'demo' ? 'Simulated approach is showing on the merchant map' : hasFreshLocation(order, now) ? 'Your location is showing on the merchant map' : 'Location is stale; waiting for a fresh update'}</p>}
      <div className="flex flex-wrap gap-2">
        {sharing || waiting ? (
          <Button size="sm" variant="outline" onClick={() => { stopApproach(orderId); setWaiting(false); }}><Square className="size-3.5" />Stop sharing</Button>
        ) : (
          <>
            <Button size="sm" variant="outline" onClick={() => {
              setWaiting(true);
              try { shareApproach(orderId, (message) => { setWaiting(false); notify(message, true); }); }
              catch (error) { setWaiting(false); notify(error instanceof Error ? error.message : 'Location sharing is unavailable.', true); }
            }}><MapPin className="size-3.5" />Share my location</Button>
            {route && <Button size="sm" variant="ghost" onClick={() => {
              try { previewApproach(orderId, route); } catch (error) { notify(error instanceof Error ? error.message : 'Could not preview the approach.', true); }
            }}><Navigation className="size-3.5" />Preview walk (demo)</Button>}
          </>
        )}
      </div>
    </div>
  );
}
