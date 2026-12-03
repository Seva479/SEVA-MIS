import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AuthProvider } from './hooks/useAuth.tsx';
import './index.css';

// Register Workbox PWA Service Worker for offline asset & form shell caching
registerSW({
  immediate: true,
  onOfflineReady() {
    // App shell ready for offline field data collection
  },
});

createRoot(document.getElementById('root')!).render(
  <AuthProvider>
    <App />
  </AuthProvider>
);
