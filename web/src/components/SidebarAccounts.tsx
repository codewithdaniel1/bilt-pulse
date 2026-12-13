import { DropdownMenu } from 'radix-ui';
import { Check, ChevronUp, LogIn, LogOut, Settings2, Store, UserRound } from 'lucide-react';
import { connect, disconnect, loadPoints, useMember } from '@/lib/member';
import { Button } from '@/components/ui/button';

export function SidebarAccounts({ view, enabled, connected, onSettings }: {
  view: 'customer' | 'merchant'; enabled: boolean; connected: boolean; onSettings?: () => void;
}) {
  const member = useMember();
  const signedIn = connected;
  const itemClass = 'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-[13px] text-ink outline-none data-[highlighted]:bg-mist data-[disabled]:opacity-50';
  return <footer className="z-20 mt-auto shrink-0 border-t border-rule bg-paper p-3">
    <div className="flex items-stretch gap-2">
    <DropdownMenu.Root>
      <DropdownMenu.Trigger disabled={member.busy} className="flex min-h-14 min-w-0 flex-1 items-center gap-3 border border-rule bg-paper px-3 py-2.5 text-left hover:bg-mist disabled:opacity-50">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-mist"><UserRound className="size-[18px]" /></span>
        <span className="min-w-0 flex-1"><span className="block text-[14px] font-semibold text-ink">Accounts</span><span className="block text-[12px] text-slate">{view === 'customer' ? 'Customer' : 'Merchant'} · {signedIn ? 'Signed in' : 'Guest'}</span></span>
        <ChevronUp className="size-4 text-slate" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content data-ui-motion="surface" side="top" align="start" sideOffset={8} collisionPadding={12} className="z-[240] w-[var(--radix-dropdown-menu-trigger-width)] rounded-xl border border-rule bg-paper p-1.5 shadow-sheet">
          <DropdownMenu.Label className="px-3 py-2 text-[12px] font-medium text-slate">Switch workspace</DropdownMenu.Label>
          {(['customer', 'merchant'] as const).map((role) => <DropdownMenu.Item key={role} asChild>
            <a href={`/?view=${role}`} aria-current={view === role ? 'page' : undefined} className={itemClass}>
              {role === 'customer' ? <UserRound className="size-4" /> : <Store className="size-4" />}
              <span className="flex-1">{role === 'customer' ? 'Customer' : 'Merchant'}</span>{view === role && <Check className="size-4" />}
            </a>
          </DropdownMenu.Item>)}
          <DropdownMenu.Separator className="my-1 h-px bg-rule" />
          {view === 'customer' && <div className="px-3 py-2 text-[12px] text-slate">
            <span className="block font-semibold text-ink">Bilt account</span>
            <span className="block">{signedIn ? `${member.points?.toLocaleString() ?? '—'} points · Connected` : 'Sign in to see points and partner rewards'}</span>
            {signedIn && <button type="button" className="mt-1 text-ink underline" onClick={() => void loadPoints()}>Refresh points</button>}
          </div>}
          {enabled && <DropdownMenu.Item disabled={member.busy} className={itemClass} onSelect={() => void (signedIn ? disconnect() : connect())}>
            {signedIn ? <LogOut className="size-4" /> : <LogIn className="size-4" />}{signedIn ? 'Disconnect Bilt' : 'Sign in with Bilt'}
          </DropdownMenu.Item>}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    {view === 'customer' && <Button type="button" variant="outline" className="h-auto min-h-14 gap-2 px-4" onClick={onSettings}><Settings2 className="size-4" />Settings</Button>}
    </div>
    {member.error && <p role="alert" className="mt-2 px-2 text-[12px] text-slate">{member.error}</p>}
  </footer>;
}
