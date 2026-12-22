import { ExternalLink, ShieldAlert } from 'lucide-react';
import { getBrowserLaunchUrl } from '../lib/runtimeOrigin.ts';

interface HostedAccessNoticeProps {
  visible: boolean;
  reason?: string | null;
}

export function HostedAccessNotice({ visible, reason }: HostedAccessNoticeProps) {
  if (!visible) return null;
  const hostedUrl = getBrowserLaunchUrl();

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
              Required sign-in cookie unavailable on this URL
            </p>
            <p className="text-sm leading-relaxed text-[#52525B] dark:text-[#A1A1AA]">
              {reason?.trim() ||
                'Your browser blocked session cookies because this page was opened from a local file or Downloads folder instead of a secure HTTPS address. Open the hosted app in your browser to continue.'}
            </p>
          </div>
        </div>

        <a
          href={hostedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-text)]"
        >
          <span>Open in browser</span>
          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}
