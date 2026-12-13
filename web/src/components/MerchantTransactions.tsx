// Completed Pulse orders for this shop, from the server's transactions route (as on main):
// item, time, amount, and whether the checkout was a demo or verified with Bilt staging.
import { useCallback, useEffect, useState } from 'react';
import { request, type ServerTransaction } from '@/lib/api';
import { money, time } from '@/lib/format';
import { cleanName } from '@/views/MerchantView';

export function MerchantTransactions({ merchant, mode, completed }: { merchant: string; mode: 'demo' | 'staging'; completed: number }) {
  const [rows, setRows] = useState<ServerTransaction[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    request<{ transactions: ServerTransaction[] }>('customer/transactions')
      .then((d) => { setRows(d.transactions.filter((t) => t.merchant === merchant)); setFailed(false); })
      .catch(() => setFailed(true));
  }, [merchant]);
  // Reload when the completed-order count changes, rather than polling on a timer.
  useEffect(load, [load, completed]);
  const status = mode === 'staging' ? 'Verified with Bilt' : 'Demo checkout';
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

  return (
    <section className="border-t border-rule px-6 py-5" aria-labelledby="transactions-title">
      <h2 id="transactions-title" className="text-[15px] font-semibold">Transactions</h2>
      {failed ? (
        <div className="mt-2 flex items-center justify-between gap-3 text-[13.5px]" role="status">
          <span className="text-graphite">Couldn’t load transactions.</span>
          <button type="button" onClick={load} className="font-medium text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">Try again</button>
        </div>
      ) : rows === null ? (
        <p className="mt-2 text-[13.5px] text-slate">Loading transactions</p>
      ) : rows.length === 0 ? (
        <p className="mt-2 text-[13.5px] text-slate">No completed orders yet. They appear here once a customer picks up.</p>
      ) : (
        <ul className="mt-2 divide-y divide-rule" aria-label="Recent Pulse transactions">
          {rows.map((t, i) => (
            <li key={`${t.completedAt}-${i}`} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-ink">{cleanName(t.item)}</p>
                <p className="text-[12.5px] text-slate tnum">
                  {t.completedAt ? <time dateTime={new Date(t.completedAt).toISOString()}>{date.format(t.completedAt)}, {time.format(t.completedAt)}</time> : 'Pending'}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[14px] font-semibold text-ink tnum">{money(t.amount)}</p>
                <p className="text-[12px] text-slate">{status}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
