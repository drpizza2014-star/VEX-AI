import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Check,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { AuthUser, SubscriptionStatus } from '../types/crust.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';

interface SubscriptionStatusResponse {
  authenticated: boolean;
  plan: 'free' | 'budget' | 'pro';
  hasProAccess: boolean;
  subscriptionStatus: SubscriptionStatus;
  subscriptionRenewsAt: string | null;
  subscriptionCancelAtPeriodEnd: boolean;
  billingInterval: 'month' | 'year' | null;
  paymentProvider: 'stripe' | 'admin' | null;
  checkoutConfigured: boolean;
  portalConfigured: boolean;
  monthlyAvailable: boolean;
  yearlyAvailable: boolean;
  user?: AuthUser | null;
}

interface VexProViewProps {
  currentUser: AuthUser | null;
  authToken?: string | null;
  onUserUpdated: (user: AuthUser) => void;
  onOpenAuth: (mode?: 'signup' | 'login') => void;
  onBackToChat: () => void;
}

function formatRenewalDate(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export function VexProView({
  currentUser,
  authToken = null,
  onUserUpdated,
  onOpenAuth,
  onBackToChat,
}: VexProViewProps) {
  const [interval, setInterval] = useState<'month' | 'year'>('month');
  const [statusData, setStatusData] = useState<SubscriptionStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [portalBusy, setPortalBusy] = useState(false);
  const [verifyingSession, setVerifyingSession] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error' | 'info'; message: string } | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch(apiUrl('/api/subscription/status'), {
        credentials: 'include',
        headers: crustAuthHeaders(
          authToken ? { Authorization: `Bearer ${authToken}` } : undefined
        ),
      });
      if (!res.ok) return;
      const data = (await res.json()) as SubscriptionStatusResponse;
      setStatusData(data);
      if (data.user) {
        onUserUpdated(data.user);
      }
    } catch {
      // Keep UI responsive offline
    } finally {
      setLoadingStatus(false);
    }
  }, [authToken, onUserUpdated]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus, currentUser?.id]);

  // Verify completed Stripe checkout session on return URL (?pro_checkout=success&session_id=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const checkoutState = url.searchParams.get('pro_checkout');
    const sessionId = url.searchParams.get('session_id');
    if (!checkoutState) return;

    if (checkoutState === 'cancelled') {
      setNotice({
        kind: 'info',
        message: 'Checkout was cancelled. Your account remains on its current plan.',
      });
      url.searchParams.delete('pro_checkout');
      window.history.replaceState(null, '', url.pathname + url.search);
      return;
    }

    if (checkoutState === 'success' && sessionId && currentUser) {
      setVerifyingSession(true);
      void fetch(apiUrl('/api/subscription/verify-session'), {
        method: 'POST',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({ sessionId }),
      })
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as SubscriptionStatusResponse & {
            error?: string;
          };
          if (!res.ok) {
            setNotice({
              kind: 'error',
              message: data.error || 'Could not verify payment session.',
            });
            return;
          }
          setStatusData(data);
          if (data.user) onUserUpdated(data.user);
          setNotice({
            kind: 'success',
            message: 'Payment verified. VEX Pro and VEX Turbo are now unlocked on your account.',
          });
        })
        .catch(() => {
          setNotice({
            kind: 'error',
            message: 'Network error while verifying your payment. Refresh to retry.',
          });
        })
        .finally(() => {
          setVerifyingSession(false);
          url.searchParams.delete('pro_checkout');
          url.searchParams.delete('session_id');
          window.history.replaceState(null, '', url.pathname + url.search);
        });
    }
  }, [authToken, currentUser, onUserUpdated]);

  const handleStartCheckout = async () => {
    setNotice(null);
    if (!currentUser) {
      onOpenAuth('signup');
      return;
    }
    if (currentUser.emailVerified === false) {
      setNotice({
        kind: 'info',
        message: 'Please verify your email address before upgrading to VEX Pro.',
      });
      onOpenAuth('signup');
      return;
    }

    setCheckoutBusy(true);
    try {
      const res = await fetch(apiUrl('/api/subscription/checkout'), {
        method: 'POST',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({ interval }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        checkoutUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.checkoutUrl) {
        setNotice({
          kind: 'error',
          message: data.error || 'Could not start Stripe Checkout.',
        });
        return;
      }
      window.location.assign(data.checkoutUrl);
    } catch {
      setNotice({
        kind: 'error',
        message: 'Network error while connecting to checkout.',
      });
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleOpenBillingPortal = async () => {
    setNotice(null);
    setPortalBusy(true);
    try {
      const res = await fetch(apiUrl('/api/subscription/portal'), {
        method: 'POST',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        portalUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.portalUrl) {
        setNotice({
          kind: 'error',
          message: data.error || 'Billing portal is unavailable right now.',
        });
        return;
      }
      window.location.assign(data.portalUrl);
    } catch {
      setNotice({
        kind: 'error',
        message: 'Network error while opening the billing portal.',
      });
    } finally {
      setPortalBusy(false);
    }
  };

  const hasPro = Boolean(statusData?.hasProAccess || currentUser?.plan === 'pro');
  const subStatus: SubscriptionStatus =
    statusData?.subscriptionStatus ??
    currentUser?.subscriptionStatus ??
    (currentUser?.plan === 'pro' ? 'active' : 'inactive');
  const renewsAt = statusData?.subscriptionRenewsAt ?? currentUser?.subscriptionRenewsAt ?? null;
  const cancelAtEnd = Boolean(
    statusData?.subscriptionCancelAtPeriodEnd ?? currentUser?.subscriptionCancelAtPeriodEnd
  );

  const proPrice = interval === 'year' ? '$15' : '$19';
  const proBillingNote =
    interval === 'year' ? 'Billed annually ($180/yr · Save 21%)' : 'Billed monthly · Cancel anytime';

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-[#09090B] text-zinc-100 py-8 sm:py-12 px-4 sm:px-6">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Hero */}
        <section className="text-center space-y-4">
          <div className="inline-flex items-center gap-2 rounded-xl border border-[#22C55E]/30 bg-[#22C55E]/10 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-[#4ADE80]">
            <Crown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>VEX Pro Membership</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
            Unlock <span className="text-[#4ADE80]">VEX Turbo</span> &amp; Dedicated Pro Compute
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto leading-relaxed">
            Your AI. Your intelligence. Your VEX. Upgrade for exclusive server-verified access to VEX Turbo, a separate Pro quota pool, and priority generation throughput.
          </p>

          {/* Interval Toggle */}
          <div className="inline-flex items-center rounded-xl border border-zinc-800 bg-[#111113] p-1">
            <button
              type="button"
              onClick={() => setInterval('month')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                interval === 'month'
                  ? 'bg-[#22C55E] text-[#052E16]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setInterval('year')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                interval === 'year'
                  ? 'bg-[#22C55E] text-[#052E16]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <span>Annual</span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                  interval === 'year'
                    ? 'bg-[#052E16]/15 text-[#052E16]'
                    : 'bg-[#22C55E]/15 text-[#4ADE80]'
                }`}
              >
                -21%
              </span>
            </button>
          </div>
        </section>

        {/* Live Verification / Alert Notice */}
        {(verifyingSession || notice) && (
          <div
            role="status"
            className={`rounded-2xl border p-4 flex items-start gap-3 text-sm ${
              verifyingSession
                ? 'border-[#22C55E]/40 bg-[#111113] text-zinc-200'
                : notice?.kind === 'success'
                ? 'border-[#22C55E]/40 bg-[#22C55E]/10 text-[#86EFAC]'
                : notice?.kind === 'error'
                ? 'border-red-500/40 bg-red-950/30 text-red-200'
                : 'border-zinc-700 bg-[#111113] text-zinc-200'
            }`}
          >
            {verifyingSession ? (
              <Loader2 className="w-4 h-4 text-[#4ADE80] animate-spin shrink-0 mt-0.5" />
            ) : notice?.kind === 'success' ? (
              <ShieldCheck className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">
              {verifyingSession
                ? 'Verifying completed payment with Stripe...'
                : notice?.message}
            </span>
          </div>
        )}

        {/* Current Subscription Status Banner */}
        <section className="rounded-2xl border border-zinc-800 bg-[#111113] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.06em] text-zinc-400">
                Current Subscription
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                  hasPro
                    ? 'bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/40'
                    : 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                }`}
              >
                {hasPro ? 'VEX Pro · ' + subStatus : 'VEX Free'}
              </span>
            </div>
            <p className="text-sm text-zinc-200">
              {!currentUser
                ? 'Sign in with your VEX AI account to subscribe or sync your membership status.'
                : hasPro
                ? cancelAtEnd
                  ? `Active until period end on ${formatRenewalDate(renewsAt)}.`
                  : renewsAt
                  ? `Active · Renews on ${formatRenewalDate(renewsAt)}.`
                  : 'Active · VEX Turbo is unlocked on your account.'
                : 'You are on VEX Free. VEX Flash and VEX Intelligence are ready to use.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {loadingStatus ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Checking status
              </span>
            ) : !currentUser ? (
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                className="min-h-[42px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                Sign in / Create Account
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : statusData?.portalConfigured ? (
              <button
                type="button"
                disabled={portalBusy}
                onClick={() => void handleOpenBillingPortal()}
                className="min-h-[42px] px-4 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {portalBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CreditCard className="w-3.5 h-3.5 text-[#4ADE80]" />
                )}
                Manage Billing
                <ExternalLink className="w-3 h-3 opacity-70" />
              </button>
            ) : hasPro ? (
              <button
                type="button"
                onClick={onBackToChat}
                className="min-h-[42px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                Open VEX Turbo in Chat
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>
        </section>

        {/* Plan Comparison Cards */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Free Tier Card */}
          <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-6 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">VEX Free</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Everyday speed &amp; deep structured reasoning
                  </p>
                </div>
                <span className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                  Free
                </span>
              </div>

              <div className="flex items-baseline gap-1.5">
                <span className="text-4xl font-bold text-white tabular-nums">$0</span>
                <span className="text-xs text-zinc-400">/ month</span>
              </div>

              <ul className="space-y-2.5 text-sm text-zinc-200 pt-2 border-t border-zinc-800/80">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white">VEX Flash</strong> (FAST) — ultra-fast responses
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white">VEX Intelligence</strong> (REASONING) — multi-step logic &amp; code
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <span>VEX Drive file manager, ZIP Fixer, Error Fixer &amp; Templates</span>
                </li>
                <li className="flex items-start gap-2.5 text-zinc-500">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>VEX Turbo (PRO) locked until Pro subscription is active</span>
                </li>
              </ul>
            </div>

            <button
              type="button"
              onClick={onBackToChat}
              className="w-full min-h-[46px] rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-sm font-semibold text-white cursor-pointer transition-colors"
            >
              {!hasPro && currentUser ? 'Current Plan · Continue Free' : 'Continue to Chat'}
            </button>
          </div>

          {/* VEX Pro Card */}
          <div className="relative rounded-2xl border-2 border-[#22C55E] bg-[#111113] p-6 flex flex-col justify-between gap-6 shadow-[0_0_32px_rgba(34,197,94,0.12)]">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-xl font-bold text-white">VEX Pro</h2>
                    <span className="rounded-md bg-[#22C55E] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#052E16]">
                      PRO
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Peak throughput &amp; dedicated Pro compute
                  </p>
                </div>
                <Zap className="w-5 h-5 text-[#4ADE80] shrink-0" aria-hidden="true" />
              </div>

              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-bold text-white tabular-nums">{proPrice}</span>
                  <span className="text-xs text-zinc-400">/ month</span>
                </div>
                <p className="text-xs text-[#4ADE80] mt-1">{proBillingNote}</p>
              </div>

              <ul className="space-y-2.5 text-sm text-zinc-200 pt-2 border-t border-zinc-800/80">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-white">VEX Turbo (PRO)</strong> exclusive high-throughput model unlocked
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <span>Dedicated Pro-only quota allocation separate from Free limits</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <span>Full VEX Flash &amp; VEX Intelligence access included</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                  <span>Backend-verified billing portal &amp; instant renewal management</span>
                </li>
              </ul>
            </div>

            {hasPro ? (
              <div className="space-y-2">
                <div className="w-full min-h-[46px] rounded-xl bg-[#22C55E]/15 border border-[#22C55E]/40 text-sm font-semibold text-[#4ADE80] inline-flex items-center justify-center gap-2">
                  <Sparkles className="w-4 h-4" />
                  Active Pro Subscription
                </div>
                {renewsAt && (
                  <p className="text-[11px] text-center text-zinc-400 inline-flex items-center justify-center gap-1.5 w-full">
                    <CalendarClock className="w-3.5 h-3.5 text-[#4ADE80]" />
                    {cancelAtEnd ? 'Ends on ' : 'Next renewal: '}
                    {formatRenewalDate(renewsAt)}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={checkoutBusy}
                  onClick={() => void handleStartCheckout()}
                  className="w-full min-h-[48px] rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {checkoutBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Redirecting to Checkout…</span>
                    </>
                  ) : !currentUser ? (
                    <>
                      <span>Sign in to Upgrade</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  ) : (
                    <>
                      <Crown className="w-4 h-4" />
                      <span>Upgrade to VEX Pro</span>
                    </>
                  )}
                </button>
                {statusData && !statusData.checkoutConfigured && (
                  <p className="text-[11px] text-zinc-400 text-center leading-relaxed">
                    Secure checkout activates once server billing keys are configured.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Security Assurance Footer */}
        <section className="rounded-2xl border border-zinc-800/80 bg-[#111113]/60 px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#4ADE80] shrink-0" />
            <span>
              All Pro entitlements and VEX Turbo model calls are cryptographically verified on the VEX AI server before execution.
            </span>
          </div>
          <span className="font-medium text-zinc-300">Your AI. Your intelligence. Your VEX.</span>
        </section>
      </div>
    </div>
  );
}
