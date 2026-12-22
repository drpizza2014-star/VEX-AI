import { useCallback, useEffect, useRef, useState } from 'react';
import { apiUrl } from '../lib/runtimeOrigin.ts';

export type ServiceConnectionStatus = 'online' | 'reconnecting' | 'offline';

export interface ServiceStatusSnapshot {
  status: ServiceConnectionStatus;
  label: 'ONLINE' | 'RECONNECTING' | 'OFFLINE';
  uptimeSeconds: number | null;
  latencyMs: number | null;
  dbReachable: boolean;
  geminiAvailable: boolean;
  heliumAvailable: boolean;
  openaiAvailable: boolean;
  reconnectAttempts: number;
  failingPart: string | null;
  lastCheckedAt: string | null;
  lastError: string | null;
  checking: boolean;
  checkNow: () => void;
}

const HEALTH_POLL_OK_MS = 30_000;
const RETRY_BACKOFF_MS = [3_000, 6_000, 12_000, 20_000, 30_000] as const;
const HEALTH_TIMEOUT_MS = 10_000;
const OFFLINE_FAILURE_THRESHOLD = 3;

interface HealthApiPayload {
  ok?: boolean;
  dbReachable?: boolean;
  uptimeSeconds?: number;
  failingPart?: string | null;
  error?: string;
  providers?: {
    geminiAvailable?: boolean;
    heliumAvailable?: boolean;
    openaiAvailable?: boolean;
  };
  checks?: {
    geminiKey?: string;
    openaiKey?: string;
  };
  storage?: {
    reconnectAttempts?: number;
  };
}

export function useServiceStatus(): ServiceStatusSnapshot {
  const [status, setStatus] = useState<ServiceConnectionStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online'
  );
  const [uptimeSeconds, setUptimeSeconds] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [dbReachable, setDbReachable] = useState<boolean>(true);
  const [geminiAvailable, setGeminiAvailable] = useState<boolean>(true);
  const [heliumAvailable, setHeliumAvailable] = useState<boolean>(true);
  const [openaiAvailable, setOpenaiAvailable] = useState<boolean>(false);
  const [reconnectAttempts, setReconnectAttempts] = useState<number>(0);
  const [failingPart, setFailingPart] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [checking, setChecking] = useState<boolean>(false);

  const mountedRef = useRef(true);
  const failureCountRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const clearScheduled = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const runHealthCheck = useCallback(async (isManual = false) => {
    if (!mountedRef.current) return;
    clearScheduled();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      failureCountRef.current = Math.max(failureCountRef.current + 1, OFFLINE_FAILURE_THRESHOLD);
      setStatus('offline');
      setLastCheckedAt(new Date().toISOString());
      setLastError('No internet connection');
      setChecking(false);
      timerRef.current = window.setTimeout(() => {
        void runHealthCheck(false);
      }, RETRY_BACKOFF_MS[0]);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

    if (isManual) {
      setStatus((prev) => (prev === 'online' ? prev : 'reconnecting'));
    }
    setChecking(true);
    const startedMs = performance.now();

    try {
      const response = await fetch(apiUrl('/api/health'), {
        cache: 'no-store',
        signal: controller.signal,
      });
      const elapsed = Math.max(1, Math.round(performance.now() - startedMs));
      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('text/html')) {
        throw new Error('Unexpected HTML response from health check');
      }

      const data = (await response.json().catch(() => null)) as HealthApiPayload | null;
      if (!mountedRef.current) return;

      const geminiOk =
        typeof data?.providers?.geminiAvailable === 'boolean'
          ? data.providers.geminiAvailable
          : data?.checks?.geminiKey === 'ok';
      const heliumOk =
        typeof data?.providers?.heliumAvailable === 'boolean'
          ? data.providers.heliumAvailable
          : geminiOk;
      const openaiOk =
        typeof data?.providers?.openaiAvailable === 'boolean'
          ? data.providers.openaiAvailable
          : data?.checks?.openaiKey === 'ok';

      setLatencyMs(elapsed);
      setLastCheckedAt(new Date().toISOString());
      setUptimeSeconds(typeof data?.uptimeSeconds === 'number' ? data.uptimeSeconds : null);
      setDbReachable(Boolean(data?.dbReachable));
      setGeminiAvailable(Boolean(geminiOk));
      setHeliumAvailable(Boolean(heliumOk));
      setOpenaiAvailable(Boolean(openaiOk));
      setReconnectAttempts(
        typeof data?.storage?.reconnectAttempts === 'number' ? data.storage.reconnectAttempts : 0
      );
      setFailingPart(data?.failingPart ?? null);

      if (response.ok && data?.ok === true) {
        failureCountRef.current = 0;
        setStatus('online');
        setLastError(null);
        timerRef.current = window.setTimeout(() => {
          void runHealthCheck(false);
        }, HEALTH_POLL_OK_MS);
      } else {
        failureCountRef.current += 1;
        setLastError(data?.error || `Service degraded (HTTP ${response.status})`);
        setStatus(
          failureCountRef.current >= OFFLINE_FAILURE_THRESHOLD ? 'offline' : 'reconnecting'
        );
        const delayIdx = Math.min(failureCountRef.current - 1, RETRY_BACKOFF_MS.length - 1);
        timerRef.current = window.setTimeout(() => {
          void runHealthCheck(false);
        }, RETRY_BACKOFF_MS[delayIdx]);
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError' && abortRef.current !== controller) {
        return;
      }
      failureCountRef.current += 1;
      setLatencyMs(null);
      setLastCheckedAt(new Date().toISOString());
      setLastError(
        err instanceof Error && err.name === 'AbortError'
          ? 'Health check timed out'
          : err instanceof Error
          ? err.message
          : 'Connection lost'
      );
      setStatus(
        failureCountRef.current >= OFFLINE_FAILURE_THRESHOLD ? 'offline' : 'reconnecting'
      );
      const delayIdx = Math.min(failureCountRef.current - 1, RETRY_BACKOFF_MS.length - 1);
      timerRef.current = window.setTimeout(() => {
        void runHealthCheck(false);
      }, RETRY_BACKOFF_MS[delayIdx]);
    } finally {
      window.clearTimeout(timeoutId);
      if (mountedRef.current) {
        setChecking(false);
      }
    }
  }, [clearScheduled]);

  useEffect(() => {
    mountedRef.current = true;
    void runHealthCheck(false);

    const handleOnline = () => {
      if (!mountedRef.current) return;
      setStatus('reconnecting');
      void runHealthCheck(true);
    };
    const handleOffline = () => {
      if (!mountedRef.current) return;
      clearScheduled();
      failureCountRef.current = OFFLINE_FAILURE_THRESHOLD;
      setStatus('offline');
      setLastError('No internet connection');
      setLastCheckedAt(new Date().toISOString());
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runHealthCheck(false);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mountedRef.current = false;
      clearScheduled();
      abortRef.current?.abort();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [clearScheduled, runHealthCheck]);

  const checkNow = useCallback(() => {
    void runHealthCheck(true);
  }, [runHealthCheck]);

  const label: ServiceStatusSnapshot['label'] =
    status === 'online' ? 'ONLINE' : status === 'reconnecting' ? 'RECONNECTING' : 'OFFLINE';

  return {
    status,
    label,
    uptimeSeconds,
    latencyMs,
    dbReachable,
    geminiAvailable,
    heliumAvailable,
    openaiAvailable,
    reconnectAttempts,
    failingPart,
    lastCheckedAt,
    lastError,
    checking,
    checkNow,
  };
}
