import { useSyncExternalStore } from 'react';
import { fromScene } from '@/lib/geo';

export type Approach = { lat: number; lng: number; accuracy: number; updated: number; source: 'gps' | 'demo' };
export type PickupOrder = {
  id: string; merchantId: string; merchant: string; item: string; total: number;
  created: number; expires: number; clientId: string; mode: 'demo' | 'staging';
  status: 'reserved' | 'paid' | 'collected' | 'cancelled'; location: Approach | null;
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
        && (fix.source === 'gps' || fix.source === 'demo')) {
        location = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, updated: fix.updated, source: fix.source };
      }
    }
    return { id: record.id, merchantId: record.merchantId, merchant: record.merchant, item: record.item,
      total: record.total, created: record.created, expires: record.expires, clientId: record.clientId,
      mode: record.mode, status: record.status as PickupOrder['status'], location };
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

let activeId: string | null = null;
let stopWatching: (() => void) | null = null;
export function updatePickupOrder(id: string, patch: Partial<Pick<PickupOrder, 'status' | 'location'>>) {
  let current = orders.get(id);
  try { current = parse(localStorage.getItem(PREFIX + id)) ?? current; } catch { /* Use the current tab's copy. */ }
  if (!current) return;
  const terminal = current.status === 'collected' || current.status === 'cancelled';
  const status = terminal ? current.status : patch.status ?? current.status;
  const location = status === 'collected' || status === 'cancelled' ? null : patch.location === undefined ? current.location : patch.location;
  if (status === current.status && location === current.location) return;
  const next = { ...current, status, location };
  orders.set(id, next);
  try { localStorage.setItem(PREFIX + id, JSON.stringify(next)); } catch { /* Keep the local UI current. */ }
  emit();
  if (patch.status === 'collected' || patch.status === 'cancelled') stopApproach(id);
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
export const hasFreshLocation = (order: PickupOrder, now = Date.now()) => Boolean(order.location && now - order.location.updated < 60_000 && now >= order.location.updated);
export const usePickupOrders = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => snapshot, () => empty,
);
export const getPickupOrders = () => snapshot;
export function clearPickupOrders(merchantId: string) {
  for (const order of [...orders.values()]) {
    if (order.merchantId !== merchantId) continue;
    stopApproach(order.id);
    orders.delete(order.id);
    try { localStorage.removeItem(PREFIX + order.id); } catch { /* The local view still resets. */ }
  }
  emit();
}
export function stopApproach(id: string) {
  if (activeId === id) {
    activeId = null;
    stopWatching?.();
    stopWatching = null;
  }
  if (orders.get(id)?.location) updatePickupOrder(id, { location: null });
}
function begin(id: string) {
  const order = orders.get(id);
  if (!order || !isOwnPickup(order) || !['reserved', 'paid'].includes(pickupStatus(order))) throw new Error('This order is no longer available for location sharing.');
  if (activeId) stopApproach(activeId);
  activeId = id;
}
export function shareApproach(id: string, onError: (message: string) => void) {
  if (!navigator.geolocation) throw new Error('Location sharing is unavailable in this browser.');
  begin(id);
  const watch = navigator.geolocation.watchPosition((position) => {
    if (activeId !== id) return;
    const order = orders.get(id);
    if (!order || !['reserved', 'paid'].includes(pickupStatus(order))) { stopApproach(id); return; }
    updatePickupOrder(id, { location: { lat: position.coords.latitude, lng: position.coords.longitude,
      accuracy: position.coords.accuracy, updated: position.timestamp, source: 'gps' } });
  }, (error) => { stopApproach(id); onError(error.code === 1 ? 'Location permission was denied. You can still collect your order.' : 'Could not update your location. Try sharing again.'); },
  { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
  stopWatching = () => navigator.geolocation.clearWatch(watch);
}
export function previewApproach(id: string, points: [number, number][]) {
  if (points.length < 2) throw new Error('No approach route is available.');
  begin(id);
  const lengths = points.slice(1).map((point, i) => Math.hypot(point[0] - points[i][0], point[1] - points[i][1]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const started = Date.now();
  const update = () => {
    if (activeId !== id) return;
    const order = orders.get(id);
    if (!order || !['reserved', 'paid'].includes(pickupStatus(order))) { stopApproach(id); return; }
    let remaining = total * Math.min(1, (Date.now() - started) / 90_000);
    let i = 0;
    while (i < lengths.length - 1 && remaining > lengths[i]) remaining -= lengths[i++];
    const fraction = lengths[i] ? Math.min(1, remaining / lengths[i]) : 1;
    const position: [number, number] = [points[i][0] + (points[i + 1][0] - points[i][0]) * fraction,
      points[i][1] + (points[i + 1][1] - points[i][1]) * fraction];
    updatePickupOrder(id, { location: { ...fromScene(position), accuracy: 0, updated: Date.now(), source: 'demo' } });
  };
  update();
  const timer = setInterval(update, 1000);
  stopWatching = () => clearInterval(timer);
}
addEventListener('storage', (event: StorageEvent) => {
  if (event.key === null) { orders.clear(); emit(); if (activeId) stopApproach(activeId); return; }
  if (!event.key.startsWith(PREFIX)) return;
  const order = parse(event.newValue);
  const id = event.key.slice(PREFIX.length);
  if (order) orders.set(id, order); else orders.delete(id);
  emit();
  if (activeId === id && (!order || !['reserved', 'paid'].includes(pickupStatus(order)))) stopApproach(id);
});
addEventListener('pagehide', () => { if (activeId) stopApproach(activeId); });
