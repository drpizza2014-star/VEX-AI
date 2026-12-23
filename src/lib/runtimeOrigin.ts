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

export function areBrowserCookiesBlocked(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  if (isLocalFileContext() && !isCapacitorWebView()) {
    return true;
  }
  if (navigator.cookieEnabled === false) {
    return true;
  }
  return false;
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

