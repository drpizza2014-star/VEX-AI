export const DEFAULT_PRODUCTION_APP_URL =
  'https://ais-pre-3vrwvrci5hduwqeehxrajr-288646127473.asia-northeast1.run.app';

export function isDevPreviewOrigin(urlOrHost: string): boolean {
  const value = urlOrHost.trim().toLowerCase();
  if (!value) return false;
  return (
    /(?:^|\/\/)ais-dev-[a-z0-9-]+\./i.test(value) ||
    /(?:^|\/\/)(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(?:\/|$)/i.test(value)
  );
}

export function normalizeAppOrigin(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function resolveProductionAppUrl(
  candidates: Array<string | undefined | null> = []
): string {
  for (const candidate of candidates) {
    const origin = normalizeAppOrigin(candidate);
    if (origin && !isDevPreviewOrigin(origin)) {
      return origin;
    }
  }
  return DEFAULT_PRODUCTION_APP_URL;
}
