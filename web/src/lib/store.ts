// Workspace state shared by the merchant and customer views. Persisted to localStorage so a
// change in one tab appears in the other within a moment (storage events).
import { useSyncExternalStore } from 'react';
import { updatePickupOrder } from '@/lib/orders';
import { menu, MIN_ITEM_MARGIN, type MenuItem } from '@/data/menu';

/** What a discount applies to. Specials is a shortcut for every item tagged special. */
export type Scope =
  | { kind: 'store' }
  | { kind: 'categories'; categories: string[] }
  | { kind: 'specials' }
  | { kind: 'items'; itemIds: string[] };
/** When it runs: right now for a while, or on a weekly schedule (hours are 0-24, end exclusive). */
export type When =
  | { kind: 'now'; minutes: number; startedAt: number }
  | { kind: 'schedule'; days: number[]; start: number; end: number };
export type DiscountRule = {
  id: string; name: string; scope: Scope; discount: number; when: When; radius: number;
  limit: number; reserved: number; redeemed: number; paused: boolean; endedAt: number | null; createdAt: number;
};
export type Reservation = {
  id: string; offerId: string; merchant: string; item: string; price: number; original: number;
  reservedAt: number; expires: number; status: 'reserved' | 'paid';
};
export type Transaction = { id: string; merchant: string; item: string; amount: number; saved: number; points: number; at: number };
type Shared = {
  rules: DiscountRule[]; reservations: Reservation[]; transactions: Transaction[]; points: number;
  redeemedToday: number; revenueToday: number; claimedNearby: Record<string, number>;
};

const KEY = 'bilt-pulse:workspace:v2';
const seededRules = (): DiscountRule[] => [
  {
    id: 'afternoon-pastries', name: 'Afternoon pastries', scope: { kind: 'categories', categories: ['Pastries'] }, discount: 30,
    when: { kind: 'schedule', days: [1, 2, 3, 4, 5], start: 14, end: 16 }, radius: 0.5, limit: 20, reserved: 0, redeemed: 0,
    paused: false, endedAt: null, createdAt: Date.now() - 6 * 86_400_000,
  },
  {
    id: 'closing-bake', name: 'End-of-day bake', scope: { kind: 'specials' }, discount: 40,
    when: { kind: 'schedule', days: [0, 1, 2, 3, 4, 5, 6], start: 18, end: 19 }, radius: 0.25, limit: 12, reserved: 0, redeemed: 0,
    paused: true, endedAt: null, createdAt: Date.now() - 3 * 86_400_000,
  },
];
const fresh = (): Shared => ({
  rules: seededRules(), reservations: [], transactions: [], points: 48_210,
  redeemedToday: 23, revenueToday: 21_450, claimedNearby: {},
});

function load(): Shared {
  try { return { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return fresh(); }
}

let state = load();
const listeners = new Set<() => void>();
function emit() { listeners.forEach((listener) => listener()); }
function commit(next: Partial<Shared>) {
  state = { ...state, ...next };
  localStorage.setItem(KEY, JSON.stringify(state));
  emit();
}
addEventListener('storage', (event) => { if (event.key === KEY) { state = load(); emit(); } });

export function clearOrderHistory() {
  commit({ reservations: [], transactions: [], claimedNearby: {} });
}

export function useWorkspace() {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => state);
}

// ---- Scope and pricing ----

export function itemsIn(scope: Scope): MenuItem[] {
  switch (scope.kind) {
    case 'store': return menu.items;
    case 'specials': return menu.items.filter((item) => item.special);
    case 'categories': return menu.items.filter((item) => scope.categories.includes(item.category));
    case 'items': return menu.items.filter((item) => scope.itemIds.includes(item.id));
  }
}
export const discounted = (price: number, discount: number) => price - Math.round((price * discount) / 100);
/** Items whose margin after the discount falls under the minimum. */
export const thinMargins = (scope: Scope, discount: number) =>
  itemsIn(scope).filter((item) => discounted(item.price, discount) - item.cost < MIN_ITEM_MARGIN);

