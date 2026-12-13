// Client for the Pulse server. Each merchant workspace is addressed with ?merchant=<id>; the
// views poll /api/state for the workspaces they show and post actions through `act`.
import { useEffect, useSyncExternalStore } from 'react';
import { clearPickupOrders, updatePickupOrder } from '@/lib/orders';

export type ServerOffer = {
  id: string; merchant: string; name: string; sku: string; trigger: string; discount: number;
  price: number; original: number; quantity: number; available: number; held?: number; completed?: number;
  radius: number; expires: number; status: 'live' | 'ended' | 'expired' | 'sold_out';
};
export type MenuEntry = { sku: string; name: string; category: string; price: number; cost: number; minimumContribution: number; inventory: number; maxDiscount: number };
export type MerchantLocation = { id: string; name: string; address: string; neighborhood?: string; lat: number; lng: number; mapUrl?: string; logo?: string; gpsSource?: string };
export type ServerState = {
  mode: 'demo' | 'staging'; memberEnabled: boolean; merchantAccess: boolean; merchantNeedsCode: boolean;
  demoResetVersion: string | null; merchantId: string; merchants: { id: string; name: string }[];
  merchantLocation: MerchantLocation | null; menu: MenuEntry[];
  merchantOffers: ServerOffer[];
  merchantAnalytics: { reserved: number; completed: number; sales: number; liveOffers: number; items: { name: string; orders: number; sales: number }[] } | null;
  demoCustomers?: { id: number; lat: number; lng: number; distanceMiles: number }[];
  discovery: { source: 'gps' | 'hq' | 'nearby' | 'far'; radius: number } | null;
  demoDiscoveryOff: boolean;
  customerOffers: ServerOffer[];
  offer: ServerOffer | null;
  claim: { id: string; status: 'held' | 'checkout' | 'completed'; expires: number; ready: boolean } | null;
  memberConnected: boolean;
  memberRevision?: number | null;
};
export type ServerTransaction = {
  merchant: string; item: string; amount: number; completedAt: number | null;
  /** The card that paid. `simulated` marks Bilt's public test card used by demo checkout. */
  paymentMethod?: { brand: string; cardholderName?: string; last4: string; simulated?: boolean };
};
export const cardLabel = (t: ServerTransaction) => t.paymentMethod ? `${t.paymentMethod.brand} ending ${t.paymentMethod.last4}${t.paymentMethod.simulated ? ', Bilt test card' : ''}` : null;

const getState = (merchant = '') => states.get(merchant) ?? null;
const query = (merchant?: string) => (merchant ? `?merchant=${encodeURIComponent(merchant)}` : '');

export async function request<T>(path: string, body?: unknown, merchant?: string): Promise<T> {
  const response = await fetch(`/api/${path}${query(merchant)}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Bilt Pulse is not responding. Try again.');
  return data as T;
}

// One cache entry per workspace ('' = the server's primary workspace).
const states = new Map<string, ServerState>();
const lastText = new Map<string, string>();
let offline = false;
let version = 0;
const listeners = new Set<() => void>();
const emit = () => { version++; listeners.forEach((l) => l()); };

const navigation = performance.getEntriesByType('navigation')[0];
const refreshedPage = typeof PerformanceNavigationTiming !== 'undefined' && navigation instanceof PerformanceNavigationTiming && navigation.type === 'reload';
const loadedOrderWorkspaces = new Set<string>();

const pendingReads = new Map<string, Promise<void>>();

/** Coalesce polling, visibility refreshes, and manual refreshes for the same shop. */
export function refresh(merchant = ''): Promise<void> {
  const pending = pendingReads.get(merchant);
  if (pending) return pending;
  const read = readState(merchant).finally(() => { pendingReads.delete(merchant); });
  pendingReads.set(merchant, read);
  return read;
}

async function readState(merchant: string) {
  const wasOffline = offline;
  try {
    const response = await fetch(`/api/state${query(merchant || undefined)}`);
    const text = await response.text();
    if (!response.ok) throw new Error(text);
    offline = false;
    // Polls usually return the same state; skip parsing and re-rendering when nothing changed.
    if (text === lastText.get(merchant) && !wasOffline) return;
    lastText.set(merchant, text);
    const data = JSON.parse(text) as ServerState;
    const clearedClaimKey = `bilt-pulse:cleared-claim:${data.merchantId}`;
    if (refreshedPage && !loadedOrderWorkspaces.has(data.merchantId)) {
      if (data.claim) sessionStorage.setItem(clearedClaimKey, data.claim.id);
      loadedOrderWorkspaces.add(data.merchantId);
    }
    if (data.claim?.id === sessionStorage.getItem(clearedClaimKey)) data.claim = null;
    states.set(merchant, data);
    if (!merchant) states.set(data.merchantId, data);
  } catch {
    if (offline) return;
    offline = true;
  }
  emit();
}

/** Post an action to a workspace, then refresh it. Returns the server's response. */
export async function act<T = ServerState & Record<string, unknown>>(path: string, body: unknown, merchant = ''): Promise<T> {
  const data = await request<T>(path, body, merchant || undefined);
  if (path === 'merchant/reset-demo' && data && typeof data === 'object' && 'merchantId' in data && typeof data.merchantId === 'string') clearPickupOrders(data.merchantId);
  if ((path === 'claims/demo-complete' || path === 'checkout/status') && data && typeof data === 'object'
    && 'claim' in data && data.claim && typeof data.claim === 'object' && 'id' in data.claim && typeof data.claim.id === 'string'
    && 'status' in data.claim && data.claim.status === 'completed') updatePickupOrder(data.claim.id, { status: 'paid' });
  if (data && typeof data === 'object' && 'merchantId' in (data as object)) {
    states.set(merchant, data as unknown as ServerState);
    states.set((data as unknown as ServerState).merchantId, data as unknown as ServerState);
    lastText.delete(merchant);
    emit();
  } else {
    void refresh(merchant);
  }
  return data;
}

/** Subscribe to workspaces and keep them fresh while the tab is visible. */
export function useServer(merchants: string[], every = 3000) {
  // JSON keeps [''] (the default workspace) distinct from [] (nothing to load).
  const key = merchants.length ? JSON.stringify(merchants) : '';
  useEffect(() => {
    if (!key) return;
    const run = () => { if (!document.hidden) merchants.forEach((m) => void refresh(m)); };
    run();
    const timer = setInterval(run, every);
    document.addEventListener('visibilitychange', run);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', run); };
  }, [key, every]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = useSyncExternalStore((listener) => {
    if (!key) return () => {};
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => key ? version : 0);
  return { get: getState, offline, version: current };
}
