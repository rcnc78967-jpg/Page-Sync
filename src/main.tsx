import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ThemeProvider} from './contexts/ThemeContext';
import './index.css';

if (typeof window !== 'undefined') {
  // Never auto-reload active tabs when a new SW update arrives (protects multi-step Chat Bot runs).
  // The updated version will activate cleanly on the user's next fresh open or manual refresh.
  registerSW({
    immediate: true,
    onNeedRefresh() {
      // Intentionally defer activation until user refreshes manually.
    },
    onRegisterError(err) {
      console.warn('SW registration skipped:', err);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>,
);
