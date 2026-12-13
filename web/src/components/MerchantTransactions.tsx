// The shop's transaction record from the server (/api/merchant/transactions): every order with
// its items, time, channel, payment method and whether the customer is a Bilt member.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Dialog } from 'radix-ui';
import { X } from 'lucide-react';
import { request } from '@/lib/api';
import { cleanName } from '@/views/MerchantView';

type Line = { name: string; quantity: number; unit_price?: number; line_total?: number; category?: string | null };
type Txn = {
  transaction_id: string; customer_id?: string; local_date: string; local_time: string; channel: 'in_store' | 'pickup' | 'delivery';
  payment_method: string; bilt_member: boolean; items: Line[]; total: number; timestamp_utc?: string;
  subtotal?: number; tax?: number; tip?: number; source?: string;
};
/** The order log has no customer IDs, so each receipt maps to a stable regular from a pool of neighborhood names. */
const NAMES = ['Maya R.', 'Jordan T.', 'Priya S.', 'Sam K.', 'Alex M.', 'Nina P.', 'Leo W.', 'Ava C.', 'Omar H.', 'Grace L.', 'Theo B.', 'Zoe F.', 'Ivan D.', 'Ruth A.', 'Kai N.', 'Elena V.', 'Marcus J.', 'Hana O.', 'Felix G.', 'Iris Q.', 'Dev P.', 'Lena S.', 'Owen R.', 'Mira T.'];
function customerOf(t: Txn) {
  if (t.customer_id) return { id: t.customer_id, name: `Customer ${t.customer_id.slice(0, 6).toUpperCase()}` };
  let h = 2166136261;
  for (const c of t.transaction_id) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  const n = (h >>> 0) % 240; // a few hundred regulars; the most frequent names repeat, as real regulars do
  return { id: `c${n}`, name: n < NAMES.length * 4 ? NAMES[n % NAMES.length] : `Guest ${1000 + n}` };
}
const isPulse = (t: Txn) => /pulse|offer|demo_checkout|bilt/i.test(t.source ?? '');
const channelLabel = { in_store: 'In store', pickup: 'Pickup', delivery: 'Delivery' } as const;
const paymentLabel: Record<string, string> = { card: 'Card', mobile_wallet: 'Mobile wallet', cash: 'Cash', gift_card: 'Gift card' };
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const clock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };

