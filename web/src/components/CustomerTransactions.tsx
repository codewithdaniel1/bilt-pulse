import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { request, type ServerTransaction } from '@/lib/api';
import { money } from '@/lib/format';

const receiptDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function useCustomerTransactions(enabled: boolean, revision: number) {
  const [rows, setRows] = useState<ServerTransaction[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setError(false);
    request<{ transactions: ServerTransaction[] }>('customer/transactions')
      .then(({ transactions }) => { if (active) setRows(transactions); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [enabled, revision, attempt]);
  return { rows, error, retry: () => setAttempt((value) => value + 1) };
}

export function CustomerTransactions({ rows, error, onRetry, onBrowse }: {
  rows: ServerTransaction[] | null; error: boolean; onRetry: () => void; onBrowse: () => void;
}) {
  return <section className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-mist/60 p-4" aria-labelledby="customer-transactions-title">
    <div className="flex items-baseline justify-between gap-3 px-1">
      <h2 id="customer-transactions-title" className="text-[16px] font-semibold">Transactions</h2>
      {!!rows?.length && <span className="text-[12px] text-slate">{rows.length} recent {rows.length === 1 ? 'order' : 'orders'}</span>}
    </div>
    {error && <div role="status" className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-paper p-4 text-[13px]">
      <p>Couldn’t load your latest transactions.</p>
      <Button size="sm" variant="outline" onClick={onRetry}>Try again</Button>
    </div>}
    {rows === null && !error && <p role="status" className="mt-3 px-1 text-[13px] text-slate">Loading transactions…</p>}
    {rows?.length === 0 && !error && <div className="mt-3 rounded-xl bg-paper p-4">
      <p className="text-[14px] font-semibold">No completed transactions yet</p>
      <p className="mt-1 text-[13px] text-slate">Your receipts will appear here after checkout.</p>
      <Button className="mt-3" size="sm" variant="outline" onClick={onBrowse}>Browse offers</Button>
    </div>}
    {!!rows?.length && <ul className="mt-3 divide-y divide-rule rounded-xl bg-paper px-4">
      {rows.map(({ merchant, item, amount, completedAt, paymentMethod }, index) => (
        <li key={index} className="flex items-start justify-between gap-3 py-3 text-[13px]">
          <div className="min-w-0">
            <p className="break-words text-[14px] font-semibold">{item}</p>
            <p className="mt-0.5 text-slate">{merchant}{completedAt !== null && <> · <time dateTime={new Date(completedAt).toISOString()}>{receiptDate.format(completedAt)}</time></>}</p>
            {paymentMethod?.simulated && <p className="mt-0.5 text-[12px] text-slate">{paymentMethod.cardholderName} · Test {paymentMethod.brand} •••• {paymentMethod.last4}</p>}
          </div>
          <div className="shrink-0 text-right tnum">
            <p className="text-[14px] font-semibold">{money(amount)}</p>
            <p className="mt-1 rounded-full bg-positive-soft px-2 py-0.5 text-[11px] font-medium text-positive">Completed</p>
          </div>
        </li>
      ))}
    </ul>}
  </section>;
}
