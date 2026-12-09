import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Detecção automática de nova versão publicada no servidor (sem exigir F5 manual)
const VERSION_RELOAD_GUARD_KEY = 'gg_last_version_reload';
let currentAppVersion: string | null = null;
let isCheckingVersion = false;

function canReloadForVersion(versionKey: string): boolean {
  try {
    const raw = sessionStorage.getItem(VERSION_RELOAD_GUARD_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.version === versionKey && Date.now() - Number(parsed.at || 0) < 30_000) {
        return false;
      }
    }
    sessionStorage.setItem(VERSION_RELOAD_GUARD_KEY, JSON.stringify({ version: versionKey, at: Date.now() }));
  } catch {
    // Ignora falhas de sessionStorage (modo privado restrito)
  }
  return true;
}

async function reloadForNewVersion(versionKey: string) {
  if (!canReloadForVersion(versionKey)) return;
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // segue com reload mesmo se CacheStorage falhar
  }
  window.location.reload();
}

async function checkAppVersion() {
  if (isCheckingVersion) return;
  isCheckingVersion = true;
  try {
    const res = await fetch('/api/version', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const serverVersion = typeof data?.version === 'string' ? data.version : null;
    if (!serverVersion || serverVersion === 'dev') return;

    if (currentAppVersion === null) {
      currentAppVersion = serverVersion;
    } else if (currentAppVersion !== serverVersion) {
      await reloadForNewVersion(serverVersion);
    }
  } catch {
    // Falha transitória de rede não deve interromper o usuário
  } finally {
    isCheckingVersion = false;
  }
}

// Se um chunk lazy-loaded antigo falhar após novo deploy, recarrega automaticamente
window.addEventListener('vite:preloadError', () => {
  void reloadForNewVersion('preload_error');
});

void checkAppVersion();
setInterval(() => {
  void checkAppVersion();
}, 2 * 60 * 1000);

window.addEventListener('focus', () => {
  void checkAppVersion();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    void checkAppVersion();
  }
});

if ('serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        // Força checagem imediata por nova versão
        reg.update().catch(() => {});

        // Checa por atualizações ao voltar para o app (troca de abas/reabertura)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });

        // Checagem periódica a cada 10 minutos
        setInterval(() => {
          reg.update().catch(() => {});
        }, 10 * 60 * 1000);
      })
      .catch(() => {});
  });
}
