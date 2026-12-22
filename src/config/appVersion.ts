export const APP_VERSION = '1.0.0';
export const APP_VERSION_CODE = 1;
export const LOAD_TIMEOUT_MS = 30_000;
export const LOAD_RETRY_DELAYS_MS = [2000, 5000, 10000] as const;

export const LOAD_REASON_MESSAGES = {
  offline: 'No internet connection',
  timeout: 'The server is taking too long',
  maintenance: 'VEX AI is temporarily unavailable right now. Please try again later or contact the site owner.',
  forbidden:
    'VEX AI is temporarily unavailable on this link. Please try again later or contact the site owner for access.',
  generic: 'VEX AI could not load. Check your connection and try again.',
} as const;
