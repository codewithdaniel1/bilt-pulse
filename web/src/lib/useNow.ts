import { useEffect, useState } from 'react';

/** Keep countdowns current only while their view and browser tab are visible. */
export function useNow(interval = 1000, enabled = true) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      if (timer) clearInterval(timer);
      timer = undefined;
      if (document.hidden) return;
      setNow(Date.now());
      timer = setInterval(() => setNow(Date.now()), interval);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [interval, enabled]);
  return now;
}
