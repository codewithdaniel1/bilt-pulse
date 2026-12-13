import { createApproachPlan } from '@/lib/approach';
import { getPickupOrders, isOwnPickup, pickupStatus, recordPickupOrder, updatePickupOrder } from '@/lib/orders';
import type { Trip } from '@/lib/transit';

export function reserveNeighborhoodOrder(input: {
  merchantId: string; merchant: string; item: string; total: number; original: number; walk: Trip;
}) {
  if (!Number.isSafeInteger(input.total) || input.total < 0 || !Number.isSafeInteger(input.original) || input.original < input.total) {
    throw new Error('This item’s price is unavailable. Please choose another item.');
  }
  const pending = getPickupOrders().find((order) => order.id.startsWith('local:') && order.merchantId === input.merchantId
    && isOwnPickup(order) && pickupStatus(order) === 'reserved');
  if (pending && pending.item === input.item && pending.total === input.total && pending.original === input.original) return pending.id;
  const id = `local:${crypto.randomUUID()}`;
  recordPickupOrder({ id, merchantId: input.merchantId, merchant: input.merchant, item: input.item,
    total: input.total, original: input.original, expires: Date.now() + 10 * 60_000, mode: 'demo',
    journey: createApproachPlan(input.walk.points, input.walk.seconds, undefined, input.walk.times) });
  if (pending) updatePickupOrder(pending.id, { status: 'cancelled' });
  return id;
}
