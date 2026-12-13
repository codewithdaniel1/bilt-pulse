import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { ArrowLeft, Check, CreditCard, RefreshCw, Settings2, UserRound } from 'lucide-react';
import { connect, disconnect, loadPoints, useMember } from '@/lib/member';
import { Button } from '@/components/ui/button';
const wholeDollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });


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

/** The member's real Bilt account, through the server's Member MCP routes. */
function ConnectedAccounts() {
  const member = useMember();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[16px] font-semibold">Bilt account</h3>
        {member.connected && <Button size="sm" variant="ghost" disabled={refreshing} onClick={async () => {
          setRefreshing(true);
          try { await loadPoints(); } finally { setRefreshing(false); }
        }}><RefreshCw className="size-3.5" />{refreshing ? 'Refreshing…' : 'Refresh'}</Button>}
      </div>
      <div className="mt-3 rounded-xl border border-rule p-4">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-mist"><UserRound className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold">Bilt member</p>
            <p className="mt-0.5 text-[12.5px] text-slate">{member.connected ? 'Connected' : member.enabled ? 'Not connected' : 'Bilt sign-in is off on this server'}</p>
          </div>
          {member.enabled && (
            <Button size="sm" variant="outline" disabled={member.busy} onClick={() => void (member.connected ? disconnect() : connect())}>
              {member.connected ? 'Disconnect' : 'Connect Bilt'}
            </Button>
          )}
        </div>
        {member.connected && (
          <>
            <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium"><Check className="size-3.5" />Signed in with Bilt</p>
            <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-rule pt-4">
              <AccountValue label="Bilt Points" value={member.points === null ? 'Loading' : member.points.toLocaleString()} />
              <AccountValue label="Bilt Card credit limit" value={member.cardLimit === null ? 'Not available' : wholeDollars.format(member.cardLimit / 100)} />
            </dl>
          </>
        )}
        {!member.enabled && <p className="mt-3 text-[12.5px] text-slate">Start the server with <code className="rounded bg-mist px-1 py-0.5">BILT_MEMBER_ENABLED=1 npm start</code> to sign in.</p>}
        {member.error && <p role="alert" className="mt-3 text-[12.5px] text-ink">{member.error}</p>}
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-[12px] text-slate"><CreditCard className="size-3.5" />Points and card details come straight from your Bilt account.</p>
    </div>
  );
}

function AccountValue({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-[12px] text-slate">{label}</dt><dd className="mt-1 text-[21px] font-bold tracking-[-0.02em] text-ink tnum">{value}</dd></div>;
}
