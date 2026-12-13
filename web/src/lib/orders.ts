import { useSyncExternalStore } from 'react';
import { fromScene } from '@/lib/geo';
import { approachAt, createApproachPlan, validApproachPlan, type ApproachPlan } from '@/lib/approach';

export type Approach = { lat: number; lng: number; accuracy: number; updated: number; source: 'demo' };
export type PickupOrder = {
  id: string; merchantId: string; merchant: string; item: string; total: number;
  original?: number;
  created: number; expires: number; clientId: string; mode: 'demo' | 'staging';
  status: 'reserved' | 'paid' | 'collected' | 'cancelled'; location: Approach | null;
  journey?: ApproachPlan | null;
};
const PREFIX = 'bilt-pulse:pickup-order:v1:';
const listeners = new Set<() => void>();
const orders = new Map<string, PickupOrder>();
const empty: PickupOrder[] = [];
let snapshot: PickupOrder[] = empty;
const clientId = (() => {
  try {
    const saved = sessionStorage.getItem('bilt-pulse:pickup-client');
    if (saved) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem('bilt-pulse:pickup-client', id);
    return id;
  } catch { return crypto.randomUUID(); }
})();

function parse(text: string | null): PickupOrder | null {
  try {
    const value: unknown = JSON.parse(text ?? 'null');
    if (!value || typeof value !== 'object') return null;
    const record = value as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.merchantId !== 'string' || typeof record.merchant !== 'string'
      || typeof record.item !== 'string' || typeof record.clientId !== 'string'
      || typeof record.total !== 'number' || !Number.isSafeInteger(record.total) || record.total < 0
      || typeof record.created !== 'number' || !Number.isFinite(record.created)
      || typeof record.expires !== 'number' || !Number.isFinite(record.expires)
      || (record.mode !== 'demo' && record.mode !== 'staging')
      || !['reserved', 'paid', 'collected', 'cancelled'].includes(String(record.status))) return null;
    let location: Approach | null = null;
    if (record.location && typeof record.location === 'object') {
      const fix = record.location as Record<string, unknown>;
      if (typeof fix.lat === 'number' && Number.isFinite(fix.lat) && Math.abs(fix.lat) <= 90
        && typeof fix.lng === 'number' && Number.isFinite(fix.lng) && Math.abs(fix.lng) <= 180
        && typeof fix.accuracy === 'number' && Number.isFinite(fix.accuracy) && fix.accuracy >= 0
        && typeof fix.updated === 'number' && Number.isFinite(fix.updated)
        && fix.source === 'demo') {
        location = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, updated: fix.updated, source: fix.source };
      }
    }
    return { id: record.id, merchantId: record.merchantId, merchant: record.merchant, item: record.item,
      total: record.total, original: typeof record.original === 'number' && Number.isSafeInteger(record.original) && record.original >= record.total ? record.original : record.total,
      created: record.created, expires: record.expires, clientId: record.clientId,
      mode: record.mode, status: record.status as PickupOrder['status'], location,
      journey: validApproachPlan(record.journey) ? record.journey : null };
  } catch { return null; }
}
function emit() {
  snapshot = [...orders.values()].sort((a, b) => b.created - a.created);
  listeners.forEach((listener) => listener());
}
try {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    const order = parse(localStorage.getItem(key));
    if (order) orders.set(order.id, order);
  }
  emit();
} catch { /* Keep working for this tab when storage is unavailable. */ }

export function updatePickupOrder(id: string, patch: Partial<Pick<PickupOrder, 'status' | 'location' | 'journey'>>) {
  let current = orders.get(id);
  try { current = parse(localStorage.getItem(PREFIX + id)) ?? current; } catch { /* Use the current tab's copy. */ }
  if (!current) return;
  const terminal = current.status === 'collected' || current.status === 'cancelled';
  const status = terminal ? current.status : patch.status ?? current.status;
  const location = status === 'collected' || status === 'cancelled' ? null : patch.location === undefined ? current.location : patch.location;
  const journey = status === 'collected' || status === 'cancelled' ? null : patch.journey === undefined ? current.journey : patch.journey;
  if (status === current.status && location === current.location && journey === current.journey) return;
  const next = { ...current, status, location, journey };
  orders.set(id, next);
  try { localStorage.setItem(PREFIX + id, JSON.stringify(next)); } catch { /* Keep the local UI current. */ }
  emit();
}
export function recordPickupOrder(order: Omit<PickupOrder, 'clientId' | 'created' | 'status' | 'location'>) {
  if (orders.has(order.id)) return;
  const next: PickupOrder = { ...order, clientId, created: Date.now(), status: 'reserved', location: null };
  orders.set(order.id, next);
  try { localStorage.setItem(PREFIX + order.id, JSON.stringify(next)); } catch { /* Keep the local UI current. */ }
  emit();
}
export function pickupStatus(order: PickupOrder, now = Date.now()) {
  return order.status === 'reserved' && order.expires <= now ? 'expired' : order.status;
}
export const isOwnPickup = (order: PickupOrder) => order.clientId === clientId;
export function approachLocation(order: PickupOrder, now = Date.now()): Approach | null {
  if (!['reserved', 'paid'].includes(pickupStatus(order, now))) return null;
  if (order.journey) return { ...fromScene(approachAt(order.journey, now).position), accuracy: 0, updated: now, source: 'demo' };
  return order.location;
}
export const hasFreshLocation = (order: PickupOrder, now = Date.now()) => {
  const location = approachLocation(order, now);
  return Boolean(location && now - location.updated < 60_000 && now >= location.updated);
};
export const usePickupOrders = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => snapshot, () => empty,
);
export const getPickupOrders = () => snapshot;
export function clearPickupOrders(merchantId?: string) {
  for (const order of [...orders.values()]) {
    if (merchantId && order.merchantId !== merchantId) continue;
    stopApproach(order.id);
    orders.delete(order.id);
    try { localStorage.removeItem(PREFIX + order.id); } catch { /* The local view still resets. */ }
  }
  emit();
}
export function stopApproach(id: string) {
  if (orders.get(id)?.location || orders.get(id)?.journey) updatePickupOrder(id, { location: null, journey: null });
}
export function previewApproach(id: string, points: [number, number][], seconds?: number, times?: number[]) {
  const order = orders.get(id);
  if (!order || !isOwnPickup(order) || !['reserved', 'paid'].includes(pickupStatus(order))) throw new Error('This order is no longer available for location sharing.');
  const journey = createApproachPlan(points, seconds, undefined, times);
  updatePickupOrder(id, { journey, location: { ...fromScene(approachAt(journey).position), accuracy: 0, updated: Date.now(), source: 'demo' } });
}
addEventListener('storage', (event: StorageEvent) => {
  if (event.key === null) { orders.clear(); emit(); return; }
  if (!event.key.startsWith(PREFIX)) return;
  const order = parse(event.newValue);
  const id = event.key.slice(PREFIX.length);
  if (order) orders.set(id, order); else orders.delete(id);
  emit();
});
