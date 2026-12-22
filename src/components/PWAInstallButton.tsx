import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
  allowWhenInstalled?: boolean;
}

export function PWAInstallButton({
  compact = false,
  allowWhenInstalled = false,
}: PWAInstallButtonProps) {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isEmbedded,
    isLocalContext,
    hostedUrl,
    installUrl,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const isInAppWebView =
    typeof navigator !== 'undefined' && /;\s*wv\)/i.test(navigator.userAgent || '');

  if (isInstalled && !allowWhenInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'min-h-[48px] md:min-h-[44px] px-4 md:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA] text-sm md:text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer'
            : 'min-h-[48px] md:min-h-[44px] w-full sm:w-auto px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors'
        }
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Install App' : 'Add VEX AI to Home Screen'}</span>
      </button>
    );
  }

  if (isEmbedded || isLocalContext || isInAppWebView) {
    return (
      <a
        href={installUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={
          compact
            ? 'min-h-[48px] md:min-h-[44px] px-4 md:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-[#09090B] dark:text-[#FAFAFA] text-sm md:text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap'
            : 'min-h-[48px] md:min-h-[44px] w-full sm:w-auto px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors'
        }
      >
        <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Open App' : 'Open in Chrome to Install'}</span>
      </a>
    );
  }

  if (compact) {
    return null;
  }

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(hostedUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore clipboard permissions
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="min-h-[48px] md:min-h-[44px] w-full sm:w-auto px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-colors"
      >
        <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{isIOS ? 'Add to iPhone / iPad Home Screen' : 'Add VEX AI to Home Screen'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="w-full max-w-none md:max-w-[720px] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-4 sm:p-5 space-y-3 shadow-xl">
            <h3
              id="pwa-install-guide-title"
              className="font-display text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]"
            >
              {isIOS ? 'Install on iPhone / iPad' : 'Install on Android / Chrome'}
            </h3>
            {isIOS ? (
              <ol className="list-decimal list-inside space-y-1.5 text-base md:text-sm text-[#52525B] dark:text-[#A1A1AA]">
                <li>
                  Tap the <strong>Share</strong> button in Safari.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to launch VEX AI full-screen.
                </li>
              </ol>
            ) : (
              <ol className="list-decimal list-inside space-y-1.5 text-base md:text-sm text-[#52525B] dark:text-[#A1A1AA]">
                <li>
                  Make sure this page is open directly in {isAndroid ? 'Chrome' : 'Chrome or Edge'} (not a downloaded file or in-app preview).
                </li>
                <li>
                  Tap the browser menu (<strong>⋮</strong>) and choose <strong>Add to Home screen</strong> or <strong>Install app</strong>.
                </li>
                <li>Confirm to add VEX AI directly to your home screen with full login cookie support.</li>
              </ol>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="min-h-[48px] md:min-h-[44px] flex-1 px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#09090B] dark:text-[#FAFAFA] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 shrink-0 text-[#166A35]" aria-hidden="true" />
                    <span>Link copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Copy app link</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[48px] md:min-h-[44px] flex-1 px-4 rounded-xl bg-[#09090B] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#09090B] text-sm font-semibold cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
