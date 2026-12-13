// Bilt member data from the server's Member MCP routes. `enabled` is false when the server runs
// without member sign-in; views then fall back to their own data.
import { useSyncExternalStore } from 'react';
import { request } from '@/lib/api';

export type MemberOffer = { title: string; description: string; dining: boolean; url: string | null; ends?: string };
type Member = {
  enabled: boolean; connected: boolean; busy: boolean;
  points: number | null; cardLimit: number | null; error: string | null;
  offers: MemberOffer[] | null; loadingOffers: boolean;
  loadingPoints: boolean; pointsError: string | null; offersError: string | null;
};

let state: Member = { enabled: false, connected: false, busy: false, points: null, cardLimit: null, error: null, offers: null, loadingOffers: false, loadingPoints: false, pointsError: null, offersError: null };
let connection = 0;
let revision: string | null = null;
const listeners = new Set<() => void>();
const set = (patch: Partial<Member>) => {
  state = { ...state, ...patch };
  if ('pointsError' in patch || 'offersError' in patch) state.error = state.pointsError ?? state.offersError;
  listeners.forEach((l) => l());
};
export const useMember = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => state);

/** Called with each /api/state result; loads member data once per connection. */
export function syncMember(enabled: boolean, connected: boolean, nextRevision?: string | null) {
  nextRevision = nextRevision === undefined ? (connected ? revision : null) : nextRevision;
  if (enabled === state.enabled && connected === state.connected && revision === nextRevision) return;
  const fresh = connected && (!state.connected || revision !== nextRevision);
  revision = nextRevision;
  connection++;
  const params = new URLSearchParams(location.search);
  const callbackError = !connected && params.get('bilt') === 'error'
    ? params.get('bilt_reason') === 'expired' ? 'Bilt sign-in expired or the server restarted. Connect Bilt again in this tab.'
      : params.get('bilt_reason') === 'cancelled' ? 'Bilt sign-in was cancelled. Connect again to finish signing in.'
        : 'Bilt could not finish signing in. Please reconnect and try again.' : null;
  set({ enabled, connected, ...(!connected || fresh ? { points: null, cardLimit: null, offers: null, loadingOffers: false, loadingPoints: false, pointsError: null, offersError: null } : {}) });
  if (callbackError) set({ error: callbackError });
  if (fresh) void Promise.all([loadPoints(), loadOffers()]);
}

export async function loadPoints() {
  if (state.loadingPoints) return;
  const current = connection;
  set({ loadingPoints: true, pointsError: null });
  try {
    const [{ pointsBalance }, limit] = await Promise.all([
      request<{ pointsBalance: number }>('member/points', {}),
      request<{ creditLimitCents: number }>('member/card-limit', {}).catch(() => null),
    ]);
    if (current === connection) set({ points: pointsBalance, cardLimit: limit?.creditLimitCents ?? null, pointsError: null });
  } catch (error) {
    if (current === connection) set({ pointsError: (error as Error).message });
  } finally {
    if (current === connection) set({ loadingPoints: false });
  }
}

export async function loadOffers() {
  if (state.loadingOffers) return;
  const current = connection;
  set({ loadingOffers: true, offersError: null });
  try {
    const { memberOffers } = await request<{ memberOffers: MemberOffer[] }>('member/offers', {});
    if (current === connection) set({ offers: memberOffers, offersError: null });
  } catch (error) {
    if (current === connection) set({ offersError: (error as Error).message });
  } finally {
    if (current === connection) set({ loadingOffers: false });
  }
}

export async function connect(merchant?: string, returnTo?: 'merchant-analytics') {
  set({ busy: true, error: null });
  try {
    const { redirect } = await request<{ redirect?: string }>('member/connect', returnTo ? { returnTo } : {}, merchant);
    if (redirect) location.assign(redirect);
  } catch (error) {
    set({ error: (error as Error).message });
  } finally {
    set({ busy: false });
  }
}

export async function disconnect() {
  set({ busy: true });
  try {
    await request('member/disconnect', {});
    connection++;
    set({ connected: false, points: null, cardLimit: null, offers: null, loadingOffers: false, loadingPoints: false, error: null, pointsError: null, offersError: null });
  } catch (error) {
    set({ error: error instanceof Error ? error.message : 'Could not disconnect Bilt. Try again.' });
  } finally { set({ busy: false }); }
}
