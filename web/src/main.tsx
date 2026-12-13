import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { clearPickupOrders } from '@/lib/orders';

const navigation = performance.getEntriesByType('navigation')[0];
if (navigation instanceof PerformanceNavigationTiming && navigation.type === 'reload') {
  clearPickupOrders();
  sessionStorage.setItem('bilt-pulse:orders-since', String(Date.now()));
}

// Drop sample data an older build kept in this browser.
for (const key of ['bilt-pulse:workspace:v1', 'bilt-pulse:workspace:v2', 'bilt-pulse:customer-accounts:v1']) localStorage.removeItem(key);

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
