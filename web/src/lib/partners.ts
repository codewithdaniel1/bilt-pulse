// Bilt partner status for places, from the server's Member MCP merchant directory.
// A partner earns Bilt Points with any card linked to Bilt, not only the Bilt Card.
import { useEffect, useState } from 'react';

export type Partner = { name: string; distanceMeters: number | null; diningPartner: boolean; pointsPerDollar: number | null; address: string | null };
type Directory = { biltStatus?: string; merchants?: Record<string, unknown>[] };

const norm = (name: string) => name.toLowerCase().normalize('NFKD').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
/** The points rate, once the server passes it through (field name not settled yet). */
const pointsOf = (m: Record<string, unknown>) => {
  for (const key of ['pointsPerDollar', 'pointsMultiplier', 'points_per_dollar', 'points_multiplier', 'earnRate']) {
    const v = Number(m[key]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return null;
};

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
          map.set(norm(m.name), {
            name: m.name, diningPartner: m.diningPartner === true, pointsPerDollar: pointsOf(m),
            distanceMeters: typeof m.distanceMeters === 'number' ? m.distanceMeters : null,
            address: typeof m.address === 'string' ? m.address : null,
          });
        }
        // Without a signed-in Bilt account the directory only has public listings.
        setNeedsConnect(map.size === 0 && data.biltStatus !== 'ok');
        setPartners(map);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [memberRevision]);
  return { partnerFor: (name: string) => partners.get(norm(name)) ?? null, partners: [...partners.values()].filter((p) => p.diningPartner), needsConnect };
}

export const earnLine = (p: Partner) => p.pointsPerDollar
  ? `Earn ${p.pointsPerDollar}x Bilt Points with any linked card`
  : 'Earn Bilt Points with any linked card';
