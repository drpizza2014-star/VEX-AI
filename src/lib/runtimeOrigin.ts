import { isDevPreviewOrigin, resolveProductionAppUrl } from '../config/appUrlConfig.ts';

export const HOSTED_APP_URL = resolveProductionAppUrl([
  import.meta.env.VITE_APP_URL,
  import.meta.env.VITE_PUBLIC_APP_URL,
]);

export function isAiStudioOrigin(urlOrHost: string): boolean {
  const value = urlOrHost.trim().toLowerCase();
  if (!value) return false;
  return /(?:^|\/\/)(?:[a-z0-9-]+\.)*aistudio\.google\.com(?:[:/]|$)/i.test(value);
}

export function getHostedAppUrl(): string {
  if (typeof window !== 'undefined') {
    const { protocol, hostname, origin } = window.location;
    if (
      protocol.toLowerCase() === 'https:' &&
      hostname.toLowerCase() !== 'localhost' &&
      origin &&
      origin !== 'null' &&
      !isDevPreviewOrigin(origin) &&
      !isAiStudioOrigin(origin)
    ) {
      return origin.replace(/\/+$/, '');
    }
  }
  return HOSTED_APP_URL.replace(/\/+$/, '');
}

export function getBrowserLaunchUrl(): string {
  if (typeof window !== 'undefined') {
    const { protocol, hostname, origin } = window.location;
    if (
      protocol.toLowerCase() === 'https:' &&
      hostname.toLowerCase() !== 'localhost' &&
      origin &&
      origin !== 'null' &&
      !isAiStudioOrigin(origin)
    ) {
      return origin.replace(/\/+$/, '');
    }
  }
  return HOSTED_APP_URL.replace(/\/+$/, '');
}

export function isLocalFileContext(): boolean {
  if (typeof window === 'undefined') return false;
  const protocol = window.location.protocol.toLowerCase();
  return protocol === 'file:' || protocol === 'content:';
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isCapacitorWebView(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) {
    return true;
  }
  const protocol = window.location.protocol.toLowerCase();
  if (protocol === 'capacitor:') {
    return true;
  }
  return (
    (protocol === 'https:' || protocol === 'http:') &&
    window.location.hostname.toLowerCase() === 'localhost' &&
    !window.location.port
  );
}

export function isRunningInsideInstalledApp(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    if (
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches)
    ) {
      return true;
    }
  } catch {
    // Ignore matchMedia errors in restricted contexts
  }

  try {
    if ((window.navigator as { standalone?: boolean }).standalone === true) {
      return true;
    }
  } catch {
    // Ignore navigator access errors
  }

  if (isCapacitorWebView()) {
    return true;
  }

  try {
    if (typeof document !== 'undefined' && document.referrer.toLowerCase().startsWith('android-app://')) {
      return true;
    }
  } catch {
    // Ignore referrer read errors
  }

  try {
    const ua = window.navigator?.userAgent || '';
    if (/(?:\bcrustai[-_ ]?android\b|\bcrust[-_ ]?wrapper\b|\bbubblewrap\b|\bcapacitor\b)/i.test(ua)) {
      return true;
    }
  } catch {
    // Ignore UA read errors
  }

  try {
    const params = new URLSearchParams(window.location.search);
    const wrapper = (params.get('wrapper') || '').trim().toLowerCase();
    const source = (params.get('source') || '').trim().toLowerCase();
    const standaloneParam = (params.get('standalone') || '').trim().toLowerCase();
    const appParam = (params.get('app') || params.get('inapp') || '').trim().toLowerCase();

    if (
      wrapper === '1' ||
      wrapper === 'true' ||
      wrapper === 'android' ||
      wrapper === 'capacitor' ||
      wrapper === 'twa' ||
      source === 'twa' ||
      source === 'pwa' ||
      source === 'android_app' ||
      standaloneParam === '1' ||
      standaloneParam === 'true' ||
      appParam === '1' ||
      appParam === 'true'
    ) {
      return true;
    }
  } catch {
    // Ignore URLSearchParams errors
  }

  return false;
}

