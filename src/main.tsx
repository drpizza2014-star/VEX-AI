import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { APP_VERSION, APP_VERSION_CODE, LOAD_REASON_MESSAGES } from './config/appVersion.ts';
import {
  copyTextToClipboard,
  formatLoadFailureDetailsText,
  reportClientLoadFailure,
} from './lib/resilientLoad.ts';
import { apiUrl, getHostedAppUrl } from './lib/runtimeOrigin.ts';
import './index.css';

const SW_VERSION_STORAGE_KEY = 'crust-ai-app-version';

async function syncServiceWorkerWithVersionCheck(): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  if (import.meta.env.DEV) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
      if ('caches' in window) {
        const cacheKeys = await window.caches.keys();
        await Promise.all(cacheKeys.map((key) => window.caches.delete(key).catch(() => false)));
      }
    } catch {
      // Non-fatal if service worker or cache cleanup is restricted
    }
    return;
  }

  if (!import.meta.env.PROD) {
    return;
  }

  try {
    const previousVersion = window.localStorage.getItem(SW_VERSION_STORAGE_KEY);
    if (previousVersion && previousVersion !== APP_VERSION) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
      if ('caches' in window) {
        const cacheKeys = await window.caches.keys();
        await Promise.all(cacheKeys.map((key) => window.caches.delete(key).catch(() => false)));
      }
    }
    window.localStorage.setItem(SW_VERSION_STORAGE_KEY, APP_VERSION);
  } catch {
    // Non-fatal if storage/cache access is restricted
  }

  registerSW({ immediate: true });
}

void syncServiceWorkerWithVersionCheck();

declare global {
  interface Window {
    __CRUST_MARK_READY__?: () => void;
  }
}

function renderFatalMountError(rootEl: HTMLElement, rawError: unknown) {
  console.error('[Crust AI Mount Error]', rawError);
  const errorTime = new Date().toISOString();
  const errorUrl = typeof window !== 'undefined' ? window.location.href : '';
  const errorMessage = rawError instanceof Error ? rawError.message : String(rawError);
  reportClientLoadFailure({
    url: errorUrl,
    status: 'network error',
    reasonKind: 'mount_error',
    time: errorTime,
    source: 'react_mount',
    detail: errorMessage,
    reportEndpoint: apiUrl('/api/client-load-error'),
  });
  rootEl.textContent = '';
  const wrapper = document.createElement('div');
  wrapper.setAttribute('role', 'alert');
  wrapper.style.cssText =
    'min-height:100dvh;width:100%;display:flex;align-items:center;justify-content:center;padding:1rem;background:#FAF9F5;color:#262523;font-family:-apple-system,BlinkMacSystemFont,sans-serif;box-sizing:border-box;';
  const box = document.createElement('div');
  box.style.cssText =
    'max-width:45rem;width:100%;background:#FCFBF7;border:1px solid #DFDCCA;border-radius:1rem;padding:1.25rem;box-sizing:border-box;';
  const heading = document.createElement('h1');
  heading.textContent = 'Crust AI could not load';
  heading.style.cssText = 'margin:0 0 0.5rem 0;font-size:1.125rem;font-weight:600;';
  const detail = document.createElement('p');
  detail.textContent =
    typeof navigator !== 'undefined' && navigator.onLine === false
      ? LOAD_REASON_MESSAGES.offline
      : LOAD_REASON_MESSAGES.generic;
  detail.style.cssText = 'margin:0 0 1rem 0;font-size:1rem;line-height:1.5;color:#4B4A46;';
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:0.625rem;';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload';
  button.style.cssText =
    'min-height:44px;padding:0 1.125rem;border:none;border-radius:0.75rem;background:#C96442;color:#FAF9F5;font-size:1rem;font-weight:600;cursor:pointer;';
  button.onclick = () => window.location.reload();
  const browserLink = document.createElement('a');
  browserLink.href = getHostedAppUrl();
  browserLink.target = '_blank';
  browserLink.rel = 'noopener noreferrer';
  browserLink.textContent = 'Open in browser';
  browserLink.style.cssText =
    'min-height:44px;padding:0 1.125rem;border:1px solid #DFDCCA;border-radius:0.75rem;background:#FAF9F5;color:#1A1918;font-size:1rem;font-weight:500;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;';
  const detailsBtn = document.createElement('button');
  detailsBtn.type = 'button';
  detailsBtn.textContent = 'Details';
  detailsBtn.setAttribute('aria-expanded', 'false');
  detailsBtn.style.cssText =
    'min-height:44px;padding:0 1.125rem;border:1px solid #DFDCCA;border-radius:0.75rem;background:#FAF9F5;color:#1A1918;font-size:1rem;font-weight:500;cursor:pointer;';
  const detailsWrap = document.createElement('div');
  detailsWrap.style.cssText = 'display:none;margin-top:0.75rem;';
  const detailsBox = document.createElement('textarea');
  detailsBox.readOnly = true;
  detailsBox.rows = 5;
  detailsBox.setAttribute('aria-label', 'Error details');
  detailsBox.value = formatLoadFailureDetailsText({
    url: errorUrl,
    status: 'network error',
    errorMessage,
    time: errorTime,
    versionName: APP_VERSION,
    versionCode: APP_VERSION_CODE,
  });
  detailsBox.style.cssText =
    'width:100%;padding:0.625rem 0.75rem;border:1px solid #DFDCCA;border-radius:0.75rem;background:#FAF9F5;color:#262523;font-family:monospace;font-size:0.75rem;line-height:1.45;resize:vertical;box-sizing:border-box;';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Copy';
  copyBtn.style.cssText =
    'margin-top:0.5rem;min-height:40px;padding:0 0.875rem;border:1px solid #DFDCCA;border-radius:0.625rem;background:#FAF9F5;color:#1A1918;font-size:0.875rem;font-weight:500;cursor:pointer;';
  copyBtn.onclick = () => {
    void copyTextToClipboard(detailsBox.value).then((ok) => {
      if (!ok) return;
      copyBtn.textContent = 'Copied';
      window.setTimeout(() => {
        copyBtn.textContent = 'Copy';
      }, 2000);
    });
  };
  let isDetailsOpen = false;
  detailsBtn.onclick = () => {
    isDetailsOpen = !isDetailsOpen;
    detailsWrap.style.display = isDetailsOpen ? 'block' : 'none';
    detailsBtn.setAttribute('aria-expanded', isDetailsOpen ? 'true' : 'false');
  };
  detailsWrap.append(detailsBox, copyBtn);
  actions.append(button, browserLink, detailsBtn);
  box.append(heading, detail, actions, detailsWrap);
  wrapper.append(box);
  rootEl.append(wrapper);
}

const rootElement = document.getElementById('root') ?? document.body;

try {
  window.__CRUST_MARK_READY__?.();
  createRoot(rootElement).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
  const capSplash = (
    window as { Capacitor?: { Plugins?: { SplashScreen?: { hide?: () => Promise<void> } } } }
  ).Capacitor?.Plugins?.SplashScreen;
  if (typeof capSplash?.hide === 'function') {
    void capSplash.hide().catch(() => {});
  }
} catch (err: unknown) {
  renderFatalMountError(rootElement, err);
}
