import { useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Check,
  Clock,
  Coins,
  Cpu,
  Info,
  Lock,
  LogOut,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { motion } from 'motion/react';
import { LiveStatusBadge } from './LiveStatusBadge.tsx';
import { OpenAiKeyManagerCard } from './OpenAiKeyManagerCard.tsx';
import { getCrustModelOption, hasPlanAccess } from '../config/bakeryConfig.ts';
import { APP_VERSION, APP_VERSION_CODE } from '../config/appVersion.ts';
import {
  AI_PROVIDERS,
  DEFAULT_AI_PROVIDER_PREFS,
  SPEED_MODE_OPTIONS,
  resolveThinkingLevelForProvider,
  type AiProviderPrefs,
} from '../config/aiProviders.ts';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PRIVACY_SETTINGS,
  isValidUsernameFormat,
} from '../config/socialConfig.ts';
import { HOURLY_GRANT_ENABLED } from '../config/tokenGrantsConfig.ts';
import { useSettings } from '../context/SettingsContext.tsx';
import { ACCENT_OPTIONS } from '../data/presets.ts';
import { apiUrl } from '../lib/runtimeOrigin.ts';
import {
  INSTANT_TRANSITION,
  PRESS_SCALE,
  REDUCED_MOTION_TRANSITION,
  SPRING_MICRO,
  SPRING_NAVIGATION,
} from '../motion/motionTokens.ts';
import type {
  ActiveTab,
  AppearanceMode,
  AuthUser,
  CrustModelId,
  FriendRequestPolicy,
  GlassIntensity,
  MotionMode,
  NotificationSettings,
  PrivacySettings,
  TextSizeMode,
  TokenBalanceInfo,
  UsernameSearchPolicy,
} from '../types/crust.ts';
import {
  MASCOT_PREF_CHANGED_EVENT,
  readShowMascotPreference,
  writeShowMascotPreference,
} from '../config/mascotConfig.ts';
import { ModelPicker } from './ModelPicker.tsx';

function formatTokenCount(count: number): string {
  return Math.max(0, Math.floor(count)).toLocaleString('en-US');
}

function formatDateLabel(iso: string | null): string {
  if (!iso) return '—';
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

interface SettingsViewProps {
  currentUser?: AuthUser | null;
  authToken?: string | null;
  tokenBalance?: TokenBalanceInfo | null;
  selectedModelId?: CrustModelId;
  isUpdatingModel?: boolean;
  modelSelectionError?: string | null;
  onSelectModel?: (modelId: CrustModelId) => void;
  onUserUpdated?: (user: AuthUser) => void;
  onNavigate?: (tab: ActiveTab) => void;
  onOpenAuth?: (mode?: 'signup' | 'login') => void;
  onSignOut?: () => void;
  aiProviderPrefs?: AiProviderPrefs;
  onChangeAiProviderPrefs?: (next: AiProviderPrefs) => void;
  threadCount?: number;
  messageCount?: number;
  onClearAllThreads?: () => void;
  isAdmin?: boolean;
  onOpenAiUpdated?: () => void;
}

const APPEARANCE_OPTIONS: Array<{ id: AppearanceMode; label: string }> = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const GLASS_OPTIONS: Array<{ id: GlassIntensity; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'reduced', label: 'Reduced' },
];

const MOTION_OPTIONS: Array<{ id: MotionMode; label: string }> = [
  { id: 'system', label: 'Follow system' },
  { id: 'reduce', label: 'Reduce' },
  { id: 'off', label: 'Off' },
];

const TEXT_SIZE_OPTIONS: Array<{ id: TextSizeMode; label: string }> = [
  { id: 'default', label: 'Default' },
  { id: 'large', label: 'Large' },
  { id: 'xlarge', label: 'Extra Large' },
  { id: 'axl', label: 'Accessibility XL' },
];

