// Adapted from Watermelon UI "inline-toast": the blur-and-scale cross-fade between
// messages, as a polite live region pinned to the top of the workspace.
import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';

export type ToastMessage = { id: number; text: string; error: boolean } | null;

export function Toast({ message, onDismiss }: { message: ToastMessage; onDismiss: () => void }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
      <AnimatePresence mode="wait">
        {message && (
          <motion.div
            key={message.id}
            initial={{ opacity: 0, y: -16, scale: 0.9, filter: 'blur(6px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -6, scale: 0.98, filter: 'blur(6px)' }}
            transition={{ type: 'spring', stiffness: 420, damping: 26 }}
            className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-xl bg-ink py-3 pr-3 pl-4 text-[15px] text-paper shadow-sheet"
          >
            {message.error ? <CircleAlert className="size-4 shrink-0" /> : <CircleCheck className="size-4 shrink-0" />}
            <span className={message.error ? 'font-medium' : undefined}>{message.text}</span>
            <button type="button" onClick={onDismiss} aria-label="Dismiss" className="grid size-7 shrink-0 place-items-center rounded-[4px] text-fog transition-colors hover:bg-white/15 hover:text-paper">
              <X className="size-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
