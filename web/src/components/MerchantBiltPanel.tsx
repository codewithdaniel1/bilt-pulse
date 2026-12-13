import { ArrowUpRight, Check, MapPin } from 'lucide-react';
import { merchantLocations } from '@/data/locations';
import type { ServerState } from '@/lib/api';

export function MerchantBiltPanel({ state }: { state: ServerState }) {
  const location = state.merchantLocation;
  const categories = [...new Set(state.menu.map((item) => item.category))];

  return (
    <section className="space-y-5 border-t border-rule px-6 py-6" aria-labelledby="bilt-workspace-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="bilt-workspace-title" className="text-[20px] font-bold tracking-[-0.02em]">Your Bilt workspace</h2>
          <p className="mt-1 text-[13px] text-slate">Merchant details and workspace access.</p>
        </div>
        <span className="rounded-md bg-mist px-2.5 py-1.5 text-[12px] font-semibold text-ink">Workspace</span>
      </div>

      <div>
        <h3 className="text-[15px] font-semibold">Your merchants</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Object.values(merchantLocations).map((merchant) => (
            <a key={merchant.id} href={`/?view=merchant&merchant=${encodeURIComponent(merchant.id)}`}
              aria-current={state.merchantId === merchant.id ? 'page' : undefined}
              className={`rounded-xl border p-4 transition-colors ${state.merchantId === merchant.id ? 'border-ink bg-mist' : 'border-rule hover:bg-mist/60'}`}>
              <span className="mb-3 block size-12 rounded-lg bg-paper bg-contain bg-center bg-no-repeat ring-1 ring-rule" style={{ backgroundImage: `url(${merchant.logo})` }} aria-hidden />
              <span className="block text-[16px] font-semibold text-ink">{merchant.name}</span>
              <span className="mt-1 block text-[12.5px] text-slate">{merchant.neighborhood}</span>
              <span className="mt-1 block text-[12px] leading-relaxed text-slate">{merchant.address}</span>
              <span className={`mt-3 inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-[12px] font-semibold ${state.merchantId === merchant.id ? 'border-rule bg-paper text-ink' : 'border-ink bg-ink text-paper'}`}>{state.merchantId === merchant.id ? <><Check className="size-3.5" />Current shop</> : 'Open workspace'}</span>
            </a>
          ))}
        </div>
      </div>

      <section className="rounded-xl border border-rule p-5 sm:p-6" aria-labelledby="merchant-profile-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 id="merchant-profile-title" className="text-[13px] font-medium text-slate">Merchant profile</h3>
            <p className="mt-1 text-[22px] font-semibold tracking-[-0.02em] text-ink">{location?.name ?? state.merchantId}</p>
            {location?.neighborhood && <p className="mt-1 text-[13px] text-slate">{location.neighborhood}</p>}
          </div>
          {location?.mapUrl && <a href={location.mapUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-rule px-3 text-[12px] font-medium text-ink hover:bg-mist">View listing<ArrowUpRight className="size-3.5" /></a>}
        </div>
        <p className="mt-4 flex items-start gap-2 text-[14px] leading-relaxed text-graphite"><MapPin className="mt-0.5 size-4 shrink-0 text-slate" />{location?.address ?? 'Address unavailable'}</p>
        <dl className="mt-5 grid grid-cols-3 gap-3 border-y border-rule py-4">
          {[
            ['Menu items', state.menu.length.toLocaleString()],
            ['Categories', categories.length.toLocaleString()],
            ['In stock', state.menu.reduce((total, item) => total + item.inventory, 0).toLocaleString()],
          ].map(([label, value]) => <div key={label}><dt className="text-[12px] text-slate">{label}</dt><dd className="mt-1 text-[17px] font-semibold text-ink tnum">{value}</dd></div>)}
        </dl>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {categories.slice(0, 5).map((category) => <span key={category} className="rounded-md bg-mist px-2.5 py-1 text-[12px] text-graphite">{category}</span>)}
        </div>
        {categories.length > 5 && <details className="mt-2">
          <summary className="w-fit cursor-pointer py-2 text-[12px] font-medium text-slate hover:text-ink">{categories.length - 5} more categories</summary>
          <div className="mt-1 flex flex-wrap gap-1.5">{categories.slice(5).map((category) => <span key={category} className="rounded-md bg-mist px-2.5 py-1 text-[12px] text-graphite">{category}</span>)}</div>
        </details>}
        <p className="mt-4 break-words text-[11px] text-slate">Merchant ID: {state.merchantId}</p>
      </section>

    </section>
  );
}