export function SettingsView({
  currentUser = null,
  authToken = null,
  tokenBalance = null,
  selectedModelId = 'crust-nova-free',
  isUpdatingModel = false,
  modelSelectionError = null,
  onSelectModel,
  onUserUpdated,
  onNavigate,
  onOpenAuth,
  onSignOut,
  aiProviderPrefs = DEFAULT_AI_PROVIDER_PREFS,
  onChangeAiProviderPrefs,
  threadCount = 0,
  messageCount = 0,
  onClearAllThreads,
  isAdmin = false,
  onOpenAiUpdated,
}: SettingsViewProps) {
  const {
    settings,
    resolvedDark,
    effectiveMotion,
    setAppearance,
    setGlassIntensity,
    setMotion,
    setTextSize,
    setAccentColor,
    setIncreaseContrast,
  } = useSettings();

  const [usernameInput, setUsernameInput] = useState(currentUser?.username ?? '');
  const [usernameSaving, setUsernameSaving] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameNotice, setUsernameNotice] = useState<string | null>(null);

  const [notifSettings, setNotifSettings] = useState<NotificationSettings>(
    () => currentUser?.notificationSettings ?? DEFAULT_NOTIFICATION_SETTINGS
  );
  const [notifSaving, setNotifSaving] = useState(false);
  const [notifMessage, setNotifMessage] = useState<string | null>(null);
  const [notifError, setNotifError] = useState<string | null>(null);

  const [privacySettings, setPrivacySettings] = useState<PrivacySettings>(
    () => currentUser?.privacySettings ?? DEFAULT_PRIVACY_SETTINGS
  );
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyMessage, setPrivacyMessage] = useState<string | null>(null);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [showMascot, setShowMascot] = useState<boolean>(() => readShowMascotPreference());
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [historyClearedNotice, setHistoryClearedNotice] = useState(false);
  const [providerAvailability, setProviderAvailability] = useState<{
    heliumAvailable: boolean;
    geminiAvailable: boolean;
    openaiAvailable: boolean;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch(apiUrl('/api/health'), { cache: 'no-store' })
      .then((res) => res.json())
      .then((data: {
        providers?: {
          heliumAvailable?: boolean;
          geminiAvailable?: boolean;
          openaiAvailable?: boolean;
        };
        checks?: {
          geminiKey?: string;
          openaiKey?: string;
        };
      }) => {
        if (!active) return;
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
        setProviderAvailability({
          heliumAvailable: Boolean(heliumOk),
          geminiAvailable: Boolean(geminiOk),
          openaiAvailable: Boolean(openaiOk),
        });
      })
      .catch(() => {
        if (!active) return;
        setProviderAvailability(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const syncMascot = () => {
      setShowMascot(readShowMascotPreference());
    };
    const onCustomMascot = (e: Event) => {
      const custom = e as CustomEvent<{ show?: boolean }>;
      if (typeof custom.detail?.show === 'boolean') {
        setShowMascot(custom.detail.show);
      } else {
        syncMascot();
      }
    };
    window.addEventListener(MASCOT_PREF_CHANGED_EVENT, onCustomMascot);
    window.addEventListener('storage', syncMascot);
    return () => {
      window.removeEventListener(MASCOT_PREF_CHANGED_EVENT, onCustomMascot);
      window.removeEventListener('storage', syncMascot);
    };
  }, []);

  useEffect(() => {
    setUsernameInput(currentUser?.username ?? '');
    if (currentUser?.notificationSettings) {
      setNotifSettings(currentUser.notificationSettings);
    }
    if (currentUser?.privacySettings) {
      setPrivacySettings(currentUser.privacySettings);
    }
  }, [
    currentUser?.id,
    currentUser?.username,
    currentUser?.notificationSettings,
    currentUser?.privacySettings,
  ]);

  const buildAuthHeaders = (): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  };

  const handleSaveUsername = async () => {
    if (!currentUser) return;
    setUsernameError(null);
    setUsernameNotice(null);
    const cleaned = usernameInput.trim().toLowerCase().replace(/^@+/, '');
    if (!isValidUsernameFormat(cleaned)) {
      setUsernameError('Use 3–20 lowercase letters, numbers, or underscores only.');
      return;
    }
    setUsernameSaving(true);
    try {
      const res = await fetch(apiUrl('/api/auth/username'), {
        method: 'PUT',
        credentials: 'include',
        headers: buildAuthHeaders(),
        body: JSON.stringify({ username: cleaned }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        user?: AuthUser;
      };
      if (!res.ok || !data.ok || !data.user) {
        setUsernameError(data.error || 'Could not update username.');
        return;
      }
      onUserUpdated?.(data.user);
      setUsernameInput(data.user.username);
      setUsernameNotice(`Saved @${data.user.username}`);
    } catch {
      setUsernameError('Network error while saving username.');
    } finally {
      setUsernameSaving(false);
    }
  };

  const handleUpdateNotifications = async (next: NotificationSettings) => {
    if (!currentUser) return;
    setNotifSettings(next);
    setNotifSaving(true);
    setNotifMessage(null);
    setNotifError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/notification-settings'), {
        method: 'PUT',
        credentials: 'include',
        headers: buildAuthHeaders(),
        body: JSON.stringify(next),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        notificationSettings?: NotificationSettings;
        user?: AuthUser;
      };
      if (!res.ok || !data.ok) {
        setNotifError(data.error || 'Could not save notification preferences.');
        return;
      }
      if (data.notificationSettings) setNotifSettings(data.notificationSettings);
      if (data.user) onUserUpdated?.(data.user);
      setNotifMessage('Notification preferences saved.');
    } catch {
      setNotifError('Network error while saving notification preferences.');
    } finally {
      setNotifSaving(false);
    }
  };

  const handleUpdatePrivacy = async (next: PrivacySettings) => {
    if (!currentUser) return;
    setPrivacySettings(next);
    setPrivacySaving(true);
    setPrivacyMessage(null);
    setPrivacyError(null);
    try {
      const res = await fetch(apiUrl('/api/auth/privacy-settings'), {
        method: 'PUT',
        credentials: 'include',
        headers: buildAuthHeaders(),
        body: JSON.stringify(next),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        privacySettings?: PrivacySettings;
        user?: AuthUser;
      };
      if (!res.ok || !data.ok) {
        setPrivacyError(data.error || 'Could not save privacy settings.');
        return;
      }
      if (data.privacySettings) setPrivacySettings(data.privacySettings);
      if (data.user) onUserUpdated?.(data.user);
      setPrivacyMessage('Privacy settings saved.');
    } catch {
      setPrivacyError('Network error while saving privacy settings.');
    } finally {
      setPrivacySaving(false);
    }
  };

  const isFullMotion = effectiveMotion === 'full';
  const indicatorTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_NAVIGATION
      : REDUCED_MOTION_TRANSITION;
  const microTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_MICRO
      : REDUCED_MOTION_TRANSITION;

  return (
    <main className="app-container pt-4 pb-28 md:pb-12 space-y-6">
      <div className="md:max-w-[68ch]">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold leading-[1.25] tracking-tight text-[#141413] dark:text-[#FAFAFA] [text-wrap:balance]">
          Settings
        </h1>
        <p className="mt-1.5 text-base md:text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA]">
          Manage your account token balance and customize appearance, glass, motion, and typography preferences.
        </p>
      </div>

      {/* Group 0: Account & Token Balance */}
      <section aria-labelledby="settings-account-heading" className="space-y-3">
        <h2
          id="settings-account-heading"
          className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA]"
        >
          Account &amp; Token Balance
        </h2>

        <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
          {!currentUser ? (
            <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0 w-full sm:w-auto sm:flex-1 space-y-1">
                <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                  Create a free account to chat.
                </div>
                <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] md:max-w-[60ch]">
                  Verify your email for 100,000 extra tokens (valid for 30 days).
                </p>
              </div>
              {onOpenAuth && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-sm font-medium text-[#141413] dark:text-[#FAFAFA] cursor-pointer whitespace-nowrap"
                  >
                    Sign in
                  </button>
                  <motion.button
                    type="button"
                    whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                    transition={microTransition}
                    onClick={() => onOpenAuth('signup')}
                    className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Create free account</span>
                  </motion.button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 w-full sm:w-auto sm:flex-1">
                  <div className="text-base font-medium text-[#141413] dark:text-[#FAFAFA] truncate">
                    {currentUser.name}
                  </div>
                  <div className="text-sm text-[#52525B] dark:text-[#A1A1AA] truncate">
                    {currentUser.email} · {currentUser.emailVerified ? 'Verified email' : 'Unverified email'} · {getCrustModelOption(selectedModelId).headerLabel}
                  </div>
                </div>
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-sm font-medium text-[#141413] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                )}
              </div>

              {tokenBalance && (
                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA]">
                      <Coins className="w-4 h-4 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                      <span>Remaining balance</span>
                    </div>
                    <span className="font-mono text-lg font-semibold tabular-nums text-[#141413] dark:text-[#FAFAFA]">
                      {formatTokenCount(tokenBalance.totalRemaining)} tokens
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#141413] dark:text-[#FAFAFA]">
                          Verified Gmail bonus
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#141413] dark:text-[#FAFAFA]">
                          {formatTokenCount(tokenBalance.bonusRemaining)}
                          {tokenBalance.bonusTotal > 0
                            ? ` / ${formatTokenCount(tokenBalance.bonusTotal)}`
                            : ''}
                        </span>
                      </div>
                      <p className="text-[#52525B] dark:text-[#A1A1AA]">
                        {tokenBalance.bonusStatus === 'active'
                          ? `Used first · Expires ${formatDateLabel(tokenBalance.bonusExpiresAt)}`
                          : tokenBalance.bonusStatus === 'held_for_review'
                          ? 'Held for manual review due to automated activity checks.'
                          : tokenBalance.bonusStatus === 'expired'
                          ? `Expired on ${formatDateLabel(tokenBalance.bonusExpiresAt)}`
                          : tokenBalance.bonusStatus === 'exhausted'
                          ? 'All 100,000 bonus tokens used.'
                          : 'Sign up and verify with Gmail to receive 100,000 bonus tokens.'}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] p-4 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#141413] dark:text-[#FAFAFA]">
                          Base allowance
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#141413] dark:text-[#FAFAFA]">
                          {formatTokenCount(tokenBalance.baseRemaining)} / {formatTokenCount(tokenBalance.baseTotal)}
                        </span>
                      </div>
                      <p className="text-[#52525B] dark:text-[#A1A1AA]">
                        Used after bonus tokens · Refreshes {formatDateLabel(tokenBalance.nextAllowanceAt)}
                      </p>
                    </div>
                  </div>

                  {((tokenBalance.hourlyRemaining ?? 0) > 0 || tokenBalance.hourlyExpiresAt || HOURLY_GRANT_ENABLED) && (
                    <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-[#141413] dark:text-[#FAFAFA] inline-flex items-center gap-1.5">
                          <Clock className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                          <span>Hourly token grant</span>
                        </div>
                        <p className="text-[#52525B] dark:text-[#A1A1AA]">
                          {tokenBalance.hourlyExpiresAt
                            ? `Expires ${new Date(tokenBalance.hourlyExpiresAt).toLocaleString()} (expired grants do not count toward balance)`
                            : 'No active hourly grant right now.'}
                        </p>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-[#141413] dark:text-[#FAFAFA]">
                        {formatTokenCount(tokenBalance.hourlyRemaining ?? 0)} tokens
                      </span>
                    </div>
                  )}

                  {tokenBalance.totalRemaining <= 0 && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#962B27]/35 bg-[#962B27]/10 px-4 py-3 flex items-start gap-2 text-sm text-[#962B27] dark:text-[#F2B8B5]"
                    >
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        0 tokens remaining. Your base allowance refreshes on{' '}
                        <strong>{formatDateLabel(tokenBalance.nextAllowanceAt)}</strong>.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Username & Friends Link */}
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex-1 min-w-0 sm:min-w-[200px]">
                    <label
                      htmlFor="settings-username-input"
                      className="block text-sm font-semibold text-[#141413] dark:text-[#FAFAFA] mb-1.5"
                    >
                      Username (for Friends &amp; Direct Messages)
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 flex items-center rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] px-4">
                        <span className="text-base md:text-sm font-mono text-[#52525B] dark:text-[#A1A1AA] mr-1">@</span>
                        <input
                          id="settings-username-input"
                          type="text"
                          maxLength={20}
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value.toLowerCase())}
                          className="w-full min-h-[48px] md:min-h-[44px] bg-transparent text-base md:text-sm font-mono text-[#141413] dark:text-[#FAFAFA] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={usernameSaving}
                        onClick={() => void handleSaveUsername()}
                        className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[#141413] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#141413] text-sm font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {usernameSaving ? 'Saving…' : 'Save'}
                      </button>
                    </div>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('friends')}
                      className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-sm font-semibold text-[#141413] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Users className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                      <span>Open Friends &amp; DMs</span>
                    </button>
                  )}
                </div>
                {usernameError && (
                  <p role="alert" className="text-sm text-[#962B27] dark:text-[#F2B8B5]">
                    {usernameError}
                  </p>
                )}
                {usernameNotice && (
                  <p role="status" className="text-sm text-[#C86A4B] dark:text-[#D97757]">
                    {usernameNotice}
                  </p>
                )}
              </div>
              {currentUser && hasPlanAccess(currentUser.plan, 'budget') && (
                <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-[#141413] dark:text-[#FAFAFA]">
                    VEX Turbo monthly allowance
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[#141413] dark:text-[#FAFAFA]">
                    {formatTokenCount(currentUser.budgetTokensUsed ?? 0)} /{' '}
                    {formatTokenCount(currentUser.budgetTokenCap ?? 50000)} tokens used
                  </span>
                </div>
              )}

              {currentUser && (
                <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#FAFAFA] dark:bg-[#0D0D10]">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#141413] dark:text-[#FAFAFA]">
                      Subscription plan:{' '}
                      <span
                        className={
                          currentUser.plan === 'pro'
                            ? 'text-purple-600 dark:text-purple-300'
                            : 'text-[#B95E40] dark:text-[#D97757]'
                        }
                      >
                        {currentUser.plan === 'pro' ? 'VEX Pro 👑 (₱200/mo)' : 'VEX Free (₱0/mo)'}
                      </span>
                    </div>
                    <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      {currentUser.plan === 'pro' && currentUser.subscriptionRenewsAt
                        ? `${currentUser.subscriptionCancelAtPeriodEnd ? 'Ends' : 'Renews'} ${formatDateLabel(currentUser.subscriptionRenewsAt)}`
                        : 'Upgrade to VEX Pro (₱200/month) to unlock VEX Intelligence, VEX Turbo & more 3D video quota.'}
                    </p>
                  </div>
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate('vex-pro')}
                      className="min-h-[40px] px-3.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap transition-colors"
                    >
                      {currentUser.plan === 'pro' ? 'Manage VEX Pro' : 'Upgrade to VEX Pro'}
                    </button>
                  )}
                </div>
              )}

              {onSelectModel && (
                <div className="p-4">
                  <ModelPicker
                    selectedModelId={selectedModelId}
                    userPlan={currentUser?.plan ?? 'free'}
                    isSignedIn={Boolean(currentUser)}
                    isUpdating={isUpdatingModel}
                    errorMessage={modelSelectionError}
                    onSelectModel={onSelectModel}
                    title="Active model"
                  />
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {currentUser && (
        <>
          {/* Group 0B: Notifications & Do Not Disturb */}
          <section aria-labelledby="settings-notifications-heading" className="space-y-3">
            <h2
              id="settings-notifications-heading"
              className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA] inline-flex items-center gap-1.5"
            >
              <Bell className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <span>Notifications &amp; Do Not Disturb</span>
            </h2>

            <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
              {[
                {
                  key: 'friendRequests' as const,
                  title: 'Friend requests',
                  desc: 'Show notifications when someone sends you a friend request.',
                },
                {
                  key: 'newMessages' as const,
                  title: 'New direct messages',
                  desc: 'Notify when a friend sends you a direct message.',
                },
                {
                  key: 'aiReplyFinished' as const,
                  title: 'AI reply finished',
                  desc: 'Create an alert when an assistant reply completes.',
                },
              ].map((item) => (
                <div key={item.key} className="p-4 flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-medium text-[#141413] dark:text-[#FAFAFA]">
                      {item.title}
                    </div>
                    <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] mt-0.5">{item.desc}</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifSettings[item.key]}
                    aria-label={item.title}
                    disabled={notifSaving}
                    onClick={() =>
                      void handleUpdateNotifications({
                        ...notifSettings,
                        [item.key]: !notifSettings[item.key],
                      })
                    }
                    className={`min-h-[48px] md:min-h-[44px] min-w-[68px] px-2 rounded-full inline-flex items-center cursor-pointer disabled:opacity-50 ${
                      notifSettings[item.key]
                        ? 'bg-[var(--accent-bg)] justify-end'
                        : 'bg-[#E4E4E7] dark:bg-[#27272A] justify-start'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-full bg-[#FFFFFF] shadow-sm block" />
                  </button>
                </div>
              ))}

              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-medium text-[#141413] dark:text-[#FAFAFA]">
                      Do Not Disturb schedule
                    </div>
                    <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                      Silence friend request and message alerts during your quiet hours.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifSettings.doNotDisturb.enabled}
                    aria-label="Enable Do Not Disturb"
                    disabled={notifSaving}
                    onClick={() =>
                      void handleUpdateNotifications({
                        ...notifSettings,
                        doNotDisturb: {
                          ...notifSettings.doNotDisturb,
                          enabled: !notifSettings.doNotDisturb.enabled,
                        },
                      })
                    }
                    className={`min-h-[48px] md:min-h-[44px] min-w-[68px] px-2 rounded-full inline-flex items-center cursor-pointer disabled:opacity-50 ${
                      notifSettings.doNotDisturb.enabled
                        ? 'bg-[var(--accent-bg)] justify-end'
                        : 'bg-[#E4E4E7] dark:bg-[#27272A] justify-start'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-full bg-[#FFFFFF] shadow-sm block" />
                  </button>
                </div>

                {notifSettings.doNotDisturb.enabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label htmlFor="dnd-start" className="block text-sm font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                        Start time (24h HH:MM)
                      </label>
                      <input
                        id="dnd-start"
                        type="time"
                        value={notifSettings.doNotDisturb.startTime}
                        onChange={(e) =>
                          void handleUpdateNotifications({
                            ...notifSettings,
                            doNotDisturb: { ...notifSettings.doNotDisturb, startTime: e.target.value },
                          })
                        }
                        className="w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-base md:text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="dnd-end" className="block text-sm font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1">
                        End time (24h HH:MM)
                      </label>
                      <input
                        id="dnd-end"
                        type="time"
                        value={notifSettings.doNotDisturb.endTime}
                        onChange={(e) =>
                          void handleUpdateNotifications({
                            ...notifSettings,
                            doNotDisturb: { ...notifSettings.doNotDisturb, endTime: e.target.value },
                          })
                        }
                        className="w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-base md:text-sm font-mono"
                      />
                    </div>
                  </div>
                )}

                {notifError && (
                  <p role="alert" className="text-sm text-[#962B27] dark:text-[#F2B8B5]">
                    {notifError}
                  </p>
                )}
                {notifMessage && (
                  <p role="status" className="text-sm text-[#C86A4B] dark:text-[#D97757]">
                    {notifMessage}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Group 0C: Privacy */}
          <section aria-labelledby="settings-privacy-heading" className="space-y-3">
            <h2
              id="settings-privacy-heading"
              className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA] inline-flex items-center gap-1.5"
            >
              <Lock className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <span>Privacy</span>
            </h2>

            <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
              <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                <div className="min-w-0 w-full sm:w-auto sm:flex-1">
                  <label htmlFor="privacy-friend-requests" className="block text-base font-medium text-[#141413] dark:text-[#FAFAFA]">
                    Who can send you friend requests
                  </label>
                  <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                    Control who can invite you by username.
                  </p>
                </div>
                <select
                  id="privacy-friend-requests"
                  disabled={privacySaving}
                  value={privacySettings.friendRequestPolicy}
                  onChange={(e) =>
                    void handleUpdatePrivacy({
                      ...privacySettings,
                      friendRequestPolicy: e.target.value as FriendRequestPolicy,
                    })
                  }
                  className="w-full sm:w-auto min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-base md:text-sm font-medium shrink-0"
                >
                  <option value="everyone">Everyone</option>
                  <option value="friends_of_friends">Friends of friends</option>
                  <option value="nobody">Nobody</option>
                </select>
              </div>

              <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                <div className="min-w-0 w-full sm:w-auto sm:flex-1">
                  <label htmlFor="privacy-username-search" className="block text-base font-medium text-[#141413] dark:text-[#FAFAFA]">
                    Username search visibility
                  </label>
                  <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                    Choose whether partial username matches show your profile or only exact @username matches.
                  </p>
                </div>
                <select
                  id="privacy-username-search"
                  disabled={privacySaving}
                  value={privacySettings.usernameSearchPolicy}
                  onChange={(e) =>
                    void handleUpdatePrivacy({
                      ...privacySettings,
                      usernameSearchPolicy: e.target.value as UsernameSearchPolicy,
                    })
                  }
                  className="w-full sm:w-auto min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#141413] text-base md:text-sm font-medium shrink-0"
                >
                  <option value="exact_only">Exact @username only</option>
                  <option value="partial_allowed">Allow partial match</option>
                  <option value="nobody">Hidden from search</option>
                </select>
              </div>

              <div className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-medium text-[#141413] dark:text-[#FAFAFA]">
                      Show online status
                    </div>
                    <p className="text-sm text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                      Let accepted friends see when you were recently active.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={privacySettings.showOnlineStatus}
                    aria-label="Show online status"
                    disabled={privacySaving}
                    onClick={() =>
                      void handleUpdatePrivacy({
                        ...privacySettings,
                        showOnlineStatus: !privacySettings.showOnlineStatus,
                      })
                    }
                    className={`min-h-[48px] md:min-h-[44px] min-w-[68px] px-2 rounded-full inline-flex items-center cursor-pointer disabled:opacity-50 ${
                      privacySettings.showOnlineStatus
                        ? 'bg-[var(--accent-bg)] justify-end'
                        : 'bg-[#E4E4E7] dark:bg-[#27272A] justify-start'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-full bg-[#FFFFFF] shadow-sm block" />
                  </button>
                </div>

                {privacyError && (
                  <p role="alert" className="text-sm text-[#962B27] dark:text-[#F2B8B5]">
                    {privacyError}
                  </p>
                )}
                {privacyMessage && (
                  <p role="status" className="text-sm text-[#C86A4B] dark:text-[#D97757]">
                    {privacyMessage}
                  </p>
                )}
              </div>
            </div>
          </section>
        </>
      )}

      {/* VEX AI Model & Speed Configuration */}
      <section aria-labelledby="settings-ai-provider-heading" className="space-y-3">
        <h2
          id="settings-ai-provider-heading"
          className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA] flex items-center gap-1.5"
        >
          <Cpu className="w-4 h-4 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
          <span>VEX AI Models &amp; Speed</span>
        </h2>

        <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                  Select VEX model
                </div>
                <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                  VEX Flash is Free. VEX Intelligence &amp; VEX Turbo unlock with VEX Pro (₱200/month).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5" role="radiogroup" aria-label="VEX AI Models">
              {AI_PROVIDERS.map((provider) => {
                const isProExclusive = provider.id === 'gemini' || provider.id === 'vex-pro';
                const canUseProModels = Boolean(
                  currentUser &&
                    hasPlanAccess(currentUser.plan, 'pro') &&
                    currentUser.emailVerified !== false
                );
                const isSelected =
                  aiProviderPrefs.provider === provider.id && (!isProExclusive || canUseProModels);
                const serverAvailable = providerAvailability
                  ? provider.id === 'helium'
                    ? providerAvailability.heliumAvailable
                    : provider.id === 'gemini'
                    ? providerAvailability.geminiAvailable
                    : providerAvailability.openaiAvailable
                  : null;
                const lockedForFree = isProExclusive && !canUseProModels;

                return (
                  <motion.button
                    key={provider.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                    transition={microTransition}
                    onClick={() => {
                      if (lockedForFree) {
                        onNavigate?.('vex-pro');
                        return;
                      }
                      onChangeAiProviderPrefs?.({
                        provider: provider.id,
                        speedMode: aiProviderPrefs.speedMode,
                      });
                    }}
                    className={`w-full rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                      isSelected
                        ? isProExclusive
                          ? 'border-purple-500 bg-purple-500/10 text-[#141413] dark:text-white'
                          : 'border-[#C86A4B] dark:border-[#D97757] bg-[#C86A4B]/[0.07] dark:bg-[#D97757]/[0.1] text-[#141413] dark:text-white'
                        : lockedForFree
                        ? 'border-purple-500/25 bg-zinc-50 dark:bg-[#12101A] text-[#141413] dark:text-zinc-200 hover:border-purple-500/60'
                        : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] text-zinc-950 dark:text-zinc-100 hover:border-zinc-400 dark:hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-semibold inline-flex items-center gap-1.5">
                            <span>{provider.name}</span>
                            {lockedForFree && (
                              <Lock className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400 shrink-0" aria-hidden="true" />
                            )}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${
                              isProExclusive
                                ? 'border-purple-500/45 bg-purple-500/15 text-purple-600 dark:text-purple-300'
                                : 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-900'
                            }`}
                          >
                            {provider.badge}
                          </span>
                          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                            {lockedForFree ? 'Locked · Pro' : isProExclusive ? 'Pro Active' : 'Free'}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                          {provider.description}
                        </p>
                      </div>

                      <div className="shrink-0 flex flex-col items-end gap-1.5">
                        {serverAvailable !== null && (
                          <span
                            className={`text-[11px] font-medium ${
                              serverAvailable
                                ? 'text-[#B95E40] dark:text-[#D97757]'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {serverAvailable ? 'Ready' : 'Unavailable'}
                          </span>
                        )}
                        {lockedForFree && (
                          <span className="px-2 py-0.5 rounded-md border border-purple-500/40 bg-purple-500/15 text-[10px] font-semibold text-purple-600 dark:text-purple-300">
                            Upgrade
                          </span>
                        )}
                        {isSelected && (
                          <span
                            className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                              isProExclusive
                                ? 'bg-purple-600 text-white'
                                : 'bg-[#C86A4B] dark:bg-[#D97757] text-white dark:text-[#141413]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                          </span>
                        )}
                      </div>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {aiProviderPrefs.provider !== 'vex-pro' && (
            <div className="p-4 space-y-3">
              <div className="min-w-0">
                <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA] flex items-center gap-1.5">
                  <Zap className="w-4 h-4 shrink-0 text-[var(--accent-text)]" aria-hidden="true" />
                  <span>Response speed</span>
                </div>
                <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                  Active thinking level:{' '}
                  <span className="font-mono text-xs text-zinc-950 dark:text-white">
                    {resolveThinkingLevelForProvider(
                      aiProviderPrefs.provider === 'gemini' ? 'gemini' : 'helium',
                      aiProviderPrefs.speedMode
                    )}
                  </span>
                </p>
              </div>
              <div
                role="radiogroup"
                aria-label="Response speed"
                className="grid grid-cols-3 gap-2"
              >
                {SPEED_MODE_OPTIONS.map((mode) => {
                  const active = aiProviderPrefs.speedMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() =>
                        onChangeAiProviderPrefs?.({
                          provider: aiProviderPrefs.provider,
                          speedMode: mode.id,
                        })
                      }
                      className={`min-h-[46px] px-3 rounded-xl border text-sm font-medium cursor-pointer transition-colors ${
                        active
                          ? 'border-[#C86A4B] dark:border-[#D97757] bg-[var(--accent-bg)] text-[var(--accent-fg)] font-semibold'
                          : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Group 1: Appearance & Glass */}
      <section aria-labelledby="settings-display-heading" className="space-y-3">
        <h2
          id="settings-display-heading"
          className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA]"
        >
          Appearance & Surfaces
        </h2>

        <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
          {/* Row: Appearance (Liquid tab switch) */}
          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0 w-full sm:w-auto sm:flex-1">
              <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                Appearance
              </div>
              <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 md:max-w-[60ch]">
                Defaults to obsidian Dark mode, or switch to clean white Light or follow your system theme.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Appearance"
              className="w-fit flex flex-wrap items-center gap-2 p-1.5 rounded-xl bg-[#E4E4E7] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] shrink-0"
            >
              {APPEARANCE_OPTIONS.map((opt) => {
                const selected = settings.appearance === opt.id;
                return (
                  <motion.button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                    transition={microTransition}
                    onClick={() => setAppearance(opt.id)}
                    className={`relative min-h-[48px] md:min-h-[44px] px-4 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-text)] ${
                      selected
                        ? 'text-[var(--accent-text)] font-semibold'
                        : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId={isFullMotion ? 'appearance-liquid-pill' : undefined}
                        transition={indicatorTransition}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1B1B19] shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Row: Glass Intensity */}
          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0 w-full sm:w-auto sm:flex-1">
              <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                Glass intensity
              </div>
              <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 md:max-w-[60ch]">
                Reduced swaps translucent glass surfaces for solid, lightly tinted opaque controls.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Glass intensity"
              className="w-fit flex flex-wrap items-center gap-2 p-1.5 rounded-xl bg-[#E4E4E7] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] shrink-0"
            >
              {GLASS_OPTIONS.map((opt) => {
                const selected = settings.glassIntensity === opt.id;
                return (
                  <motion.button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                    transition={microTransition}
                    onClick={() => setGlassIntensity(opt.id)}
                    className={`relative min-h-[48px] md:min-h-[44px] px-4 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-text)] ${
                      selected
                        ? 'text-[var(--accent-text)] font-semibold'
                        : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId={isFullMotion ? 'glass-liquid-pill' : undefined}
                        transition={indicatorTransition}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1B1B19] shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Row: Increase Contrast */}
          <div className="p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                Increase contrast
              </div>
              <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 md:max-w-[60ch]">
                Strengthens hairline borders and edge separation on cards and floating bars.
              </p>
            </div>
            <motion.button
              type="button"
              role="switch"
              aria-checked={settings.increaseContrast}
              aria-label="Increase contrast"
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onClick={() => setIncreaseContrast(!settings.increaseContrast)}
              className={`min-h-[48px] md:min-h-[44px] min-w-[68px] px-2 rounded-full inline-flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-text)] ${
                settings.increaseContrast
                  ? 'bg-[var(--accent-bg)] justify-end'
                  : 'bg-[#E4E4E7] dark:bg-[#27272A] justify-start'
              }`}
            >
              <motion.span
                layout={isFullMotion}
                transition={microTransition}
                className="w-8 h-8 rounded-full bg-[#FFFFFF] shadow-sm block"
              />
            </motion.button>
          </div>

          {/* Row: Show mascot */}
          <div className="p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                Show mascot
              </div>
              <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 md:max-w-[60ch]">
                Shows the optional VEX AI mini tip helper in chat.
              </p>
            </div>
            <motion.button
              type="button"
              role="switch"
              aria-checked={showMascot}
              aria-label="Show mascot"
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onClick={() => {
                const next = !showMascot;
                setShowMascot(next);
                writeShowMascotPreference(next);
              }}
              className={`min-h-[48px] md:min-h-[44px] min-w-[68px] px-2 rounded-full inline-flex items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-text)] ${
                showMascot
                  ? 'bg-[var(--accent-bg)] justify-end'
                  : 'bg-[#E4E4E7] dark:bg-[#27272A] justify-start'
              }`}
            >
              <motion.span
                layout={isFullMotion}
                transition={microTransition}
                className="w-8 h-8 rounded-full bg-[#FFFFFF] shadow-sm block"
              />
            </motion.button>
          </div>
        </div>
      </section>

      {/* Group 2: Motion & Text Size */}
      <section aria-labelledby="settings-accessibility-heading" className="space-y-3">
        <h2
          id="settings-accessibility-heading"
          className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA]"
        >
          Motion & Dynamic Type
        </h2>

        <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
          {/* Row: Motion */}
          <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0 w-full sm:w-auto sm:flex-1">
              <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                Motion
              </div>
              <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 md:max-w-[60ch]">
                Replaces spring movement with cross-fades under 150 ms on Reduce, or disables motion on Off.
              </p>
            </div>
            <div
              role="radiogroup"
              aria-label="Motion"
              className="w-fit flex flex-wrap items-center gap-2 p-1.5 rounded-xl bg-[#E4E4E7] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] shrink-0"
            >
              {MOTION_OPTIONS.map((opt) => {
                const selected = settings.motion === opt.id;
                return (
                  <motion.button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                    transition={microTransition}
                    onClick={() => setMotion(opt.id)}
                    className={`relative min-h-[48px] md:min-h-[44px] px-4 rounded-lg text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-text)] ${
                      selected
                        ? 'text-[var(--accent-text)] font-semibold'
                        : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId={isFullMotion ? 'motion-liquid-pill' : undefined}
                        transition={indicatorTransition}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg bg-[#FFFFFF] dark:bg-[#1B1B19] shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Row: Text Size (Dynamic Type) */}
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                  Text size
                </div>
                <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 md:max-w-[60ch]">
                  Scales interface text to match Dynamic Type sizes without breaking layout flow.
                </p>
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label="Text size"
              className="flex flex-wrap items-center gap-2"
            >
              {TEXT_SIZE_OPTIONS.map((opt) => {
                const selected = settings.textSize === opt.id;
                return (
                  <motion.button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                    transition={microTransition}
                    onClick={() => setTextSize(opt.id)}
                    className={`min-h-[48px] md:min-h-[44px] px-4 rounded-xl text-sm font-medium whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-text)] ${
                      selected
                        ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)]'
                        : 'bg-[#F4F4F5] dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] text-[#141413] dark:text-[#FAFAFA] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A]'
                    }`}
                  >
                    {opt.label}
                  </motion.button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Group 3: Accent Color */}
      <section aria-labelledby="settings-accent-heading" className="space-y-3">
        <h2
          id="settings-accent-heading"
          className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA]"
        >
          Accent Color
        </h2>

        <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
          <div className="p-4">
            <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
              Highlight & action color
            </div>
            <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5 md:max-w-[60ch]">
              Each palette option is dimmed in dark mode and checked for WCAG contrast on glass.
            </p>
          </div>

          {ACCENT_OPTIONS.map((opt) => {
            const selected = settings.accentColor === opt.id;
            const swatchColor = resolvedDark ? opt.swatchDark : opt.swatchLight;
            return (
              <motion.button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                onClick={() => setAccentColor(opt.id)}
                className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-4 text-left hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--accent-text)]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    aria-hidden="true"
                    className="w-7 h-7 rounded-full border border-[#E4E4E7] dark:border-[#27272A] shrink-0"
                    style={{ backgroundColor: swatchColor }}
                  />
                  <div className="min-w-0">
                    <div className="text-base md:text-sm font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                      {opt.label}
                    </div>
                    <div className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA]">
                      {opt.contrastNote}
                    </div>
                  </div>
                </div>
                {selected && (
                  <Check
                    className="w-5 h-5 text-[var(--accent-text)] shrink-0"
                    aria-label="Selected"
                  />
                )}
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Group 4: Chat History Management */}
      {onClearAllThreads && (
        <section aria-labelledby="settings-history-heading" className="space-y-3">
          <h2
            id="settings-history-heading"
            className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA] flex items-center gap-1.5"
          >
            <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Chat History</span>
          </h2>

          <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-base font-medium leading-[1.5] text-[#141413] dark:text-[#FAFAFA]">
                Clear conversations
              </div>
              <p className="text-sm leading-[1.5] text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                {threadCount} conversation{threadCount === 1 ? '' : 's'} · {messageCount} message
                {messageCount === 1 ? '' : 's'} stored on this device.
              </p>
              {historyClearedNotice && (
                <p role="status" className="text-xs font-medium text-[#C86A4B] dark:text-[#D97757] mt-1">
                  Chat history cleared.
                </p>
              )}
            </div>

            {confirmClearHistory ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClearHistory(false)}
                  className="min-h-[44px] px-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#18181B] text-sm font-medium text-[#141413] dark:text-[#FAFAFA] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearAllThreads();
                    setConfirmClearHistory(false);
                    setHistoryClearedNotice(true);
                    window.setTimeout(() => setHistoryClearedNotice(false), 2500);
                  }}
                  className="min-h-[44px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Confirm clear
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearHistory(true)}
                className="min-h-[44px] px-4 rounded-xl border border-red-500/40 bg-white dark:bg-[#18181B] hover:bg-red-50 dark:hover:bg-red-950/30 text-sm font-medium text-red-600 dark:text-red-400 shrink-0 cursor-pointer transition-colors"
              >
                Clear all chats
              </button>
            )}
          </div>
        </section>
      )}

      {/* 24/7 Service & Live Connection Status */}
      <section aria-labelledby="settings-live-status-heading" className="space-y-3">
        <h2
          id="settings-live-status-heading"
          className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA] flex items-center gap-1.5"
        >
          <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>24/7 Service Status</span>
        </h2>

        <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] overflow-hidden">
          <LiveStatusBadge variant="card" />
        </div>
      </section>

      {isAdmin && (
        <section aria-label="Administrator OpenAI Settings" className="space-y-3">
          <OpenAiKeyManagerCard
            authToken={authToken}
            showIntelligenceModelControl
            onKeyUpdated={onOpenAiUpdated}
          />
        </section>
      )}

      {/* Group 5: Application Info */}
      <section aria-labelledby="settings-about-heading" className="space-y-3">
        <h2
          id="settings-about-heading"
          className="px-4 text-sm font-semibold leading-[1.25] text-[#52525B] dark:text-[#A1A1AA] flex items-center gap-1.5"
        >
          <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>App Information</span>
        </h2>

        <div className="content-surface rounded-2xl bg-[#FFFFFF] dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
          <div className="px-4 py-3.5 flex items-center justify-between gap-4">
            <span className="text-sm text-[#52525B] dark:text-[#A1A1AA]">Application</span>
            <span className="text-sm font-semibold text-[#141413] dark:text-[#FAFAFA]">
              VEX AI
            </span>
          </div>
          <div className="px-4 py-3.5 flex items-center justify-between gap-4">
            <span className="text-sm text-[#52525B] dark:text-[#A1A1AA]">Slogan</span>
            <span className="text-sm font-medium text-[#141413] dark:text-[#FAFAFA]">
              Your AI. Your intelligence. Your VEX.
            </span>
          </div>
          <div className="px-4 py-3.5 flex items-center justify-between gap-4">
            <span className="text-sm text-[#52525B] dark:text-[#A1A1AA]">Version</span>
            <span className="text-sm font-mono text-[#141413] dark:text-[#FAFAFA]">
              v{APP_VERSION} ({APP_VERSION_CODE})
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