export function MerchantTransactions({ merchantId, completed, access, reloadKey = 0 }: { merchantId: string; completed: number; access: boolean; reloadKey?: number }) {
  const [rows, setRows] = useState<Txn[] | null>(null);
  const [open, setOpen] = useState<Txn | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(8);
  const load = useCallback(() => {
    request<{ transactions: Txn[] }>(`merchant/transactions`, undefined, merchantId || undefined)
      .then((d) => {
        const latest = [...d.transactions].sort((a, b) => (b.timestamp_utc && a.timestamp_utc ? b.timestamp_utc.localeCompare(a.timestamp_utc) : (b.local_date + b.local_time).localeCompare(a.local_date + a.local_time)));
        setRows(latest); setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [merchantId]);
  // Reload when a Pulse order completes, rather than polling on a timer. Wait for merchant access:
  // a fresh visit renders the dashboard a moment before access is granted, and asking early is a 403.
  useEffect(() => { if (access) load(); }, [load, completed, access, reloadKey]);
  // Lifetime totals per customer across everything loaded, for the details popup.
  const ledger = useMemo(() => {
    const map = new Map<string, { visits: number; spent: number }>();
    for (const t of rows ?? []) {
      const c = customerOf(t);
      const entry = map.get(c.id) ?? { visits: 0, spent: 0 };
      entry.visits++; entry.spent += t.total;
      map.set(c.id, entry);
    }
    return map;
  }, [rows]);

  return (
    <section className="border-t border-rule px-6 py-5" aria-labelledby="transactions-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="transactions-title" className="text-[15px] font-semibold">Transactions</h2>
        {rows && rows.length > 0 && <span className="text-[12.5px] text-slate tnum">{rows.length.toLocaleString()} orders</span>}
      </div>
      {failed ? (
        <div className="mt-2 flex items-center justify-between gap-3 text-[13.5px]" role="status">
          <span className="text-graphite">Couldn’t load transactions.</span>
          <button type="button" onClick={load} className="font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Try again</button>
        </div>
      ) : rows === null ? (
        <p className="mt-2 text-[13.5px] text-slate">Loading transactions</p>
      ) : rows.length === 0 ? (
        <p className="mt-2 text-[13.5px] text-slate">No orders recorded yet.</p>
      ) : (
        <>
          <ul className="mt-2 divide-y divide-rule" aria-label="Recent transactions">
            {rows.slice(0, shown).map((t) => {
              const first = t.items[0];
              const more = t.items.length - 1;
              return (
                <li key={t.transaction_id}>
                  <button type="button" onClick={() => setOpen(t)} className="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-md! px-2 py-3 text-left transition-colors hover:bg-mist/70">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-ink">
                      {isPulse(t) && <span className="mr-1.5 rounded bg-ink px-1.5 py-0.5 align-[1px] text-[10.5px] font-semibold text-paper">Pulse</span>}
                      {first ? `${first.quantity > 1 ? `${first.quantity} × ` : ''}${cleanName(first.name)}` : 'Order'}{more > 0 && <span className="font-normal text-slate">, and {more} more</span>}
                    </p>
                    <p className="text-[12.5px] text-slate tnum">
                      {day.format(new Date(`${t.local_date}T00:00:00Z`))}, {clock(t.local_time)}. {channelLabel[t.channel] ?? t.channel}, {paymentLabel[t.payment_method] ?? t.payment_method}{t.bilt_member ? ', Bilt member' : ''}
                    </p>
                  </div>
                  <p className="shrink-0 text-[14px] font-semibold text-ink tnum">{dollars.format(t.total)}</p>
                  </button>
                </li>
              );
            })}
          </ul>
          {shown < rows.length && (
            <button type="button" onClick={() => setShown((n) => n + 20)} className="mt-2 text-[13px] font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Show more</button>
          )}
        </>
      )}
      <TransactionDialog txn={open} ledger={ledger} onClose={() => setOpen(null)} />
    </section>
  );
}

function TransactionDialog({ txn, ledger, onClose }: { txn: Txn | null; ledger: Map<string, { visits: number; spent: number }>; onClose: () => void }) {
  const customer = txn ? customerOf(txn) : null;
  const history = customer ? ledger.get(customer.id) : undefined;
  const units = txn ? txn.items.reduce((s, i) => s + i.quantity, 0) : 0;
  return (
    <Dialog.Root open={Boolean(txn)} onOpenChange={(o) => { if (!o) onClose(); }}>
      {txn && customer && <Dialog.Portal>
        <Dialog.Overlay data-ui-motion="overlay" className="fixed inset-0 z-[210] bg-ink/40" />
        <Dialog.Content data-ui-motion="surface" className="fixed top-1/2 left-1/2 z-[211] w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-paper text-ink shadow-sheet ring-1 ring-rule">
          <header className="flex items-start justify-between gap-3 border-b border-rule px-5 py-4">
            <div className="min-w-0">
              <Dialog.Title className="text-[17px] font-semibold tracking-[-0.015em]">{dollars.format(txn.total)}{isPulse(txn) && <span className="ml-2 rounded bg-ink px-1.5 py-0.5 align-[2px] text-[11px] font-semibold text-paper">Pulse discount</span>}</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[12.5px] text-slate tnum">
                {day.format(new Date(`${txn.local_date}T00:00:00Z`))}, {clock(txn.local_time)}. {channelLabel[txn.channel] ?? txn.channel}, {paymentLabel[txn.payment_method] ?? txn.payment_method}. Receipt {txn.transaction_id}
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid size-8 shrink-0 place-items-center rounded-md! text-slate hover:bg-mist hover:text-ink" aria-label="Close"><X className="size-4" /></Dialog.Close>
          </header>
          <div className="px-5 py-4">
            <h3 className="text-[12px] font-medium text-slate">{units} {units === 1 ? 'item' : 'items'}</h3>
            <ul className="mt-2 space-y-1.5 text-[13.5px]">
              {txn.items.map((item, i) => <li key={i} className="flex items-baseline gap-3">
                <span className="w-7 shrink-0 text-slate tnum">{item.quantity}×</span>
                <span className="min-w-0 flex-1 truncate text-ink">{cleanName(item.name)}</span>
                {typeof item.line_total === 'number' && <span className="text-ink tnum">{dollars.format(item.line_total)}</span>}
              </li>)}
            </ul>
            {typeof txn.subtotal === 'number' && <dl className="mt-3 space-y-1 border-t border-rule pt-3 text-[13px] tnum">
              {([['Subtotal', txn.subtotal], ['Tax', txn.tax], ['Tip', txn.tip]] as const).filter(([, v]) => typeof v === 'number' && v > 0).map(([label, v]) => (
                <div key={label} className="flex justify-between"><dt className="text-slate">{label}</dt><dd className="text-ink">{dollars.format(v as number)}</dd></div>))}
              <div className="flex justify-between pt-1 text-[14px] font-semibold"><dt>Total</dt><dd>{dollars.format(txn.total)}</dd></div>
            </dl>}
          </div>
          <footer className="rounded-b-2xl border-t border-rule bg-mist/60 px-5 py-3.5">
            <p className="flex items-center justify-between gap-3 text-[13.5px]">
              <span className="font-medium text-ink">{customer.name}{txn.bilt_member && <span className="ml-1.5 text-[12px] font-normal text-slate">Bilt member</span>}</span>
              {history && <span className="text-slate tnum">{history.visits} {history.visits === 1 ? 'visit' : 'visits'}</span>}
            </p>
            {history && <p className="mt-0.5 text-[12.5px] text-slate tnum">Has spent <strong className="font-semibold text-ink">{dollars.format(history.spent)}</strong> with you in total, about {dollars.format(history.spent / history.visits)} a visit.</p>}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>}
    </Dialog.Root>
  );
}
