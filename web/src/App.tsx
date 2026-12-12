import { Toast } from '@/components/ui/toast';
import { dismiss, useToast } from '@/lib/toast';
import { home } from '@/data/merchants';
import { cn } from '@/lib/utils';
import { MerchantView } from '@/views/MerchantView';
import { CustomerView } from '@/views/CustomerView';

const view = new URLSearchParams(location.search).get('view') === 'customer' ? 'customer' : 'merchant';
const nav = [
  { id: 'merchant', label: 'My shop', href: '/?view=merchant' },
  { id: 'customer', label: 'Nearby offers', href: '/?view=customer' },
] as const;

function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <circle cx="12" cy="12" r="3.2" fill="currentColor" />
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.6" opacity="0.45" />
    </svg>
  );
}

export function App() {
  const toast = useToast();
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex h-12 shrink-0 items-center gap-4 border-b border-rule bg-paper px-4 sm:px-5">
        <a href="/" className="flex items-center gap-2 text-ink" aria-label="Bilt Pulse home">
          <Mark />
          <span className="text-[15px] font-bold tracking-[-0.02em]">Bilt Pulse</span>
        </a>
        <nav aria-label="Workspace" className="flex h-full items-stretch gap-1 sm:ml-4">
          {nav.map(({ id, label, href }) => (
            <a
              key={id} href={href} aria-current={view === id ? 'page' : undefined}
              className={cn(
                '-mb-px flex items-center border-b-2 px-2.5 text-[13.5px] font-medium transition-colors',
                view === id ? 'border-ink text-ink' : 'border-transparent text-slate hover:text-ink',
              )}
            >
              {label}
            </a>
          ))}
        </nav>
        <span className="ml-auto text-[12px] text-slate">Map prototype · Simulated data</span>
        {view === 'merchant' && <span className="hidden text-[13px] text-slate sm:block">{home.merchant}, {home.address}</span>}
      </header>
      <main className="min-h-0 min-w-0 flex-1 lg:overflow-hidden">
        {view === 'merchant' ? <MerchantView /> : <CustomerView />}
      </main>
      <Toast message={toast} onDismiss={dismiss} />
    </div>
  );
}
