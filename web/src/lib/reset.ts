// Emergency "start over": puts the server and this browser back to a fresh, live state, whatever
// condition the app is in. Every step is best effort, so one failure never blocks the rest.

const timeout = <T,>(work: Promise<T>, ms: number) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);

async function resetServer() {
  // The reset needs the server's current version; a 409 means it moved on, so read it again once.
  for (let attempt = 0; attempt < 2; attempt++) {
    const state = await (await fetch('/api/state', { cache: 'no-store' })).json().catch(() => null);
    if (!state?.demoResetVersion) return;
    const response = await fetch('/api/merchant/reset-demo', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resetVersion: state.demoResetVersion }),
    });
    if (response.status !== 409) return;
  }
}

export async function resetEverything() {
  await timeout(resetServer(), 5000).catch(() => {});
  try { localStorage.clear(); } catch { /* Storage unavailable. */ }
  try { sessionStorage.clear(); } catch { /* Storage unavailable. */ }
  try { await Promise.all((await navigator.serviceWorker?.getRegistrations() ?? []).map((r) => r.unregister())); } catch { /* None registered. */ }
  try { if ('caches' in window) await Promise.all((await caches.keys()).map((k) => caches.delete(k))); } catch { /* Cache Storage unavailable. */ }
  window.location.replace('/');
}
