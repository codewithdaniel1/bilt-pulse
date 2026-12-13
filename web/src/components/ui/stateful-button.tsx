import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { buttonVariants } from '@/components/ui/button';

type StatefulButtonProps = Omit<React.ComponentProps<'button'>, 'onAnimationStart' | 'onAnimationEnd' | 'onDrag' | 'onDragStart' | 'onDragEnd'> & {
  loading?: boolean;
  success?: boolean;
};

/** Aceternity-inspired async button states, styled to match the app's shared button. */
export function StatefulButton({ loading = false, success = false, className, children, disabled, ...props }: StatefulButtonProps) {
  const state = loading ? 'loading' : success ? 'success' : 'idle';
  return <motion.button
    layout
    data-slot="button"
    data-state={state}
    aria-busy={loading}
    disabled={disabled || loading}
    className={cn(buttonVariants({ className }))}
    {...props}
  >
    <span className="grid size-4 shrink-0 place-items-center" aria-hidden="true">
      <AnimatePresence mode="wait" initial={false}>
        {loading ? <motion.span key="loading" initial={{ opacity: 0, scale: 0.65 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.65 }} transition={{ duration: 0.16 }}>
          <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" />
        </motion.span> : success ? <motion.span key="success" initial={{ opacity: 0, scale: 0.65 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.65 }} transition={{ duration: 0.16 }}>
          <Check className="size-4" />
        </motion.span> : null}
      </AnimatePresence>
    </span>
    <span>{children}</span>
    <span className="size-4 shrink-0" aria-hidden="true" />
    <span className="sr-only" aria-live="polite">{loading ? 'Working' : success ? 'Complete' : ''}</span>
  </motion.button>;
}
