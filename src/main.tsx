import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import ConfigMissing from '@/components/ConfigMissing';
import { isSupabaseConfigured } from '@/config/supabaseEnv';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isSupabaseConfigured ? <App /> : <ConfigMissing />}
    </ErrorBoundary>
  </StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const register = () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.error('Service worker registration failed:', err);
    });
  };

  // Installing the worker makes the browser fetch its whole precache list while
  // the first screen is still painting, so that download competes with the
  // largest image and the install work lands on the main thread during load.
  // Waiting for an idle moment keeps the offline support but moves the cost off
  // the critical path. Browsers without requestIdleCallback keep the old
  // after-load behaviour.
  const idleWindow = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };

  if (typeof idleWindow.requestIdleCallback === 'function') {
    idleWindow.requestIdleCallback(register, { timeout: 4000 });
  } else {
    window.addEventListener('load', register);
  }
}
