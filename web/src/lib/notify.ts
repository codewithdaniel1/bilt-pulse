// Merchant alerts: polls the server's event feed and turns "customer is nearby" and "discounted order paid"
// into browser notifications (when allowed) and in-app toasts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { request } from '@/lib/api';
import { notify as toast } from '@/lib/toast';

export type MerchantEvent = { id: string; type: 'nearby' | 'paid'; at: number; customer?: string; items?: { name: string; quantity: number }[] | string[]; total?: number };

const itemsText = (items: MerchantEvent['items']) => (items ?? []).map((i) => (typeof i === 'string' ? i : `${i.quantity > 1 ? `${i.quantity} × ` : ''}${i.name}`)).join(', ');
const dollars = (cents?: number) => (typeof cents === 'number' ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100) : '');

export function messageFor(event: MerchantEvent) {
  const who = event.customer || 'A customer';
  const what = itemsText(event.items);
  return event.type === 'nearby'
    ? { title: `${who} is nearby`, body: what ? `Coming to pick up ${what}. Have it ready.` : 'Coming to pick up their order. Have it ready.' }
    : { title: 'You got a discounted order', body: `${who} paid ${dollars(event.total)}${what ? ` for ${what}` : ''} through Pulse.` };
}

export const alertsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

export function useMerchantEvents(merchantId: string, enabled: boolean) {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => (alertsSupported() ? Notification.permission : 'unsupported'));
  const [paidAt, setPaidAt] = useState(0);
  const [recent, setRecent] = useState<MerchantEvent[]>([]);
  // Look back 15 minutes so alerts raised while this account was switched away still arrive; remember what was shown.
  const since = useRef(Date.now() - 15 * 60_000);
  const seenKey = `bilt-pulse:seen-events:${merchantId}`;
  const seen = useRef(new Set<string>((() => { try { return JSON.parse(localStorage.getItem(seenKey) ?? '[]') as string[]; } catch { return []; } })()));
  const missing = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let pending = false;
    const poll = async () => {
      if (stopped || pending || missing.current || document.visibilityState === 'hidden' && permission !== 'granted') return;
      pending = true;
      try {
        const { events } = await request<{ events: MerchantEvent[] }>('merchant/events', undefined, merchantId || undefined);
        if (stopped) return;
        setRecent(events.slice(0, 6));
        for (const event of [...events].reverse()) {
          if (event.at < since.current) continue;
          if (seen.current.has(event.id)) continue;
          seen.current.add(event.id);
          try { localStorage.setItem(seenKey, JSON.stringify([...seen.current].slice(-200))); } catch { /* storage full or blocked */ }
          const { title, body } = messageFor(event);
          toast(`${title}. ${body}`);
          if (alertsSupported() && Notification.permission === 'granted') {
            try { new Notification(title, { body, tag: event.id, icon: '/favicon.svg' }); } catch { /* some browsers only allow service-worker notifications */ }
          }
          if (event.type === 'paid') setPaidAt(event.at);
        }
      } catch (error) {
        // An older server has no event feed: stop asking rather than fail every few seconds.
        if (/not found|404/i.test((error as Error).message)) missing.current = true;
      } finally { pending = false; }
    };
    void poll();
    const id = setInterval(poll, 3000);
    return () => { stopped = true; clearInterval(id); };
  }, [merchantId, enabled, permission]); // eslint-disable-line react-hooks/exhaustive-deps

  const enable = useCallback(async () => {
    if (!alertsSupported()) return;
    setPermission(await Notification.requestPermission());
  }, []);
  return { permission, enable, paidAt, recent };
}
