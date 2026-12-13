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
            initial={{ opacity: 0, transform: 'translateY(-8px) scale(0.97)' }}
            animate={{ opacity: 1, transform: 'translateY(0) scale(1)' }}
            exit={{ opacity: 0, transform: 'translateY(-4px) scale(0.98)', transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`pointer-events-auto flex max-w-xl items-center gap-3 rounded-xl py-3 pr-3 pl-4 text-[15px] text-paper shadow-sheet ${message.error ? 'bg-rose-800' : 'bg-positive'}`}
          >
            {message.error ? <CircleAlert className="size-4 shrink-0" /> : <CircleCheck className="size-4 shrink-0" />}
            <span className={message.error ? 'font-medium' : undefined}>{message.text}</span>
            <button type="button" onClick={onDismiss} aria-label="Dismiss" className="grid size-7 shrink-0 place-items-center rounded-[4px] text-paper transition-colors hover:bg-white/15">
              <X className="size-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
