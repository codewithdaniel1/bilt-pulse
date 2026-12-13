import { useSyncExternalStore, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());
addEventListener('popstate', emit);

export function navigate(destination: string | URL) {
  const url = new URL(destination, location.href);
  if (url.origin !== location.origin || url.pathname !== location.pathname) {
    location.assign(url.href); return;
  }
  const merchant = new URLSearchParams(location.search).get('merchant');
  if (merchant && url.searchParams.has('view') && !url.searchParams.has('merchant')) url.searchParams.set('merchant', merchant);
  const view = url.searchParams.get('view');
  if (view === 'merchant' || view === 'customer') { try { localStorage.setItem('pulse.workspace', view); } catch { /* Session-only workspace. */ } }
  if (url.href === location.href) return;
  history.pushState(null, '', url.href);
  emit();
}
export function useAppLocation() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener); return () => { listeners.delete(listener); };
  }, () => location.search, () => '');
}
export function handleAppNavigation(event: MouseEvent<HTMLElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!(event.target instanceof Element)) return;
  const anchor = event.target.closest('a');
  if (!anchor || anchor.target || anchor.hasAttribute('download')) return;
  const url = new URL(anchor.href, location.href);
  if (url.origin !== location.origin || url.pathname !== location.pathname || !url.searchParams.has('view')) return;
  event.preventDefault(); navigate(url);
}
