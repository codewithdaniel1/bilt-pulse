import { useState, type ChangeEvent } from 'react';
import { Button } from '@/components/ui/button';
import { request } from '@/lib/api';
import { money } from '@/lib/format';

type AnalyticsResponse = {
  analytics: {
    simulated: boolean;
    period: { from: string | null; to: string | null };
    totals: { orders: number; revenue: number; netProfit: number; avgTicket: number };
    slowWindows: { id: string; label: string; gapPct: number; missedProfitPerWeek: number }[];
    items: { sku: string; name: string; price: number; competitor: { median: number; count: number } | null }[];
  };
  competitorsSimulated: boolean;
  stringReady: boolean;
  modelReady: boolean;
};
type Suggestion = { window: { id: string; label: string }; sku: string; name: string; discount: number;
  headline: string; reason: string; extraUnitsToBreakEvenPerWeek: number };

export function MerchantAnalytics({ merchantId, onEditSuggestion }: {
  merchantId: string; onEditSuggestion: (sku: string, discount: number) => void;
}) {
  const [data, setData] = useState<AnalyticsResponse>();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const shop = merchantId || undefined;
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await operation(); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  const load = async () => setData(await request<AnalyticsResponse>('merchant/analytics', undefined, shop));
  const reloadCompetitors = async () => {
    setSuggestions([]);
    await load();
  };
  async function importPrices(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await run(async () => {
      if (file.size > 1_000_000) throw new Error('Choose a JSON file under 1 MB.');
      const rows: unknown = JSON.parse(await file.text());
      if (!Array.isArray(rows)) throw new Error('The JSON file must contain an array of price records.');
      const result = await request<{ import: { confirmed: number; suggested: number } }>('merchant/competitors/import', { records: rows }, shop);
      await reloadCompetitors();
      setNote(`Imported ${result.import.confirmed} confirmed and ${result.import.suggested} suggested price matches.`);
    });
  }
  const analytics = data?.analytics;
  const comparisons = analytics?.items.filter((item) => item.competitor !== null).slice(0, 5) ?? [];

  return <details className="border-t border-rule px-6 py-5" onToggle={(event) => {
    if (event.currentTarget.open && !data && !busy) void run(load);
  }}>
    <summary className="cursor-pointer text-[15px] font-semibold">Sales &amp; insights</summary>
    {analytics && <div className="mt-4 space-y-4">
      <p className="text-[12px] text-slate">{analytics.simulated ? 'Simulated POS history' : 'POS history'}{analytics.period.from && ` · ${analytics.period.from} to ${analytics.period.to}`}</p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['Orders', analytics.totals.orders.toLocaleString()], ['Revenue', money(analytics.totals.revenue)],
          ['Net profit', money(analytics.totals.netProfit)], ['Average ticket', money(analytics.totals.avgTicket)]].map(([label, value]) => (
          <div key={label}><dt className="text-[12px] text-slate">{label}</dt><dd className="text-[15px] font-semibold tnum">{value}</dd></div>
        ))}
      </dl>
      {!!analytics.slowWindows.length && <div>
        <h3 className="text-[13px] font-semibold">Slow windows</h3>
        <ul className="mt-1 space-y-1 text-[13px]">{analytics.slowWindows.slice(0, 3).map((window) => (
          <li key={window.id}>{window.label} · {Math.round(window.gapPct)}% fewer orders</li>
        ))}</ul>
      </div>}
      <div>
        <h3 className="text-[13px] font-semibold">Competitor prices{data.competitorsSimulated ? ' · Simulated' : ''}</h3>
        {comparisons.length ? <ul className="mt-1 space-y-1 text-[13px]">{comparisons.map((item) => (
          <li key={item.sku}>{item.name} · {money(item.price)} here, {money(item.competitor!.median)} nearby median ({item.competitor!.count})</li>
        ))}</ul> : <p className="mt-1 text-[13px] text-slate">No confirmed price comparisons.</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {data.stringReady && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => {
            await request('merchant/competitors/discover', {}, shop);
            await reloadCompetitors();
          })}>Find competitors</Button>}
          <label className="text-[12px] text-slate">Import prices (JSON)
            <input type="file" accept=".json,application/json" disabled={busy} onChange={(event) => void importPrices(event)}
              className="ml-2 max-w-40 text-[12px]" />
          </label>
        </div>
      </div>
      {data.modelReady ? <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => {
        const result = await request<{ recommendations: Suggestion[]; note?: string }>('merchant/insights', {}, shop);
        setSuggestions(result.recommendations);
        setNote(result.note ?? '');
      })}>Get offer suggestions</Button> : <p className="text-[12px] text-slate">Offer suggestions require a model connection.</p>}
      {suggestions.map((suggestion) => <div key={`${suggestion.window.id}:${suggestion.sku}`} className="rounded-lg border border-rule p-3 text-[13px]">
        <p className="font-semibold">{suggestion.headline}</p>
        <p>{suggestion.window.label} · {suggestion.discount}% off {suggestion.name}</p>
        <p className="text-slate">{suggestion.reason}</p>
        <p className="text-slate">Weekly break-even · {suggestion.extraUnitsToBreakEvenPerWeek} extra sales</p>
        <Button size="sm" className="mt-2" onClick={() => onEditSuggestion(suggestion.sku, suggestion.discount)}>Review offer</Button>
      </div>)}
      {note && <p role="status" className="text-[12px] text-slate">{note}</p>}
    </div>}
    {busy && <p role="status" className="mt-3 text-[13px] text-slate">Loading…</p>}
    {error && <p role="alert" className="mt-3 text-[13px]">{error}</p>}
    {!busy && !data && error && <Button size="sm" variant="outline" className="mt-2" onClick={() => void run(load)}>Retry</Button>}
  </details>;
}
