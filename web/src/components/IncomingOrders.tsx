import { Check, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { money, time } from '@/lib/format';
import { hasFreshLocation, pickupStatus, updatePickupOrder, type PickupOrder } from '@/lib/orders';
import { cn } from '@/lib/utils';

export function IncomingOrders({ orders, selected, onSelect, eta, now }: {
  orders: PickupOrder[]; selected: string | null; onSelect: (id: string) => void;
  eta: Map<string, number>; now: number;
}) {
  const active = orders.filter((order) => ['reserved', 'paid'].includes(pickupStatus(order, now)));
  const collected = orders.filter((order) => order.status === 'collected');
  return (
    <section className="border-t border-rule px-6 py-5" aria-labelledby="incoming-orders-title">
      <div className="flex items-center justify-between">
        <h2 id="incoming-orders-title" className="text-[15px] font-semibold">Incoming orders</h2>
        <span className="text-[12.5px] text-slate" aria-live="polite">{active.length} active</span>
      </div>
      <p className="mt-1 text-[11.5px] leading-relaxed text-slate">Browser demo · syncs with customer tabs on this device. Locations appear only when a customer chooses to share.</p>
      {!active.length && <p className="mt-4 text-[13px] text-slate">No incoming orders yet. Reserve an item in Nearby to see it here.</p>}
      <ul className="mt-3 space-y-3">
        {active.map((order) => {
          const fresh = hasFreshLocation(order, now);
          const minutes = eta.get(order.id);
          return (
            <li key={order.id} className={cn('overflow-hidden rounded-lg border', selected === order.id ? 'border-ink bg-mist' : 'border-rule')}>
              <button type="button" onClick={() => onSelect(order.id)} aria-pressed={selected === order.id} className="w-full p-3 text-left">
                <span className="flex items-start justify-between gap-3 text-[14px] font-semibold"><span>{order.item}</span><span className="tnum">{money(order.total)}</span></span>
                <span className="mt-1 block text-[12px] text-slate">Pickup #{order.id.slice(-6).toUpperCase()} · {time.format(order.created)} · {order.status === 'paid' ? 'Order complete' : 'Reserved, awaiting payment'}</span>
                <span className="mt-2 flex items-center gap-1.5 text-[12.5px] font-medium text-ink"><MapPin className="size-3.5" />{fresh ? `${order.location?.source === 'demo' ? 'Simulated' : 'Shared location'} · ${minutes === 0 ? 'Arriving' : `about ${minutes ?? '—'} min away`}` : order.location ? 'Location update is stale' : 'Location not shared'}</span>
                {fresh && order.location?.source === 'gps' && <span className="mt-1 block text-[11.5px] text-slate">GPS accuracy ±{Math.round(order.location.accuracy)} m · updated {Math.max(0, Math.floor((now - order.location.updated) / 1000))}s ago</span>}
              </button>
              <div className="border-t border-rule px-3 py-2">
                <Button size="sm" variant="outline" disabled={order.status !== 'paid'} onClick={() => updatePickupOrder(order.id, { status: 'collected' })}><Check className="size-3.5" />Mark collected</Button>
              </div>
            </li>
          );
        })}
      </ul>
      {collected.length > 0 && <p className="mt-3 text-[12px] text-slate">{collected.length} collected in this browser demo.</p>}
    </section>
  );
}
