import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  AlertTriangle,
  BarChart3,
  Check,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
  Unlock,
  UploadCloud,
} from 'lucide-react';
import {
  ALLOWED_LANGUAGE_MODES,
  ALLOWED_REPLY_LENGTHS,
  validateBakeryConfig,
  type ConfigFieldErrors,
} from '../config/bakeryConfig.ts';
import {
  clearDriveAccessToken,
  consumePendingGoogleRedirectResult,
  firebaseAuth,
  formatFirebaseAuthError,
  getDriveAccessToken,
  getFirebaseInitError,
  isGoogleAuthInFlight,
  signInWithGoogleWorkspace,
} from '../lib/firebase.ts';
import {
  ensureDriveExportFolder,
  findExistingDriveFiles,
  uploadCsvFilesToDrive,
  type DriveUploadItem,
} from '../lib/driveExport.ts';
import {
  apiUrl,
  areBrowserCookiesBlocked,
  getHostedAppUrl,
  shouldShowOpenInBrowserLink,
} from '../lib/runtimeOrigin.ts';
import type {
  AccountBalanceRow,
  AccountPlan,
  AdminDashboardData,
  AdminTokenStatus,
  BakeryRuntimeConfig,
  DailyExportStatus,
  LanguageMode,
  OpsHealthSummary,
  PreOrderRecord,
  PreOrderStatus,
  ReplyLengthMode,
  ScheduledJobName,
  TokenLedgerEntry,
  TokenManagementSettings,
  TokenResetJob,
  TokenResetPreview,
  TokenResetSchedule,
  TokenResetScope,
  TokenResetSummary,
  TokenUsageOrder,
  WeeklyReport,
} from '../types/crust.ts';
import { OpenAiKeyManagerCard } from './OpenAiKeyManagerCard.tsx';

type AuthGateState = 'loading' | 'unauthenticated' | 'unauthorized' | 'authorized';
type PreOrderFilter = 'All' | PreOrderStatus;
type TokenAuditTab = 'ledger' | 'settings' | 'resets';

const PREORDER_FILTERS: PreOrderFilter[] = [
  'All',
  'Pending',
  'Change requested',
  'Confirmed',
];

const PREORDER_STATUS_OPTIONS: PreOrderStatus[] = [
  'Pending',
  'Change requested',
  'Confirmed',
];

function broadcastConfigUpdated() {
  try {
    const channel = new BroadcastChannel('crust-bakery-config');
    channel.postMessage({ type: 'updated' });
    channel.close();
  } catch {
    // BroadcastChannel unavailable
  }
}

