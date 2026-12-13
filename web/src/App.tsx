import { useEffect } from 'react';
import { handleAppNavigation, useAppLocation } from '@/lib/navigation';
import { MotionConfig, motion } from 'motion/react';
import { Toast } from '@/components/ui/toast';
import { dismiss, useToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { MerchantView } from '@/views/MerchantView';
import { CustomerView } from '@/views/CustomerView';
import { BusinessSetup } from '@/views/BusinessSetup';

function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1.4" />
      <circle className="pulse-mark-wave" cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle className="pulse-mark-core" cx="12" cy="12" r="3.2" fill="currentColor" />
    </svg>
  );
}

export function App() {
  const search = useAppLocation();
  const params = new URLSearchParams(search);
  const saved = (() => { try { return localStorage.getItem('pulse.workspace'); } catch { return null; } })();
  const view = params.get('view') === 'customer' ? 'customer' : params.get('view') === 'merchant' ? 'merchant' : saved === 'customer' ? 'customer' : 'merchant';
  useEffect(() => {
    try { localStorage.setItem('pulse.workspace', view); } catch { /* Storage unavailable. */ }
  }, [view]);
  const toast = useToast();
  if (params.get('view') === 'business') return <div onClickCapture={handleAppNavigation}><BusinessSetup /></div>;
  return (
    <MotionConfig reducedMotion="user">
    <div onClickCapture={handleAppNavigation} className={cn("flex min-h-dvh flex-col lg:h-dvh", view === "customer" && "h-dvh overflow-hidden")}>
      <header className="flex h-12 shrink-0 items-center gap-4 border-b border-rule bg-paper px-4 sm:px-5">
        <a href="/" className="flex items-center gap-2 text-ink" aria-label="Bilt Pulse home">
          <Mark />
          <span className="text-[15px] font-bold tracking-[-0.02em]">Pulse</span>
        </a>
        <div className="ml-auto flex items-center gap-3 text-[12.5px] text-slate sm:gap-5">
          {view === 'merchant' && <a href="/?view=business" className="font-medium text-ink hover:underline">Set up a business</a>}
          <span>{view === 'customer' ? 'Nearby offers' : 'My shop'}</span>
        </div>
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