export interface BrowserStorageStatus {
  restricted: boolean;
  reason: 'local_file' | 'cookies_disabled' | 'web_storage_disabled' | null;
  cookiesAvailable: boolean;
  localStorageAvailable: boolean;
  sessionStorageAvailable: boolean;
}

function testWebStorage(kind: 'localStorage' | 'sessionStorage'): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const storage = window[kind];
    if (!storage) return false;
    const probeKey = '__vex_storage_probe__';
    storage.setItem(probeKey, '1');
    const readBack = storage.getItem(probeKey);
    storage.removeItem(probeKey);
    return readBack === '1';
  } catch {
    return false;
  }
}

function testFirstPartyCookies(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return true;
  }
  if (isLocalFileContext() && !isCapacitorWebView()) {
    return false;
  }
  if (navigator.cookieEnabled === false) {
    return false;
  }
  const protocol = window.location.protocol.toLowerCase();
  if (protocol !== 'http:' && protocol !== 'https:') {
    return true;
  }
  if (typeof document === 'undefined') {
    return true;
  }
  try {
    const probeName = '__vex_cookie_probe__';
    const isHttps = protocol === 'https:';
    const sameSiteAttr = isHttps && isEmbeddedIframe() ? 'SameSite=None; Secure' : isHttps ? 'SameSite=Lax; Secure' : 'SameSite=Lax';
    document.cookie = `${probeName}=1; Path=/; ${sameSiteAttr}`;
    const hasProbe = document.cookie.split(';').some((part) => part.trim().startsWith(`${probeName}=1`));
    document.cookie = `${probeName}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; ${sameSiteAttr}`;
    return hasProbe;
  } catch {
    return true;
  }
}

export function getBrowserStorageStatus(): BrowserStorageStatus {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      restricted: false,
      reason: null,
      cookiesAvailable: true,
      localStorageAvailable: true,
      sessionStorageAvailable: true,
    };
  }
  if (isLocalFileContext() && !isCapacitorWebView()) {
    return {
      restricted: true,
      reason: 'local_file',
      cookiesAvailable: false,
      localStorageAvailable: false,
      sessionStorageAvailable: false,
    };
  }
  const cookiesAvailable = testFirstPartyCookies();
  const localStorageAvailable = testWebStorage('localStorage');
  const sessionStorageAvailable = testWebStorage('sessionStorage');

  if (!cookiesAvailable) {
    return {
      restricted: true,
      reason: 'cookies_disabled',
      cookiesAvailable,
      localStorageAvailable,
      sessionStorageAvailable,
    };
  }
  if (!localStorageAvailable && !sessionStorageAvailable) {
    return {
      restricted: true,
      reason: 'web_storage_disabled',
      cookiesAvailable,
      localStorageAvailable,
      sessionStorageAvailable,
    };
  }
  return {
    restricted: false,
    reason: null,
    cookiesAvailable,
    localStorageAvailable,
    sessionStorageAvailable,
  };
}

export function areBrowserCookiesBlocked(): boolean {
  const status = getBrowserStorageStatus();
  return status.reason === 'local_file' || !status.cookiesAvailable;
}

export function shouldShowOpenInBrowserLink(): boolean {
  if (typeof window === 'undefined') return false;
  if (isLocalFileContext() || isEmbeddedIframe()) return true;
  const currentOrigin = window.location.origin.replace(/\/+$/, '').toLowerCase();
  const targetOrigin = getBrowserLaunchUrl().replace(/\/+$/, '').toLowerCase();
  return Boolean(targetOrigin && currentOrigin !== targetOrigin);
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configuredBase) {
    return `${configuredBase.replace(/\/+$/, '')}${normalizedPath}`;
  }
  if (isCapacitorWebView() || isLocalFileContext()) {
    return `${HOSTED_APP_URL.replace(/\/+$/, '')}${normalizedPath}`;
  }
  return normalizedPath;
}

export function crustAuthHeaders(
  extra?: Record<string, string | undefined>
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (isEmbeddedIframe()) {
    headers['X-Crust-Embedded'] = '1';
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (typeof v === 'string' && v.length > 0) {
        headers[k] = v;
      }
    }
  }
  return headers;
}
