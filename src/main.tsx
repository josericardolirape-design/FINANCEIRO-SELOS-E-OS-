import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initPWACapture } from './hooks/usePWAInstall';
import './index.css';

initPWACapture();

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => undefined);
  });
}

createRoot(document.getElementById('root')!).render(<App />);
