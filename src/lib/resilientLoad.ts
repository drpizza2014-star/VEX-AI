import {
  APP_VERSION,
  APP_VERSION_CODE,
  LOAD_REASON_MESSAGES,
  LOAD_RETRY_DELAYS_MS,
  LOAD_TIMEOUT_MS,
} from '../config/appVersion.ts';

export type LoadFailureReasonKind = 'offline' | 'timeout' | 'maintenance' | 'forbidden' | 'generic';

export interface LoadFailureDetails {
  url: string;
  status: number | 'network error' | 'timeout';
  errorMessage: string;
  time: string;
  versionName: string;
  versionCode: number;
}

export interface ClientLoadFailureReport {
  url: string;
  status: number | 'network error' | 'timeout';
  reasonKind?: LoadFailureReasonKind | 'mount_error' | 'ui_error';
  time: string;
  source?: string;
  detail?: string;
  reportEndpoint?: string;
}

export function formatLoadFailureDetailsText(details: Partial<LoadFailureDetails>): string {
  const urlText = details.url?.trim() || 'Unknown';
  const statusText =
    details.status !== undefined && details.status !== null && String(details.status).trim() !== ''
      ? String(details.status)
      : 'network error';
  const errorText = details.errorMessage?.trim() || 'None';
  const timeText = details.time?.trim() || new Date().toISOString();
  const versionName = details.versionName?.trim() || APP_VERSION;
  const versionCode =
    typeof details.versionCode === 'number' && Number.isFinite(details.versionCode)
      ? details.versionCode
      : APP_VERSION_CODE;

  return [
    `URL: ${urlText}`,
    `Status: ${statusText}`,
    `Error: ${errorText}`,
    `Time: ${timeText}`,
    `Version: ${versionName} (${versionCode})`,
  ].join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }

  if (typeof document === 'undefined' || !document.body) {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function reportClientLoadFailure(report: ClientLoadFailureReport): void {
  const payload = {
    url: String(report.url || '').slice(0, 500),
    status: report.status,
    reasonKind: report.reasonKind ?? 'generic',
    time: report.time || new Date().toISOString(),
    source: report.source ?? 'client',
    ...(report.detail ? { detail: String(report.detail).slice(0, 300) } : {}),
  };

  try {
    console.error('[Crust AI Load Failure]', payload);
  } catch {
    // Ignore console restrictions
  }

  const endpoint = report.reportEndpoint?.trim();
  if (!endpoint || typeof fetch !== 'function') {
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    void fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Non-blocking telemetry must never throw
  }
}

export function classifyLoadFailureKind(params: {
  isOnline?: boolean;
  error?: unknown;
  statusCode?: number;
  maintenanceActive?: boolean;
}): LoadFailureReasonKind {
  if (params.isOnline === false) {
    return 'offline';
  }
  if (params.maintenanceActive || params.statusCode === 503) {
    return 'maintenance';
  }
  if (params.statusCode === 403) {
    return 'forbidden';
  }
  if (params.error instanceof Error) {
    if (
      params.error.name === 'AbortError' ||
      /timed?\s*out|timeout|aborted/i.test(params.error.message)
    ) {
      return 'timeout';
    }
    if (/\b403\b|forbidden|do not have access/i.test(params.error.message)) {
      return 'forbidden';
    }
  }
  return 'generic';
}

export function getPlainLoadFailureMessage(kind: LoadFailureReasonKind): string {
  return LOAD_REASON_MESSAGES[kind];
}

export interface ResilientFetchOptions {
  timeoutMs?: number;
  retryDelaysMs?: readonly number[];
  fetchFn?: typeof fetch;
  delayFn?: (ms: number) => Promise<void>;
  isOnlineFn?: () => boolean;
  statusUrl?: string;
  reportErrorUrl?: string;
  suppressFailureReport?: boolean;
}

const defaultDelay = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export async function fetchJsonResilient<T>(
  url: string,
  options: ResilientFetchOptions = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? LOAD_TIMEOUT_MS;
  const retryDelays = options.retryDelaysMs ?? LOAD_RETRY_DELAYS_MS;
  const fetchFn = options.fetchFn ?? fetch;
  const delayFn = options.delayFn ?? defaultDelay;
  const isOnlineFn =
    options.isOnlineFn ??
    (() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
  const statusUrl = options.statusUrl;

  let lastError: unknown = null;
  let lastStatus: number | undefined;
  const totalAttempts = 1 + retryDelays.length;

  for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
    if (!isOnlineFn()) {
      lastError = new Error('Device appears offline');
      if (attempt < retryDelays.length) {
        await delayFn(retryDelays[attempt]);
        continue;
      }
      break;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(url, {
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'include',
      });
      lastStatus = res.status;
      if (!res.ok) {
        const bodySnippet =
          res.status === 403
            ? await res
                .text()
                .then((t) =>
                  /do not have access|forbidden/i.test(t)
                    ? 'HTTP 403 (Access forbidden)'
                    : `HTTP ${res.status}`
                )
                .catch(() => `HTTP ${res.status}`)
            : `HTTP ${res.status}`;
        throw new Error(bodySnippet);
      }
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('text/html')) {
        throw new Error('Unexpected HTML response instead of JSON');
      }
      const data = (await res.json()) as T;
      return data;
    } catch (err) {
      lastError = err;
      if (lastStatus === 401 || lastStatus === 403) {
        break;
      }
      if (attempt < retryDelays.length) {
        await delayFn(retryDelays[attempt]);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  let maintenanceActive = lastStatus === 503;
  if (!maintenanceActive && isOnlineFn() && statusUrl) {
    try {
      const statusController = new AbortController();
      const statusTimer = setTimeout(() => statusController.abort(), 5000);
      try {
        const statusRes = await fetchFn(statusUrl, {
          signal: statusController.signal,
          cache: 'no-store',
        });
        if (statusRes.status === 503) {
          maintenanceActive = true;
        } else if (statusRes.ok) {
          const payload = (await statusRes.json().catch(() => null)) as {
            status?: string;
            ok?: boolean;
          } | null;
          if (payload && (payload.ok === false || payload.status === 'maintenance')) {
            maintenanceActive = true;
          }
        }
      } finally {
        clearTimeout(statusTimer);
      }
    } catch {
      // Ignore secondary status check failure
    }
  }

  const kind = classifyLoadFailureKind({
    isOnline: isOnlineFn(),
    error: lastError,
    statusCode: lastStatus,
    maintenanceActive,
  });

  const reportedStatus: ClientLoadFailureReport['status'] =
    kind === 'timeout'
      ? 'timeout'
      : typeof lastStatus === 'number'
      ? lastStatus
      : 'network error';
  const absoluteRequestUrl = (() => {
    try {
      if (typeof window !== 'undefined' && !/^https?:\/\//i.test(url)) {
        return new URL(url, window.location.href).toString();
      }
    } catch {
      // Fallback to raw url
    }
    return url;
  })();

  const failureTime = new Date().toISOString();
  const underlyingErrorMessage =
    lastError instanceof Error
      ? lastError.message
      : typeof lastError === 'string'
      ? lastError
      : '';
  const failureDetails: LoadFailureDetails = {
    url: absoluteRequestUrl,
    status: reportedStatus,
    errorMessage: underlyingErrorMessage,
    time: failureTime,
    versionName: APP_VERSION,
    versionCode: APP_VERSION_CODE,
  };

  if (!options.suppressFailureReport) {
    reportClientLoadFailure({
      url: absoluteRequestUrl,
      status: reportedStatus,
      reasonKind: kind,
      time: failureTime,
      source: 'fetchJsonResilient',
      detail: underlyingErrorMessage || undefined,
      reportEndpoint: options.reportErrorUrl,
    });
  }

  const wrapped = new Error(getPlainLoadFailureMessage(kind)) as Error & {
    reasonKind: LoadFailureReasonKind;
    causeError?: unknown;
    statusCode?: number;
    failureDetails: LoadFailureDetails;
  };
  wrapped.reasonKind = kind;
  wrapped.causeError = lastError;
  wrapped.statusCode = lastStatus;
  wrapped.failureDetails = failureDetails;
  throw wrapped;
}
