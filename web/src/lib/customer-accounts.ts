import { useSyncExternalStore } from 'react';

type Accounts = { member: boolean; card: boolean };
const key = 'bilt-pulse:customer-accounts:v1';
function load(): Accounts {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && typeof value === 'object' && 'member' in value && typeof value.member === 'boolean'
      && 'card' in value && typeof value.card === 'boolean') return { member: value.member, card: value.member && value.card };
  } catch { /* Keep the profile available without browser storage. */ }
  return { member: true, card: true };
}
let accounts = load();
const listeners = new Set<() => void>();
function setAccounts(update: Accounts | ((current: Accounts) => Accounts)) {
  accounts = typeof update === 'function' ? update(accounts) : update;
  try { localStorage.setItem(key, JSON.stringify(accounts)); } catch { /* Keep changes for this tab. */ }
  listeners.forEach((listener) => listener());
}
addEventListener('storage', (event) => {
  if (event.key === key || event.key === null) {
    accounts = load(); listeners.forEach((listener) => listener());
  }
});
export function useCustomerAccounts() {
  const snapshot = useSyncExternalStore((listener) => {
    listeners.add(listener); return () => { listeners.delete(listener); };
  }, () => accounts, () => accounts);
  return { accounts: snapshot, setAccounts };
}
