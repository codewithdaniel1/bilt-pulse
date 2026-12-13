import { handleAppNavigation, useAppLocation } from '@/lib/navigation';
import { MotionConfig, motion } from 'motion/react';
import { Toast } from '@/components/ui/toast';
import { dismiss, useToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { MerchantView } from '@/views/MerchantView';
import { CustomerView } from '@/views/CustomerView';
import { useLayoutEffect, useState } from 'react';
import { act, refresh, useServer } from '@/lib/api';
import { clearOrderHistory } from '@/lib/store';
import { notify } from '@/lib/toast';
import { Button } from '@/components/ui/button';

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
  const search = useAppLocation();
  const params = new URLSearchParams(search);
  const view = params.get('view') === 'customer' ? 'customer' : 'merchant';
  useLayoutEffect(() => { document.documentElement.dataset.workspace = view; }, [view]);
  const toast = useToast();
  const state = useServer(['']).get();
  const [resetting, setResetting] = useState(false);
  const resetDemo = async () => {
    if (!state?.demoResetVersion || !window.confirm('Reset demo offers, orders, and schedules across all shops?')) return;
    setResetting(true);
    try {
      await act('merchant/reset-demo', { resetVersion: state.demoResetVersion });
      clearOrderHistory();
      for (const { id } of state.merchants) localStorage.removeItem(`bilt-pulse:schedules:${id}`);
      localStorage.removeItem('bilt-pulse:schedules:');
      window.dispatchEvent(new Event('pulse-demo-reset'));
      await Promise.all(state.merchants.map(({ id }) => refresh(id)));
      notify('Demo reset.');
    } catch (error) {
      notify((error as Error).message, true);
    } finally {
      setResetting(false);
    }
  };
  return (
    <MotionConfig reducedMotion="user">
    <div onClickCapture={handleAppNavigation} className={cn("flex min-h-dvh flex-col lg:h-dvh", view === "customer" && "h-dvh overflow-hidden")}>
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-brand-line bg-linear-to-r from-brand-soft to-paper px-3 sm:gap-4 sm:px-5">
        <a href="/" className="flex shrink-0 items-center gap-2 text-brand-deep" aria-label="Bilt Pulse home">
          <span className="grid size-7 place-items-center rounded-lg bg-brand text-paper"><Mark /></span>
          <span className="text-[15px] font-bold tracking-[-0.02em]">Bilt Pulse</span>
        </a>
        <nav aria-label="Workspace" className="flex h-full items-stretch gap-1 sm:ml-4">
          {nav.map(({ id, label, href }) => (
            <a
              key={id} href={href} aria-current={view === id ? 'page' : undefined}
              className={cn(
                '-mb-px flex items-center border-b-2 px-2.5 text-[13.5px] font-medium transition-colors',
                view === id ? 'border-brand text-brand-deep' : 'border-transparent text-slate hover:text-brand-deep',
              )}
            >
              {label}
            </a>
          ))}
        </nav>
        {state?.mode === 'demo' && <Button size="sm" variant="outline" className="ml-auto shrink-0" disabled={resetting}
          onClick={() => void resetDemo()}>{resetting ? 'Resetting…' : 'Reset demo'}</Button>}
      </header>
      <main className={cn("min-h-0 min-w-0 flex-1 lg:overflow-hidden", view === "customer" && "overflow-hidden")}>
        <motion.div hidden={view !== 'merchant'} initial={false} animate={{ opacity: view === 'merchant' ? 1 : 0, x: view === 'merchant' ? 0 : 12 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }} className="h-full">
          <MerchantView key={params.get('merchant') ?? ''} activeView={view === 'merchant'} />
        </motion.div>
        <motion.div hidden={view !== 'customer'} initial={false} animate={{ opacity: view === 'customer' ? 1 : 0, x: view === 'customer' ? 0 : 12 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }} className="h-full">
          <CustomerView activeView={view === 'customer'} />
        </motion.div>
      </main>
      <Toast message={toast} onDismiss={dismiss} />
    </div>
    </MotionConfig>
  );
}
