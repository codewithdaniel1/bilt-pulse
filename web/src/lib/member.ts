// Bilt member data from the server's Member MCP routes. `enabled` is false when the server runs
// without member sign-in; views then fall back to their own data.
import { useSyncExternalStore } from 'react';
import { request } from '@/lib/api';

export type MemberOffer = { title: string; description: string; dining: boolean; url: string | null; ends?: string };
type Member = {
  enabled: boolean; connected: boolean; busy: boolean;
  points: number | null; cardLimit: number | null; error: string | null;
  offers: MemberOffer[] | null; loadingOffers: boolean;
};

let state: Member = { enabled: false, connected: false, busy: false, points: null, cardLimit: null, error: null, offers: null, loadingOffers: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<Member>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useMember = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

/** Called with each /api/state result; loads member data once per connection. */
export function syncMember(enabled: boolean, connected: boolean) {
  if (enabled === state.enabled && connected === state.connected) return;
  const fresh = connected && !state.connected;
  set({ enabled, connected, ...(connected ? {} : { points: null, cardLimit: null, offers: null }) });
  if (fresh) void Promise.all([loadPoints(), loadOffers()]);
}

export async function loadPoints() {
  try {
    const [{ pointsBalance }, limit] = await Promise.all([
      request<{ pointsBalance: number }>('member/points', {}),
      request<{ creditLimitCents: number }>('member/card-limit', {}).catch(() => null),
    ]);
    set({ points: pointsBalance, cardLimit: limit?.creditLimitCents ?? null, error: null });
  } catch (error) {
    set({ error: (error as Error).message });
  }
}

export async function loadOffers() {
  if (state.loadingOffers) return;
  set({ loadingOffers: true });
  try {
    const { memberOffers } = await request<{ memberOffers: MemberOffer[] }>('member/offers', {});
    set({ offers: memberOffers, error: null });
  } catch (error) {
    set({ error: (error as Error).message });
  } finally {
    set({ loadingOffers: false });
  }
}

export async function connect(merchant?: string) {
  set({ busy: true });
  try {
    const { redirect } = await request<{ redirect?: string }>('member/connect', {}, merchant);
    if (redirect) location.assign(redirect);
  } catch (error) {
    set({ error: (error as Error).message });
  } finally {
    set({ busy: false });
  }
}

export async function disconnect() {
  set({ busy: true });
  try { await request('member/disconnect', {}); } finally { set({ busy: false, connected: false, points: null, cardLimit: null, offers: null }); }
}