export function scopeLabel(scope: Scope): string {
  switch (scope.kind) {
    case 'store': return 'Everything on the menu';
    case 'specials': return 'Specials';
    case 'categories': return scope.categories.join(', ') || 'No item types';
    case 'items': {
      const names = itemsIn(scope).map((item) => item.name);
      return names.length <= 2 ? names.join(' and ') || 'No items' : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
    }
  }
}

// ---- Time ----

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const hourLabel = (hour: number) => `${hour % 12 || 12}${hour < 12 || hour === 24 ? 'am' : 'pm'}`;
export function daysLabel(days: number[]) {
  const set = [...days].sort();
  if (set.length === 7) return 'Every day';
  if (set.join() === '1,2,3,4,5') return 'Weekdays';
  if (set.join() === '0,6') return 'Weekends';
  return set.map((d) => DAY_NAMES[d]).join(', ');
}
export function whenLabel(when: When) {
  return when.kind === 'now' ? `${when.minutes} min, started ${hourLabel(new Date(when.startedAt).getHours())}` : `${daysLabel(when.days)}, ${hourLabel(when.start)} to ${hourLabel(when.end)}`;
}

export type RuleStatus = 'live' | 'scheduled' | 'paused' | 'ended' | 'sold_out';
export function ruleStatus(rule: DiscountRule, now = Date.now()): RuleStatus {
  if (rule.endedAt) return 'ended';
  if (rule.paused) return 'paused';
  if (rule.reserved >= rule.limit) return 'sold_out';
  if (rule.when.kind === 'now') return now < rule.when.startedAt + rule.when.minutes * 60_000 ? 'live' : 'ended';
  const date = new Date(now), hour = date.getHours() + date.getMinutes() / 60;
  return rule.when.days.includes(date.getDay()) && hour >= rule.when.start && hour < rule.when.end ? 'live' : 'scheduled';
}
/** Minutes left in the current live window. */
export function minutesLeft(rule: DiscountRule, now = Date.now()) {
  if (rule.when.kind === 'now') return Math.max(0, Math.ceil((rule.when.startedAt + rule.when.minutes * 60_000 - now) / 60_000));
  const date = new Date(now);
  return Math.max(0, Math.ceil((rule.when.end - date.getHours() - date.getMinutes() / 60) * 60));
}
/** Whether a rule covers an hour on a weekday or weekend, for the timeline. */
export const coversHour = (rule: DiscountRule, hour: number, weekend: boolean) =>
  rule.when.kind === 'schedule' && !rule.paused && !rule.endedAt && rule.when.days.some((d) => (d === 0 || d === 6) === weekend)
  && hour >= rule.when.start && hour < rule.when.end;

// ---- Actions ----

const id = () => Math.random().toString(36).slice(2, 10);
export type RuleDraft = Pick<DiscountRule, 'name' | 'scope' | 'discount' | 'when' | 'radius' | 'limit'>;

export function saveRule(draft: RuleDraft, ruleId?: string) {
  if (ruleId) {
    commit({ rules: state.rules.map((r) => (r.id === ruleId ? { ...r, ...draft, limit: Math.max(draft.limit, r.reserved) } : r)) });
    return ruleId;
  }
  const rule: DiscountRule = { ...draft, id: id(), reserved: 0, redeemed: 0, paused: false, endedAt: null, createdAt: Date.now() };
  commit({ rules: [rule, ...state.rules] });
  return rule.id;
}
export function setPaused(ruleId: string, paused: boolean) {
  commit({ rules: state.rules.map((r) => (r.id === ruleId ? { ...r, paused } : r)) });
}
export function endRule(ruleId: string) {
  commit({ rules: state.rules.map((r) => (r.id === ruleId ? { ...r, endedAt: Date.now() } : r)) });
}
export function deleteRule(ruleId: string) {
  commit({ rules: state.rules.filter((r) => r.id !== ruleId) });
}

