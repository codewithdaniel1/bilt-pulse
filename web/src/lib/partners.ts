// Bilt partner rewards for places, from the server's Member MCP merchant directory
// (`diningRewards`). Bonus points come with any card linked to Bilt, not only the Bilt Card.
import { useCallback, useEffect, useMemo, useState } from 'react';

export type Bonus = { text: string | null; description: string | null; disclaimer: string | null; earnedWith: string | null; multiplier: number | null };
export type Partner = {
  name: string; distanceMeters: number | null; diningPartner: boolean; address: string | null;
  /** Restaurant bonus rate when Bilt gives one clear, single rate (e.g. 3 for 3x). */
  multiplier: number | null; bonuses: Bonus[];
  id: string; lat: number | null; lng: number | null; cuisine: string | null; category: string | null;
  rating: number | null; priceRange: string | null; description: string | null; website: string | null; mapUrl: string | null; logo: string | null;
};
type Directory = { biltStatus?: string; loading?: boolean; merchants?: Record<string, unknown>[] };

const norm = (name: string) => name.toLowerCase().normalize('NFKD').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function rewardsOf(m: Record<string, unknown>) {
  const r = m.diningRewards as { multiplier?: unknown; bonuses?: unknown[] } | null | undefined;
  const bonuses: Bonus[] = Array.isArray(r?.bonuses) ? r!.bonuses.map((b) => {
    const x = b as Record<string, unknown>;
    const rate = Number(x.multiplier);
    return { text: str(x.text), description: str(x.description), disclaimer: str(x.disclaimer), earnedWith: str(x.earnedWith), multiplier: Number.isFinite(rate) && rate > 0 ? rate : null };
  }) : [];
  const rate = Number(r?.multiplier);
  return { multiplier: Number.isFinite(rate) && rate > 0 ? rate : null, bonuses };
}

export function usePartners(memberRevision: string | null | undefined) {
  const [partners, setPartners] = useState<Map<string, Partner>>(new Map());
  const [needsConnect, setNeedsConnect] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  // Without a Bilt account the directory still lists public shops; Bilt adds member merchants and rewards.
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async (refresh = false) => {
      try {
        const response = await fetch(`/api/merchants/bilt-hq?incremental=1${refresh ? '&refresh=1' : ''}`, {
          credentials: 'same-origin', signal: controller.signal,
        });
        if (response.status === 401) { setNeedsConnect(true); setPartners(new Map()); setLoading(false); return; }
        if (!response.ok) throw new Error('Nearby Bilt shops could not be loaded. Please retry.');
        const data = (await response.json()) as Directory;
        if (controller.signal.aborted) return;
        const map = new Map<string, Partner>();
        for (const m of data.merchants ?? []) {
          if (!['bilt_mcp', 'public'].includes(String(m.source)) || typeof m.name !== 'string') continue;
          const rewards = rewardsOf(m);
          const at = m.location as { lat?: unknown; lng?: unknown } | null | undefined;
          const rating = Number(m.rating);
          map.set(String(m.id ?? m.biltMerchantId ?? m.name), {
            id: String(m.id ?? m.biltMerchantId ?? m.name), name: m.name, diningPartner: m.diningPartner === true || (m.diningPartner == null && rewards.bonuses.length > 0), ...rewards,
            distanceMeters: typeof m.distanceMeters === 'number' ? m.distanceMeters : null, address: str(m.address),
            lat: typeof at?.lat === 'number' ? at.lat : null, lng: typeof at?.lng === 'number' ? at.lng : null,
            cuisine: str(m.cuisine), category: str(m.category), rating: Number.isFinite(rating) && rating > 0 ? rating : null,
            priceRange: str(m.priceRange), description: str(m.description), website: str(m.website), mapUrl: str(m.mapUrl), logo: str(m.logo),
          });
        }
        // Without a signed-in Bilt account the directory only has public listings.
        setNeedsConnect(data.biltStatus === 'connect_bilt' || data.biltStatus === 'disabled');
        if (!data.loading && (data.biltStatus === 'unavailable' || data.biltStatus === 'partial')) {
          setError('Bilt returned an incomplete shop directory. Retry to check again.');
        }
        setPartners(map);
        setLoading(Boolean(data.loading));
        if (data.loading) timer = setTimeout(() => void load(), 1200);
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoading(false);
        setError(error instanceof Error ? error.message : 'Nearby Bilt shops could not be loaded.');
      }
    };
    setLoading(true);
    setError(null);
    void load(attempt > 0);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [memberRevision, attempt]);
  const places = useMemo(() => [...partners.values()].filter((p) => p.lat !== null && p.lng !== null), [partners]);
  const diningPartners = useMemo(() => [...partners.values()].filter((p) => p.diningPartner)
    .sort((a, b) => (b.multiplier ?? 0) - (a.multiplier ?? 0) || (a.distanceMeters ?? 9e9) - (b.distanceMeters ?? 9e9)), [partners]);
  const byName = useMemo(() => new Map([...partners.values()].map((p) => [norm(p.name), p])), [partners]);
  const partnerFor = useCallback((name: string) => byName.get(norm(name)) ?? null, [byName]);
  return {
    /** Every Bilt merchant from the directory that has a location. */
    places,
    partnerFor,
    partners: diningPartners,
    needsConnect,
    loading, error, retry,
  };
}

/** "Earn 3x Bilt Points with any linked card", using Bilt's own wording where it gives one. */
export const earnLine = (p: Partner) => {
  const who = p.bonuses.find((b) => b.earnedWith)?.earnedWith ?? 'with any linked card';
  return p.multiplier ? `Earn ${p.multiplier}x Bilt Points ${who}` : p.bonuses[0]?.text ?? `Earn Bilt Points ${who}`;
};
/** The conditions Bilt attaches to the bonus; shown next to the rate. */
export const termsOf = (p: Partner) => p.bonuses.map((b) => b.disclaimer ?? b.description).find(Boolean) ?? null;
