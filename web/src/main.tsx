import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { clearOrderHistory } from '@/lib/store';
import { clearPickupOrders } from '@/lib/orders';

const navigation = performance.getEntriesByType('navigation')[0];
if (navigation instanceof PerformanceNavigationTiming && navigation.type === 'reload') {
  clearOrderHistory();
  clearPickupOrders();
  sessionStorage.setItem('bilt-pulse:orders-since', String(Date.now()));
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
