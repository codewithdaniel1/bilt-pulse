// Bilt partner rewards for places, from the server's Member MCP merchant directory
// (`diningRewards`). Bonus points come with any card linked to Bilt, not only the Bilt Card.
import { useEffect, useState } from 'react';

export type Bonus = { text: string | null; description: string | null; disclaimer: string | null; earnedWith: string | null; multiplier: number | null };
export type Partner = {
  name: string; distanceMeters: number | null; diningPartner: boolean; address: string | null;
  /** Restaurant bonus rate when Bilt gives one clear, single rate (e.g. 3 for 3x). */
  multiplier: number | null; bonuses: Bonus[];
};
export type DirectoryMerchant = Partner & { id: string; lat: number; lng: number; source: 'bilt_mcp' | 'public';
  cuisine: string | null; category: string | null; priceRange: string | null; description: string | null; rating: number | null;
  website: string | null };
type Directory = { biltStatus?: string; merchants?: Record<string, unknown>[] };

const norm = (name: string) => name.toLowerCase().normalize('NFKD').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const webLink = (v: unknown) => {
  try {
    const url = new URL(str(v) ?? '');
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
};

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

export function usePartners(enabled: boolean, memberRevision: string | number | null | undefined, region: 'bilt-hq-local' | 'bilt-hq') {
  const [result, setResult] = useState<{ key: string; merchants: DirectoryMerchant[]; status: string }>();
  const key = enabled ? `${memberRevision ?? 'guest'}:${region}` : null;
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    fetch(`/api/merchants/${region}`, { credentials: 'same-origin', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          if (!controller.signal.aborted) setResult({ key, merchants: [], status: response.status === 401 ? 'connect_bilt' : 'unavailable' });
          return;
        }
        const data = (await response.json()) as Directory;
        const merchants: DirectoryMerchant[] = [];
        for (const m of data.merchants ?? []) {
          const loc = m.location as { lat?: unknown; lng?: unknown } | null;
          if ((m.source !== 'bilt_mcp' && m.source !== 'public') || typeof m.id !== 'string' || typeof m.name !== 'string'
            || typeof loc?.lat !== 'number' || typeof loc?.lng !== 'number') continue;
          const rewards = m.source === 'bilt_mcp' ? rewardsOf(m) : { multiplier: null, bonuses: [] };
          merchants.push({
            id: m.id, lat: loc.lat, lng: loc.lng, source: m.source,
            name: m.name, diningPartner: m.source === 'bilt_mcp' && (m.diningPartner === true || rewards.bonuses.length > 0), ...rewards,
            distanceMeters: typeof m.distanceMeters === 'number' ? m.distanceMeters : null, address: str(m.address),
            cuisine: str(m.cuisine), category: str(m.category), priceRange: str(m.priceRange), description: str(m.description),
            rating: typeof m.rating === 'number' && m.rating > 0 && m.rating <= 5 ? m.rating : null,
            website: webLink(m.website ?? m.mapUrl),
          });
        }
        if (!controller.signal.aborted) setResult({ key, merchants, status: data.biltStatus ?? 'unavailable' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, merchants: [], status: 'unavailable' });
      });
    return () => controller.abort();
  }, [key, region]);
  const current = result?.key === key ? result : undefined;
  const merchants = current?.merchants ?? [];
  const partners = merchants.filter((p) => p.diningPartner);
  return {
    partnerFor: (name: string, id?: string, address?: string) => partners.find((merchant) => merchant.id === id)
      ?? partners.find((merchant) => norm(merchant.name) === norm(name)
        && (!address || norm(merchant.address ?? '').split(' new york')[0] === norm(address).split(' new york')[0])) ?? null,
    partners: partners.sort((a, b) => (b.multiplier ?? 0) - (a.multiplier ?? 0) || (a.distanceMeters ?? 9e9) - (b.distanceMeters ?? 9e9)),
    merchants,
    status: current?.status ?? (key ? 'loading' : 'connect_bilt'),
    needsConnect: memberRevision == null || current?.status === 'connect_bilt',
  };
}

/** "Earn 3x Bilt Points with any linked card", using Bilt's own wording where it gives one. */
export const earnLine = (p: Partner) => {
  const who = p.bonuses.find((b) => b.earnedWith)?.earnedWith ?? 'with any linked card';
  return p.multiplier ? `Earn +${p.multiplier}× Bilt Points ${who}` : p.bonuses[0]?.text ?? 'Bilt dining partner';
};
/** The conditions Bilt attaches to the bonus; shown next to the rate. */
export const termsOf = (p: Partner) => p.bonuses.map((b) => b.disclaimer ?? b.description).find(Boolean) ?? null;
