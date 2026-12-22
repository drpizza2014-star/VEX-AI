import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Smartphone,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { apiUrl } from '../lib/runtimeOrigin.ts';
import type { ActiveTab } from '../types/crust.ts';

interface ApkStatusResponse {
  available?: boolean;
  sizeBytes?: number | null;
  fileName?: string | null;
  downloadUrl?: string | null;
  version?: string | null;
}

interface ApkDownloadBannerButtonProps {
  onNavigate?: (tab: ActiveTab) => void;
  variant?: 'primary' | 'compact';
  className?: string;
}

function formatSizeShort(sizeBytes: number | null): string | null {
  if (!sizeBytes || sizeBytes <= 0) return null;
  const mb = sizeBytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
}

export function ApkDownloadBannerButton({
  onNavigate,
  variant = 'primary',
  className = '',
}: ApkDownloadBannerButtonProps) {
  const { isInstalled } = usePWAInstall();
  const [checked, setChecked] = useState(false);
  const [available, setAvailable] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string>('/downloads/vex-ai.apk');
  const [fileName, setFileName] = useState<string>('vex-ai.apk');
  const [sizeBytes, setSizeBytes] = useState<number | null>(null);
  const [downloadDone, setDownloadDone] = useState(false);

  useEffect(() => {
    if (isInstalled) return;
    let cancelled = false;
    const controller = new AbortController();

    async function checkStatus() {
      try {
        const res = await fetch(apiUrl('/api/apk-status'), {
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
        });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || contentType.includes('text/html')) {
          if (!cancelled) {
            setAvailable(false);
            setChecked(true);
          }
          return;
        }
        const data = (await res.json()) as ApkStatusResponse;
        if (!cancelled) {
          setAvailable(Boolean(data.available));
          setSizeBytes(typeof data.sizeBytes === 'number' ? data.sizeBytes : null);
          if (data.downloadUrl && data.downloadUrl.trim()) {
            setDownloadUrl(data.downloadUrl.trim());
          }
          if (data.fileName && data.fileName.trim()) {
            setFileName(data.fileName.trim());
          }
          setChecked(true);
        }
      } catch {
        if (!cancelled) {
          setAvailable(false);
          setChecked(true);
        }
      }
    }

    void checkStatus();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [isInstalled]);

  if (isInstalled) {
    return null;
  }

  const sizeLabel = formatSizeShort(sizeBytes);

  const handleOpenDownloadPage = () => {
    if (onNavigate) {
      onNavigate('download');
      return;
    }
    window.location.href = '/download';
  };

  const resolvedDownloadUrl = /^https?:\/\//i.test(downloadUrl)
    ? downloadUrl
    : apiUrl(downloadUrl);

  if (variant === 'compact') {
    if (available) {
      return (
        <a
          href={resolvedDownloadUrl}
          download={fileName}
          className={`w-full min-h-[44px] px-3 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 hover:opacity-90 text-xs font-bold tracking-[0.02em] inline-flex items-center justify-center gap-2 cursor-pointer transition-opacity ${className}`}
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">Download VEX AI (.apk)</span>
        </a>
      );
    }

    return (
      <button
        type="button"
        onClick={handleOpenDownloadPage}
        className={`w-full min-h-[44px] px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${className}`}
      >
        <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">
          {checked ? 'Download VEX AI' : 'Android App · Install'}
        </span>
      </button>
    );
  }

  return (
    <div className={`w-full space-y-2 ${className}`}>
      {available ? (
        <a
          href={resolvedDownloadUrl}
          download={fileName}
          onClick={() => setDownloadDone(true)}
          className="w-full sm:w-auto min-h-[52px] px-6 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 hover:opacity-90 text-sm sm:text-base font-bold tracking-[0.02em] inline-flex items-center justify-center gap-2.5 cursor-pointer transition-opacity"
        >
          <Download className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>Direct Download VEX AI (.apk)</span>
          {sizeLabel && (
            <span className="font-mono text-xs font-medium opacity-75">({sizeLabel})</span>
          )}
        </a>
      ) : (
        <button
          type="button"
          onClick={handleOpenDownloadPage}
          className="w-full sm:w-auto min-h-[52px] px-6 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 hover:bg-zinc-200/80 dark:hover:bg-zinc-800 text-zinc-950 dark:text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer transition-colors"
        >
          <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {checked
              ? 'Download VEX AI · Add to Home Screen'
              : 'Checking VEX AI download options...'}
          </span>
        </button>
      )}

      {downloadDone && (
        <p
          role="status"
          aria-live="polite"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Download started. Open {fileName} from your browser downloads to install.</span>
        </p>
      )}
    </div>
  );
}
