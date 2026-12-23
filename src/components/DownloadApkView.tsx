import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Smartphone,
} from 'lucide-react';
import {
  apiUrl,
  getBrowserLaunchUrl,
  isEmbeddedIframe,
  isLocalFileContext,
} from '../lib/runtimeOrigin.ts';
import { isDevPreviewOrigin } from '../config/appUrlConfig.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { VexLogoMark } from './VexLogo.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

export const APK_DOWNLOAD_URL = '/downloads/vex-ai.apk';
export const APK_FILE_NAME = 'vex-ai.apk';
export const APK_VERSION_NOTE = 'Android APK · Signed release';

interface ApkStatusResponse {
  available?: boolean;
  sizeBytes?: number | null;
  fileName?: string | null;
  downloadUrl?: string | null;
  version?: string | null;
}

function formatApkSize(sizeBytes: number | null): string {
  if (!sizeBytes || sizeBytes <= 0) {
    return APK_VERSION_NOTE;
  }
  const megabytes = sizeBytes / (1024 * 1024);
  if (megabytes >= 1) {
    return `Android APK · ${megabytes.toFixed(1)} MB`;
  }
  return `Android APK · ${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
}

export function DownloadApkView() {
  const { isInstalled } = usePWAInstall();

  const [apkChecked, setApkChecked] = useState(false);
  const [apkAvailable, setApkAvailable] = useState(false);
  const [apkSizeBytes, setApkSizeBytes] = useState<number | null>(null);
  const [apkFileName, setApkFileName] = useState<string>(APK_FILE_NAME);
  const [apkDownloadUrl, setApkDownloadUrl] = useState<string>(APK_DOWNLOAD_URL);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [cookieCheckBlocked, setCookieCheckBlocked] = useState(() => isLocalFileContext());

  const resolvedApkUrl = /^https?:\/\//i.test(apkDownloadUrl)
    ? apkDownloadUrl
    : apiUrl(apkDownloadUrl);
  const hostedAppUrl = getBrowserLaunchUrl();
  const hostedInstallUrl = `${hostedAppUrl}/download`;
  const localContext = isLocalFileContext();
  const embeddedContext = isEmbeddedIframe();
  const onDevPreview =
    typeof window !== 'undefined' && isDevPreviewOrigin(window.location.origin);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function checkApkStatus() {
      try {
        const res = await fetch(apiUrl('/api/apk-status'), {
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('text/html') || res.status === 401 || res.status === 403) {
          if (!cancelled) {
            setCookieCheckBlocked(true);
            setApkAvailable(false);
            setApkChecked(true);
          }
          return;
        }
        if (!res.ok) {
          if (!cancelled) {
            setApkAvailable(false);
            setApkChecked(true);
          }
          return;
        }
        const data = (await res.json()) as ApkStatusResponse;
        if (!cancelled) {
          setApkAvailable(Boolean(data.available));
          setApkSizeBytes(typeof data.sizeBytes === 'number' ? data.sizeBytes : null);
          if (data.fileName && data.fileName.trim()) {
            setApkFileName(data.fileName.trim());
          }
          if (data.downloadUrl && data.downloadUrl.trim()) {
            setApkDownloadUrl(data.downloadUrl.trim());
          }
          setApkChecked(true);
        }
      } catch {
        if (!cancelled) {
          setApkAvailable(false);
          setApkChecked(true);
        }
      }
    }

    void checkApkStatus();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  return (
    <main className="app-container pt-4 pb-28 md:pb-14 space-y-6">
      {isInstalled && (
        <section className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#166A35]/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#166A35] dark:text-[#72C792]">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>App mode detected</span>
            </div>
            <p className="text-sm text-[#52525B] dark:text-[#A1A1AA]">
              If you opened this from an older shortcut or in-app browser, you can still install or update VEX AI below.
            </p>
          </div>
        </section>
      )}
      <div className="md:max-w-[68ch] flex items-start gap-4">
        <VexLogoMark size={52} className="shrink-0 mt-0.5" />
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-2 text-sm md:text-xs font-semibold text-[var(--accent-text)]">
            <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>VEX AI Android App</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold leading-[1.25] tracking-tight text-[#09090B] dark:text-[#FAFAFA] [text-wrap:balance]">
            Install VEX AI on your phone
          </h1>
          <p className="text-base md:text-sm leading-[1.6] text-[#52525B] dark:text-[#A1A1AA]">
            Full-screen mobile experience, fast VEX Flash &amp; VEX Intelligence replies, responsive GUI, and clean Android installation.
          </p>
        </div>
      </div>

      {(cookieCheckBlocked || localContext || embeddedContext) && (
        <div
          role="alert"
          className="rounded-2xl border border-[#B45309]/35 bg-[#FEF3C7]/70 dark:bg-[#451A03]/40 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-base md:text-sm text-[#78350F] dark:text-[#FDE68A]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">
              {localContext
                ? 'You opened a saved file in Downloads where login cookies are blocked. Tap below to open VEX AI directly over HTTPS.'
                : onDevPreview
                ? 'You are viewing the private development preview link (which requires AI Studio sign-in). Publish VEX AI so the public /download link stops returning 404 for other people.'
                : embeddedContext
                ? 'You are viewing VEX AI inside a preview frame. Open it directly in Chrome or Safari to enable one-tap Home Screen installation and full cookies.'
                : 'Preview cookies were blocked on a background request. Open VEX AI directly in Chrome or Safari to install cleanly.'}
            </p>
          </div>
          <a
            href={hostedInstallUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[#09090B] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#09090B] text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <span>Open in browser</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>
        </div>
      )}

      {/* Primary Install Card — Direct PWA Home Screen Install */}
      <section
        aria-labelledby="pwa-install-heading"
        className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-4 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 md:max-w-[46ch]">
            <h2
              id="pwa-install-heading"
              className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]"
            >
              Add VEX AI to Home Screen
            </h2>
            <p className="text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
              Installs cleanly on Android Chrome and iOS Safari with your authenticated session intact — never triggers Android&apos;s cookie-less DownloadManager.
            </p>
          </div>

          <PWAInstallButton allowWhenInstalled />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E4E4E7] dark:border-[#27272A] text-sm text-[#52525B] dark:text-[#A1A1AA]">
          <span>Works on Android Chrome &amp; iOS Safari</span>
          <a
            href={hostedAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[48px] md:min-h-[44px] items-center gap-1 font-semibold text-[var(--accent-text)] hover:underline underline-offset-4"
          >
            <span>Open full-screen in browser</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* Android APK Package Card — real download when built, direct install fallback when not built */}
      <section
        aria-labelledby="apk-download-heading"
        className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-4 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 md:max-w-[46ch]">
            <h2
              id="apk-download-heading"
              className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]"
            >
              Download VEX AI (Android)
            </h2>
            <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
              {apkAvailable
                ? formatApkSize(apkSizeBytes)
                : apkChecked
                ? 'Install VEX AI directly to your phone using Add to Home Screen above — no standalone .apk download required.'
                : 'Checking whether a standalone VEX AI APK is available…'}
            </p>
          </div>

          {apkAvailable ? (
            <a
              href={resolvedApkUrl}
              download={apkFileName}
              target={embeddedContext || localContext ? '_blank' : undefined}
              rel={embeddedContext || localContext ? 'noopener noreferrer' : undefined}
              onClick={() => {
                setDownloadStarted(true);
              }}
              className="min-h-[52px] w-full sm:w-auto px-6 rounded-xl bg-[#09090B] dark:bg-[#FAFAFA] hover:opacity-90 text-[#FFFFFF] dark:text-[#09090B] text-sm sm:text-base font-bold tracking-[0.02em] inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-opacity"
            >
              <Download className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span>Direct Download VEX AI (.apk)</span>
            </a>
          ) : (
            <PWAInstallButton allowWhenInstalled />
          )}
        </div>

        {!apkAvailable && apkChecked && (
          <details className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#09090B] p-4 text-sm text-[#52525B] dark:text-[#A1A1AA]">
            <summary className="font-medium text-[#09090B] dark:text-[#FAFAFA] cursor-pointer select-none">
              Developer option: Attach a direct .apk download
            </summary>
            <div className="mt-2.5 space-y-2">
              <p className="leading-relaxed">
                This cloud host does not include Java JDK or Android SDK. Build the APK automatically via GitHub Actions (<span className="font-mono">.github/workflows/build-android-apk.yml</span>) or locally:
              </p>
              <code className="block px-3 py-2 rounded-lg bg-white dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] font-mono text-xs sm:text-sm text-[#09090B] dark:text-[#FAFAFA] overflow-x-auto">
                ./scripts/build-signed-apk.sh
              </code>
              <p className="text-xs leading-relaxed">
                Drop the APK at <span className="font-mono">public/downloads/vex-ai.apk</span> or set <span className="font-mono">VEX_APK_DOWNLOAD_URL</span> to your direct APK link to turn on the <strong>Direct Download VEX AI (.apk)</strong> button automatically.
              </p>
            </div>
          </details>
        )}

        {downloadStarted && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-[#166A35]/30 bg-[#166A35]/10 px-4 py-3 flex items-start gap-2.5 text-base md:text-sm text-[#166A35] dark:text-[#72C792]"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-snug">
              Verified APK download complete. Open <strong>{apkFileName}</strong> from your Files app to install.
            </p>
          </div>
        )}
      </section>

      {/* Permanent How to install section */}
      <section
        aria-labelledby="how-to-install-heading"
        className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-4 sm:p-6 space-y-3"
      >
        <h2
          id="how-to-install-heading"
          className="text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]"
        >
          How to install
        </h2>
        <ol className="list-decimal list-inside space-y-2 text-base md:text-sm leading-[1.6] text-[#09090B] dark:text-[#FAFAFA]">
          <li>
            On Android, open VEX AI in Chrome (tap <strong>Open in Browser to Install</strong> if you are in a preview frame), then tap <strong>Install App</strong> or Chrome&apos;s <strong>⋮ → Add to Home screen</strong>.
          </li>
          <li>
            On iPhone or iPad, open VEX AI in Safari, tap <strong>Share</strong>, and choose <strong>Add to Home Screen</strong>.
          </li>
          <li>
            Launch the VEX AI icon from your home screen for full-screen VEX AI chat, Link Finder, Code Generator, and Code Words.
          </li>
        </ol>
      </section>
    </main>
  );
}
