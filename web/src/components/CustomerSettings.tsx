import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { ArrowLeft, Check, CreditCard, RefreshCw, Settings2, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { money, time } from '@/lib/format';
import { notify } from '@/lib/toast';
import { useCustomerAccounts } from '@/lib/customer-accounts';
import { connect, disconnect, loadPoints, useMember } from '@/lib/member';

const sample = { points: 48210, cash: 12500, tier: 'Gold', cardEnding: '4242', cardBalance: 21450, creditLimit: 1000000 };

export function CustomerSettings({ open, onOpenChange, onPreferences }: { open: boolean; onOpenChange: (open: boolean) => void; onPreferences: () => void }) {
  return <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay data-ui-motion="overlay" className="fixed inset-0 z-[210] bg-ink/40" />
      <Dialog.Content data-ui-motion="sheet" className="fixed inset-y-0 right-0 z-[211] w-full max-w-[700px] overflow-y-auto border-l border-rule bg-paper text-ink shadow-sheet">
        <header className="sticky top-0 z-10 border-b border-rule bg-paper px-6 py-5 sm:px-8">
          <Dialog.Close asChild><Button variant="ghost" size="sm" className="mb-4 -ml-2"><ArrowLeft className="size-4" />Back to offers</Button></Dialog.Close>
          <Dialog.Title className="text-[30px] font-bold tracking-[-0.03em]">Your settings</Dialog.Title>
          <Dialog.Description className="mt-1 text-[14px] text-slate">Manage your Bilt accounts and shopping preferences.</Dialog.Description>
        </header>
        <div className="space-y-8 px-6 py-7 sm:px-8">
          <ConnectedAccounts />
          <section className="border-t border-rule pt-6">
            <h2 className="text-[16px] font-semibold">Shopping preferences</h2>
            <p className="mt-1 text-[13px] text-slate">Your categories, walking distance, discounts, and budget.</p>
            <Button className="mt-4" onClick={onPreferences}><Settings2 className="size-4" />Edit preferences</Button>
          </section>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function ConnectedAccounts() {
  const member = useMember();
  return member.enabled ? <LiveAccounts /> : <DemoAccounts />;
}

function LiveAccounts() {
  const member = useMember();
  const [refreshing, setRefreshing] = useState(false);
  const wholeDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  return <section aria-label="Connected accounts" className="space-y-3">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-[16px] font-semibold">Connected accounts</h3>
      <Button size="sm" variant="outline" disabled={member.busy} onClick={() => void (member.connected ? disconnect() : connect())}>
        {member.connected ? 'Disconnect' : 'Connect Bilt'}
      </Button>
    </div>
    {member.connected && <div className="rounded-xl border border-rule p-4">
      <dl className="grid grid-cols-2 gap-4">
        <AccountValue label="Bilt Points" value={member.points?.toLocaleString() ?? 'Unavailable'} />
        <AccountValue label="Total credit limit" value={member.cardLimit === null ? 'Unavailable' : wholeDollars.format(member.cardLimit / 100)} />
      </dl>
      <Button className="mt-3" size="sm" variant="ghost" disabled={refreshing} onClick={async () => {
        setRefreshing(true);
        try { await loadPoints(); } finally { setRefreshing(false); }
      }}><RefreshCw className="size-3.5" />{refreshing ? 'Refreshing…' : 'Refresh'}</Button>
    </div>}
    {member.error && <p role="alert" className="text-[12px] text-slate">{member.error}</p>}
  </section>;
}

function DemoAccounts() {
  const { accounts, setAccounts } = useCustomerAccounts();
  const [updated, setUpdated] = useState(Date.now);
  return (
      <div>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[16px] font-semibold">Connected accounts</h3>
          <Button size="sm" variant="ghost" onClick={() => { setUpdated(Date.now()); notify('Account data refreshed.'); }}><RefreshCw className="size-3.5" />Refresh</Button>
        </div>
        <div className="mt-3 space-y-3">
          <div className="rounded-xl border border-rule p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-mist"><UserRound className="size-5" /></span>
              <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold">Bilt member</p><p className="mt-0.5 text-[12.5px] text-slate">{accounts.member ? 'Member account · Gold status' : 'Account disconnected'}</p></div>
              <Button size="sm" variant="outline" aria-label={accounts.member ? 'Disconnect Bilt member account' : 'Connect Bilt member account'} onClick={() => {
                setAccounts((current) => current.member ? { member: false, card: false } : { ...current, member: true });
              }}>{accounts.member ? 'Disconnect' : 'Connect'}</Button>
            </div>
            {accounts.member && <>
              <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium"><Check className="size-3.5" />Connected</p>
              <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-rule pt-4">
                <AccountValue label="Bilt Cash" value={money(sample.cash)} />
                <AccountValue label="Status" value={sample.tier} />
              </dl>
            </>}
          </div>
          <div className="rounded-xl border border-rule p-4">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-mist"><CreditCard className="size-5" /></span>
              <div className="min-w-0 flex-1"><p className="text-[15px] font-semibold">Bilt Card</p><p className="mt-0.5 text-[12.5px] text-slate">{accounts.card ? `Card · ending ${sample.cardEnding}` : accounts.member ? 'No card connected' : 'Connect the member account first'}</p></div>
              <Button size="sm" variant="outline" disabled={!accounts.member} aria-label={accounts.card ? 'Disconnect Bilt Card' : 'Connect Bilt Card'} onClick={() => setAccounts((current) => ({ ...current, card: !current.card }))}>{accounts.card ? 'Disconnect' : 'Connect'}</Button>
            </div>
            {accounts.card && <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-rule pt-4">
              <AccountValue label="Card balance" value={money(sample.cardBalance)} />
              <AccountValue label="Total credit limit" value={money(sample.creditLimit)} />
            </dl>}
          </div>
        </div>
        <p className="mt-3 text-[11.5px] leading-relaxed text-slate">Sample account data · updated {time.format(updated)}. No real accounts are linked.</p>
      </div>
  );
}

function AccountValue({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-[12px] text-slate">{label}</dt><dd className="mt-1 text-[21px] font-bold tracking-[-0.02em] text-ink tnum">{value}</dd></div>;
}