export function AdminDashboard() {
  const [authState, setAuthState] = useState<AuthGateState>('loading');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [lastValidConfig, setLastValidConfig] = useState<BakeryRuntimeConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<BakeryRuntimeConfig | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ConfigFieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [isResettingPin, setIsResettingPin] = useState(false);
  const [staffPinNotice, setStaffPinNotice] = useState<string | null>(null);

  const [preOrderFilter, setPreOrderFilter] = useState<PreOrderFilter>('All');
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const [unlockPin, setUnlockPin] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isResettingTokens, setIsResettingTokens] = useState(false);
  const [isLoadingResetPreview, setIsLoadingResetPreview] = useState(false);
  const [resetPreview, setResetPreview] = useState<TokenResetPreview | null>(null);
  const [confirm24hRepeat, setConfirm24hRepeat] = useState(false);
  const [resetJob, setResetJob] = useState<TokenResetJob | null>(null);
  const [resetResult, setResetResult] = useState<TokenResetSummary | null>(null);

  const [tokenDraft, setTokenDraft] = useState<TokenManagementSettings | null>(null);
  const [groupEmailsInput, setGroupEmailsInput] = useState('');
  const [isSavingTokenSettings, setIsSavingTokenSettings] = useState(false);
  const [tokenSettingsNotice, setTokenSettingsNotice] = useState<string | null>(null);
  const [tokenSettingsError, setTokenSettingsError] = useState<string | null>(null);

  const [accountSearch, setAccountSearch] = useState('');
  const [selectedOverrideUserId, setSelectedOverrideUserId] = useState<string>('');
  const [overrideDeltaInput, setOverrideDeltaInput] = useState<string>('5000');
  const [overrideReasonInput, setOverrideReasonInput] = useState<string>('');
  const [isApplyingOverride, setIsApplyingOverride] = useState(false);
  const [overrideNotice, setOverrideNotice] = useState<string | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [updatingPlanUserId, setUpdatingPlanUserId] = useState<string | null>(null);
  const [reviewActionGrantKey, setReviewActionGrantKey] = useState<string | null>(null);
  const [reviewActionError, setReviewActionError] = useState<string | null>(null);
  const [tokenAuditTab, setTokenAuditTab] = useState<TokenAuditTab>('ledger');

  const [reviewPin, setReviewPin] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [isReviewingReport, setIsReviewingReport] = useState(false);
  const [isRefreshingReport, setIsRefreshingReport] = useState(false);

  const [isRunningExport, setIsRunningExport] = useState(false);
  const [isDownloadingCsv, setIsDownloadingCsv] = useState<'preorders' | 'feedback' | null>(null);
  const [exportActionError, setExportActionError] = useState<string | null>(null);
  const [hasDriveToken, setHasDriveToken] = useState<boolean>(() => Boolean(getDriveAccessToken()));
  const [isSavingToDrive, setIsSavingToDrive] = useState(false);
  const [driveSyncNotice, setDriveSyncNotice] = useState<string | null>(null);
  const [pendingDriveOverwrite, setPendingDriveOverwrite] = useState<{
    folderId: string;
    folderUrl: string;
    items: DriveUploadItem[];
    existingNames: string[];
  } | null>(null);
  const [runningOpsJob, setRunningOpsJob] = useState<ScheduledJobName | null>(null);
  const [isTestingStatusCheck, setIsTestingStatusCheck] = useState(false);
  const [opsActionNotice, setOpsActionNotice] = useState<string | null>(null);
  const [opsActionError, setOpsActionError] = useState<string | null>(null);

  const getFreshToken = useCallback(async (user: User | null): Promise<string | null> => {
    if (!user) return null;
    try {
      return await user.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const loadDashboard = useCallback(
    async (user: User | null) => {
      const token = await getFreshToken(user);
      if (!token) {
        setDashboard(null);
        setAuthState('unauthenticated');
        return;
      }

      setIsRefreshing(true);
      try {
        const res = await fetch(apiUrl('/api/admin/dashboard'), {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (res.status === 401 || res.status === 403) {
          setDashboard(null);
          setAuthState('unauthorized');
          return;
        }

        if (!res.ok) {
          throw new Error('Unable to load admin dashboard');
        }

        const data = (await res.json()) as AdminDashboardData;
        setDashboard(data);
        setLastValidConfig(data.config);
        setDraftConfig(data.config);
        setTokenDraft(data.tokenManagement.settings);
        setGroupEmailsInput(data.tokenManagement.settings.selectedGroupEmails.join(', '));
        setFieldErrors({});
        setSaveError(null);
        setAuthState('authorized');
      } catch {
        setSaveError('Could not refresh dashboard data right now.');
      } finally {
        setIsRefreshing(false);
      }
    },
    [getFreshToken]
  );

  useEffect(() => {
    if (!firebaseAuth) {
      setAuthError(
        getFirebaseInitError() || 'Google sign-in is unavailable in this browser environment.'
      );
      setAuthState('unauthenticated');
      return;
    }
    const unsubscribe = onAuthStateChanged(firebaseAuth, (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (!user) {
        clearDriveAccessToken();
        setHasDriveToken(false);
        setDashboard(null);
        setLastValidConfig(null);
        setDraftConfig(null);
        setAuthState('unauthenticated');
        return;
      }
      setHasDriveToken(Boolean(getDriveAccessToken()));
      setAuthState('loading');
      void loadDashboard(user);
    });
    return () => unsubscribe();
  }, [loadDashboard]);

  // Auto-refresh snapshot & dashboard numbers every 5 minutes
  useEffect(() => {
    if (authState !== 'authorized' || !firebaseUser) return;
    const timer = window.setInterval(() => {
      void loadDashboard(firebaseUser);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [authState, firebaseUser, loadDashboard]);

  useEffect(() => {
    if (!savedAt) return;
    const timer = window.setTimeout(() => setSavedAt(null), 2200);
    return () => window.clearTimeout(timer);
  }, [savedAt]);

  useEffect(() => {
    if (!copiedOrderId) return;
    const timer = window.setTimeout(() => setCopiedOrderId(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedOrderId]);

  useEffect(() => {
    void consumePendingGoogleRedirectResult().then((outcome) => {
      if (outcome.status === 'success' && outcome.flow === 'workspace') {
        setHasDriveToken(Boolean(outcome.accessToken));
      } else if (outcome.status === 'error' && outcome.flow === 'workspace') {
        setAuthError(formatFirebaseAuthError(outcome.error).userMessage);
      }
    });
  }, []);

  const handleGoogleSignIn = async () => {
    if (isSigningIn || isGoogleAuthInFlight()) return;
    setIsSigningIn(true);
    setAuthError(null);
    let redirected = false;
    try {
      const outcome = await signInWithGoogleWorkspace();
      if (outcome.redirected) {
        redirected = true;
        return;
      }
      setHasDriveToken(Boolean(outcome.accessToken));
    } catch (err: unknown) {
      const formatted = formatFirebaseAuthError(err);
      if (formatted.code !== 'auth/popup-closed-by-user') {
        setAuthError(formatted.userMessage);
      }
    } finally {
      if (!redirected) {
        setIsSigningIn(false);
      }
    }
  };

  const handleSignOut = async () => {
    if (firebaseAuth) {
      await signOut(firebaseAuth);
    }
    clearDriveAccessToken();
    setHasDriveToken(false);
    setDashboard(null);
    setLastValidConfig(null);
    setDraftConfig(null);
    setAuthState('unauthenticated');
  };

  const persistConfigCandidate = useCallback(
    async (nextDraft: BakeryRuntimeConfig) => {
      if (!lastValidConfig || !firebaseUser) return;
      const validation = validateBakeryConfig(nextDraft, lastValidConfig);
      setFieldErrors(validation.errors);
      if (!validation.valid) {
        setSaveError('Fix highlighted fields. Last valid values are still active.');
        return;
      }

      const token = await getFreshToken(firebaseUser);
      if (!token) {
        setAuthState('unauthenticated');
        return;
      }

      setIsSavingConfig(true);
      setSaveError(null);
      try {
        const res = await fetch(apiUrl('/api/admin/config'), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ config: validation.sanitized }),
        });

        if (res.status === 401 || res.status === 403) {
          setDashboard(null);
          setAuthState('unauthorized');
          return;
        }

        const payload = (await res.json()) as {
          ok?: boolean;
          hasStaffPin?: boolean;
          error?: string;
          errors?: ConfigFieldErrors;
          config?: BakeryRuntimeConfig;
        };

        if (!res.ok || !payload.ok || !payload.config) {
          if (payload.errors) setFieldErrors(payload.errors);
          if (payload.config) setLastValidConfig(payload.config);
          setSaveError(payload.error || 'Settings could not be saved.');
          return;
        }

        setLastValidConfig(payload.config);
        setDraftConfig(payload.config);
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                hasStaffPin: payload.hasStaffPin ?? prev.hasStaffPin,
                config: payload.config!,
              }
            : prev
        );
        setFieldErrors({});
        setSaveError(null);
        setSavedAt(Date.now());
        broadcastConfigUpdated();
      } catch {
        setSaveError('Network error while saving settings.');
      } finally {
        setIsSavingConfig(false);
      }
    },
    [firebaseUser, getFreshToken, lastValidConfig]
  );

  const handleResetStaffPin = async () => {
    if (!firebaseUser) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) {
      setAuthState('unauthenticated');
      return;
    }

    setIsResettingPin(true);
    setSaveError(null);
    setStaffPinNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/staff-pin/reset'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (res.status === 401 || res.status === 403) {
        setDashboard(null);
        setAuthState('unauthorized');
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        hasStaffPin?: boolean;
        envPinActive?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setSaveError(data.error || 'Could not reset the Staff PIN.');
        return;
      }
      setDashboard((prev) =>
        prev ? { ...prev, hasStaffPin: Boolean(data.hasStaffPin) } : prev
      );
      setDraftConfig((prev) => (prev ? { ...prev, STAFF_PIN: '' } : prev));
      setStaffPinNotice(
        data.message || 'Staff PIN reset completed.'
      );
      setSavedAt(Date.now());
      broadcastConfigUpdated();
    } catch {
      setSaveError('Network error while resetting Staff PIN.');
    } finally {
      setIsResettingPin(false);
    }
  };

  const updateDraftField = <K extends keyof BakeryRuntimeConfig>(
    key: K,
    value: BakeryRuntimeConfig[K],
    autoSave = false
  ) => {
    if (!draftConfig || !lastValidConfig) return;
    const nextDraft = { ...draftConfig, [key]: value };
    setDraftConfig(nextDraft);
    const validation = validateBakeryConfig(nextDraft, lastValidConfig);
    setFieldErrors(validation.errors);
    if (autoSave && validation.valid) {
      void persistConfigCandidate(nextDraft);
    }
  };

  const handleUpdatePreOrderStatus = async (orderId: string, status: PreOrderStatus) => {
    if (!firebaseUser) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) {
      setAuthState('unauthenticated');
      return;
    }

    setUpdatingOrderId(orderId);
    try {
      const res = await fetch(apiUrl(`/api/admin/preorders/${encodeURIComponent(orderId)}`), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });

      if (res.status === 401 || res.status === 403) {
        setDashboard(null);
        setAuthState('unauthorized');
        return;
      }

      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; preOrder?: PreOrderRecord };
      if (data.ok && data.preOrder) {
        const updatedRecord = data.preOrder;
        setDashboard((prev) =>
          prev
            ? {
                ...prev,
                preOrders: prev.preOrders.map((item) =>
                  item.id === updatedRecord.id ? updatedRecord : item
                ),
              }
            : prev
        );
        setSavedAt(Date.now());
      }
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleUnlockToday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !unlockPin.trim()) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setIsUnlocking(true);
    setUnlockError(null);
    try {
      const res = await fetch(apiUrl('/api/admin/unlock-today'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pin: unlockPin.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        tokenStatus?: AdminTokenStatus;
      };
      if (!res.ok || !data.ok || !data.tokenStatus) {
        setUnlockError(data.error || 'Could not unlock.');
        return;
      }
      setDashboard((prev) => (prev ? { ...prev, tokenStatus: data.tokenStatus! } : prev));
      setUnlockPin('');
      setSavedAt(Date.now());
      broadcastConfigUpdated();
    } catch {
      setUnlockError('Network error while unlocking.');
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleOpenResetDialog = async () => {
    if (!firebaseUser || !dashboard) return;
    if (dashboard.staffRole !== 'admin') {
      setUnlockError('Only admin roles can run a global token reset.');
      return;
    }
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setIsLoadingResetPreview(true);
    setUnlockError(null);
    setConfirm24hRepeat(false);
    try {
      const scope = tokenDraft?.resetScope ?? dashboard.tokenManagement.settings.resetScope;
      const selectedGroupEmails = groupEmailsInput
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      const res = await fetch(apiUrl('/api/admin/tokens/reset-preview'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scope, selectedGroupEmails }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        preview?: TokenResetPreview;
      };
      if (!res.ok || !data.ok || !data.preview) {
        setUnlockError(data.error || 'Could not calculate token reset preview.');
        return;
      }
      setResetPreview(data.preview);
    } catch {
      setUnlockError('Network error while preparing token reset.');
    } finally {
      setIsLoadingResetPreview(false);
    }
  };

  const handleConfirmResetAllTokens = async () => {
    if (!firebaseUser || !resetPreview) return;
    if (resetPreview.requires24hConfirmation && !confirm24hRepeat) {
      return;
    }
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setIsResettingTokens(true);
    setUnlockError(null);
    setResetJob(null);
    try {
      const scope = resetPreview.scope;
      const selectedGroupEmails = groupEmailsInput
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
      const res = await fetch(apiUrl('/api/admin/tokens/reset'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scope,
          selectedGroupEmails,
          confirmRepeatReset: confirm24hRepeat,
          asyncJob: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        requiresConfirmation?: boolean;
        hoursSinceLastReset?: number;
        nextAllowedWithoutConfirmAt?: string;
        job?: TokenResetJob;
        summary?: TokenResetSummary;
        tokenStatus?: AdminTokenStatus;
        tokenManagement?: AdminDashboardData['tokenManagement'];
      };

      if (res.status === 409 && data.requiresConfirmation) {
        setResetPreview((prev) =>
          prev
            ? {
                ...prev,
                requires24hConfirmation: true,
                hoursSinceLastReset: data.hoursSinceLastReset ?? prev.hoursSinceLastReset,
                nextAllowedWithoutConfirmAt:
                  data.nextAllowedWithoutConfirmAt ?? prev.nextAllowedWithoutConfirmAt,
              }
            : prev
        );
        if (data.tokenManagement) {
          setDashboard((prev) =>
            prev ? { ...prev, tokenManagement: data.tokenManagement! } : prev
          );
        }
        return;
      }

      if (!res.ok || !data.ok) {
        setUnlockError(data.error || 'Could not reset tokens.');
        setResetPreview(null);
        return;
      }

      if (res.status === 202 && data.job) {
        setResetPreview(null);
        setUnlockPin('');
        setResetJob(data.job);
        const jobId = data.job.jobId;
        let finished = false;
        for (let poll = 0; poll < 60 && !finished; poll++) {
          await new Promise((r) => window.setTimeout(r, 250));
          const pollToken = await getFreshToken(firebaseUser);
          if (!pollToken) break;
          const jobRes = await fetch(apiUrl(`/api/admin/tokens/reset-jobs/${encodeURIComponent(jobId)}`), {
            credentials: 'include',
            headers: { Authorization: `Bearer ${pollToken}` },
          });
          if (!jobRes.ok) {
            setUnlockError(`Token reset job status check failed (${jobRes.status}).`);
            break;
          }
          const jobPayload = (await jobRes.json()) as {
            ok?: boolean;
            job?: TokenResetJob;
            tokenStatus?: AdminTokenStatus;
            tokenManagement?: AdminDashboardData['tokenManagement'];
          };
          if (jobPayload.job) {
            setResetJob(jobPayload.job);
            if (jobPayload.job.status !== 'running') {
              finished = true;
              if (jobPayload.job.summary) {
                setResetResult(jobPayload.job.summary);
              }
              if (jobPayload.tokenStatus || jobPayload.tokenManagement) {
                setDashboard((prev) =>
                  prev
                    ? {
                        ...prev,
                        ...(jobPayload.tokenStatus ? { tokenStatus: jobPayload.tokenStatus } : {}),
                        ...(jobPayload.tokenManagement
                          ? { tokenManagement: jobPayload.tokenManagement }
                          : {}),
                      }
                    : prev
                );
              }
              if (jobPayload.tokenManagement?.settings) {
                setTokenDraft(jobPayload.tokenManagement.settings);
              }
              setSavedAt(Date.now());
              broadcastConfigUpdated();
            }
          }
        }
        return;
      }

      if (!data.tokenStatus) {
        setUnlockError(data.error || 'Could not reset tokens.');
        setResetPreview(null);
        return;
      }

      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              tokenStatus: data.tokenStatus!,
              ...(data.tokenManagement ? { tokenManagement: data.tokenManagement } : {}),
            }
          : prev
      );
      if (data.tokenManagement?.settings) {
        setTokenDraft(data.tokenManagement.settings);
      }
      if (data.summary) {
        setResetResult(data.summary);
      }
      setResetPreview(null);
      setUnlockPin('');
      setSavedAt(Date.now());
      broadcastConfigUpdated();
    } catch {
      setUnlockError('Network error while resetting tokens.');
    } finally {
      setIsResettingTokens(false);
    }
  };

  const handleSaveTokenSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !tokenDraft || dashboard?.staffRole !== 'admin') return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setIsSavingTokenSettings(true);
    setTokenSettingsError(null);
    setTokenSettingsNotice(null);
    try {
      const selectedGroupEmails = groupEmailsInput
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);
      const res = await fetch(apiUrl('/api/admin/token-settings'), {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          anonymousDefaultAllowance: tokenDraft.anonymousDefaultAllowance,
          verifiedDefaultAllowance: tokenDraft.verifiedDefaultAllowance,
          verifiedBonusTokens: tokenDraft.verifiedBonusTokens,
          bonusExpiryDays: tokenDraft.bonusExpiryDays,
          usageOrder: tokenDraft.usageOrder,
          resetSchedule: tokenDraft.resetSchedule,
          resetScope: tokenDraft.resetScope,
          selectedGroupEmails,
          monthlyBudgetTokens: tokenDraft.monthlyBudgetTokens,
          alertThresholdsPct: tokenDraft.alertThresholdsPct,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        settings?: TokenManagementSettings;
        changes?: Array<{ field: string }>;
        tokenManagement?: AdminDashboardData['tokenManagement'];
      };
      if (!res.ok || !data.ok || !data.tokenManagement) {
        setTokenSettingsError(data.error || 'Could not save token settings.');
        return;
      }
      setDashboard((prev) =>
        prev ? { ...prev, tokenManagement: data.tokenManagement! } : prev
      );
      setTokenDraft(data.tokenManagement.settings);
      setGroupEmailsInput(data.tokenManagement.settings.selectedGroupEmails.join(', '));
      setTokenSettingsNotice(
        data.changes && data.changes.length > 0
          ? `Saved ${data.changes.length} token setting change(s) to the audit log.`
          : 'No token setting values changed.'
      );
      setSavedAt(Date.now());
      broadcastConfigUpdated();
    } catch {
      setTokenSettingsError('Network error while saving token settings.');
    } finally {
      setIsSavingTokenSettings(false);
    }
  };

  const handleApplyAccountOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !selectedOverrideUserId) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    const deltaNum = Number(overrideDeltaInput);
    if (!Number.isInteger(deltaNum) || deltaNum === 0) {
      setOverrideError('Enter a non-zero whole number of tokens (positive to add, negative to remove).');
      return;
    }
    if (overrideReasonInput.trim().length < 3) {
      setOverrideError('Enter a reason (at least 3 characters) for the ledger audit trail.');
      return;
    }

    setIsApplyingOverride(true);
    setOverrideError(null);
    setOverrideNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/tokens/override'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: selectedOverrideUserId,
          delta: deltaNum,
          reason: overrideReasonInput.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        account?: AccountBalanceRow;
        ledgerEntry?: TokenLedgerEntry;
        tokenManagement?: AdminDashboardData['tokenManagement'];
      };
      if (!res.ok || !data.ok || !data.tokenManagement || !data.account) {
        setOverrideError(data.error || 'Could not apply token override.');
        return;
      }
      setDashboard((prev) =>
        prev ? { ...prev, tokenManagement: data.tokenManagement! } : prev
      );
      setOverrideNotice(
        `Updated ${data.account.email}: balance is now ${data.account.balance.totalRemaining.toLocaleString()} tokens.`
      );
      setOverrideReasonInput('');
      setSavedAt(Date.now());
      broadcastConfigUpdated();
    } catch {
      setOverrideError('Network error while applying token override.');
    } finally {
      setIsApplyingOverride(false);
    }
  };

  const handleUpdateAccountPlan = async (userId: string, nextPlan: AccountPlan) => {
    if (!firebaseUser || dashboard?.staffRole !== 'admin') return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;
    setUpdatingPlanUserId(userId);
    setOverrideError(null);
    setOverrideNotice(null);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/accounts/${encodeURIComponent(userId)}/plan`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ plan: nextPlan }),
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        tokenManagement?: AdminDashboardData['tokenManagement'];
      };
      if (!res.ok || !data.ok || !data.tokenManagement) {
        setOverrideError(data.error || 'Could not update account plan.');
        return;
      }
      setDashboard((prev) =>
        prev ? { ...prev, tokenManagement: data.tokenManagement! } : prev
      );
      setSavedAt(Date.now());
      broadcastConfigUpdated();
    } catch {
      setOverrideError('Network error while updating account plan.');
    } finally {
      setUpdatingPlanUserId(null);
    }
  };

  const handleBonusReviewDecision = async (
    grantKey: string,
    decision: 'approve' | 'reject'
  ) => {
    if (!firebaseUser || dashboard?.staffRole !== 'admin') return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;
    setReviewActionGrantKey(grantKey);
    setReviewActionError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/admin/bonus-reviews/${encodeURIComponent(grantKey)}/decision`),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ decision }),
        }
      );
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setReviewActionError(data.error || 'Could not update bonus review status.');
        return;
      }
      await loadDashboard(firebaseUser);
      broadcastConfigUpdated();
    } catch {
      setReviewActionError('Network error while updating bonus review.');
    } finally {
      setReviewActionGrantKey(null);
    }
  };

  const handleRefreshWeeklyReport = async () => {
    if (!firebaseUser) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;
    setIsRefreshingReport(true);
    try {
      const res = await fetch(apiUrl('/api/admin/weekly-report/refresh'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; weeklyReport?: WeeklyReport };
      if (data.ok && data.weeklyReport) {
        setDashboard((prev) => (prev ? { ...prev, weeklyReport: data.weeklyReport! } : prev));
      }
    } finally {
      setIsRefreshingReport(false);
    }
  };

  const handleMarkReportReviewed = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !reviewPin.trim()) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;

    setIsReviewingReport(true);
    setReviewError(null);
    try {
      const res = await fetch(apiUrl('/api/admin/weekly-report/review'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ pin: reviewPin.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        weeklyReport?: WeeklyReport;
      };
      if (!res.ok || !data.ok || !data.weeklyReport) {
        setReviewError(data.error || 'Could not mark report reviewed.');
        return;
      }
      setDashboard((prev) => (prev ? { ...prev, weeklyReport: data.weeklyReport! } : prev));
      setReviewPin('');
      setSavedAt(Date.now());
    } catch {
      setReviewError('Network error while updating report.');
    } finally {
      setIsReviewingReport(false);
    }
  };

  const handleRunExportNow = async () => {
    if (!firebaseUser) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) return;
    setIsRunningExport(true);
    setExportActionError(null);
    try {
      const res = await fetch(apiUrl('/api/admin/exports/run'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        exportStatus?: DailyExportStatus;
      };
      if (data.exportStatus) {
        setDashboard((prev) => (prev ? { ...prev, exportStatus: data.exportStatus! } : prev));
      }
      if (!res.ok || !data.ok) {
        setExportActionError(data.error || 'Daily export failed.');
      } else {
        setSavedAt(Date.now());
      }
    } catch {
      setExportActionError('Network error while running export.');
    } finally {
      setIsRunningExport(false);
    }
  };

  const handleDownloadCsv = async (type: 'preorders' | 'feedback') => {
    if (!firebaseUser) return;
    const token = await getFreshToken(firebaseUser);
    if (!token) {
      setAuthState('unauthenticated');
      return;
    }

    setIsDownloadingCsv(type);
    setExportActionError(null);
    try {
      const filename =
        type === 'preorders'
          ? dashboard?.exportStatus.latestPreOrdersFilename || 'preorders-latest.csv'
          : dashboard?.exportStatus.latestFeedbackFilename || 'feedback-latest.csv';
      const res = await fetch(apiUrl(`/api/admin/exports/latest/${type}.csv`), {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (res.status === 401 || res.status === 403) {
        setDashboard(null);
        setAuthState('unauthorized');
        return;
      }
      if (!res.ok) {
        setExportActionError('Could not download export file.');
        return;
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportActionError('Network error while downloading export.');
    } finally {
      setIsDownloadingCsv(null);
    }
  };

  const finalizeDriveUpload = useCallback(
    async (
      driveToken: string,
      folderId: string,
      folderUrl: string,
      items: DriveUploadItem[]
    ) => {
      const result = await uploadCsvFilesToDrive(driveToken, folderId, folderUrl, items);
      const idToken = await getFreshToken(firebaseUser);
      if (idToken) {
        const syncRes = await fetch(apiUrl('/api/admin/exports/drive-sync'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            folderUrl: result.folderUrl,
            saveAsDestination: !draftConfig?.EXPORT_DESTINATION.trim(),
          }),
        });
        if (syncRes.ok) {
          const syncData = (await syncRes.json()) as {
            exportStatus?: DailyExportStatus;
            config?: BakeryRuntimeConfig;
          };
          if (syncData.exportStatus) {
            setDashboard((prev) =>
              prev ? { ...prev, exportStatus: syncData.exportStatus! } : prev
            );
          }
          if (syncData.config) {
            setLastValidConfig(syncData.config);
            setDraftConfig(syncData.config);
          }
        }
      }
      setDriveSyncNotice(
        `Saved ${result.uploadedFiles.length} CSV file(s) to Google Drive.`
      );
      setSavedAt(Date.now());
    },
    [draftConfig?.EXPORT_DESTINATION, firebaseUser, getFreshToken]
  );

  const handleRunOpsJob = async (jobName: ScheduledJobName) => {
    if (!firebaseUser) return;
    setRunningOpsJob(jobName);
    setOpsActionNotice(null);
    setOpsActionError(null);
    try {
      const token = await getFreshToken(firebaseUser);
      if (!token) {
        setAuthState('unauthenticated');
        return;
      }
      const res = await fetch(apiUrl(`/api/admin/jobs/${encodeURIComponent(jobName)}/run`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        run?: { result?: string; error?: string; startedAtManila?: string };
        opsHealth?: OpsHealthSummary;
      };
      if (!res.ok) {
        setOpsActionError(data.error || `Failed to run ${jobName}.`);
        return;
      }
      if (data.opsHealth) {
        setDashboard((prev) => (prev ? { ...prev, opsHealth: data.opsHealth } : prev));
      }
      setOpsActionNotice(
        `${jobName} finished (${data.run?.startedAtManila || 'Asia/Manila'}): ${data.run?.result || 'OK'}`
      );
    } catch {
      setOpsActionError(`Could not run scheduled job ${jobName}.`);
    } finally {
      setRunningOpsJob(null);
    }
  };

  const handleTestDailyStatusCheck = async () => {
    if (!firebaseUser) return;
    setIsTestingStatusCheck(true);
    setOpsActionNotice(null);
    setOpsActionError(null);
    try {
      const token = await getFreshToken(firebaseUser);
      if (!token) {
        setAuthState('unauthenticated');
        return;
      }
      const res = await fetch(apiUrl('/api/admin/status-check/test'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        report?: {
          healthy?: boolean;
          issues?: string[];
          deliveryStatus?: string;
          recipient?: string;
          checkedAtManila?: string;
        };
        opsHealth?: OpsHealthSummary;
      };
      if (!res.ok) {
        setOpsActionError(data.error || 'Could not run daily status check.');
        return;
      }
      if (data.opsHealth) {
        setDashboard((prev) => (prev ? { ...prev, opsHealth: data.opsHealth } : prev));
      }
      const summary = data.report?.healthy
        ? `Healthy (${data.report?.checkedAtManila})`
        : `${data.report?.issues?.length ?? 0} issue(s) reported (${data.report?.checkedAtManila})`;
      setOpsActionNotice(
        `Status check completed: ${summary} · Delivery: ${data.report?.deliveryStatus || 'logged'} (${data.report?.recipient || 'staff'})`
      );
    } catch {
      setOpsActionError('Could not execute daily status check.');
    } finally {
      setIsTestingStatusCheck(false);
    }
  };

  const handleConnectDrive = async (): Promise<string | null> => {
    if (isGoogleAuthInFlight()) return null;
    setExportActionError(null);
    try {
      const outcome = await signInWithGoogleWorkspace();
      if (outcome.redirected) {
        return null;
      }
      const accessToken = outcome.accessToken ?? null;
      setHasDriveToken(Boolean(accessToken));
      if (!accessToken) {
        setExportActionError(
          'Google Drive permission was not granted. Please allow Google Drive access and try again.'
        );
      }
      return accessToken;
    } catch (err: unknown) {
      const formatted = formatFirebaseAuthError(err);
      if (formatted.code !== 'auth/popup-closed-by-user') {
        setExportActionError(formatted.userMessage);
      }
      return null;
    }
  };

  const handleSaveLatestToDrive = async () => {
    if (!firebaseUser) return;
    setIsSavingToDrive(true);
    setExportActionError(null);
    setDriveSyncNotice(null);

    try {
      let driveToken = getDriveAccessToken();
      if (!driveToken) {
        driveToken = await handleConnectDrive();
        if (!driveToken) return;
      }

      const idToken = await getFreshToken(firebaseUser);
      if (!idToken) {
        setAuthState('unauthenticated');
        return;
      }

      const [preOrdersRes, feedbackRes] = await Promise.all([
        fetch(apiUrl('/api/admin/exports/latest/preorders.csv'), {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
        fetch(apiUrl('/api/admin/exports/latest/feedback.csv'), {
          headers: { Authorization: `Bearer ${idToken}` },
        }),
      ]);

      if (
        preOrdersRes.status === 401 ||
        preOrdersRes.status === 403 ||
        feedbackRes.status === 401 ||
        feedbackRes.status === 403
      ) {
        setDashboard(null);
        setAuthState('unauthorized');
        return;
      }

      if (!preOrdersRes.ok || !feedbackRes.ok) {
        setExportActionError('Could not prepare latest export CSV files.');
        return;
      }

      const [preOrdersCsv, feedbackCsv] = await Promise.all([
        preOrdersRes.text(),
        feedbackRes.text(),
      ]);

      const extractHeaderFilename = (res: Response, fallbackName: string): string => {
        const disp = res.headers.get('Content-Disposition') ?? '';
        const match = disp.match(/filename="([^"]+)"/i);
        return match?.[1]?.trim() || fallbackName;
      };

      const preOrdersName = extractHeaderFilename(
        preOrdersRes,
        dashboard?.exportStatus.latestPreOrdersFilename ||
          `preorders-${dashboard?.dateKey || 'latest'}.csv`
      );
      const feedbackName = extractHeaderFilename(
        feedbackRes,
        dashboard?.exportStatus.latestFeedbackFilename ||
          `feedback-${dashboard?.dateKey || 'latest'}.csv`
      );

      const { folderId, folderUrl } = await ensureDriveExportFolder(
        driveToken,
        dashboard?.exportStatus.lastDriveFolderUrl || draftConfig?.EXPORT_DESTINATION
      );

      const existingMatches = await findExistingDriveFiles(driveToken, folderId, [
        preOrdersName,
        feedbackName,
      ]);

      const matchByName = new Map(existingMatches.map((m) => [m.name, m.id]));
      const items: DriveUploadItem[] = [
        {
          name: preOrdersName,
          content: preOrdersCsv,
          existingFileId: matchByName.get(preOrdersName),
        },
        {
          name: feedbackName,
          content: feedbackCsv,
          existingFileId: matchByName.get(feedbackName),
        },
      ];

      if (existingMatches.length > 0) {
        setPendingDriveOverwrite({
          folderId,
          folderUrl,
          items,
          existingNames: existingMatches.map((m) => m.name),
        });
        return;
      }

      await finalizeDriveUpload(driveToken, folderId, folderUrl, items);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        clearDriveAccessToken();
        setHasDriveToken(false);
      }
      setExportActionError(
        err instanceof Error ? err.message : 'Failed to save export to Google Drive.'
      );
    } finally {
      setIsSavingToDrive(false);
    }
  };

  const handleConfirmDriveOverwrite = async () => {
    if (!pendingDriveOverwrite) return;
    const pending = pendingDriveOverwrite;
    setPendingDriveOverwrite(null);
    setIsSavingToDrive(true);
    setExportActionError(null);
    try {
      let driveToken = getDriveAccessToken();
      if (!driveToken) {
        driveToken = await handleConnectDrive();
        if (!driveToken) return;
      }
      await finalizeDriveUpload(
        driveToken,
        pending.folderId,
        pending.folderUrl,
        pending.items
      );
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        clearDriveAccessToken();
        setHasDriveToken(false);
      }
      setExportActionError(
        err instanceof Error ? err.message : 'Failed to update existing Google Drive files.'
      );
    } finally {
      setIsSavingToDrive(false);
    }
  };

  const handleCopyOrderNote = async (order: PreOrderRecord) => {
    try {
      await navigator.clipboard.writeText(order.rawOrderNote);
      setCopiedOrderId(order.id);
    } catch {
      // Ignore clipboard errors
    }
  };

  const preOrderCounts = useMemo(() => {
    const list = dashboard?.preOrders ?? [];
    return {
      All: list.length,
      Pending: list.filter((o) => o.status === 'Pending').length,
      'Change requested': list.filter((o) => o.status === 'Change requested').length,
      Confirmed: list.filter((o) => o.status === 'Confirmed').length,
    };
  }, [dashboard?.preOrders]);

  const filteredPreOrders = useMemo(() => {
    const list = dashboard?.preOrders ?? [];
    if (preOrderFilter === 'All') return list;
    return list.filter((o) => o.status === preOrderFilter);
  }, [dashboard?.preOrders, preOrderFilter]);

  if (authState === 'loading') {
    return (
      <div className="min-h-[100dvh] bg-[#FFFFFF] dark:bg-[#09090B] text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center p-6">
        <p className="text-sm text-[#52525B] dark:text-[#A1A1AA]">Checking access…</p>
      </div>
    );
  }

  if (authState === 'unauthenticated' || authState === 'unauthorized') {
    return (
      <div className="min-h-[100dvh] bg-[#FFFFFF] dark:bg-[#09090B] text-[#09090B] dark:text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[#09090B] dark:text-[#FAFAFA]">
            <ShieldAlert className="w-5 h-5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
            <h1 className="font-display text-lg font-semibold">Not authorized</h1>
          </div>

          <p className="text-sm text-[#52525B] dark:text-[#A1A1AA]">
            {authState === 'unauthorized'
              ? 'Not authorized. Your signed-in Google account is not on the staff admin list.'
              : 'Not authorized. Sign in with an authorized staff Google account to continue.'}
          </p>

          {authError && (
            <p className="text-xs text-[#962B27] dark:text-[#F2B8B5]" role="alert">
              {authError}
            </p>
          )}

          {areBrowserCookiesBlocked() && (
            <div
              role="alert"
              className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5 space-y-2.5 text-xs text-[#52525B] dark:text-[#A1A1AA]"
            >
              <p className="leading-relaxed">
                {shouldShowOpenInBrowserLink()
                  ? 'Required sign-in cookies are unavailable because this page was opened from a local file or embedded window. Open the hosted HTTPS app in your browser to sign in.'
                  : 'Cookies or site storage are disabled in your browser settings. Enable cookies for this site and reload to sign in.'}
              </p>
              {shouldShowOpenInBrowserLink() && (
                <a
                  href={getHostedAppUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] w-full px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Open in browser</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>
          )}

          {authState === 'unauthenticated' ? (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void handleGoogleSignIn()}
              className="w-full min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#242320] hover:bg-[#F4F4F5] dark:hover:bg-[#2C2B27] text-[#09090B] dark:text-[#FAFAFA] text-sm font-medium inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 transition-colors duration-150"
            >
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="w-4 h-4 shrink-0"
                aria-hidden="true"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{isSigningIn ? 'Signing in…' : 'Sign in with Google'}</span>
            </button>
          ) : (
            <div className="space-y-3">
              {firebaseUser?.email && (
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Signed in as: <span className="font-medium">{firebaseUser.email}</span>
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] cursor-pointer transition-colors duration-150"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!dashboard || !draftConfig) {
    return null;
  }

  const inputClass =
    'w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] text-sm text-[#09090B] dark:text-[#FAFAFA] focus:outline-2 focus:outline-[var(--accent-text)]';
  const labelClass = 'block text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] mb-1.5';

  const maxHourly = Math.max(1, ...dashboard.snapshot.hourlyChats);
  const tokenPct = Math.min(
    100,
    Math.round(
      (dashboard.tokenStatus.tokensUsedToday / Math.max(1, dashboard.tokenStatus.dailyLimit)) * 100
    )
  );

  return (
    <div className="min-h-[100dvh] bg-[#FFFFFF] dark:bg-[#09090B] text-[#09090B] dark:text-[#FAFAFA]">
      <header className="sticky top-0 z-20 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF]/95 dark:bg-[#09090B]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-lg font-semibold tracking-tight">
                {draftConfig.BAKERY_NAME} — Staff Dashboard
              </h1>
              <span
                className={`px-2 py-0.5 rounded-lg text-[11px] font-semibold uppercase tracking-wide ${
                  dashboard.staffRole === 'admin'
                    ? 'bg-[#09090B]/15 text-[#9C4427] dark:text-[#F0A48A]'
                    : 'bg-[#52525B]/15 text-[#52525B] dark:text-[#C9C4B8]'
                }`}
              >
                {dashboard.staffRole === 'admin' ? 'Admin' : 'Support Staff'}
              </span>
            </div>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Staff operations · {dashboard.adminEmail} · {dashboard.dateKey}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {savedAt && (
              <span
                role="status"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#D97757] dark:text-[#D97757] px-2.5 py-1.5 rounded-lg bg-[#D97757]/10"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Saved</span>
              </span>
            )}
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void loadDashboard(firebaseUser)}
              className="min-h-[40px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="min-h-[40px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6 space-y-8">
        {saveError && (
          <div
            role="alert"
            className="rounded-xl border border-[#D4756D]/40 bg-[#962B27]/10 px-4 py-3 text-sm text-[#962B27] dark:text-[#F2B8B5]"
          >
            {saveError}
          </div>
        )}

        {dashboard.staffRole === 'admin' && (
          <OpenAiKeyManagerCard
            firebaseUser={firebaseUser}
            getFreshToken={getFreshToken}
            showIntelligenceModelControl
          />
        )}

        {/* 1. Daily Sales Snapshot Card */}
        <section
          aria-labelledby="snapshot-heading"
          className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <h2 id="snapshot-heading" className="font-display text-base font-semibold">
                Today&apos;s Sales Snapshot
              </h2>
            </div>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Last updated (Asia/Manila): {dashboard.snapshot.lastUpdatedManila} · Refreshes every 5 min
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5">
              <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <span>Chats started</span>
                <MessageSquare className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums">
                {dashboard.snapshot.chatsStarted}
              </p>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5">
              <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <span>Pre-orders today</span>
                <ClipboardList className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums">
                {dashboard.snapshot.preOrdersReceived}
              </p>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5">
              <div className="text-xs text-[#52525B] dark:text-[#A1A1AA]">Pre-orders pending</div>
              <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums">
                {dashboard.snapshot.preOrdersPending}
              </p>
            </div>

            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5">
              <div className="flex items-center justify-between text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <span>Tip card clicks</span>
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent-text)]" aria-hidden="true" />
              </div>
              <p className="mt-1.5 font-display text-2xl font-semibold tabular-nums">
                {dashboard.snapshot.tipCardClicks}
              </p>
            </div>

            <div className="col-span-2 sm:col-span-1 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5">
              <div className="text-xs text-[#52525B] dark:text-[#A1A1AA]">Feedback today</div>
              <p className="mt-2 text-xs font-medium tabular-nums">
                👍 {dashboard.snapshot.feedbackCounts.up} · 😐{' '}
                {dashboard.snapshot.feedbackCounts.neutral} · 👎{' '}
                {dashboard.snapshot.feedbackCounts.down}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Chats per hour bar chart */}
            <div className="lg:col-span-2 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                  Chats per hour today
                </h3>
                <span className="text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {dashboard.snapshot.peakHourLabel}
                </span>
              </div>

              <div className="flex items-end gap-1 h-24 pt-2" aria-label="Hourly chats bar chart">
                {dashboard.snapshot.hourlyChats.map((count, hour) => {
                  const pct = count > 0 ? Math.max(12, Math.round((count / maxHourly) * 100)) : 4;
                  return (
                    <div
                      key={hour}
                      title={`${hour}:00 — ${count} chat(s)`}
                      className="flex-1 flex flex-col items-center justify-end h-full gap-1"
                    >
                      <div
                        className={`w-full rounded-t ${
                          count > 0
                            ? 'bg-[#09090B] dark:bg-[#E4E4E7]'
                            : 'bg-[#E4E4E7] dark:bg-[#27272A]'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                <span>12 AM</span>
                <span>6 AM</span>
                <span>12 PM</span>
                <span>6 PM</span>
                <span>11 PM</span>
              </div>
            </div>

            {/* Top 5 most-asked menu items */}
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                Top 5 Items Asked Today
              </h3>
              {dashboard.snapshot.topItems.length === 0 ? (
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  No menu item questions recorded yet today.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {dashboard.snapshot.topItems.map((entry, idx) => (
                    <li key={entry.item} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">
                        {idx + 1}. {entry.item}
                      </span>
                      <span className="tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                        {entry.count}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        {/* 2. Daily Token Budget, Auto-Lock & Daily 6:00 AM CSV Export */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Token Budget & Lock */}
          <section
            aria-labelledby="token-lock-heading"
            className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {dashboard.tokenStatus.locked ? (
                  <Lock className="w-4 h-4 text-[#962B27]" aria-hidden="true" />
                ) : (
                  <Unlock className="w-4 h-4 text-[#D97757] dark:text-[#D97757]" aria-hidden="true" />
                )}
                <h2 id="token-lock-heading" className="font-display text-base font-semibold">
                  Daily Token Budget &amp; Auto-Lock
                </h2>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  dashboard.tokenStatus.locked
                    ? 'bg-[#962B27]/15 text-[#962B27] dark:text-[#F2B8B5]'
                    : dashboard.tokenStatus.warningReached
                    ? 'bg-[#D9822B]/15 text-[#9C570F] dark:text-[#F5C58B]'
                    : 'bg-[#D97757]/10 text-[#D97757] dark:text-[#D97757]'
                }`}
              >
                {dashboard.tokenStatus.locked
                  ? 'Locked'
                  : dashboard.tokenStatus.warningReached
                  ? 'Near Limit'
                  : 'Active'}
              </span>
            </div>

            {dashboard.tokenStatus.warningReached && !dashboard.tokenStatus.locked && (
              <div
                role="status"
                className="rounded-xl border border-[#D9822B]/40 bg-[#D9822B]/10 px-3 py-2 text-xs text-[#7D4508] dark:text-[#F5C58B] flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Gentle notice: Today&apos;s token usage passed{' '}
                  {dashboard.tokenStatus.warningThreshold.toLocaleString()}. Chat auto-locks at{' '}
                  {dashboard.tokenStatus.dailyLimit.toLocaleString()}.
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs tabular-nums">
                <span>
                  Used today: {dashboard.tokenStatus.tokensUsedToday.toLocaleString()} /{' '}
                  {dashboard.tokenStatus.dailyLimit.toLocaleString()}
                </span>
                <span>{tokenPct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
                <div
                  className={`h-full ${
                    dashboard.tokenStatus.locked
                      ? 'bg-[#962B27]'
                      : dashboard.tokenStatus.warningReached
                      ? 'bg-[#D9822B]'
                      : 'bg-[#09090B]'
                  }`}
                  style={{ width: `${tokenPct}%` }}
                />
              </div>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                Next scheduled reset: {dashboard.tokenStatus.unlockAtLabel}
              </p>
            </div>

            {dashboard.tokenStatus.locked && (
              <form onSubmit={(e) => void handleUnlockToday(e)} className="space-y-2 pt-1">
                <label htmlFor="unlock-today-pin" className={labelClass}>
                  Staff PIN required to unlock chat for today
                </label>
                <div className="flex gap-2">
                  <input
                    id="unlock-today-pin"
                    type="password"
                    value={unlockPin}
                    onChange={(e) => setUnlockPin(e.target.value)}
                    placeholder="Enter staff PIN"
                    className={inputClass}
                  />
                  <button
                    type="submit"
                    disabled={isUnlocking}
                    className="min-h-[42px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {isUnlocking ? 'Unlocking…' : 'Unlock for today'}
                  </button>
                </div>
                {unlockError && (
                  <p className="text-xs text-[#962B27] dark:text-[#F2B8B5]">{unlockError}</p>
                )}
              </form>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={
                  isResettingTokens ||
                  isLoadingResetPreview ||
                  dashboard.staffRole !== 'admin'
                }
                onClick={() => void handleOpenResetDialog()}
                className="min-h-[40px] px-3.5 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50 transition-colors"
              >
                {isLoadingResetPreview
                  ? 'Checking accounts…'
                  : isResettingTokens
                  ? 'Resetting tokens…'
                  : 'Reset all tokens'}
              </button>
              {dashboard.staffRole !== 'admin' && (
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Admin role required to reset all tokens.
                </p>
              )}
              {!dashboard.tokenStatus.locked && unlockError && (
                <p className="text-xs text-[#962B27] dark:text-[#F2B8B5]">{unlockError}</p>
              )}
            </div>

            {resetResult && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-1.5 ${
                  resetResult.ok && resetResult.changedCount > 0
                    ? 'border-[#D97757]/35 bg-[#D97757]/10'
                    : 'border-[#D9822B]/45 bg-[#D9822B]/10'
                }`}
              >
                <p
                  className={`font-semibold ${
                    resetResult.ok && resetResult.changedCount > 0
                      ? 'text-[#D97757] dark:text-[#D97757]'
                      : 'text-[#7D4508] dark:text-[#F5C58B]'
                  }`}
                >
                  {resetResult.message}
                </p>
                {resetResult.skippedAccounts.length > 0 && (
                  <ul className="space-y-0.5 text-[#52525B] dark:text-[#A1A1AA]">
                    {resetResult.skippedAccounts.slice(0, 6).map((item) => (
                      <li key={`${item.userId}-${item.reason}`}>
                        Skipped {item.email}: {item.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {dashboard.tokenStatus.lockEvents.length > 0 && (
              <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-3 space-y-1.5">
                <h3 className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  Recent Lock Events
                </h3>
                <ul className="space-y-1 text-xs text-[#52525B] dark:text-[#A1A1AA] max-h-28 overflow-y-auto">
                  {dashboard.tokenStatus.lockEvents.slice(0, 5).map((ev) => (
                    <li key={ev.id}>
                      <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                        {ev.action}
                      </span>{' '}
                      · {ev.reason} · {new Date(ev.timestamp).toLocaleString()}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Daily 6:00 AM CSV Export */}
          <section
            aria-labelledby="daily-export-heading"
            className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
                <h2 id="daily-export-heading" className="font-display text-base font-semibold">
                  Daily 6:00 AM Export
                </h2>
              </div>
              <button
                type="button"
                disabled={isRunningExport}
                onClick={() => void handleRunExportNow()}
                className="min-h-[36px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] hover:bg-[#F4F4F5] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isRunningExport ? 'Exporting…' : 'Run export now'}
              </button>
            </div>

            {dashboard.exportStatus.destinationWarning && (
              <div
                role="alert"
                className="rounded-xl border border-[#D9822B]/40 bg-[#D9822B]/10 px-3 py-2 text-xs text-[#7D4508] dark:text-[#F5C58B] flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{dashboard.exportStatus.destinationWarning}</span>
              </div>
            )}

            {(dashboard.exportStatus.lastError || exportActionError) && (
              <div
                role="alert"
                className="rounded-xl border border-[#D4756D]/40 bg-[#962B27]/10 px-3 py-2 text-xs text-[#962B27] dark:text-[#F2B8B5]"
              >
                Export error: {exportActionError || dashboard.exportStatus.lastError}
              </div>
            )}

            <div className="space-y-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
              <p>
                Last export (Asia/Manila):{' '}
                <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {dashboard.exportStatus.lastExportAtManila || 'Not exported yet'}
                </span>
              </p>
              {dashboard.exportStatus.lastExportDateKey && (
                <p>
                  Exported day: {dashboard.exportStatus.lastExportDateKey} ·{' '}
                  {dashboard.exportStatus.latestPreOrdersCount} pre-order(s) ·{' '}
                  {dashboard.exportStatus.latestFeedbackCount} feedback item(s)
                </p>
              )}
              {dashboard.exportStatus.lastDriveSyncAtManila && (
                <p>
                  Last Google Drive upload:{' '}
                  <span className="font-medium text-[#D97757] dark:text-[#D97757]">
                    {dashboard.exportStatus.lastDriveSyncAtManila}
                  </span>
                </p>
              )}
              <p>Read-only: never edits or deletes pre-orders or feedback.</p>
            </div>

            {driveSyncNotice && (
              <div
                role="status"
                className="rounded-xl border border-[#D97757]/30 bg-[#D97757]/10 px-3 py-2 text-xs text-[#D97757] dark:text-[#D97757]"
              >
                {driveSyncNotice}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isSavingToDrive}
                onClick={() => void handleSaveLatestToDrive()}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#09090B] dark:bg-[#FAFAFA] hover:opacity-90 text-[#FFFFFF] dark:text-[#09090B] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {isSavingToDrive
                    ? 'Saving to Drive…'
                    : hasDriveToken
                    ? 'Save latest export to Google Drive'
                    : 'Connect & save to Google Drive'}
                </span>
              </button>

              <button
                type="button"
                disabled={isDownloadingCsv !== null}
                onClick={() => void handleDownloadCsv('preorders')}
                className="min-h-[40px] px-3.5 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {isDownloadingCsv === 'preorders'
                    ? 'Preparing…'
                    : 'Download latest export (Pre-orders)'}
                </span>
              </button>

              <button
                type="button"
                disabled={isDownloadingCsv !== null}
                onClick={() => void handleDownloadCsv('feedback')}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] hover:bg-[#F4F4F5] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {isDownloadingCsv === 'feedback'
                    ? 'Preparing…'
                    : 'Download latest export (Feedback)'}
                </span>
              </button>

              {(() => {
                const rawFolderHref =
                  dashboard.exportStatus.lastDriveFolderUrl ||
                  dashboard.exportStatus.destinationLink ||
                  '';
                const safeFolderHref =
                  rawFolderHref.startsWith('https://') ||
                  rawFolderHref.startsWith('http://')
                    ? rawFolderHref
                    : null;
                return safeFolderHref ? (
                  <a
                    href={safeFolderHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#F4F4F5] dark:hover:bg-[#18181B]"
                  >
                    <span>Open export folder</span>
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                ) : null;
              })()}
            </div>

            {dashboard.exportStatus.failureLogs.length > 0 && (
              <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-3 space-y-1">
                <h3 className="text-xs font-semibold text-[#962B27] dark:text-[#F2B8B5]">
                  Export Failure Log (max 3 retries)
                </h3>
                <ul className="space-y-1 text-xs text-[#52525B] dark:text-[#A1A1AA] max-h-24 overflow-y-auto">
                  {dashboard.exportStatus.failureLogs.slice(0, 5).map((f) => (
                    <li key={f.id}>
                      {f.targetDateKey} (attempt {f.attempt}): {f.reason} ·{' '}
                      {new Date(f.timestamp).toLocaleString()}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        {/* 2B. Token Management Settings, Account Overrides & Audit Trail */}
        {tokenDraft && (
          <section
            aria-labelledby="token-management-heading"
            className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="token-management-heading" className="font-display text-base font-semibold">
                  Token Management, Allowances &amp; Audit Ledger
                </h2>
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Single-source-of-truth account allowances, monthly budget alerts, and reset controls.
                </p>
              </div>
              {dashboard.staffRole === 'admin' ? (
                <button
                  type="button"
                  disabled={isResettingTokens || isLoadingResetPreview}
                  onClick={() => void handleOpenResetDialog()}
                  className="min-h-[40px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {isLoadingResetPreview
                    ? 'Preparing reset…'
                    : isResettingTokens
                    ? 'Resetting…'
                    : 'Reset all tokens'}
                </button>
              ) : (
                <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Support role: view balances &amp; apply overrides (global settings admin-only)
                </span>
              )}
            </div>

            {resetJob && resetJob.status === 'running' && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-4 py-3 text-xs space-y-2"
              >
                <div className="flex items-center justify-between gap-2 font-medium">
                  <span>
                    Background reset running ({resetJob.processedAccounts} / {resetJob.totalAccounts}{' '}
                    accounts)
                  </span>
                  <span className="tabular-nums">{resetJob.progressPct}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
                  <div
                    className="h-full bg-[#09090B] transition-all duration-200"
                    style={{ width: `${Math.min(100, resetJob.progressPct)}%` }}
                  />
                </div>
              </div>
            )}

            {resetResult && (
              <div
                role="status"
                className={`rounded-xl border px-4 py-3 text-xs space-y-1.5 ${
                  resetResult.ok && resetResult.changedCount > 0
                    ? 'border-[#D97757]/35 bg-[#D97757]/10'
                    : 'border-[#D9822B]/45 bg-[#D9822B]/10'
                }`}
              >
                <p
                  className={`font-semibold ${
                    resetResult.ok && resetResult.changedCount > 0
                      ? 'text-[#D97757] dark:text-[#D97757]'
                      : 'text-[#7D4508] dark:text-[#F5C58B]'
                  }`}
                >
                  {resetResult.message}
                </p>
                {resetResult.skippedAccounts.length > 0 && (
                  <ul className="space-y-0.5 text-[#52525B] dark:text-[#A1A1AA]">
                    {resetResult.skippedAccounts.map((item) => (
                      <li key={`${item.userId}-${item.reason}`}>
                        Skipped {item.email}: {item.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Monthly Budget Progress & Threshold Alerts (50% / 80% / 100%) */}
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  Monthly Budget ({dashboard.tokenManagement.budgetStatus.monthKey})
                </span>
                <span className="tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                  {dashboard.tokenManagement.budgetStatus.tokensUsedThisMonth.toLocaleString()} /{' '}
                  {dashboard.tokenManagement.budgetStatus.monthlyBudgetTokens.toLocaleString()} tokens (
                  {dashboard.tokenManagement.budgetStatus.usagePct}%)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#E4E4E7] dark:bg-[#27272A] overflow-hidden">
                <div
                  className={`h-full ${
                    dashboard.tokenManagement.budgetStatus.usagePct >= 100
                      ? 'bg-[#962B27]'
                      : dashboard.tokenManagement.budgetStatus.usagePct >= 80
                      ? 'bg-[#D9822B]'
                      : 'bg-[#09090B]'
                  }`}
                  style={{
                    width: `${Math.min(100, Math.round(dashboard.tokenManagement.budgetStatus.usagePct))}%`,
                  }}
                />
              </div>
              {dashboard.tokenManagement.budgetStatus.alerts.length > 0 ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {dashboard.tokenManagement.budgetStatus.alerts.map((alert) => (
                    <span
                      key={alert.thresholdPct}
                      role="status"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium ${
                        alert.thresholdPct >= 100
                          ? 'bg-[#962B27]/15 text-[#962B27] dark:text-[#F2B8B5]'
                          : 'bg-[#D9822B]/15 text-[#7D4508] dark:text-[#F5C58B]'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {alert.thresholdPct}% budget alert triggered (
                        {new Date(alert.triggeredAt).toLocaleDateString()})
                      </span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Alert thresholds configured at{' '}
                  {dashboard.tokenManagement.settings.alertThresholdsPct.join('%, ')}%.
                </p>
              )}
            </div>

            {dashboard.tokenManagement.hourlyGrantsSummary && (
              <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    Hourly Token Grants (Last 24 Hours)
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-medium ${
                      dashboard.tokenManagement.hourlyGrantsSummary.enabled
                        ? 'bg-[#D97757]/15 text-[#D97757] dark:text-[#D97757]'
                        : 'bg-[#E4E4E7]/70 dark:bg-[#27272A] text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {dashboard.tokenManagement.hourlyGrantsSummary.enabled ? 'Enabled' : 'Paused (Off)'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div>
                    <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">Total granted (24h)</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {dashboard.tokenManagement.hourlyGrantsSummary.totalGrantedLast24h.toLocaleString()} tokens
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">Accounts reached</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {dashboard.tokenManagement.hourlyGrantsSummary.accountsGrantedLast24h.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">Grant events</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {dashboard.tokenManagement.hourlyGrantsSummary.grantCountLast24h.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">Cap / Expiry</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {dashboard.tokenManagement.hourlyGrantsSummary.maxBalance.toLocaleString()} /{' '}
                      {dashboard.tokenManagement.hourlyGrantsSummary.expiryHours}h
                    </div>
                  </div>
                </div>
                {dashboard.tokenManagement.hourlyGrantsSummary.lastRunAt && (
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                    Last scheduled grant:{' '}
                    {new Date(dashboard.tokenManagement.hourlyGrantsSummary.lastRunAt).toLocaleString()}
                  </p>
                )}
              </div>
            )}

            {/* Global Token Settings Form */}
            <form onSubmit={(e) => void handleSaveTokenSettings(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="tok-anon-allowance" className={labelClass}>
                    Anonymous Default Allowance
                  </label>
                  <input
                    id="tok-anon-allowance"
                    type="number"
                    min={0}
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.anonymousDefaultAllowance}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev
                          ? { ...prev, anonymousDefaultAllowance: Math.max(0, Number(e.target.value)) }
                          : prev
                      )
                    }
                    className={inputClass}
                  />
                  <p className="mt-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                    Keep at 0 while chat requires a free account.
                  </p>
                </div>

                <div>
                  <label htmlFor="tok-verified-allowance" className={labelClass}>
                    Verified Account Allowance
                  </label>
                  <input
                    id="tok-verified-allowance"
                    type="number"
                    min={0}
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.verifiedDefaultAllowance}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev
                          ? { ...prev, verifiedDefaultAllowance: Math.max(0, Number(e.target.value)) }
                          : prev
                      )
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="tok-bonus-amount" className={labelClass}>
                    Verified Gmail Bonus Tokens
                  </label>
                  <input
                    id="tok-bonus-amount"
                    type="number"
                    min={0}
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.verifiedBonusTokens}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev
                          ? { ...prev, verifiedBonusTokens: Math.max(0, Number(e.target.value)) }
                          : prev
                      )
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="tok-bonus-expiry" className={labelClass}>
                    Bonus Expiry (days)
                  </label>
                  <input
                    id="tok-bonus-expiry"
                    type="number"
                    min={1}
                    max={3650}
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.bonusExpiryDays}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev
                          ? { ...prev, bonusExpiryDays: Math.max(1, Number(e.target.value)) }
                          : prev
                      )
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="tok-reset-schedule" className={labelClass}>
                    Reset Schedule
                  </label>
                  <select
                    id="tok-reset-schedule"
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.resetSchedule}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev
                          ? { ...prev, resetSchedule: e.target.value as TokenResetSchedule }
                          : prev
                      )
                    }
                    className={inputClass}
                  >
                    <option value="manual">Manual only</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                  <p className="mt-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                    Next run:{' '}
                    {dashboard.tokenManagement.settings.nextScheduledResetAt
                      ? new Date(
                          dashboard.tokenManagement.settings.nextScheduledResetAt
                        ).toLocaleString()
                      : 'Manual only'}
                  </p>
                </div>

                <div>
                  <label htmlFor="tok-reset-scope" className={labelClass}>
                    Reset Scope
                  </label>
                  <select
                    id="tok-reset-scope"
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.resetScope}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev ? { ...prev, resetScope: e.target.value as TokenResetScope } : prev
                      )
                    }
                    className={inputClass}
                  >
                    <option value="all">All accounts</option>
                    <option value="verified">Verified accounts only</option>
                    <option value="group">Selected group</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="tok-usage-order" className={labelClass}>
                    Token Deduction Order
                  </label>
                  <select
                    id="tok-usage-order"
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.usageOrder || 'bonus_first'}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev ? { ...prev, usageOrder: e.target.value as TokenUsageOrder } : prev
                      )
                    }
                    className={inputClass}
                  >
                    <option value="bonus_first">Bonus tokens first, then base</option>
                    <option value="base_first">Base allowance first, then bonus</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="tok-monthly-budget" className={labelClass}>
                    Monthly Token Budget
                  </label>
                  <input
                    id="tok-monthly-budget"
                    type="number"
                    min={1000}
                    disabled={dashboard.staffRole !== 'admin'}
                    value={tokenDraft.monthlyBudgetTokens}
                    onChange={(e) =>
                      setTokenDraft((prev) =>
                        prev
                          ? { ...prev, monthlyBudgetTokens: Math.max(1000, Number(e.target.value)) }
                          : prev
                      )
                    }
                    className={inputClass}
                  />
                </div>

                <div className="sm:col-span-2">
                  <span className={labelClass}>Alert Thresholds (% of Monthly Budget)</span>
                  <div className="flex flex-wrap gap-3 pt-1">
                    {[50, 80, 100].map((pct) => {
                      const checked = tokenDraft.alertThresholdsPct.includes(pct);
                      return (
                        <label
                          key={pct}
                          className="inline-flex items-center gap-2 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-3 py-2 text-xs font-medium cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            disabled={dashboard.staffRole !== 'admin'}
                            checked={checked}
                            onChange={(e) => {
                              setTokenDraft((prev) => {
                                if (!prev) return prev;
                                const nextSet = e.target.checked
                                  ? Array.from(new Set([...prev.alertThresholdsPct, pct]))
                                  : prev.alertThresholdsPct.filter((v) => v !== pct);
                                return {
                                  ...prev,
                                  alertThresholdsPct:
                                    nextSet.length > 0
                                      ? nextSet.sort((a, b) => a - b)
                                      : prev.alertThresholdsPct,
                                };
                              });
                            }}
                            className="w-4 h-4 accent-[#09090B]"
                          />
                          <span>{pct}%</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {tokenDraft.resetScope === 'group' && (
                <div>
                  <label htmlFor="tok-group-emails" className={labelClass}>
                    Selected Group Emails (comma-separated)
                  </label>
                  <input
                    id="tok-group-emails"
                    type="text"
                    disabled={dashboard.staffRole !== 'admin'}
                    value={groupEmailsInput}
                    onChange={(e) => setGroupEmailsInput(e.target.value)}
                    placeholder="customer1@gmail.com, customer2@gmail.com"
                    className={inputClass}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Last global reset:{' '}
                  {dashboard.tokenManagement.settings.lastGlobalResetAt
                    ? `${new Date(
                        dashboard.tokenManagement.settings.lastGlobalResetAt
                      ).toLocaleString()} by ${dashboard.tokenManagement.settings.lastGlobalResetBy || 'staff'}`
                    : 'Never'}
                </p>
                {dashboard.staffRole === 'admin' && (
                  <button
                    type="submit"
                    disabled={isSavingTokenSettings}
                    className="min-h-[40px] px-4 rounded-xl bg-[#09090B] dark:bg-[#FAFAFA] hover:opacity-90 text-[#FFFFFF] dark:text-[#09090B] text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    {isSavingTokenSettings ? 'Saving…' : 'Save token settings'}
                  </button>
                )}
              </div>

              {tokenSettingsError && (
                <p role="alert" className="text-xs text-[#962B27] dark:text-[#F2B8B5]">
                  {tokenSettingsError}
                </p>
              )}
              {tokenSettingsNotice && (
                <p role="status" className="text-xs text-[#D97757] dark:text-[#D97757]">
                  {tokenSettingsNotice}
                </p>
              )}
            </form>

            {/* Per-Account Balances & Override (Admin + Support Staff) */}
            <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                    Account Balances &amp; Per-Account Override
                  </h3>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    Select an account to add or remove tokens with a required audit reason.
                  </p>
                </div>
                <input
                  type="search"
                  aria-label="Filter accounts by email or name"
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Search accounts…"
                  className="min-h-[36px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] text-xs"
                />
              </div>

              {(() => {
                const q = accountSearch.trim().toLowerCase();
                const filteredAccounts = dashboard.tokenManagement.accounts.filter(
                  (acc) =>
                    !q ||
                    acc.email.toLowerCase().includes(q) ||
                    acc.name.toLowerCase().includes(q)
                );
                return filteredAccounts.length === 0 ? (
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    No accounts match your filter yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#E4E4E7] dark:border-[#27272A]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FFFFFF] dark:bg-[#09090B] text-[#52525B] dark:text-[#A1A1AA] border-b border-[#E4E4E7] dark:border-[#27272A]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Account</th>
                          <th className="px-3 py-2 font-medium">Status</th>
                          <th className="px-3 py-2 font-medium">Plan</th>
                          <th className="px-3 py-2 font-medium text-right">Base</th>
                          <th className="px-3 py-2 font-medium text-right">Bonus</th>
                          <th className="px-3 py-2 font-medium text-right">Total</th>
                          <th className="px-3 py-2 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4E4E7] dark:divide-[#27272A]">
                        {filteredAccounts.slice(0, 25).map((acc) => (
                          <tr key={acc.userId}>
                            <td className="px-3 py-2">
                              <div className="font-medium">{acc.name}</div>
                              <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                                {acc.email}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              {acc.flaggedForReview
                                ? 'Flagged'
                                : acc.emailVerified
                                ? 'Verified'
                                : 'Unverified'}
                            </td>
                            <td className="px-3 py-2">
                              <select
                                aria-label={`Plan for ${acc.email}`}
                                value={acc.plan ?? 'free'}
                                disabled={
                                  dashboard.staffRole !== 'admin' ||
                                  updatingPlanUserId === acc.userId
                                }
                                onChange={(e) =>
                                  void handleUpdateAccountPlan(
                                    acc.userId,
                                    e.target.value as AccountPlan
                                  )
                                }
                                className="min-h-[30px] px-2 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] text-[11px] font-medium cursor-pointer disabled:opacity-50"
                              >
                                <option value="free">Free</option>
                                <option value="budget">Budget</option>
                                <option value="pro">Pro</option>
                              </select>
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {acc.balance.baseRemaining.toLocaleString()} /{' '}
                              {acc.balance.baseTotal.toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {acc.balance.bonusRemaining.toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {acc.balance.totalRemaining.toLocaleString()}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOverrideUserId(acc.userId);
                                  setOverrideError(null);
                                  setOverrideNotice(null);
                                }}
                                className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                                  selectedOverrideUserId === acc.userId
                                    ? 'bg-[#09090B] text-[#FFFFFF] border-[#09090B]'
                                    : 'border-[#E4E4E7] dark:border-[#27272A] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B]'
                                }`}
                              >
                                {selectedOverrideUserId === acc.userId ? 'Selected' : 'Adjust'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })()}

              {selectedOverrideUserId && (() => {
                const selectedAcc = dashboard.tokenManagement.accounts.find(
                  (a) => a.userId === selectedOverrideUserId
                );
                const selectedLedger = dashboard.tokenManagement.recentLedger.filter(
                  (entry) => entry.userId === selectedOverrideUserId
                );
                return (
                  <div className="space-y-3">
                    <form
                      onSubmit={(e) => void handleApplyAccountOverride(e)}
                      className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                    >
                      <div>
                        <label htmlFor="ovr-delta" className={labelClass}>
                          Tokens Delta (+/-)
                        </label>
                        <input
                          id="ovr-delta"
                          type="number"
                          value={overrideDeltaInput}
                          onChange={(e) => setOverrideDeltaInput(e.target.value)}
                          placeholder="e.g., 5000 or -2000"
                          className={inputClass}
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label htmlFor="ovr-reason" className={labelClass}>
                          Required Reason
                        </label>
                        <input
                          id="ovr-reason"
                          type="text"
                          value={overrideReasonInput}
                          onChange={(e) => setOverrideReasonInput(e.target.value)}
                          placeholder="e.g., Customer service credit for delayed response"
                          className={inputClass}
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isApplyingOverride}
                        className="min-h-[42px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        {isApplyingOverride ? 'Applying…' : 'Apply override'}
                      </button>
                    </form>

                    {selectedAcc && (
                      <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">
                            {selectedAcc.name} ({selectedAcc.email})
                          </span>
                          <span className="text-[#52525B] dark:text-[#A1A1AA]">
                            Bonus status: <strong>{selectedAcc.balance.bonusStatus}</strong>
                            {selectedAcc.balance.bonusExpiresAt
                              ? ` · Expires ${new Date(
                                  selectedAcc.balance.bonusExpiresAt
                                ).toLocaleDateString()}`
                              : ''}
                          </span>
                        </div>
                        {selectedLedger.length === 0 ? (
                          <p className="text-[#52525B] dark:text-[#A1A1AA]">
                            No recent ledger entries for this account.
                          </p>
                        ) : (
                          <div className="max-h-36 overflow-y-auto space-y-1 border-t border-[#E4E4E7] dark:border-[#27272A] pt-2">
                            {selectedLedger.slice(0, 15).map((entry) => (
                              <div
                                key={entry.id}
                                className="flex flex-wrap justify-between gap-2 text-[11px]"
                              >
                                <span>
                                  <strong>{entry.eventType}</strong> ·{' '}
                                  {entry.amount >= 0
                                    ? `+${entry.amount.toLocaleString()}`
                                    : entry.amount.toLocaleString()}{' '}
                                  · {entry.reason}
                                </span>
                                <span className="text-[#52525B] dark:text-[#A1A1AA]">
                                  {new Date(entry.timestamp).toLocaleString()}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {(dashboard.tokenManagement.heldBonusGrants?.length ?? 0) > 0 && (
                <div className="rounded-xl border border-[#D9822B]/40 bg-[#D9822B]/10 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#7D4508] dark:text-[#F5C58B]">
                      Flagged Bonus Reviews ({dashboard.tokenManagement.heldBonusGrants?.length})
                    </span>
                    {reviewActionError && (
                      <span role="alert" className="text-[#962B27] dark:text-[#F2B8B5]">
                        {reviewActionError}
                      </span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {dashboard.tokenManagement.heldBonusGrants!.map((grant) => (
                      <div
                        key={grant.grantKey}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-3"
                      >
                        <div>
                          <div className="font-medium">
                            {grant.email} · {grant.totalTokens.toLocaleString()} tokens
                          </div>
                          <div className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                            Signals: {(grant.flagReasons ?? ['abuse_review']).join(', ')} ·{' '}
                            {new Date(grant.grantedAt).toLocaleString()}
                          </div>
                        </div>
                        {dashboard.staffRole === 'admin' && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={reviewActionGrantKey === grant.grantKey}
                              onClick={() => void handleBonusReviewDecision(grant.grantKey, 'approve')}
                              className="min-h-[32px] px-3 rounded-lg bg-[#D97757] hover:bg-[#C86A4B] text-[#141413] text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Approve bonus
                            </button>
                            <button
                              type="button"
                              disabled={reviewActionGrantKey === grant.grantKey}
                              onClick={() => void handleBonusReviewDecision(grant.grantKey, 'reject')}
                              className="min-h-[32px] px-3 rounded-lg bg-[#962B27] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {overrideError && (
                <p role="alert" className="text-xs text-[#962B27] dark:text-[#F2B8B5]">
                  {overrideError}
                </p>
              )}
              {overrideNotice && (
                <p role="status" className="text-xs text-[#D97757] dark:text-[#D97757]">
                  {overrideNotice}
                </p>
              )}
            </div>

            {/* Audit Trail: Ledger / Settings Changes / Reset Attempts */}
            <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                  Token Audit Logs
                </h3>
                <div className="flex gap-1.5" role="tablist" aria-label="Token audit tabs">
                  {(
                    [
                      ['ledger', `Ledger (${dashboard.tokenManagement.recentLedger.length})`],
                      ['settings', `Settings (${dashboard.tokenManagement.settingsAudit.length})`],
                      ['resets', `Resets (${dashboard.tokenManagement.resetAttempts.length})`],
                    ] as Array<[TokenAuditTab, string]>
                  ).map(([tabId, label]) => (
                    <button
                      key={tabId}
                      type="button"
                      role="tab"
                      aria-selected={tokenAuditTab === tabId}
                      onClick={() => setTokenAuditTab(tabId)}
                      className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                        tokenAuditTab === tabId
                          ? 'bg-[#09090B] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#09090B]'
                          : 'border border-[#E4E4E7] dark:border-[#27272A] text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3 text-xs space-y-2">
                {tokenAuditTab === 'ledger' &&
                  (dashboard.tokenManagement.recentLedger.length === 0 ? (
                    <p className="text-[#52525B] dark:text-[#A1A1AA]">No ledger entries yet.</p>
                  ) : (
                    dashboard.tokenManagement.recentLedger.slice(0, 40).map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E4E4E7]/60 dark:border-[#27272A]/60 pb-1.5 last:border-none"
                      >
                        <div>
                          <span className="font-semibold">{entry.eventType}</span> ·{' '}
                          <span className="tabular-nums">
                            {entry.amount >= 0 ? `+${entry.amount.toLocaleString()}` : entry.amount.toLocaleString()}
                          </span>{' '}
                          {typeof entry.previousTotalBalance === 'number' &&
                            typeof entry.newTotalBalance === 'number' && (
                              <span className="text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                                ({entry.previousTotalBalance.toLocaleString()} →{' '}
                                {entry.newTotalBalance.toLocaleString()})
                              </span>
                            )}{' '}
                          · {entry.reason}
                          {entry.actor ? ` · by ${entry.actor}` : ''}
                        </div>
                        <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                          {entry.userId} · {new Date(entry.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))
                  ))}

                {tokenAuditTab === 'settings' &&
                  (dashboard.tokenManagement.settingsAudit.length === 0 ? (
                    <p className="text-[#52525B] dark:text-[#A1A1AA]">No setting changes logged yet.</p>
                  ) : (
                    dashboard.tokenManagement.settingsAudit.map((entry) => (
                      <div
                        key={entry.id}
                        className="border-b border-[#E4E4E7]/60 dark:border-[#27272A]/60 pb-1.5 last:border-none space-y-0.5"
                      >
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold">
                            {entry.actor} ({entry.role})
                          </span>
                          <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                            {new Date(entry.timestamp).toLocaleString()}
                          </span>
                        </div>
                        {entry.changes.map((c, idx) => (
                          <div key={idx} className="text-[#52525B] dark:text-[#A1A1AA]">
                            {c.field}: {JSON.stringify(c.oldValue)} → {JSON.stringify(c.newValue)}
                          </div>
                        ))}
                      </div>
                    ))
                  ))}

                {tokenAuditTab === 'resets' &&
                  (dashboard.tokenManagement.resetAttempts.length === 0 ? (
                    <p className="text-[#52525B] dark:text-[#A1A1AA]">No reset attempts logged yet.</p>
                  ) : (
                    dashboard.tokenManagement.resetAttempts.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-wrap justify-between gap-2 border-b border-[#E4E4E7]/60 dark:border-[#27272A]/60 pb-1.5 last:border-none"
                      >
                        <div>
                          <span className="font-semibold">{entry.status}</span> · scope:{' '}
                          {entry.scope} · {entry.changedCount} updated, +
                          {entry.totalTokensAdded.toLocaleString()} tokens, {entry.skippedCount} skipped · by{' '}
                          {entry.actor}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </div>
                        <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                          {new Date(entry.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))
                  ))}
              </div>
            </div>
          </section>
        )}

        {/* 3. Today's Update Editor */}
        <section
          aria-labelledby="today-update-heading"
          className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="today-update-heading" className="font-display text-base font-semibold">
                Today&apos;s Update
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                Applies immediately to VEX AI replies and the &ldquo;What&apos;s new&rdquo; banner.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={draftConfig.SHOW_TODAY_UPDATE}
                onChange={(e) => updateDraftField('SHOW_TODAY_UPDATE', e.target.checked, true)}
                className="w-4 h-4 accent-[#09090B]"
              />
              <span>Show Today&apos;s Update in chat</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="admin-today-specials" className={labelClass}>
                Today&apos;s Specials (TODAY_SPECIALS)
              </label>
              <textarea
                id="admin-today-specials"
                rows={3}
                value={draftConfig.TODAY_SPECIALS}
                onChange={(e) => updateDraftField('TODAY_SPECIALS', e.target.value)}
                placeholder="e.g., Ube cheese pandesal, Warm banana bread loaves"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="admin-today-sold-out" className={labelClass}>
                Sold Out Today (TODAY_SOLD_OUT)
              </label>
              <textarea
                id="admin-today-sold-out"
                rows={3}
                value={draftConfig.TODAY_SOLD_OUT}
                onChange={(e) => updateDraftField('TODAY_SOLD_OUT', e.target.value)}
                placeholder="e.g., Croissants, Country sourdough"
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isSavingConfig || dashboard.staffRole !== 'admin'}
              onClick={() => void persistConfigCandidate(draftConfig)}
              className="min-h-[42px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-sm font-medium cursor-pointer disabled:opacity-50 transition-colors duration-150"
            >
              {isSavingConfig ? 'Saving…' : "Save Today's Update"}
            </button>
          </div>
        </section>

        {/* 4. Pre-order List */}
        <section
          aria-labelledby="preorders-heading"
          className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="preorders-heading" className="font-display text-base font-semibold">
                Pre-Orders (ORDER NOTE Summaries)
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                Confirmed pre-order summaries captured from customer chats.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter pre-orders by status">
              {PREORDER_FILTERS.map((filter) => {
                const active = preOrderFilter === filter;
                return (
                  <button
                    key={filter}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPreOrderFilter(filter)}
                    className={`min-h-[36px] px-3 rounded-xl text-xs font-medium cursor-pointer transition-colors duration-150 ${
                      active
                        ? 'bg-[#09090B] dark:bg-[#FAFAFA] text-[#FFFFFF] dark:text-[#09090B]'
                        : 'border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA]'
                    }`}
                  >
                    {filter} ({preOrderCounts[filter]})
                  </button>
                );
              })}
            </div>
          </div>

          {filteredPreOrders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E4E4E7] dark:border-[#27272A] p-6 text-center text-sm text-[#52525B] dark:text-[#A1A1AA]">
              No pre-orders matching &ldquo;{preOrderFilter}&rdquo; yet.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPreOrders.map((order) => (
                <article
                  key={order.id}
                  className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold">
                          {order.customerName}
                        </span>
                        <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                          {order.contactNumber}
                        </span>
                      </div>
                      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                        {order.items} · Qty: {order.quantity} · Pickup: {order.pickupDateTime}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor={`status-${order.id}`} className="sr-only">
                        Order status for {order.customerName}
                      </label>
                      <select
                        id={`status-${order.id}`}
                        disabled={updatingOrderId === order.id}
                        value={order.status}
                        onChange={(e) =>
                          void handleUpdatePreOrderStatus(
                            order.id,
                            e.target.value as PreOrderStatus
                          )
                        }
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]"
                      >
                        {PREORDER_STATUS_OPTIONS.map((statusOption) => (
                          <option key={statusOption} value={statusOption}>
                            {statusOption}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => void handleCopyOrderNote(order)}
                        className="min-h-[36px] px-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedOrderId === order.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#D97757] dark:text-[#D97757]" aria-hidden="true" />
                            <span>Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy note</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <pre className="rounded-lg bg-[#F4F4F5] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-3 text-xs font-mono leading-relaxed whitespace-pre-wrap text-[#09090B] dark:text-[#FAFAFA]">
                    {order.rawOrderNote}
                  </pre>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* 5. Weekly Report (Monday 7:00 AM Asia/Manila) */}
        <section
          aria-labelledby="weekly-report-heading"
          className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="weekly-report-heading" className="font-display text-base font-semibold">
                Weekly Report ({dashboard.weeklyReport.periodLabel})
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                Generated Mondays 7:00 AM (Asia/Manila) · {dashboard.weeklyReport.summary}
              </p>
            </div>
            <button
              type="button"
              disabled={isRefreshingReport}
              onClick={() => void handleRefreshWeeklyReport()}
              className="min-h-[36px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] hover:bg-[#F4F4F5] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingReport ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh report</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5 space-y-1">
              <div className="font-semibold text-[#52525B] dark:text-[#A1A1AA]">Pre-orders (7d)</div>
              <p>
                Total: {dashboard.weeklyReport.preOrderSummary.total} · Pending:{' '}
                {dashboard.weeklyReport.preOrderSummary.pending} · Confirmed:{' '}
                {dashboard.weeklyReport.preOrderSummary.confirmed} · Changed:{' '}
                {dashboard.weeklyReport.preOrderSummary.changedOrCancelled}
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5 space-y-1">
              <div className="font-semibold text-[#52525B] dark:text-[#A1A1AA]">Feedback (7d)</div>
              <p>
                👍 {dashboard.weeklyReport.feedbackSummary.up} · 😐{' '}
                {dashboard.weeklyReport.feedbackSummary.neutral} · 👎{' '}
                {dashboard.weeklyReport.feedbackSummary.down}
              </p>
            </div>
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5 space-y-1">
              <div className="font-semibold text-[#52525B] dark:text-[#A1A1AA]">Token Usage (7d)</div>
              <p>
                {dashboard.weeklyReport.tokenUsageSummary.totalTokens.toLocaleString()} tokens · Limit
                hits:{' '}
                {dashboard.weeklyReport.tokenUsageSummary.daysHitLimit.length > 0
                  ? dashboard.weeklyReport.tokenUsageSummary.daysHitLimit.join(', ')
                  : 'None'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-2">
              <h3 className="font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                Top 10 Questions by Topic
              </h3>
              {dashboard.weeklyReport.topQuestions.length === 0 ? (
                <p className="text-[#52525B] dark:text-[#A1A1AA]">No questions logged this week.</p>
              ) : (
                <ul className="space-y-1.5">
                  {dashboard.weeklyReport.topQuestions.map((q, idx) => (
                    <li key={idx} className="flex items-start justify-between gap-2">
                      <span>
                        <span className="font-semibold">[{q.topic}]</span> {q.question}
                      </span>
                      <span className="tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                        {q.count}x
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 space-y-2">
              <h3 className="font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                Unanswered Questions &amp; Latest Feedback
              </h3>
              {dashboard.weeklyReport.unansweredQuestions.length === 0 ? (
                <p className="text-[#52525B] dark:text-[#A1A1AA]">No unanswered questions.</p>
              ) : (
                <ul className="space-y-1 list-disc pl-4">
                  {dashboard.weeklyReport.unansweredQuestions.slice(0, 6).map((uq, idx) => (
                    <li key={idx}>{uq}</li>
                  ))}
                </ul>
              )}
              {dashboard.weeklyReport.feedbackSummary.latestComments.length > 0 && (
                <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-2 mt-2 space-y-1">
                  <span className="font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    Latest 5 Comments:
                  </span>
                  {dashboard.weeklyReport.feedbackSummary.latestComments.map((c, idx) => (
                    <p key={idx}>
                      {c.rating === 'up' ? '👍' : c.rating === 'neutral' ? '😐' : '👎'} {c.comment}{' '}
                      <span className="text-[#52525B] dark:text-[#A1A1AA]">({c.dateKey})</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>

          {dashboard.weeklyReport.suggestedChanges.length > 0 && (
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-4 text-xs space-y-1.5">
              <h3 className="font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
                Suggested Config Changes (manual review only)
              </h3>
              <ul className="list-disc pl-4 space-y-1">
                {dashboard.weeklyReport.suggestedChanges.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="border-t border-[#E4E4E7] dark:border-[#27272A] pt-3 flex flex-wrap items-center justify-between gap-3">
            {dashboard.weeklyReport.reviewedAt ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D97757] dark:text-[#D97757]">
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>
                  Reviewed by {dashboard.weeklyReport.reviewedBy || 'staff'} on{' '}
                  {new Date(dashboard.weeklyReport.reviewedAt).toLocaleString()}
                </span>
              </span>
            ) : (
              <form
                onSubmit={(e) => void handleMarkReportReviewed(e)}
                className="flex flex-wrap items-center gap-2"
              >
                <label htmlFor="weekly-review-pin" className="text-xs font-medium">
                  Mark as reviewed (Staff PIN):
                </label>
                <input
                  id="weekly-review-pin"
                  type="password"
                  value={reviewPin}
                  onChange={(e) => setReviewPin(e.target.value)}
                  placeholder="Staff PIN"
                  className="min-h-[36px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] text-xs"
                />
                <button
                  type="submit"
                  disabled={isReviewingReport}
                  className="min-h-[36px] px-3.5 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {isReviewingReport ? 'Saving…' : 'Mark as reviewed'}
                </button>
                {reviewError && (
                  <span className="text-xs text-[#962B27] dark:text-[#F2B8B5]">{reviewError}</span>
                )}
              </form>
            )}
          </div>
        </section>

        {/* 5b. 24/7 Operations, Health & Scheduled Jobs */}
        {dashboard.opsHealth && (
          <section
            aria-labelledby="ops-health-heading"
            className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="ops-health-heading" className="font-display text-base font-semibold">
                  24/7 Operations &amp; Scheduled Jobs
                </h2>
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  Timezone: {dashboard.opsHealth.timezone} · Health interval:{' '}
                  {dashboard.opsHealth.healthCheckMinutes}m · Memory:{' '}
                  {dashboard.opsHealth.rssMb}MB RSS / {dashboard.opsHealth.memoryLimitMb}MB cap ·
                  Storage: {dashboard.opsHealth.storage.status}
                  {dashboard.opsHealth.storage.reconnectAttempts > 0
                    ? ` (${dashboard.opsHealth.storage.reconnectAttempts} reconnects)`
                    : ''}
                </p>
              </div>
              {dashboard.staffRole === 'admin' && (
                <button
                  type="button"
                  disabled={isTestingStatusCheck}
                  onClick={() => void handleTestDailyStatusCheck()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {isTestingStatusCheck ? 'Checking…' : 'Send test status check'}
                </button>
              )}
            </div>

            {opsActionNotice && (
              <p className="rounded-xl border border-[#4D7C5D]/40 bg-[#4D7C5D]/10 px-3 py-2 text-xs text-[#2B593F] dark:text-[#A3D9B5]">
                {opsActionNotice}
              </p>
            )}
            {opsActionError && (
              <p className="rounded-xl border border-[#C94B4B]/40 bg-[#C94B4B]/10 px-3 py-2 text-xs text-[#962B27] dark:text-[#F2B8B5]">
                {opsActionError}
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
              {(Object.keys(dashboard.opsHealth.jobs) as ScheduledJobName[]).map((jobName) => {
                const latest = dashboard.opsHealth?.jobs[jobName];
                return (
                  <div
                    key={jobName}
                    className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold flex items-center gap-2">
                        <span className="truncate">{jobName}</span>
                        {latest && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-medium ${
                              latest.status === 'error'
                                ? 'bg-[#C94B4B]/15 text-[#962B27] dark:text-[#F2B8B5]'
                                : 'bg-[#4D7C5D]/15 text-[#2B593F] dark:text-[#A3D9B5]'
                            }`}
                          >
                            {latest.status}
                          </span>
                        )}
                      </div>
                      <p className="text-[#52525B] dark:text-[#A1A1AA] truncate">
                        {latest
                          ? `${latest.startedAtManila} — ${latest.result}`
                          : 'No recorded run yet'}
                      </p>
                    </div>
                    {dashboard.staffRole === 'admin' && (
                      <button
                        type="button"
                        disabled={runningOpsJob === jobName}
                        onClick={() => void handleRunOpsJob(jobName)}
                        className="shrink-0 min-h-[36px] px-3 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] hover:bg-[#F4F4F5] text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        {runningOpsJob === jobName ? 'Running…' : 'Run now'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {dashboard.opsHealth.recentUptimeAlerts.length > 0 && (
              <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3 text-xs space-y-1.5">
                <div className="font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                  Recent Uptime Alerts
                </div>
                {dashboard.opsHealth.recentUptimeAlerts.slice(0, 5).map((alert, idx) => (
                  <p key={`${alert.timestamp}-${idx}`} className="text-[#52525B] dark:text-[#A1A1AA]">
                    <span className="font-medium text-[#09090B] dark:text-[#FFFFFF]">
                      {alert.subject}
                    </span>{' '}
                    — {alert.detail} ({alert.timestamp})
                  </p>
                ))}
              </div>
            )}
          </section>
        )}

        {/* 6. Failure Logs */}
        {dashboard.failureLogs.length > 0 && (
          <section
            aria-labelledby="failure-logs-heading"
            className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-3"
          >
            <h2 id="failure-logs-heading" className="font-display text-base font-semibold">
              Model &amp; Chat Failure Logs
            </h2>
            <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
              {dashboard.failureLogs.slice(0, 15).map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3"
                >
                  <div className="flex flex-wrap justify-between gap-2 font-medium">
                    <span>{log.modelAttempted}</span>
                    <span className="text-[#52525B] dark:text-[#A1A1AA]">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1 text-[#962B27] dark:text-[#F2B8B5]">{log.reason}</p>
                  {log.userMessagePreview && (
                    <p className="mt-0.5 text-[#52525B] dark:text-[#A1A1AA]">
                      Prompt: &ldquo;{log.userMessagePreview}&rdquo;
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 7. Bakery & Assistant Settings Panel */}
        <section
          aria-labelledby="settings-heading"
          className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-[var(--accent-text)]" aria-hidden="true" />
              <h2 id="settings-heading" className="font-display text-base font-semibold">
                Bakery &amp; Assistant Settings
              </h2>
            </div>

            {dashboard.staffRole === 'admin' ? (
              <button
                type="button"
                disabled={isSavingConfig}
                onClick={() => void persistConfigCandidate(draftConfig)}
                className="min-h-[40px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isSavingConfig ? 'Saving…' : 'Save settings'}
              </button>
            ) : (
              <span className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                Admin role required to save global settings
              </span>
            )}
          </div>

          {/* Group 1: Bakery Info */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
              Bakery Info
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cfg-bakery-name" className={labelClass}>
                  Bakery Name (BAKERY_NAME)
                </label>
                <input
                  id="cfg-bakery-name"
                  type="text"
                  value={draftConfig.BAKERY_NAME}
                  onChange={(e) => updateDraftField('BAKERY_NAME', e.target.value)}
                  className={inputClass}
                />
                {fieldErrors.BAKERY_NAME && (
                  <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">{fieldErrors.BAKERY_NAME}</p>
                )}
              </div>

              <div>
                <label htmlFor="cfg-assistant-name" className={labelClass}>
                  Assistant Name (ASSISTANT_NAME)
                </label>
                <input
                  id="cfg-assistant-name"
                  type="text"
                  value={draftConfig.ASSISTANT_NAME}
                  onChange={(e) => updateDraftField('ASSISTANT_NAME', e.target.value)}
                  className={inputClass}
                />
                {fieldErrors.ASSISTANT_NAME && (
                  <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">{fieldErrors.ASSISTANT_NAME}</p>
                )}
              </div>

              <div>
                <label htmlFor="cfg-tagline" className={labelClass}>
                  Assistant Tagline (optional)
                </label>
                <input
                  id="cfg-tagline"
                  type="text"
                  value={draftConfig.ASSISTANT_TAGLINE}
                  onChange={(e) => updateDraftField('ASSISTANT_TAGLINE', e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="cfg-main-phone" className={labelClass}>
                  Main Phone (MAIN_PHONE)
                </label>
                <input
                  id="cfg-main-phone"
                  type="text"
                  value={draftConfig.MAIN_PHONE}
                  onChange={(e) => updateDraftField('MAIN_PHONE', e.target.value)}
                  className={inputClass}
                />
                {fieldErrors.MAIN_PHONE && (
                  <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">{fieldErrors.MAIN_PHONE}</p>
                )}
              </div>

              <div>
                <label htmlFor="cfg-order-email" className={labelClass}>
                  Order Email (ORDER_EMAIL)
                </label>
                <input
                  id="cfg-order-email"
                  type="email"
                  value={draftConfig.ORDER_EMAIL}
                  onChange={(e) => updateDraftField('ORDER_EMAIL', e.target.value)}
                  className={inputClass}
                />
                {fieldErrors.ORDER_EMAIL && (
                  <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">{fieldErrors.ORDER_EMAIL}</p>
                )}
              </div>

              <div>
                <label htmlFor="cfg-address" className={labelClass}>
                  Store Address (ADDRESS)
                </label>
                <input
                  id="cfg-address"
                  type="text"
                  value={draftConfig.ADDRESS}
                  onChange={(e) => updateDraftField('ADDRESS', e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="md:col-span-2">
                <label htmlFor="cfg-allergen" className={labelClass}>
                  Allergen Info (ALLERGEN_INFO — VEX AI answers allergen questions only from this)
                </label>
                <textarea
                  id="cfg-allergen"
                  rows={2}
                  value={draftConfig.ALLERGEN_INFO}
                  onChange={(e) => updateDraftField('ALLERGEN_INFO', e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Group 2: Reply Rules & Assistant Behavior */}
          <div className="space-y-3 pt-4 border-t border-[#E4E4E7] dark:border-[#27272A]">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
              Reply Rules &amp; Behavior
            </h3>
            <div className="space-y-4">
              <div>
                <label htmlFor="cfg-greeting" className={labelClass}>
                  Greeting Message (GREETING)
                </label>
                <input
                  id="cfg-greeting"
                  type="text"
                  value={draftConfig.GREETING}
                  onChange={(e) => updateDraftField('GREETING', e.target.value)}
                  className={inputClass}
                />
                {fieldErrors.GREETING && (
                  <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">{fieldErrors.GREETING}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="cfg-language" className={labelClass}>
                    Language Mode (LANGUAGE_MODE)
                  </label>
                  <select
                    id="cfg-language"
                    value={draftConfig.LANGUAGE_MODE}
                    onChange={(e) =>
                      updateDraftField('LANGUAGE_MODE', e.target.value as LanguageMode, true)
                    }
                    className={inputClass}
                  >
                    {ALLOWED_LANGUAGE_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {mode}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="cfg-reply-length" className={labelClass}>
                    Reply Length (REPLY_LENGTH)
                  </label>
                  <select
                    id="cfg-reply-length"
                    value={draftConfig.REPLY_LENGTH}
                    onChange={(e) =>
                      updateDraftField('REPLY_LENGTH', e.target.value as ReplyLengthMode, true)
                    }
                    className={inputClass}
                  >
                    {ALLOWED_REPLY_LENGTHS.map((len) => (
                      <option key={len} value={len}>
                        {len}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="cfg-max-tokens" className={labelClass}>
                    Max Output Tokens (MAX_OUTPUT_TOKENS)
                  </label>
                  <input
                    id="cfg-max-tokens"
                    type="number"
                    min={1}
                    value={draftConfig.MAX_OUTPUT_TOKENS}
                    onChange={(e) =>
                      updateDraftField('MAX_OUTPUT_TOKENS', Number(e.target.value))
                    }
                    className={inputClass}
                  />
                  {fieldErrors.MAX_OUTPUT_TOKENS && (
                    <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">
                      {fieldErrors.MAX_OUTPUT_TOKENS}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="cfg-history-messages" className={labelClass}>
                    History Messages (HISTORY_MESSAGES)
                  </label>
                  <input
                    id="cfg-history-messages"
                    type="number"
                    min={1}
                    value={draftConfig.HISTORY_MESSAGES}
                    onChange={(e) =>
                      updateDraftField('HISTORY_MESSAGES', Number(e.target.value))
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="cfg-daily-limit" className={labelClass}>
                    Daily Token Limit (DAILY_TOKEN_LIMIT)
                  </label>
                  <input
                    id="cfg-daily-limit"
                    type="number"
                    min={1}
                    value={draftConfig.DAILY_TOKEN_LIMIT}
                    onChange={(e) =>
                      updateDraftField('DAILY_TOKEN_LIMIT', Number(e.target.value))
                    }
                    className={inputClass}
                  />
                  {fieldErrors.DAILY_TOKEN_LIMIT && (
                    <p className="mt-1 text-xs text-[#962B27]">{fieldErrors.DAILY_TOKEN_LIMIT}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="cfg-token-warning" className={labelClass}>
                    Token Warning At (TOKEN_WARNING_AT)
                  </label>
                  <input
                    id="cfg-token-warning"
                    type="number"
                    min={1}
                    value={draftConfig.TOKEN_WARNING_AT}
                    onChange={(e) =>
                      updateDraftField('TOKEN_WARNING_AT', Number(e.target.value))
                    }
                    className={inputClass}
                  />
                  {fieldErrors.TOKEN_WARNING_AT && (
                    <p className="mt-1 text-xs text-[#962B27]">{fieldErrors.TOKEN_WARNING_AT}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="cfg-model-fast" className={labelClass}>
                    Free Plan Model (MODEL_FAST)
                  </label>
                  <input
                    id="cfg-model-fast"
                    type="text"
                    value={draftConfig.MODEL_FAST}
                    onChange={(e) => updateDraftField('MODEL_FAST', e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <label htmlFor="cfg-model-full" className={labelClass}>
                    Full Model (MODEL_FULL)
                  </label>
                  <input
                    id="cfg-model-full"
                    type="text"
                    value={draftConfig.MODEL_FULL}
                    onChange={(e) => updateDraftField('MODEL_FULL', e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="cfg-staff-pin" className={labelClass}>
                      {dashboard.hasStaffPin ? 'Rotate Staff PIN (optional)' : 'Set Staff PIN (4-24 chars)'}
                    </label>
                    <button
                      type="button"
                      disabled={isResettingPin || dashboard.staffRole !== 'admin'}
                      onClick={() => void handleResetStaffPin()}
                      className="text-xs font-medium text-[#962B27] dark:text-[#F2B8B5] hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {isResettingPin ? 'Resetting…' : 'Reset Staff PIN'}
                    </button>
                  </div>
                  <input
                    id="cfg-staff-pin"
                    type="password"
                    autoComplete="new-password"
                    value={draftConfig.STAFF_PIN}
                    onChange={(e) => updateDraftField('STAFF_PIN', e.target.value)}
                    placeholder={dashboard.hasStaffPin ? 'Leave blank to keep current PIN' : 'Enter new staff PIN'}
                    className={inputClass}
                  />
                  {fieldErrors.STAFF_PIN && (
                    <p className="mt-1 text-xs text-[#962B27]">{fieldErrors.STAFF_PIN}</p>
                  )}
                  {staffPinNotice && (
                    <p
                      role="status"
                      className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]"
                    >
                      {staffPinNotice}
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Group 3: Features & Export */}
          <div className="space-y-3 pt-4 border-t border-[#E4E4E7] dark:border-[#27272A]">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#52525B] dark:text-[#A1A1AA]">
              Features &amp; Export
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
              <label className="flex items-center gap-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-3 py-2.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfig.SEARCH_ENABLED}
                  onChange={(e) => updateDraftField('SEARCH_ENABLED', e.target.checked, true)}
                  className="w-4 h-4 accent-[#09090B]"
                />
                <span>Google Search</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-3 py-2.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfig.PREORDER_ENABLED}
                  onChange={(e) => updateDraftField('PREORDER_ENABLED', e.target.checked, true)}
                  className="w-4 h-4 accent-[#09090B]"
                />
                <span>Pre-orders</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-3 py-2.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfig.TIP_CARD_ENABLED}
                  onChange={(e) => updateDraftField('TIP_CARD_ENABLED', e.target.checked, true)}
                  className="w-4 h-4 accent-[#09090B]"
                />
                <span>Tip card</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-3 py-2.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfig.SHOW_TYPING_INDICATOR}
                  onChange={(e) => updateDraftField('SHOW_TYPING_INDICATOR', e.target.checked, true)}
                  className="w-4 h-4 accent-[#09090B]"
                />
                <span>Typing indicator</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-3 py-2.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftConfig.PERSIST_CUSTOMER_MEMORY}
                  onChange={(e) =>
                    updateDraftField('PERSIST_CUSTOMER_MEMORY', e.target.checked, true)
                  }
                  className="w-4 h-4 accent-[#09090B]"
                />
                <span>Persist memory</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div>
                <label htmlFor="cfg-export-dest" className={labelClass}>
                  Export Destination (EXPORT_DESTINATION — Google Drive folder link or subfolder)
                </label>
                <input
                  id="cfg-export-dest"
                  type="text"
                  value={draftConfig.EXPORT_DESTINATION}
                  onChange={(e) => updateDraftField('EXPORT_DESTINATION', e.target.value)}
                  placeholder="https://drive.google.com/drive/folders/... or daily-exports"
                  className={inputClass}
                />
                {fieldErrors.EXPORT_DESTINATION && (
                  <p className="mt-1 text-xs text-[#962B27]">{fieldErrors.EXPORT_DESTINATION}</p>
                )}
              </div>

              <div>
                <label htmlFor="cfg-large-order" className={labelClass}>
                  Large Order Threshold (pieces)
                </label>
                <input
                  id="cfg-large-order"
                  type="number"
                  min={1}
                  value={draftConfig.LARGE_ORDER_THRESHOLD}
                  onChange={(e) =>
                    updateDraftField('LARGE_ORDER_THRESHOLD', Number(e.target.value))
                  }
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="cfg-tip-number" className={labelClass}>
                  GCash / Tip Number (TIP_NUMBER)
                </label>
                <input
                  id="cfg-tip-number"
                  type="text"
                  value={draftConfig.TIP_NUMBER}
                  onChange={(e) => updateDraftField('TIP_NUMBER', e.target.value)}
                  className={inputClass}
                />
                {fieldErrors.TIP_NUMBER && (
                  <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">{fieldErrors.TIP_NUMBER}</p>
                )}
              </div>

              <div>
                <label htmlFor="cfg-tip-qr" className={labelClass}>
                  GCash QR URL (TIP_QR_URL)
                </label>
                <input
                  id="cfg-tip-qr"
                  type="text"
                  value={draftConfig.TIP_QR_URL}
                  onChange={(e) => updateDraftField('TIP_QR_URL', e.target.value)}
                  placeholder="Leave empty to hide QR"
                  className={inputClass}
                />
                {fieldErrors.TIP_QR_URL && (
                  <p className="mt-1 text-xs text-[#962B27] dark:text-[#F2B8B5]">{fieldErrors.TIP_QR_URL}</p>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-5xl px-4 sm:px-6 pb-6 pt-2 flex justify-center md:justify-end">
        <a
          href="https://apexstudios.example.com"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-[44px] items-center px-1.5 whitespace-nowrap text-[13px] text-[#52525B] dark:text-[#A1A1AA] hover:underline decoration-[#09090B] dark:decoration-[#E4E4E7] decoration-2 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#09090B] rounded-lg"
        >
          VEX AI · Your AI. Your intelligence. Your VEX.
        </a>
      </footer>

      {resetPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-tokens-dialog-title"
        >
          <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto touch-scroll rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4 shadow-xl">
            <h3 id="reset-tokens-dialog-title" className="font-display text-base font-semibold">
              Confirm global token reset
            </h3>
            <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] p-3.5 text-xs space-y-1.5">
              <p>
                Reset scope: <span className="font-semibold">{resetPreview.scope}</span>
              </p>
              <p>
                Accounts affected:{' '}
                <span className="font-semibold tabular-nums">{resetPreview.affectedCount}</span>
              </p>
              <p>
                Total tokens to add:{' '}
                <span className="font-semibold tabular-nums">
                  +{resetPreview.totalTokensToAdd.toLocaleString()}
                </span>
              </p>
              {resetPreview.skippedCount > 0 && (
                <div className="text-[#52525B] dark:text-[#A1A1AA] space-y-1">
                  <p>
                    Accounts skipped: {resetPreview.skippedCount} (already granted this reset or ineligible/flagged)
                  </p>
                  {resetPreview.skippedPreview.length > 0 && (
                    <ul className="pl-3 space-y-0.5 text-[11px]">
                      {resetPreview.skippedPreview.slice(0, 4).map((s) => (
                        <li key={`${s.userId}-${s.reason}`}>
                          {s.email}: {s.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {resetPreview.requires24hConfirmation && (
              <div
                role="alert"
                className="rounded-xl border border-[#D9822B]/50 bg-[#D9822B]/10 p-3 text-xs space-y-2 text-[#7D4508] dark:text-[#F5C58B]"
              >
                <p className="font-medium">
                  Tokens were already reset{' '}
                  {resetPreview.hoursSinceLastReset !== null
                    ? `${resetPreview.hoursSinceLastReset}h ago`
                    : 'within the last 24 hours'}
                  . Running twice within 24 hours requires explicit admin confirmation.
                </p>
                <label className="flex items-start gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={confirm24hRepeat}
                    onChange={(e) => setConfirm24hRepeat(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#09090B]"
                  />
                  <span>I confirm running a second reset within 24 hours.</span>
                </label>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isResettingTokens}
                onClick={() => setResetPreview(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] hover:bg-[#F4F4F5] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  isResettingTokens ||
                  (resetPreview.requires24hConfirmation && !confirm24hRepeat)
                }
                onClick={() => void handleConfirmResetAllTokens()}
                className="min-h-[40px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isResettingTokens ? 'Resetting…' : 'Confirm reset all tokens'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDriveOverwrite && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-overwrite-title"
        >
          <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto touch-scroll rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] p-5 space-y-4 shadow-xl">
            <h3 id="drive-overwrite-title" className="font-display text-base font-semibold">
              Update existing Google Drive files?
            </h3>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
              The following export file(s) already exist in your Google Drive folder and will be
              updated with the latest read-only CSV contents:
            </p>
            <ul className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] px-3.5 py-2.5 text-xs font-mono space-y-1">
              {pendingDriveOverwrite.existingNames.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDriveOverwrite(null)}
                className="min-h-[40px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#09090B] hover:bg-[#F4F4F5] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDriveOverwrite()}
                className="min-h-[40px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-medium cursor-pointer"
              >
                Replace existing files
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
