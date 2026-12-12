import { useSyncExternalStore } from 'react';
import type { ToastMessage } from '@/components/ui/toast';

let message: ToastMessage = null;
let id = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function notify(text: string, error = false) {
  clearTimeout(timer);
  message = { id: ++id, text, error };
  emit();
  timer = setTimeout(dismiss, error ? 9000 : 4500);
}
export function dismiss() { message = null; emit(); }
export const useToast = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => message);
