import { RefreshCw } from 'lucide-react';
import { useServiceStatus, type ServiceConnectionStatus } from '../hooks/useServiceStatus.ts';

interface LiveStatusBadgeProps {
  variant?: 'compact' | 'card';
  className?: string;
}

const DOT_CLASS: Record<ServiceConnectionStatus, string> = {
  online: 'bg-emerald-500',
  reconnecting: 'bg-amber-400 animate-pulse',
  offline: 'bg-red-500',
};

const TEXT_CLASS: Record<ServiceConnectionStatus, string> = {
  online: 'text-emerald-700 dark:text-emerald-400',
  reconnecting: 'text-amber-700 dark:text-amber-400',
  offline: 'text-red-700 dark:text-red-400',
};

const BORDER_CLASS: Record<ServiceConnectionStatus, string> = {
  online: 'border-emerald-500/25 bg-emerald-500/10',
  reconnecting: 'border-amber-500/30 bg-amber-500/10',
  offline: 'border-red-500/30 bg-red-500/10',
};

function formatUptime(uptimeSeconds: number | null): string {
  if (uptimeSeconds === null || !Number.isFinite(uptimeSeconds) || uptimeSeconds < 0) {
    return '—';
  }
  const days = Math.floor(uptimeSeconds / 86_400);
  const hours = Math.floor((uptimeSeconds % 86_400) / 3_600);
  const mins = Math.floor((uptimeSeconds % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${Math.max(1, Math.floor(uptimeSeconds))}s`;
}

export function LiveStatusBadge({ variant = 'compact', className = '' }: LiveStatusBadgeProps) {
  const {
    status,
    label,
    uptimeSeconds,
    latencyMs,
    dbReachable,
    geminiAvailable,
    heliumAvailable,
    openaiAvailable,
    reconnectAttempts,
    lastError,
    checking,
    checkNow,
  } = useServiceStatus();

  if (variant === 'compact') {
    const detailTitle =
      status === 'online'
        ? `ONLINE${latencyMs ? ` · ${latencyMs}ms` : ''} · Uptime ${formatUptime(uptimeSeconds)} (tap to refresh)`
        : lastError
        ? `${label}: ${lastError} (tap to reconnect)`
        : `${label} (tap to reconnect)`;

    return (
      <button
        type="button"
        onClick={checkNow}
        title={detailTitle}
        aria-live="polite"
        aria-label={`Service status: ${label}. ${detailTitle}`}
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 min-h-[24px] rounded-full border text-[10.5px] font-semibold tracking-[0.06em] whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-85 ${BORDER_CLASS[status]} ${TEXT_CLASS[status]} ${className}`}
      >
        <span
          aria-hidden="true"
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASS[status]}`}
        />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <div className={`divide-y divide-[#E4E4E7] dark:divide-[#27272A] ${className}`}>
      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="inline-flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${DOT_CLASS[status]}`}
            />
            <span className={`text-sm font-bold tracking-[0.04em] ${TEXT_CLASS[status]}`}>
              {label}
            </span>
          </div>
          <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-snug">
            {status === 'online'
              ? 'Connected to cloud service with automatic health monitoring.'
              : status === 'reconnecting'
              ? lastError || 'Connection interrupted. Reconnecting automatically...'
              : lastError || 'Server unreachable. Will keep retrying automatically.'}
          </p>
        </div>

        <button
          type="button"
          onClick={checkNow}
          disabled={checking}
          className="min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 shrink-0 ${checking ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{checking ? 'Checking' : status === 'online' ? 'Check' : 'Reconnect'}</span>
        </button>
      </div>

      <div className="px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <span className="block text-[#52525B] dark:text-[#A1A1AA]">Uptime</span>
          <span className="font-mono font-semibold text-[#141413] dark:text-[#FAFAFA]">
            {formatUptime(uptimeSeconds)}
          </span>
        </div>
        <div>
          <span className="block text-[#52525B] dark:text-[#A1A1AA]">Latency</span>
          <span className="font-mono font-semibold text-[#141413] dark:text-[#FAFAFA]">
            {latencyMs !== null ? `${latencyMs} ms` : '—'}
          </span>
        </div>
        <div>
          <span className="block text-[#52525B] dark:text-[#A1A1AA]">Storage</span>
          <span className="font-semibold text-[#141413] dark:text-[#FAFAFA]">
            {dbReachable ? 'Persistent OK' : 'Recovering'}
          </span>
        </div>
        <div>
          <span className="block text-[#52525B] dark:text-[#A1A1AA]">Reconnects</span>
          <span className="font-mono font-semibold text-[#141413] dark:text-[#FAFAFA]">
            {reconnectAttempts}
          </span>
        </div>
      </div>

      <div className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
        <span>
          VEX Intelligence:{' '}
          <strong className={geminiAvailable ? 'text-emerald-700 dark:text-[#D97757]' : 'text-red-700 dark:text-red-400'}>
            {geminiAvailable ? 'Ready' : 'Offline'}
          </strong>
        </span>
        <span>
          VEX Flash:{' '}
          <strong className={heliumAvailable ? 'text-emerald-700 dark:text-[#D97757]' : 'text-red-700 dark:text-red-400'}>
            {heliumAvailable ? 'Ready' : 'Offline'}
          </strong>
        </span>
        <span>
          VEX Turbo:{' '}
          <strong className={openaiAvailable ? 'text-emerald-700 dark:text-[#D97757]' : 'text-zinc-600 dark:text-zinc-400'}>
            {openaiAvailable ? 'Ready' : 'Standby'}
          </strong>
        </span>
      </div>
    </div>
  );
}
