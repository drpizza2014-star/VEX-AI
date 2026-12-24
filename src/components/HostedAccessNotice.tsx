import { ExternalLink, ShieldAlert } from 'lucide-react';
import { getBrowserLaunchUrl, shouldShowOpenInBrowserLink } from '../lib/runtimeOrigin.ts';

interface HostedAccessNoticeProps {
  visible: boolean;
  reason?: string | null;
}

export function HostedAccessNotice({ visible, reason }: HostedAccessNoticeProps) {
  if (!visible) return null;
  const hostedUrl = getBrowserLaunchUrl();
  const showOpenInBrowser = shouldShowOpenInBrowserLink();

  return (
    <div role="alert" className="app-container pt-3">
      <div className="rounded-2xl border border-[#962B27]/35 bg-[#FFFFFF] dark:bg-[#111113] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <ShieldAlert
            className="w-5 h-5 text-[#962B27] dark:text-[#F2B8B5] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-1 text-base md:text-sm text-[#09090B] dark:text-[#FAFAFA]">
            <p className="font-semibold">
              Required sign-in cookies are unavailable
            </p>
            <p className="text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
              {reason?.trim() ||
                (showOpenInBrowser
                  ? 'Your browser blocked session cookies on this page. Open the hosted HTTPS app in your browser to sign in.'
                  : 'Cookies or site data are disabled in your browser settings, so sign-in sessions cannot be saved here. Enable cookies for this site and reload.')}
            </p>
          </div>
        </div>

        {showOpenInBrowser && (
          <a
            href={hostedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-text)]"
          >
            <span>Open in browser</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  );
}
