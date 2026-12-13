import { useState } from 'react';
import { Dialog } from 'radix-ui';
import { ArrowLeft, CreditCard, Settings2 } from 'lucide-react';
import { connect, useMember } from '@/lib/member';
import { Button } from '@/components/ui/button';


export function CustomerSettings({ open, onOpenChange, onPreferences }: { open: boolean; onOpenChange: (open: boolean) => void; onPreferences: () => void }) {
  return <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <Dialog.Portal>
      <Dialog.Overlay data-ui-motion="overlay" className="fixed inset-0 z-[210] bg-ink/40" />
      <Dialog.Content data-ui-motion="sheet" className="fixed inset-y-0 right-0 z-[211] w-full max-w-[700px] overflow-y-auto border-l border-rule bg-paper text-ink shadow-sheet">
        <header className="sticky top-0 z-10 border-b border-rule bg-paper px-6 py-5 sm:px-8">
          <Dialog.Close asChild><Button variant="ghost" size="sm" className="mb-4 -ml-2"><ArrowLeft className="size-4" />Back to offers</Button></Dialog.Close>
          <Dialog.Title className="text-[30px] font-bold tracking-[-0.03em]">Your settings</Dialog.Title>
          <Dialog.Description className="mt-1 text-[14px] text-slate">Manage your card and shopping preferences.</Dialog.Description>
        </header>
        <div className="space-y-8 px-6 py-7 sm:px-8">
          <LinkCard />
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

function LinkCard() {
  const member = useMember();
  return <section>
    <h2 className="text-[16px] font-semibold">Link a card</h2>
    <p className="mt-1 text-[13px] text-slate">Link an eligible card in Bilt Wallet to earn points at participating shops.</p>
    {member.connected
      ? <Button className="mt-4" asChild><a href="https://www.bilt.com/wallet" target="_blank" rel="noopener noreferrer"><CreditCard className="size-4" />Link card in Bilt</a></Button>
      : <Button className="mt-4" disabled={!member.enabled || member.busy} onClick={() => void connect()}><CreditCard className="size-4" />Sign in to link a card</Button>}
    {!member.enabled && <p className="mt-2 text-[12px] text-slate">Bilt sign-in is unavailable on this server.</p>}
  </section>;
}
