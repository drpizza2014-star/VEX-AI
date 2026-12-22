import React from 'react';
import { Copy, Check, ExternalLink, RefreshCw, ShieldAlert } from 'lucide-react';
import { APP_VERSION, APP_VERSION_CODE } from '../config/appVersion.ts';
import {
  copyTextToClipboard,
  formatLoadFailureDetailsText,
  reportClientLoadFailure,
} from '../lib/resilientLoad.ts';
import { apiUrl, getBrowserLaunchUrl } from '../lib/runtimeOrigin.ts';

interface AppErrorBoundaryState {
  error: Error | null;
  errorTime: string;
  showDetails: boolean;
  copied: boolean;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = {
    error: null,
    errorTime: '',
    showDetails: false,
    copied: false,
  };

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      error,
      errorTime: new Date().toISOString(),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const nowIso = this.state.errorTime || new Date().toISOString();
    console.error('[VEX AI] Uncaught UI error:', error, info.componentStack);
    reportClientLoadFailure({
      url: typeof window !== 'undefined' ? window.location.href : '',
      status: 'network error',
      reasonKind: 'ui_error',
      time: nowIso,
      source: 'error_boundary',
      detail: error?.message || 'Uncaught UI error',
      reportEndpoint: apiUrl('/api/client-load-error'),
    });
  }

  render(): React.ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const hostedUrl = getBrowserLaunchUrl();
    const detailsText = formatLoadFailureDetailsText({
      url: typeof window !== 'undefined' ? window.location.href : hostedUrl,
      status: 'network error',
      errorMessage: this.state.error.message || 'Uncaught UI error',
      time: this.state.errorTime || new Date().toISOString(),
      versionName: APP_VERSION,
      versionCode: APP_VERSION_CODE,
    });

    return (
      <div
        role="alert"
        className="min-h-[100dvh] w-full bg-[#FFFFFF] dark:bg-[#09090B] text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center p-4"
      >
        <div className="w-full max-w-[720px] rounded-2xl border border-[#962B27]/35 bg-[#FFFFFF] dark:bg-[#111113] p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <ShieldAlert
              className="w-5 h-5 text-[#962B27] dark:text-[#F2B8B5] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1.5 min-w-0">
              <h1 className="font-display text-lg font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                VEX AI could not load
              </h1>
              <p className="text-base sm:text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed break-words">
                {typeof navigator !== 'undefined' && navigator.onLine === false
                  ? 'No internet connection'
                  : 'VEX AI could not load. Check your connection and try again.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] flex-1 px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Reload</span>
            </button>
            <a
              href={hostedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] flex-1 px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center justify-center gap-2 transition-colors"
            >
              <span>Open in browser</span>
              <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
            </a>
            <button
              type="button"
              aria-expanded={this.state.showDetails}
              onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
              className="min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center justify-center cursor-pointer transition-colors"
            >
              Details
            </button>
          </div>

          {this.state.showDetails && (
            <div className="space-y-2 pt-1">
              <textarea
                readOnly
                rows={5}
                aria-label="Error details"
                value={detailsText}
                className="w-full rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] px-3 py-2 text-xs font-mono leading-relaxed text-[#09090B] dark:text-[#FAFAFA] resize-y focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  void copyTextToClipboard(detailsText).then((ok) => {
                    if (!ok) return;
                    this.setState({ copied: true });
                    window.setTimeout(() => this.setState({ copied: false }), 2000);
                  });
                }}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                {this.state.copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
}
