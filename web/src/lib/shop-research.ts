import { useCallback, useEffect, useState } from 'react';
import { request } from '@/lib/api';

export type ResearchedItem = { name: string; price: number; source: string; photo: string | null; imageSource: string | null };
export type ResearchedShop = { id: string; checkedAt: string; status: string; googleMapsUrl: string | null; menu: ResearchedItem[]; sources: string[]; reviews: { text: string; author: string | null; rating: number | null; source: string }[] };
type Research = { ready: boolean; googleReady: boolean; status: string; completed: number; total: number; shops: ResearchedShop[] };
const empty: Research = { ready: false, googleReady: false, status: 'idle', completed: 0, total: 0, shops: [] };

export function useShopResearch(revision: string | null | undefined) {
  const [state, setState] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    setState(empty);
    setError(null);
    if (!revision) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      try {
        const data = await request<Research>('merchants/research');
        if (!alive) return;
        if (data.status === 'idle' && (data.ready || data.googleReady)) {
          await request('merchants/research', {});
          if (alive) timer = setTimeout(run, 1000);
          return;
        }
        setState(data);
        if (data.status === 'running') timer = setTimeout(run, document.hidden ? 15000 : 5000);
      } catch (error) { if (alive) setError(error instanceof Error ? error.message : 'Public menu research failed.'); }
    };
    void run();
    return () => { alive = false; clearTimeout(timer); };
  }, [revision, attempt]);
  return { ...state, error, retry };
}