/** Merchant-side heartbeat: nearby members reserve and redeem in proportion to who is in range. */
export function tick(peopleInRange: number) {
  let { redeemedToday, revenueToday } = state;
  let changed = false;
  const rules = state.rules.map((rule) => {
    if (ruleStatus(rule) !== 'live') return rule;
    const pull = Math.min(0.5, peopleInRange * 0.0014 * (0.5 + rule.discount / 25));
    let { reserved, redeemed } = rule;
    if (Math.random() < pull && reserved < rule.limit) reserved++;
    if (redeemed < reserved && Math.random() < 0.3) {
      redeemed++;
      redeemedToday++;
      const items = itemsIn(rule.scope);
      const item = items[Math.floor(Math.random() * items.length)];
      if (item) revenueToday += discounted(item.price, rule.discount);
    }
    if (reserved === rule.reserved && redeemed === rule.redeemed) return rule;
    changed = true;
    return { ...rule, reserved, redeemed };
  });
  if (changed) commit({ rules, redeemedToday, revenueToday });
}

export function reserve(entry: Omit<Reservation, 'id' | 'reservedAt' | 'expires' | 'status'>) {
  const now = Date.now();
  const existing = state.reservations.find((r) => r.offerId === entry.offerId && r.status === 'reserved');
  if (existing && existing.expires > now) return existing.id;
  if (existing) cancelReservation(existing.id);
  const reservation: Reservation = { ...entry, id: id(), reservedAt: now, expires: now + 20 * 60_000, status: 'reserved' };
  const next: Partial<Shared> = { reservations: [reservation, ...state.reservations.filter((r) => r.offerId !== entry.offerId)] };
  const rule = state.rules.find((r) => r.id === entry.offerId);
  if (rule) next.rules = state.rules.map((r) => (r === rule ? { ...r, reserved: r.reserved + 1 } : r));
  else next.claimedNearby = { ...state.claimedNearby, [entry.offerId]: (state.claimedNearby[entry.offerId] ?? 0) + 1 };
  commit(next);
  return reservation.id;
}
export function cancelReservation(reservationId: string) {
  const reservation = state.reservations.find((r) => r.id === reservationId);
  if (!reservation || reservation.status !== 'reserved') return;
  const next: Partial<Shared> = { reservations: state.reservations.filter((r) => r.id !== reservationId) };
  const rule = state.rules.find((r) => r.id === reservation.offerId);
  if (rule) next.rules = state.rules.map((r) => (r === rule ? { ...r, reserved: Math.max(0, r.reserved - 1) } : r));
  else next.claimedNearby = { ...state.claimedNearby, [reservation.offerId]: Math.max(0, (state.claimedNearby[reservation.offerId] ?? 1) - 1) };
  commit(next);
  updatePickupOrder(reservationId, { status: 'cancelled' });
}
export function pay(reservationId: string) {
  const reservation = state.reservations.find((r) => r.id === reservationId);
  if (!reservation || reservation.status !== 'reserved') throw new Error('This reservation is no longer available.');
  if (reservation.expires <= Date.now()) {
    cancelReservation(reservationId);
    throw new Error('Your reservation expired. Reserve the item again.');
  }
  const points = Math.round((reservation.price / 100) * 3);
  const next: Partial<Shared> = {
    reservations: state.reservations.map((r) => (r.id === reservationId ? { ...r, status: 'paid' } : r)),
    transactions: [{ id: id(), merchant: reservation.merchant, item: reservation.item, amount: reservation.price, saved: reservation.original - reservation.price, points, at: Date.now() }, ...state.transactions],
    points: state.points + points,
  };
  const rule = state.rules.find((r) => r.id === reservation.offerId);
  if (rule) {
    next.rules = state.rules.map((r) => (r === rule ? { ...r, redeemed: r.redeemed + 1 } : r));
    next.redeemedToday = state.redeemedToday + 1;
    next.revenueToday = state.revenueToday + reservation.price;
  }
  commit(next);
  updatePickupOrder(reservationId, { status: 'paid' });
}
