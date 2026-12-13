import { MapPin, Navigation, Square, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hasFreshLocation, isOwnPickup, pickupStatus, previewApproach, stopApproach, updatePickupOrder, usePickupOrders } from '@/lib/orders';
import { useNow } from '@/lib/useNow';
import { money } from '@/lib/format';
import { notify } from '@/lib/toast';
import { approachAt } from '@/lib/approach';
import type { Trip } from '@/lib/transit';

export function CustomerApproaches({ routeFor }: { routeFor: (merchantId: string) => Trip | null }) {
  const orders = usePickupOrders();
  const now = useNow(15_000, orders.some((order) => isOwnPickup(order) && order.status === 'reserved'));
  const active = orders.filter((order) => isOwnPickup(order) && ['reserved', 'paid'].includes(pickupStatus(order, now)));
  if (!active.length) return null;
  return (
    <section className="space-y-3 border-b border-rule px-5 py-4" aria-labelledby="pickup-tracking-title">
      <h2 id="pickup-tracking-title" className="text-[14px] font-semibold">Your pickups</h2>
      {active.map((order) => (
        <div key={order.id} className="rounded-lg border border-rule p-3">
          <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1 text-left">
            <span className="flex justify-between gap-3 text-[13.5px] font-semibold"><span>{order.item}</span><span>{money(order.total)}</span></span>
            <span className="mt-1 block text-[12.5px] text-slate">{order.merchant} · {order.status === 'paid' ? 'Order complete, awaiting pickup' : 'Reserved, not paid'}</span>
          </div>
          <Button type="button" variant="ghost" size="icon-sm" className="-mt-1 -mr-1 shrink-0 text-slate hover:bg-mist hover:text-ink"
            aria-label={`Remove ${order.item} pickup`} title="Remove pickup" onClick={() => updatePickupOrder(order.id, { status: 'cancelled' })}>
            <Trash2 className="size-4" />
          </Button>
          </div>
          <ApproachSharing orderId={order.id} route={routeFor(order.merchantId)} />
        </div>
      ))}
    </section>
  );
}

export function ApproachSharing({ orderId, route }: { orderId: string; route: Trip | null }) {
  const order = usePickupOrders().find((item) => item.id === orderId);
  const now = useNow(1000, Boolean(order?.location || order?.journey));
  if (!order) return null;
  const sharing = Boolean(order.location || order.journey);
  const progress = order.journey ? approachAt(order.journey, now) : null;
  return (
    <div className="mt-3 space-y-2">
      {sharing && <p role="status" className="flex items-center gap-1.5 text-[12px] text-ink"><MapPin className="size-3.5" />{progress?.arrived ? 'You have arrived at the shop' : hasFreshLocation(order, now) ? `Approach is showing on the merchant map${progress ? ` · ${Math.ceil(progress.secondsRemaining / 60)} min away` : ''}` : 'Waiting for a route update'}</p>}
      <div className="flex flex-wrap gap-2">
        {sharing ? (
          <Button size="sm" variant="outline" onClick={() => stopApproach(orderId)}><Square className="size-3.5" />Stop tracking</Button>
        ) : (
          <>
            {route && <Button size="sm" variant="ghost" onClick={() => {
              try { previewApproach(orderId, route.points, route.seconds, route.times); } catch (error) { notify(error instanceof Error ? error.message : 'Could not start the approach.', true); }
            }}><Navigation className="size-3.5" />Start approach</Button>}
          </>
        )}
      </div>
    </div>
  );
}
