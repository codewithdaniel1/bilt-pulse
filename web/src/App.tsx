import { MapPin, Store } from 'lucide-react';
import { Toast } from '@/components/ui/toast';
import { dismiss, useToast } from '@/lib/toast';
import { home } from '@/data/merchants';
import { cn } from '@/lib/utils';
import { MerchantView } from '@/views/MerchantView';
import { CustomerView } from '@/views/CustomerView';

const view = new URLSearchParams(location.search).get('view') === 'customer' ? 'customer' : 'merchant';

function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
      <circle cx="12" cy="12" r="3" fill="currentColor" />
      <circle cx="12" cy="12" r="7" fill="none" stroke="currentColor" strokeWidth="1.25" opacity="0.55" />
      <circle cx="12" cy="12" r="11" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.25" />
    </svg>
  );
}

export function App() {
  const toast = useToast();
  const nav = [
    { id: 'merchant', label: 'Merchant', href: '/?view=merchant', icon: Store },
    { id: 'customer', label: 'Nearby', href: '/?view=customer', icon: MapPin },
  ] as const;
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:flex-row">
      <aside className="flex shrink-0 items-center gap-4 border-b border-rule bg-paper px-4 py-2.5 lg:w-[72px] lg:flex-col lg:border-r lg:border-b-0 lg:px-0 lg:py-5">
        <a href="/" className="flex items-center gap-2 text-ink" aria-label="Bilt Pulse home">
          <Mark />
          <span className="text-[15px] font-semibold tracking-[-0.01em] lg:sr-only">Bilt Pulse</span>
        </a>
        <nav aria-label="Workspace" className="ml-auto flex gap-1 lg:mt-6 lg:ml-0 lg:flex-col lg:gap-2">
          {nav.map(({ id, label, href, icon: Icon }) => (
            <a
              key={id} href={href} aria-current={view === id ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2 rounded-md px-3 py-2 text-[13px] font-medium transition-colors lg:size-12 lg:flex-col lg:justify-center lg:gap-1 lg:px-0 lg:py-0 lg:text-[10.5px]',
                view === id ? 'bg-ink text-paper' : 'text-slate hover:bg-mist hover:text-ink',
              )}
            >
              <Icon className="size-[18px]" strokeWidth={1.75} />
              {label}
            </a>
          ))}
        </nav>
        <div className="hidden lg:mt-auto lg:grid lg:size-9 lg:place-items-center lg:rounded-full lg:bg-mist lg:text-[13px] lg:font-semibold lg:text-ink" title={home.merchant}>
          {home.merchant[0]}
        </div>
      </aside>
      <main className="min-w-0 flex-1 lg:overflow-hidden">
        {view === 'merchant' ? <MerchantView /> : <CustomerView />}
      </main>
      <Toast message={toast} onDismiss={dismiss} />
    </div>
  );
}
