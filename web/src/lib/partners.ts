// Bilt partner rewards for places, from the server's Member MCP merchant directory
// (`diningRewards`). Bonus points come with any card linked to Bilt, not only the Bilt Card.
import { useEffect, useState } from 'react';

export type Bonus = { text: string | null; description: string | null; disclaimer: string | null; earnedWith: string | null; multiplier: number | null };
export type Partner = {
  name: string; distanceMeters: number | null; diningPartner: boolean; address: string | null;
  /** Restaurant bonus rate when Bilt gives one clear, single rate (e.g. 3 for 3x). */
  multiplier: number | null; bonuses: Bonus[];
};
type Directory = { biltStatus?: string; merchants?: Record<string, unknown>[] };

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

export function usePartners(memberRevision: number | null | undefined) {
  const [partners, setPartners] = useState<Map<string, Partner>>(new Map());
  const [needsConnect, setNeedsConnect] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/merchants/bilt-hq-local', { credentials: 'same-origin', signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) { setNeedsConnect(true); setPartners(new Map()); return; }
        if (!response.ok) return;
        const data = (await response.json()) as Directory;
        const map = new Map<string, Partner>();
        for (const m of data.merchants ?? []) {
          if (m.source !== 'bilt_mcp' || typeof m.name !== 'string') continue;
          const rewards = rewardsOf(m);
          map.set(norm(m.name), {
            name: m.name, diningPartner: m.diningPartner === true || rewards.bonuses.length > 0, ...rewards,
            distanceMeters: typeof m.distanceMeters === 'number' ? m.distanceMeters : null, address: str(m.address),
          });
        }
        // Without a signed-in Bilt account the directory only has public listings.
        setNeedsConnect(map.size === 0 && data.biltStatus !== 'ok');
        setPartners(map);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [memberRevision]);
  return {
    partnerFor: (name: string) => partners.get(norm(name)) ?? null,
    partners: [...partners.values()].filter((p) => p.diningPartner).sort((a, b) => (b.multiplier ?? 0) - (a.multiplier ?? 0) || (a.distanceMeters ?? 9e9) - (b.distanceMeters ?? 9e9)),
    needsConnect,
  };
}

/** "Earn 3x Bilt Points with any linked card", using Bilt's own wording where it gives one. */
export const earnLine = (p: Partner) => {
  const who = p.bonuses.find((b) => b.earnedWith)?.earnedWith ?? 'with any linked card';
  return p.multiplier ? `Earn ${p.multiplier}x Bilt Points ${who}` : p.bonuses[0]?.text ?? `Earn Bilt Points ${who}`;
};
/** The conditions Bilt attaches to the bonus; shown next to the rate. */
export const termsOf = (p: Partner) => p.bonuses.map((b) => b.disclaimer ?? b.description).find(Boolean) ?? null;
