// The shop's transaction record from the server (/api/merchant/transactions): every order with
// its items, time, channel, payment method and whether the customer is a Bilt member.
import { useCallback, useEffect, useState } from 'react';
import { request } from '@/lib/api';
import { cleanName } from '@/views/MerchantView';

type Line = { name: string; quantity: number };
type Txn = {
  transaction_id: string; local_date: string; local_time: string; channel: 'in_store' | 'pickup' | 'delivery';
  payment_method: string; bilt_member: boolean; items: Line[]; total: number;
};
const channelLabel = { in_store: 'In store', pickup: 'Pickup', delivery: 'Delivery' } as const;
const paymentLabel: Record<string, string> = { card: 'Card', mobile_wallet: 'Mobile wallet', cash: 'Cash', gift_card: 'Gift card' };
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const clock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')}${h < 12 ? 'am' : 'pm'}`; };

export function MerchantTransactions({ merchantId, completed }: { merchantId: string; completed: number }) {
  const [rows, setRows] = useState<Txn[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(8);
  const load = useCallback(() => {
    request<{ transactions: Txn[] }>(`merchant/transactions`, undefined, merchantId || undefined)
      .then((d) => {
        const latest = [...d.transactions].sort((a, b) => (b.local_date + b.local_time).localeCompare(a.local_date + a.local_time));
        setRows(latest); setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [merchantId]);
  // Reload when a Pulse order completes, rather than polling on a timer.
  useEffect(load, [load, completed]);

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
                <li key={t.transaction_id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-medium text-ink">
                      {first ? `${first.quantity > 1 ? `${first.quantity} × ` : ''}${cleanName(first.name)}` : 'Order'}{more > 0 && <span className="font-normal text-slate">, and {more} more</span>}
                    </p>
                    <p className="text-[12.5px] text-slate tnum">
                      {day.format(new Date(`${t.local_date}T00:00:00Z`))}, {clock(t.local_time)}. {channelLabel[t.channel] ?? t.channel}, {paymentLabel[t.payment_method] ?? t.payment_method}{t.bilt_member ? ', Bilt member' : ''}
                    </p>
                  </div>
                  <p className="shrink-0 text-[14px] font-semibold text-ink tnum">{dollars.format(t.total)}</p>
                </li>
              );
            })}
          </ul>
          {shown < rows.length && (
            <button type="button" onClick={() => setShown((n) => n + 20)} className="mt-2 text-[13px] font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Show more</button>
          )}
        </>
      )}
    </section>
  );
}
