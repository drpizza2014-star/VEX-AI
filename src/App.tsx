import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AssistantView } from './components/AssistantView.tsx';
import { type DraftCommand } from './components/ChatComposer.tsx';
import { type AuthModalMode, AuthModal, type PendingGoogleSignupChallenge } from './components/AuthModal.tsx';
import { ConfirmationSheet } from './components/ConfirmationSheet.tsx';
import {
  ContactFormSheet,
  type StaffContactSubmission,
} from './components/ContactFormSheet.tsx';
import { DownloadApkView } from './components/DownloadApkView.tsx';
import { FriendsView } from './components/FriendsView.tsx';
import { HostedAccessNotice } from './components/HostedAccessNotice.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TopNav } from './components/TopNav.tsx';
import { VexCodeView } from './components/VexCodeView.tsx';
import { VexHtmlStudioView } from './components/VexHtmlStudioView.tsx';
import { PromptEngineerView } from './components/PromptEngineerView.tsx';
import { MyFilesView } from './components/MyFilesView.tsx';
import { Video3DView } from './components/Video3DView.tsx';
import { VexWorkspaceHubView } from './components/VexWorkspaceHubView.tsx';
import { VexProView } from './components/VexProView.tsx';
import { useKeyboardViewport } from './hooks/useKeyboardViewport.ts';
import {
  DEFAULT_VEX_EFFORT,
  hasProModelAccess,
  normalizeVexEffort,
  normalizeVexModelId,
  type VexEffortLevel,
  type VexModelBalance,
  type VexModelId,
  type VexModelsPublicState,
  type VexQuotaLedgerEntry,
} from './lib/vexModels.ts';
import { buildProjectMemoryPromptBlock, getActiveProject } from './lib/projectMemoryStore.ts';
import { recordDiagnosticEvent } from './lib/performanceMonitor.ts';
import { saveSessionCheckpoint } from './lib/sessionCheckpointStore.ts';
import {
  createStableSessionId,
  deduplicateSessionMessages,
  DEFAULT_TEMP_TITLE,
  extractSessionMemory,
  formatSessionMemoryForPrompt,
  generateSmartSessionTitle,
  migrateLegacyThread,
} from './lib/smartSessionManager.ts';
import {
  detect3DVideoRequest,
  detectFileCreationRequest,
  detectUnsupportedMediaRequest,
  parseStructuredFilesFromReply,
  stripPendingFileBlockForStreaming,
  UNSUPPORTED_MEDIA_ONE_LINER,
  userAskedForRawCode,
} from './lib/fileProtocol.ts';
import {
  BUDGET_UPGRADE_REQUIRED_MESSAGE,
  DEFAULT_BAKERY_CONFIG,
  hasPlanAccess,
  normalizeFreeModelId,
  toPublicBakeryConfig,
} from './config/bakeryConfig.ts';
import { getLocalFastReply } from './lib/fastReply.ts';
import {
  ALLOWED_PHOTO_MIME_TYPES,
  MAX_PHOTO_MB,
  MAX_PHOTOS_PER_MESSAGE,
} from './config/mediaConfig.ts';
import { resolveUserPluginStates } from './config/pluginsConfig.ts';
import { SettingsProvider, useSettings } from './context/SettingsContext.tsx';
import {
  APP_VERSION,
  APP_VERSION_CODE,
  LOAD_RETRY_DELAYS_MS,
  LOAD_TIMEOUT_MS,
} from './config/appVersion.ts';
import {
  AI_PROVIDER_PREFS_CHANGED_EVENT,
  readAiProviderPrefs,
  writeAiProviderPrefs,
  type AiProviderId,
  type AiProviderPrefs,
} from './config/aiProviders.ts';
import { CRUST_PRESETS } from './data/presets.ts';
import { getOrCreateDeviceId } from './lib/deviceId.ts';
import {
  consumePendingGoogleRedirectResult,
  formatFirebaseAuthError,
  signOutFirebaseAccount,
} from './lib/firebase.ts';
import {
  type LoadFailureDetails,
  copyTextToClipboard,
  fetchJsonResilient,
  formatLoadFailureDetailsText,
} from './lib/resilientLoad.ts';
import {
  apiUrl,
  areBrowserCookiesBlocked,
  crustAuthHeaders,
  getBrowserLaunchUrl,
  isLocalFileContext,
  isRunningInsideInstalledApp,
} from './lib/runtimeOrigin.ts';
import { trimConversationHistory } from './lib/tokenTrim.ts';
import {
  INSTANT_TRANSITION,
  REDUCED_MOTION_TRANSITION,
  SPRING_NAVIGATION,
} from './motion/motionTokens.ts';
import type {
  ActionConfirmation,
  ActiveTab,
  AuthUser,
  ChatMessage,
  ChatPhotoAttachment,
  ChatThread,
  CrustCharter,
  CrustModelId,
  CrustPluginId,
  InAppNotification,
  PublicBakeryConfig,
  SafetyEscalation,
  SourceLink,
  TokenBalanceInfo,
} from './types/crust.ts';

const THREADS_LOCAL_KEY = 'crust-ai-threads-v1';
const THREADS_SESSION_KEY = 'crust-ai-session-threads-v1';
const MAX_RETRY_ATTEMPTS = 3;
const FRIENDLY_BUSY_MESSAGE =
  'VEX AI is busy, try again in a minute.';

function formatNow(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function waitWithJitter(attempt: number): Promise<void> {
  const baseMs = 1000 * Math.pow(2, attempt); // 1s, 2s, 4s
  const jitterMs = Math.floor(Math.random() * 250);
  return new Promise((resolve) => window.setTimeout(resolve, baseMs + jitterMs));
}

function getClientLocalTime(): string | undefined {
  try {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    return undefined;
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 503 || status === 429 || status === 502;
}

function shouldOfferContactForm(
  text: string,
  charter: CrustCharter,
  config?: PublicBakeryConfig
): boolean {
  const hasContact = Boolean(
    config?.MAIN_PHONE?.trim() ||
      config?.ORDER_EMAIL?.trim() ||
      config?.ADDRESS?.trim() ||
      charter.publicPhone?.trim() ||
      charter.publicEmail?.trim() ||
      charter.storeAddress?.trim()
  );
  if (!hasContact) {
    return false;
  }
  const lower = text.toLowerCase();
  return (
    lower.includes('contact form') ||
    lower.includes('pass along a message') ||
    lower.includes('pass a message') ||
    lower.includes('take a message') ||
    lower.includes('leave a message') ||
    lower.includes('main line') ||
    lower.includes('main phone line')
  );
}

const INITIAL_THREADS: ChatThread[] = [
  {
    id: 'thread-welcome',
    title: 'New conversation',
    dateGroup: 'Today',
    updatedAt: 'Now',
    messages: [],
  },
  {
    id: 'thread-typescript-tip',
    title: 'Mobile performance tips',
    dateGroup: 'Today',
    updatedAt: '09:42 AM',
    messages: [
      {
        id: 'm1',
        role: 'user',
        content: 'What are the top 3 ways to keep an Android web app feeling smooth on mid-range phones?',
        timestamp: '09:42 AM',
      },
      {
        id: 'm2',
        role: 'assistant',
        content:
          '1. Animate only transform and opacity so the GPU handles frames without layout thrashing. 2. Keep blur layers light and respect reduced-motion settings. 3. Use 100dvh and hardware acceleration so scrolling and keyboard transitions stay responsive.',
        timestamp: '09:42 AM',
      },
    ],
  },
  {
    id: 'thread-design',
    title: 'Minimal UI principles',
    dateGroup: 'Yesterday',
    updatedAt: 'Yesterday',
    messages: [
      {
        id: 'm3',
        role: 'user',
        content: 'How do I keep a monochrome black-and-white interface readable?',
        timestamp: 'Yesterday',
      },
      {
        id: 'm4',
        role: 'assistant',
        content:
          'Layer depth using subtle dark-gray surfaces (#141413 canvas, #1B1B19 cards, #27272A hairline borders) rather than harsh shadows, reserve pure white for primary actions and headings, and keep secondary text around #A1A1AA for crisp contrast.',
        timestamp: 'Yesterday',
      },
    ],
  },
];

function loadInitialThreads(persistAcrossSessions = false): ChatThread[] {
  try {
    // Always migrate & preserve existing history across both storage keys so no conversation is ever lost
    const localRaw = window.localStorage.getItem(THREADS_LOCAL_KEY);
    const sessionRaw = window.sessionStorage.getItem(THREADS_SESSION_KEY);
    const raw = persistAcrossSessions
      ? localRaw || sessionRaw
      : sessionRaw || localRaw;
    if (!raw) return INITIAL_THREADS.map(migrateLegacyThread);
    const parsed = JSON.parse(raw) as ChatThread[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return INITIAL_THREADS.map(migrateLegacyThread);
    }
    return parsed.map((t) =>
      migrateLegacyThread({
        ...t,
        messages: (Array.isArray(t.messages) ? t.messages : []).map((m) => {
          const maybeModel = (m as ChatMessage & { model?: string }).model;
          return {
            ...m,
            ...(typeof maybeModel === 'string'
              ? { model: normalizeFreeModelId(maybeModel) }
              : {}),
            isNew: false,
            isStreaming: false,
          };
        }),
      })
    );
  } catch {
    return INITIAL_THREADS.map(migrateLegacyThread);
  }
}

function CrustWorkspace() {
  const { effectiveMotion } = useSettings();
  const isFullMotion = effectiveMotion === 'full';
  const keyboardViewport = useKeyboardViewport();

  const isInitialDownloadRoute =
    typeof window !== 'undefined' &&
    /^\/download(?:-apk)?\/?$/i.test(window.location.pathname) &&
    !isRunningInsideInstalledApp();
  const isInitialFriendsRoute =
    typeof window !== 'undefined' && /^\/friends\/?$/i.test(window.location.pathname);
  const isInitialCodeRoute =
    typeof window !== 'undefined' && /^\/code\/?$/i.test(window.location.pathname);
  const isInitialProRoute =
    typeof window !== 'undefined' && /^\/pro\/?$/i.test(window.location.pathname);
  const isInitialDriveRoute =
    typeof window !== 'undefined' && /^\/(?:drive|my-files)\/?$/i.test(window.location.pathname);

  const [activeTab, setActiveTab] = useState<ActiveTab>(
    isInitialProRoute
      ? 'vex-pro'
      : isInitialDriveRoute
      ? 'my-files'
      : isInitialDownloadRoute
      ? 'download'
      : isInitialCodeRoute
      ? 'code'
      : isInitialFriendsRoute
      ? 'friends'
      : 'assistant'
  );
  const [previousTab, setPreviousTab] = useState<ActiveTab>('assistant');
  const [openHistorySignal, setOpenHistorySignal] = useState(0);
  const [video3dInitialPrompt, setVideo3dInitialPrompt] = useState('');
  const [charter, setCharter] = useState<CrustCharter>(CRUST_PRESETS[0]);
  const [bakeryConfig, setBakeryConfig] = useState<PublicBakeryConfig>(() =>
    toPublicBakeryConfig(DEFAULT_BAKERY_CONFIG)
  );
  const [threads, setThreads] = useState<ChatThread[]>(() => loadInitialThreads(false));
  const [activeThreadId, setActiveThreadId] = useState<string>(() => INITIAL_THREADS[0].id);
  const draftMirrorRef = useRef('');
  const [draftCommand, setDraftCommand] = useState<DraftCommand>({ text: '', seq: 0 });
  const pushDraftCommand = useCallback((text: string) => {
    draftMirrorRef.current = text;
    setDraftCommand((prev) => ({ text, seq: prev.seq + 1 }));
  }, []);
  const handleDraftMirror = useCallback((value: string) => {
    draftMirrorRef.current = value;
  }, []);
  const [isLoading, setIsLoading] = useState(false);
  const inFlightRequestRef = useRef(false);
  const activeChatAbortRef = useRef<AbortController | null>(null);
  const userStoppedRef = useRef(false);
  const lastFastReplyRef = useRef<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  const [aiProviderPrefs, setAiProviderPrefs] = useState<AiProviderPrefs>(() =>
    readAiProviderPrefs()
  );

  useEffect(() => {
    const syncPrefs = (e?: Event) => {
      const detail = (e as CustomEvent<AiProviderPrefs> | undefined)?.detail;
      if (detail?.provider && detail?.speedMode) {
        setAiProviderPrefs(detail);
      } else {
        setAiProviderPrefs(readAiProviderPrefs());
      }
    };
    window.addEventListener(AI_PROVIDER_PREFS_CHANGED_EVENT, syncPrefs);
    window.addEventListener('storage', syncPrefs);
    return () => {
      window.removeEventListener(AI_PROVIDER_PREFS_CHANGED_EVENT, syncPrefs);
      window.removeEventListener('storage', syncPrefs);
    };
  }, []);

  // Three selectable VEX AI models (FLASH, INTELLIGENCE, TURBO) with independent quotas
  const [activeVexModelId, setActiveVexModelId] = useState<VexModelId>(() => {
    try {
      const saved = normalizeVexModelId(window.localStorage.getItem('vex-active-model-v1'));
      // Never start on Pro-only Vex Turbo until backend verifies active Pro access
      return saved === 'vex-turbo' ? 'vex-flash' : saved;
    } catch {
      return 'vex-flash';
    }
  });
  const [activeVexEffort, setActiveVexEffort] = useState<VexEffortLevel>(() => {
    try {
      return normalizeVexEffort(window.localStorage.getItem('vex-active-effort-v1'));
    } catch {
      return DEFAULT_VEX_EFFORT;
    }
  });
  const [vexModelsState, setVexModelsState] = useState<VexModelsPublicState | null>(null);
  const vexClientIdRef = useRef<string>('');

  const getOrCreateVexClientId = useCallback((): string => {
    if (vexClientIdRef.current) return vexClientIdRef.current;
    try {
      const existing = window.localStorage.getItem('vex-client-device-id-v1');
      if (existing && existing.length >= 8) {
        vexClientIdRef.current = existing;
        return existing;
      }
      const next = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem('vex-client-device-id-v1', next);
      vexClientIdRef.current = next;
      return next;
    } catch {
      return 'dev_local_session';
    }
  }, []);

  const handleSelectVexModel = useCallback((nextId: VexModelId) => {
    const targetConfig = vexModelsState?.models.find((m) => m.id === nextId);
    const requiresPro = targetConfig ? targetConfig.requiredPlan === 'pro' : nextId === 'vex-turbo';
    if (requiresPro && !vexModelsState?.hasProAccess) {
      return;
    }
    setActiveVexModelId(nextId);
    try {
      window.localStorage.setItem('vex-active-model-v1', nextId);
    } catch {
      // ignore storage errors
    }
  }, [vexModelsState]);

  const [pendingPhotos, setPendingPhotos] = useState<ChatPhotoAttachment[]>([]);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [activeDmFriendId, setActiveDmFriendId] = useState<string | null>(null);

  const [pendingConfirmation, setPendingConfirmation] = useState<{
    threadId: string;
    messageId: string;
    confirmation: ActionConfirmation;
  } | null>(null);
  const [contactFormOpen, setContactFormOpen] = useState(false);
  const [contactFormSubmitting, setContactFormSubmitting] = useState(false);
  const [contactFormError, setContactFormError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('signup');
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(null);
  const [authExistingAccountEmail, setAuthExistingAccountEmail] = useState<string | null>(null);
  const [authGoogleSignupChallenge, setAuthGoogleSignupChallenge] =
    useState<PendingGoogleSignupChallenge | null>(null);
  // Keep user session strictly in memory (never localStorage/sessionStorage)
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  authTokenRef.current = authToken;
  const refreshVexModelsState = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/vex-models/state'), {
        credentials: 'include',
        headers: crustAuthHeaders({
          'x-vex-client-id': getOrCreateVexClientId(),
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as VexModelsPublicState;
      if (data && Array.isArray(data.models) && data.balances) {
        setVexModelsState(data);
        if (data.selectedEffort) {
          const syncedEffort = normalizeVexEffort(data.selectedEffort);
          setActiveVexEffort(syncedEffort);
          try {
            window.localStorage.setItem('vex-active-effort-v1', syncedEffort);
          } catch {
            // ignore storage errors
          }
        }
        if (!data.hasProAccess) {
          setActiveVexModelId((current) => {
            const currentCfg = data.models.find((m) => m.id === current);
            if (currentCfg?.requiredPlan === 'pro' || current === 'vex-turbo') {
              try {
                window.localStorage.setItem('vex-active-model-v1', 'vex-flash');
              } catch {
                // ignore storage errors
              }
              return 'vex-flash';
            }
            return current;
          });
        }
      }
    } catch {
      // Keep previous state gracefully
    }
  }, [authToken, getOrCreateVexClientId]);

  const handleSelectVexEffort = useCallback(
    async (nextEffort: VexEffortLevel) => {
      const normalized = normalizeVexEffort(nextEffort);
      setActiveVexEffort(normalized);
      try {
        window.localStorage.setItem('vex-active-effort-v1', normalized);
      } catch {
        // ignore storage errors
      }
      setVexModelsState((prev) =>
        prev
          ? {
              ...prev,
              selectedEffort: normalized,
            }
          : prev
      );
      try {
        const res = await fetch(apiUrl('/api/vex-models/effort'), {
          method: 'PUT',
          credentials: 'include',
          headers: crustAuthHeaders({
            'Content-Type': 'application/json',
            'x-vex-client-id': getOrCreateVexClientId(),
            ...(authTokenRef.current ? { Authorization: `Bearer ${authTokenRef.current}` } : {}),
          }),
          body: JSON.stringify({ effort: normalized }),
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          selectedEffort?: VexEffortLevel;
          state?: VexModelsPublicState;
        } | null;
        if (data?.state) {
          setVexModelsState(data.state);
          if (data.state.selectedEffort) {
            const persisted = normalizeVexEffort(data.state.selectedEffort);
            setActiveVexEffort(persisted);
            try {
              window.localStorage.setItem('vex-active-effort-v1', persisted);
            } catch {
              // ignore storage errors
            }
          }
        }
      } catch {
        // Keep optimistic selection locally; backend also accepts effort on /api/chat
      }
    },
    [getOrCreateVexClientId]
  );

  useEffect(() => {
    void refreshVexModelsState();
  }, [refreshVexModelsState, currentUser?.id]);
  const [tokenBalance, setTokenBalance] = useState<TokenBalanceInfo | null>(null);
  const [isUpdatingModel, setIsUpdatingModel] = useState(false);
  const [modelSelectionError, setModelSelectionError] = useState<string | null>(null);
  const [isUpdatingPlugin, setIsUpdatingPlugin] = useState(false);
  const [cookieIssueReason, setCookieIssueReason] = useState<string | null>(() => {
    if (isLocalFileContext()) {
      return 'This page was opened from a local file or Downloads folder (content:// or file://). Browsers block sign-in cookies on local files. Open the hosted HTTPS app in your browser or install and open the Android APK.';
    }
    if (areBrowserCookiesBlocked()) {
      return 'Cookies are disabled or blocked in this browser window, so sign-in sessions cannot be saved here. Enable cookies or open the hosted HTTPS app in your browser.';
    }
    return null;
  });
  const [apiLoadError, setApiLoadError] = useState<string | null>(null);
  const [apiLoadDetails, setApiLoadDetails] = useState<LoadFailureDetails | null>(null);
  const [showApiLoadDetails, setShowApiLoadDetails] = useState(false);
  const [copiedApiLoadDetails, setCopiedApiLoadDetails] = useState(false);
  const [apiRetryTrigger, setApiRetryTrigger] = useState(0);
  const sentCharterHashRef = useRef<string | null>(null);
  const threadSummaryRef = useRef<Record<string, string>>({});
  const historyLoadedForUserRef = useRef<string | null>(null);
  const syncInFlightRef = useRef(false);
  const hasLoadedConfigRef = useRef(false);

  useEffect(() => {
    let active = true;
    const syncBakeryConfig = (isBackground = false) => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      fetchJsonResilient<PublicBakeryConfig>(apiUrl('/api/bakery-config'), {
        timeoutMs: LOAD_TIMEOUT_MS,
        retryDelaysMs: LOAD_RETRY_DELAYS_MS,
        statusUrl: apiUrl('/api/status'),
        reportErrorUrl: apiUrl('/api/client-load-error'),
        suppressFailureReport: isBackground || hasLoadedConfigRef.current,
      })
        .then((data: PublicBakeryConfig) => {
          if (active && data && typeof data === 'object' && data.BAKERY_NAME) {
            hasLoadedConfigRef.current = true;
            setApiLoadError(null);
            setApiLoadDetails(null);
            setShowApiLoadDetails(false);
            setBakeryConfig(data);
            if (data.PERSIST_CUSTOMER_MEMORY) {
              const savedLocal = loadInitialThreads(true);
              if (savedLocal.some((t) => t.messages.length > 0)) {
                setThreads((prev) =>
                  prev.some((t) => t.messages.length > 0) ? prev : savedLocal
                );
              }
            }
          }
        })
        .catch((err: unknown) => {
          if (!active) return;
          if (isBackground || hasLoadedConfigRef.current) {
            return;
          }
          setApiLoadError(
            err instanceof Error && err.message
              ? err.message
              : 'VEX AI could not load. Check your connection and try again.'
          );
          const attached = (err as { failureDetails?: LoadFailureDetails } | null)?.failureDetails;
          setApiLoadDetails(
            attached ?? {
              url: apiUrl('/api/bakery-config'),
              status: 'network error',
              errorMessage: err instanceof Error ? err.message : String(err ?? ''),
              time: new Date().toISOString(),
              versionName: APP_VERSION,
              versionCode: APP_VERSION_CODE,
            }
          );
        })
        .finally(() => {
          syncInFlightRef.current = false;
        });
    };

    syncBakeryConfig(false);
    const intervalId = window.setInterval(() => syncBakeryConfig(true), 15000);
    const onFocusOrVis = () => {
      if (document.visibilityState === 'visible') syncBakeryConfig(true);
    };
    const onWindowFocus = () => syncBakeryConfig(true);
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onFocusOrVis);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('crust-bakery-config');
      channel.onmessage = () => syncBakeryConfig(true);
    } catch {
      channel = null;
    }

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onFocusOrVis);
      channel?.close();
    };
  }, [apiRetryTrigger]);

  useEffect(() => {
    let active = true;
    const syncBalanceOrSession = () => {
      const token = authTokenRef.current;
      const headers = crustAuthHeaders(
        token ? { Authorization: `Bearer ${token}` } : undefined
      );
      const endpoint = currentUser ? '/api/auth/balance' : '/api/auth/me';
      void fetch(apiUrl(endpoint), {
        credentials: 'include',
        headers,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              ok?: boolean;
              user?: AuthUser;
              balance?: TokenBalanceInfo;
              token?: string;
            } | null
          ) => {
            if (!active || !data?.ok || !data.user) return;
            setCurrentUser(data.user);
            if (typeof data.token === 'string' && data.token && data.token !== authTokenRef.current) {
              authTokenRef.current = data.token;
              setAuthToken(data.token);
            }
            if (data.balance) {
              setTokenBalance(data.balance);
            }
          }
        )
        .catch(() => {});
    };

    const refreshSession = () => {
      const token = authTokenRef.current;
      if (!currentUser && !token) return;
      const headers = crustAuthHeaders(
        token ? { Authorization: `Bearer ${token}` } : undefined
      );
      void fetch(apiUrl('/api/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers,
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              ok?: boolean;
              user?: AuthUser;
              balance?: TokenBalanceInfo;
              token?: string;
            } | null
          ) => {
            if (!active || !data?.ok || !data.user) return;
            setCurrentUser(data.user);
            if (typeof data.token === 'string' && data.token && data.token !== authTokenRef.current) {
              authTokenRef.current = data.token;
              setAuthToken(data.token);
            }
            if (data.balance) {
              setTokenBalance(data.balance);
            }
          }
        )
        .catch(() => {});
    };

    syncBalanceOrSession();
    const refreshInterval = window.setInterval(refreshSession, 30 * 60 * 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncBalanceOrSession();
    };
    window.addEventListener('focus', syncBalanceOrSession);
    document.addEventListener('visibilitychange', onVis);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('crust-bakery-config');
      channel.onmessage = () => syncBalanceOrSession();
    } catch {
      channel = null;
    }

    return () => {
      active = false;
      window.clearInterval(refreshInterval);
      window.removeEventListener('focus', syncBalanceOrSession);
      document.removeEventListener('visibilitychange', onVis);
      channel?.close();
    };
  }, [currentUser?.id]);

  useEffect(() => {
    const userId = currentUser?.id;
    if (!userId) {
      historyLoadedForUserRef.current = null;
      return;
    }
    let active = true;
    const token = authTokenRef.current;
    const headers = crustAuthHeaders(
      token ? { Authorization: `Bearer ${token}` } : undefined
    );
    void fetch(apiUrl('/api/auth/history'), {
      credentials: 'include',
      headers,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; threads?: ChatThread[] } | null) => {
        if (!active) return;
        historyLoadedForUserRef.current = userId;
        if (data?.ok && Array.isArray(data.threads) && data.threads.length > 0) {
          setThreads(data.threads);
          setActiveThreadId((prevId) =>
            data.threads!.some((t) => t.id === prevId) ? prevId : data.threads![0].id
          );
        }
      })
      .catch(() => {
        if (active) {
          historyLoadedForUserRef.current = userId;
        }
      });

    return () => {
      active = false;
    };
  }, [currentUser?.id]);

  useEffect(() => {
    try {
      const serializable = threads.map((t) => ({
        ...t,
        messages: t.messages
          .filter((m) => !(m.isStreaming && m.imagePrompt && !m.imageUrl))
          .map(({ isNew: _isNew, isStreaming: _isStreaming, ...rest }) => rest),
      }));
      // Always save locally reliably so sessions recover after unexpected refreshes/disconnects
      window.localStorage.setItem(THREADS_LOCAL_KEY, JSON.stringify(serializable));
      window.sessionStorage.setItem(THREADS_SESSION_KEY, JSON.stringify(serializable));

      if (currentUser?.id && historyLoadedForUserRef.current === currentUser.id) {
        const token = authTokenRef.current;
        const headers = crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        });
        void fetch(apiUrl('/api/auth/history'), {
          method: 'PUT',
          credentials: 'include',
          headers,
          body: JSON.stringify({ threads: serializable }),
        }).catch(() => {});
      }
    } catch {
      // Ignore storage quota issues
    }
  }, [threads, bakeryConfig.PERSIST_CUSTOMER_MEMORY, currentUser?.id]);

  const syncNotifications = useCallback(() => {
    if (!currentUser?.id) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      return;
    }
    const token = authTokenRef.current;
    const headers = crustAuthHeaders(
      token ? { Authorization: `Bearer ${token}` } : undefined
    );
    void fetch(apiUrl('/api/notifications'), {
      credentials: 'include',
      headers,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; notifications?: InAppNotification[]; unreadCount?: number } | null) => {
        if (!data?.ok) return;
        setNotifications(data.notifications ?? []);
        setUnreadNotificationCount(typeof data.unreadCount === 'number' ? data.unreadCount : 0);
      })
      .catch(() => {});
  }, [currentUser?.id]);

  useEffect(() => {
    if (!currentUser?.id) {
      setNotifications([]);
      setUnreadNotificationCount(0);
      return;
    }
    syncNotifications();
    const timer = window.setInterval(syncNotifications, 15000);
    return () => window.clearInterval(timer);
  }, [currentUser?.id, syncNotifications]);

  const handleMarkNotificationsRead = useCallback(() => {
    if (!currentUser?.id) return;
    setUnreadNotificationCount(0);
    const token = authTokenRef.current;
    const headers = crustAuthHeaders(
      token ? { Authorization: `Bearer ${token}` } : undefined
    );
    void fetch(apiUrl('/api/notifications/mark-read'), {
      method: 'POST',
      credentials: 'include',
      headers,
    }).catch(() => {});
  }, [currentUser?.id]);

  const activeThread =
    threads.find((t) => t.id === activeThreadId) ?? threads[0];
  const activeMessages = activeThread?.messages ?? [];

  const handleSelectTab = (nextTab: ActiveTab) => {
    if (nextTab === activeTab) return;
    if (nextTab === 'settings') {
      setPreviousTab(activeTab);
    }
    setActiveTab(nextTab);
    if (typeof window !== 'undefined') {
      const targetPath =
        nextTab === 'download'
          ? '/download'
          : nextTab === 'code'
          ? '/code'
          : nextTab === 'friends'
          ? '/friends'
          : nextTab === 'vex-pro'
          ? '/pro'
          : nextTab === 'my-files'
          ? '/drive'
          : '/';
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
    }
  };

  const openAuthModal = (mode: AuthModalMode = 'signup') => {
    setAuthRedirectError(null);
    setAuthExistingAccountEmail(null);
    setAuthGoogleSignupChallenge(null);
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  useEffect(() => {
    let active = true;
    void consumePendingGoogleRedirectResult().then(async (outcome) => {
      if (!active || outcome.status === 'none') return;
      if (outcome.status === 'error') {
        if (outcome.flow === 'workspace') return;
        const formatted = formatFirebaseAuthError(outcome.error);
        setAuthModalMode(outcome.flow === 'signup' ? 'signup' : 'login');
        setAuthRedirectError(formatted.userMessage);
        setAuthExistingAccountEmail(null);
        setAuthGoogleSignupChallenge(null);
        setAuthModalOpen(true);
        return;
      }

      if (outcome.flow === 'workspace') {
        return;
      }

      if (outcome.flow === 'signup') {
        try {
          const res = await fetch(apiUrl('/api/auth/google/start-signup'), {
            method: 'POST',
            credentials: 'include',
            headers: crustAuthHeaders({
              'Content-Type': 'application/json',
              'X-Device-Id': getOrCreateDeviceId(),
            }),
            body: JSON.stringify({
              idToken: outcome.idToken,
              accessToken: outcome.accessToken ?? '',
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            code?: string;
            email?: string;
            challengeId?: string;
            resendCooldownSeconds?: number;
            resendsRemaining?: number;
            error?: string;
          };
          if (!active) return;
          if (!res.ok || !data.ok || !data.challengeId || !data.email) {
            setAuthModalMode('signup');
            setAuthGoogleSignupChallenge(null);
            setAuthExistingAccountEmail(
              res.status === 409 || data.code === 'EMAIL_EXISTS' ? data.email || '' : null
            );
            setAuthRedirectError(
              data.error || 'Could not start Gmail verification right now. Please try again.'
            );
            setAuthModalOpen(true);
            return;
          }
          setAuthModalMode('signup');
          setAuthRedirectError(null);
          setAuthExistingAccountEmail(null);
          setAuthGoogleSignupChallenge({
            challengeId: data.challengeId,
            email: data.email,
            resendCooldownSeconds: data.resendCooldownSeconds,
            resendsRemaining:
              typeof data.resendsRemaining === 'number' ? data.resendsRemaining : null,
          });
          setAuthModalOpen(true);
        } catch {
          if (!active) return;
          setAuthModalMode('signup');
          setAuthRedirectError('Network error while completing Google sign-up. Please try again.');
          setAuthModalOpen(true);
        }
        return;
      }

      try {
        const res = await fetch(apiUrl('/api/auth/google'), {
          method: 'POST',
          credentials: 'include',
          headers: crustAuthHeaders({
            'Content-Type': 'application/json',
            'X-Device-Id': getOrCreateDeviceId(),
          }),
          body: JSON.stringify({
            idToken: outcome.idToken,
            rememberMe: outcome.rememberMe,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          cookieSet?: boolean;
          token?: string;
          user?: AuthUser;
          balance?: TokenBalanceInfo;
        };
        if (!active) return;
        if (!res.ok || !data.ok || !data.user || !data.token) {
          setAuthModalMode('login');
          setAuthRedirectError(
            data.error || 'Google sign-in could not be verified. Please try again.'
          );
          setAuthModalOpen(true);
          return;
        }
        setCurrentUser(data.user);
        setAuthToken(data.token);
        setModelSelectionError(null);
        if (data.balance) {
          setTokenBalance(data.balance);
        }
        if (data.cookieSet === false && areBrowserCookiesBlocked()) {
          setCookieIssueReason(
            'Sign-in succeeded in memory, but browser cookies are blocked on this origin. Open the hosted HTTPS app in your browser to keep cookies working.'
          );
        }
        setAuthModalOpen(false);
      } catch {
        if (!active) return;
        setAuthModalMode('login');
        setAuthRedirectError('Network error while completing Google sign-in. Please try again.');
        setAuthModalOpen(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedModelId: CrustModelId =
    currentUser?.selectedModelId === 'crust-nova-budget' &&
    hasPlanAccess(currentUser.plan, 'budget') &&
    hasProModelAccess({
      plan: currentUser.plan,
      emailVerified: currentUser.emailVerified,
      subscriptionStatus: currentUser.subscriptionStatus,
      subscriptionRenewsAt: currentUser.subscriptionRenewsAt,
    })
      ? 'crust-nova-budget'
      : 'crust-nova-free';

  const handleSelectModel = async (nextModelId: CrustModelId): Promise<void> => {
    setModelSelectionError(null);
    if (!currentUser) {
      openAuthModal('signup');
      return;
    }
    if (isUpdatingModel) return;

    setIsUpdatingModel(true);
    try {
      const res = await fetch(apiUrl('/api/auth/model-selection'), {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ modelId: nextModelId }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        code?: string;
        user?: AuthUser;
      };

      if (res.status === 401 || data.code === 'AUTH_REQUIRED') {
        openAuthModal('signup');
        return;
      }

      if (!res.ok || !data.ok || !data.user) {
        setModelSelectionError(
          data.error ||
            (nextModelId === 'crust-nova-budget'
              ? BUDGET_UPGRADE_REQUIRED_MESSAGE
              : 'Could not update model selection.')
        );
        return;
      }

      setCurrentUser(data.user);
      setModelSelectionError(null);
    } catch {
      setModelSelectionError('Network error while saving model selection.');
    } finally {
      setIsUpdatingModel(false);
    }
  };

  const pluginsEnabled = resolveUserPluginStates(currentUser?.pluginsEnabled);

  const handleTogglePlugin = async (
    pluginId: CrustPluginId,
    nextEnabled: boolean
  ): Promise<void> => {
    if (!currentUser || !currentUser.emailVerified || isUpdatingPlugin) return;
    setIsUpdatingPlugin(true);
    try {
      const res = await fetch(apiUrl(`/api/auth/plugins/${encodeURIComponent(pluginId)}`), {
        method: 'PUT',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: AuthUser;
      };
      if (res.ok && data.ok && data.user) {
        setCurrentUser(data.user);
      }
    } catch {
      // Ignore network failure and keep previous plugin state
    } finally {
      setIsUpdatingPlugin(false);
    }
  };

  const handleSignOut = () => {
    setCurrentUser(null);
    setAuthToken(null);
    setTokenBalance(null);
    setModelSelectionError(null);
    void fetch(apiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'include',
    }).catch(() => {});
    void signOutFirebaseAccount();
  };

  const handleNewThread = () => {
    const newId = createStableSessionId();
    const nextThread: ChatThread = {
      id: newId,
      title: DEFAULT_TEMP_TITLE,
      titleLocked: false,
      isTemporaryTitle: true,
      createdAt: new Date().toISOString(),
      dateGroup: 'Today',
      updatedAt: formatNow(),
      messages: [],
    };
    setThreads((prev) => [nextThread, ...prev]);
    setActiveThreadId(newId);
    setPendingConfirmation(null);
    setActiveTab('assistant');
  };

  const handleRenameThread = (threadId: string, nextTitle: string) => {
    const cleaned = nextTitle.trim().slice(0, 80);
    if (!cleaned) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              title: cleaned,
              titleLocked: true,
              isTemporaryTitle: false,
              updatedAt: formatNow(),
            }
          : t
      )
    );
    void fetch(apiUrl(`/api/sessions/${encodeURIComponent(threadId)}/rename`), {
      method: 'PATCH',
      credentials: 'include',
      headers: crustAuthHeaders({
        'Content-Type': 'application/json',
        ...(authTokenRef.current ? { Authorization: `Bearer ${authTokenRef.current}` } : {}),
      }),
      body: JSON.stringify({ title: cleaned }),
    }).catch(() => {});
  };

  const handleDeleteThread = (threadId: string) => {
    void fetch(apiUrl(`/api/sessions/${encodeURIComponent(threadId)}`), {
      method: 'DELETE',
      credentials: 'include',
      headers: crustAuthHeaders(
        authTokenRef.current ? { Authorization: `Bearer ${authTokenRef.current}` } : undefined
      ),
    }).catch(() => {});
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== threadId);
      if (remaining.length === 0) {
        const fresh: ChatThread = {
          id: createStableSessionId(),
          title: DEFAULT_TEMP_TITLE,
          titleLocked: false,
          isTemporaryTitle: true,
          createdAt: new Date().toISOString(),
          dateGroup: 'Today',
          updatedAt: formatNow(),
          messages: [],
        };
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === threadId) {
        setActiveThreadId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleClearAllThreads = () => {
    const fresh: ChatThread = {
      id: `thread-${Date.now()}`,
      title: 'New conversation',
      dateGroup: 'Today',
      updatedAt: formatNow(),
      messages: [],
    };
    threadSummaryRef.current = {};
    setThreads([fresh]);
    setActiveThreadId(fresh.id);
    setPendingConfirmation(null);
    pushDraftCommand('');
    try {
      window.localStorage.removeItem(THREADS_LOCAL_KEY);
      window.sessionStorage.removeItem(THREADS_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleUpdateAiProviderPrefs = (next: AiProviderPrefs) => {
    const canUseTurboProvider = Boolean(
      currentUser &&
        hasProModelAccess({
          plan: currentUser.plan,
          emailVerified: currentUser.emailVerified,
          subscriptionStatus: currentUser.subscriptionStatus,
          subscriptionRenewsAt: currentUser.subscriptionRenewsAt,
        })
    );
    const safeNext: AiProviderPrefs =
      next.provider === 'vex-pro' && !canUseTurboProvider
        ? { ...next, provider: 'helium' }
        : next;
    setAiProviderPrefs(safeNext);
    writeAiProviderPrefs(safeNext);
    if (safeNext.provider === 'vex-pro' && canUseTurboProvider) {
      void handleSelectModel('crust-nova-budget');
    } else if (safeNext.provider !== 'vex-pro' && selectedModelId === 'crust-nova-budget' && currentUser) {
      void handleSelectModel('crust-nova-free');
    }
  };

  const handleSelectAiProvider = (provider: AiProviderId) => {
    handleUpdateAiProviderPrefs({
      provider,
      speedMode: aiProviderPrefs.speedMode,
    });
  };

  const handleSelectPreset = (presetId: string) => {
    const found = CRUST_PRESETS.find((p) => p.id === presetId);
    if (found) {
      setCharter(found);
    }
  };

  const updateThreadMessages = (
    threadId: string,
    updater: (msgs: ChatMessage[]) => ChatMessage[],
    _maybeTitle?: string
  ) => {
    let persistedSnapshot: ChatThread | null = null;
    setThreads((prev) =>
      prev.map((t) => {
        if (t.id !== threadId) return t;
        const nextMsgs = deduplicateSessionMessages(updater(t.messages));
        const smart = generateSmartSessionTitle({
          messages: nextMsgs,
          currentTitle: t.title,
          titleLocked: t.titleLocked,
          isTemporaryTitle: t.isTemporaryTitle,
        });
        const nextMemory = extractSessionMemory(nextMsgs, t.memory);
        const updatedThread: ChatThread = {
          ...t,
          title: smart.title,
          isTemporaryTitle: smart.isTemporaryTitle,
          memory: nextMemory,
          updatedAt: formatNow(),
          messages: nextMsgs,
        };
        persistedSnapshot = updatedThread;
        return updatedThread;
      })
    );

    if (persistedSnapshot) {
      const snap = persistedSnapshot as ChatThread;
      void fetch(apiUrl(`/api/sessions/${encodeURIComponent(snap.id)}`), {
        method: 'PUT',
        credentials: 'include',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authTokenRef.current ? { Authorization: `Bearer ${authTokenRef.current}` } : {}),
        }),
        body: JSON.stringify({
          id: snap.id,
          title: snap.title,
          titleLocked: snap.titleLocked,
          isTemporaryTitle: snap.isTemporaryTitle,
          memory: snap.memory,
          dateGroup: snap.dateGroup,
          createdAt: snap.createdAt,
          messages: snap.messages
            .filter((m) => !m.isStreaming)
            .map(({ isNew: _n, isStreaming: _s, ...rest }) => rest),
        }),
      }).catch(() => {});
    }
  };

  const callChatApi = async (
    threadId: string,
    nextMessages: ChatMessage[],
    confirmedAction?: {
      actionType: string;
      summary: string;
      target: string;
      approved: boolean;
    }
  ): Promise<boolean> => {
    if (inFlightRequestRef.current) return false;
    if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      updateThreadMessages(threadId, (prev) => [
        ...prev,
        {
          id: `err-offline-${Date.now()}`,
          role: 'assistant',
          content: 'No internet connection. Check your Wi-Fi or mobile data and try again.',
          timestamp: formatNow(),
          isError: true,
          isNew: true,
        },
      ]);
      return false;
    }
    inFlightRequestRef.current = true;
    userStoppedRef.current = false;
    setIsLoading(true);
    let lastErrorMessage = FRIENDLY_BUSY_MESSAGE;
    const clientTime = getClientLocalTime();

    try {
      for (let attempt = 0; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
        const assistantMsgId = `ai-${Date.now()}-${attempt}`;
        let hasInsertedBubble = false;

        try {
          const historyLimit = Math.min(10, Math.max(1, bakeryConfig.HISTORY_MESSAGES || 10));
          const cleanMessages = nextMessages
            .filter((m) => !m.isError)
            .map((m) => ({ role: m.role, content: m.content }));
          const trimmed = trimConversationHistory(cleanMessages, {
            maxTurns: historyLimit,
            maxHistoryTokens: 8000,
            maxSummaryWords: 280,
            existingSummary: threadSummaryRef.current[threadId] ?? '',
          });
          if (trimmed.conversationSummary) {
            threadSummaryRef.current[threadId] = trimmed.conversationSummary;
          }

          const charterHash = JSON.stringify(charter);
          const includeFullCharter = sentCharterHashRef.current !== charterHash;

          const latestUserWithPhotos = [...nextMessages]
            .reverse()
            .find((m) => m.role === 'user');
          const attachedPhotoIds = latestUserWithPhotos?.attachedPhotos
            ?.map((p) => p.id)
            .slice(0, MAX_PHOTOS_PER_MESSAGE);
          const hasPhotos = Boolean(attachedPhotoIds && attachedPhotoIds.length > 0);

          const latestUserTextForTimeout =
            [...nextMessages].reverse().find((m) => m.role === 'user')?.content ?? '';
          const isFileTurn = detectFileCreationRequest(latestUserTextForTimeout);
          const wantsRawCode = userAskedForRawCode(latestUserTextForTimeout);

          const timeoutSec = hasPhotos || isFileTurn
            ? 70
            : Math.max(30, (currentUser?.freeTimeoutSeconds ?? 15) + 15);
          const requestController = new AbortController();
          activeChatAbortRef.current = requestController;
          const timeoutId = window.setTimeout(
            () => requestController.abort(),
            timeoutSec * 1000
          );

          let response: Response;
          try {
            const turnRequestId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
            response = await fetch(apiUrl('/api/chat'), {
              method: 'POST',
              credentials: 'include',
              headers: crustAuthHeaders({
                'Content-Type': 'application/json',
                'x-vex-client-id': getOrCreateVexClientId(),
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
              }),
              signal: requestController.signal,
              body: JSON.stringify({
                sessionId: threadId,
                modelId: selectedModelId,
                vexModelId: activeVexModelId,
                effort: activeVexEffort,
                requestId: turnRequestId,
                ...(selectedModelId !== 'crust-nova-budget'
                  ? {
                      aiProvider:
                        aiProviderPrefs.provider === 'gemini' ? 'gemini' : 'helium',
                      thinkingLevel: aiProviderPrefs.speedMode,
                    }
                  : {}),
                messages: trimmed.recentMessages,
                conversationSummary: trimmed.conversationSummary || undefined,
                ...(() => {
                  const activeMem = formatSessionMemoryForPrompt(
                    threads.find((t) => t.id === threadId)?.memory
                  );
                  const projMem = buildProjectMemoryPromptBlock(getActiveProject());
                  const combined = [activeMem, projMem].filter(Boolean).join('\n\n').slice(0, 2600);
                  return combined ? { projectMemory: combined } : {};
                })(),
                ...(attachedPhotoIds && attachedPhotoIds.length > 0
                  ? { photoIds: attachedPhotoIds }
                  : {}),
                charterHash,
                ...(includeFullCharter ? { charter } : {}),
                confirmedAction,
                clientTime,
              }),
            });
          } finally {
            window.clearTimeout(timeoutId);
          }

          if (includeFullCharter && response.ok) {
            sentCharterHashRef.current = charterHash;
          }

          const contentType = response.headers.get('content-type') ?? '';

          if (!response.ok || contentType.includes('application/json')) {
            let data: {
              code?: string;
              reply?: string;
              error?: string;
              retryable?: boolean;
              needsCharter?: boolean;
              emptyResponse?: boolean;
              chatLocked?: boolean;
              balance?: TokenBalanceInfo;
              vexModelQuota?: {
                balance?: VexModelBalance;
              };
              sources?: SourceLink[];
              actionConfirmation?: ActionConfirmation;
              safetyEscalation?: SafetyEscalation;
            } = {};

            try {
              data = (await response.json()) as typeof data;
            } catch {
              data = {};
            }

            if (data.needsCharter) {
              sentCharterHashRef.current = null;
              continue;
            }

            if (data.chatLocked) {
              setBakeryConfig((prev) => ({ ...prev, chatLocked: true }));
            }
            if (data.balance) {
              setTokenBalance(data.balance);
            }
            if (data.vexModelQuota?.balance) {
              const updatedBalance = data.vexModelQuota.balance;
              setVexModelsState((prev) =>
                prev
                  ? {
                      ...prev,
                      balances: {
                        ...prev.balances,
                        [updatedBalance.modelId]: updatedBalance,
                      },
                    }
                  : prev
              );
            }

            const isSessionAuthExpired =
              Boolean(currentUser || authToken) &&
              ((response.status === 401 && (!data.code || data.code === 'AUTH_REQUIRED')) ||
                data.code === 'AUTH_REQUIRED');

            if (isSessionAuthExpired) {
              setCurrentUser(null);
              setAuthToken(null);
              setTokenBalance(null);
              openAuthModal('signup');
              return false;
            }

            const replyText = typeof data.reply === 'string' ? data.reply.trim() : '';

            if (!response.ok || data.error || !replyText) {
              const isUpstreamAuthOrModel =
                response.status === 401 ||
                response.status === 403 ||
                response.status === 404 ||
                data.code === 'GEMINI_PAID_TIER_REQUIRED';
              const isTimedOut =
                response.status === 504 || Boolean((data as { timedOut?: boolean }).timedOut);
              const shouldRetry =
                !isTimedOut &&
                !isUpstreamAuthOrModel &&
                (typeof data.retryable === 'boolean'
                  ? data.retryable
                  : isRetryableStatus(response.status));
              const isEmpty =
                Boolean(data.emptyResponse) || (response.ok && !data.error && !replyText);

              if (!response.ok) {
                const logPayload = {
                  status: response.status,
                  code: data.code || null,
                  body: data.error || null,
                };
                if (response.status >= 400 && response.status < 500) {
                  console.warn('[VEX AI Chat Notice]', logPayload);
                } else {
                  console.error('[VEX AI Chat Error]', logPayload);
                }
              }

              const contactHint = bakeryConfig.ORDER_EMAIL?.trim()
                ? ` or contact ${bakeryConfig.ORDER_EMAIL.trim()}`
                : ' or contact the site owner';
              const fallbackStatusError =
                response.status === 403 || response.status === 401 || response.status === 503
                  ? `VEX AI is temporarily unavailable right now. Please try again later${contactHint}.`
                  : response.status === 404
                  ? 'VEX AI is temporarily unavailable right now. Please try again later.'
                  : response.status === 429
                  ? 'Too many requests right now. Please wait a moment and try again.'
                  : null;

              const cleanError =
                data.error && !data.error.trim().startsWith('<') && !data.error.trim().startsWith('{')
                  ? data.error
                  : fallbackStatusError
                  ? fallbackStatusError
                  : isEmpty
                  ? "Sorry, I didn't catch that. Could you rephrase?"
                  : FRIENDLY_BUSY_MESSAGE;
              lastErrorMessage = isTimedOut
                ? cleanError
                : shouldRetry && response.status !== 429
                ? FRIENDLY_BUSY_MESSAGE
                : cleanError;

              if (shouldRetry && attempt < MAX_RETRY_ATTEMPTS) {
                recordDiagnosticEvent({
                  kind: 'retry_attempt',
                  route: '/api/chat',
                  statusCode: response.status,
                  message: cleanError,
                });
                await waitWithJitter(attempt);
                continue;
              }

              recordDiagnosticEvent({
                kind: response.status >= 500 || response.status === 429 ? 'api_error' : 'request_failed',
                route: '/api/chat',
                statusCode: response.status,
                message: lastErrorMessage,
              });
              const errMsg: ChatMessage = {
                id: `err-${Date.now()}`,
                role: 'assistant',
                content: lastErrorMessage,
                timestamp: formatNow(),
                isError: true,
                isNew: true,
              };
              updateThreadMessages(threadId, (prev) => [...prev, errMsg]);
              return false;
            }

            const parsedReply = parseStructuredFilesFromReply(replyText, {
              keepRawCode: wantsRawCode,
            });
            const assistantMsg: ChatMessage = {
              id: assistantMsgId,
              role: 'assistant',
              content: parsedReply.displayText,
              generatedFiles:
                parsedReply.files.length > 0 ? parsedReply.files : undefined,
              fileBuildError: parsedReply.parseError,
              showRawFileCode: wantsRawCode || undefined,
              sources: Array.isArray(data.sources) ? data.sources.slice(0, 3) : undefined,
              timestamp: formatNow(),
              actionConfirmation: data.actionConfirmation,
              confirmationStatus: data.actionConfirmation?.required ? 'pending' : undefined,
              safetyEscalation: data.safetyEscalation,
              isNew: true,
            };
            updateThreadMessages(threadId, (prev) => [...prev, assistantMsg]);

            if (data.actionConfirmation?.required) {
              setPendingConfirmation({
                threadId,
                messageId: assistantMsgId,
                confirmation: data.actionConfirmation,
              });
            }

            return true;
          }

          if (!response.body) {
            throw new Error('Missing response stream body');
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buffer = '';
          const streamState: {
            text: string;
            done: boolean;
            error: {
              error: string;
              retryable?: boolean;
              emptyResponse?: boolean;
            } | null;
          } = {
            text: '',
            done: false,
            error: null,
          };

          const processSseFrame = (frame: string) => {
            const dataLines = frame
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trimStart());
            if (dataLines.length === 0) return;

            let evt: {
              type?: string;
              text?: string;
              sources?: SourceLink[];
              error?: string;
              retryable?: boolean;
              timedOut?: boolean;
              emptyResponse?: boolean;
              chatLocked?: boolean;
              balance?: TokenBalanceInfo;
              pluginId?: CrustPluginId;
              isAutoPrompt?: boolean;
              interrupted?: boolean;
              finishReason?: string;
              user?: AuthUser;
              vexModelQuota?: {
                entry?: VexQuotaLedgerEntry;
                balances?: Record<VexModelId, VexModelBalance>;
                duplicate?: boolean;
              };
            };
            try {
              evt = JSON.parse(dataLines.join('\n')) as typeof evt;
            } catch {
              return;
            }

            if (evt.chatLocked) {
              setBakeryConfig((prev) => ({ ...prev, chatLocked: true }));
            }
            if (evt.balance) {
              setTokenBalance(evt.balance);
            }
            if (evt.user) {
              setCurrentUser(evt.user);
            }
            if (evt.vexModelQuota?.balances) {
              setVexModelsState((prev) =>
                prev
                  ? {
                      ...prev,
                      balances: evt.vexModelQuota!.balances!,
                      history: evt.vexModelQuota!.entry
                        ? [evt.vexModelQuota!.entry, ...prev.history.filter((h) => h.id !== evt.vexModelQuota!.entry!.id)].slice(0, 30)
                        : prev.history,
                    }
                  : prev
              );
            }

            if (evt.type === 'delta' && typeof evt.text === 'string' && evt.text.length > 0) {
              streamState.text += evt.text;
              if (streamState.text.trim().length === 0) return;

              const streamedView = stripPendingFileBlockForStreaming(streamState.text);
              const visibleStreamText = streamedView.isBuildingFile
                ? `${streamedView.visibleText ? `${streamedView.visibleText}\n\n` : ''}Building file...`
                : streamedView.visibleText;
              if (!visibleStreamText.trim()) return;

              if (!hasInsertedBubble) {
                hasInsertedBubble = true;
                updateThreadMessages(threadId, (prev) => [
                  ...prev,
                  {
                    id: assistantMsgId,
                    role: 'assistant',
                    content: visibleStreamText,
                    timestamp: formatNow(),
                    isNew: true,
                    isStreaming: true,
                  },
                ]);
              } else {
                updateThreadMessages(threadId, (prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId ? { ...m, content: visibleStreamText } : m
                  )
                );
              }
            } else if (evt.type === 'done') {
              const resolvedText =
                typeof evt.text === 'string' && evt.text.trim().length > 0
                  ? evt.text.trim()
                  : streamState.text.trim();
              const verifiedSources = Array.isArray(evt.sources)
                ? evt.sources
                    .filter(
                      (s): s is SourceLink =>
                        Boolean(s) &&
                        typeof s.title === 'string' &&
                        typeof s.url === 'string' &&
                        (s.url.startsWith('https://') || s.url.startsWith('http://'))
                    )
                    .slice(0, 3)
                : [];

              if (!resolvedText) {
                streamState.done = false;
                streamState.error = {
                  error: "Sorry, I didn't catch that. Could you rephrase?",
                  emptyResponse: true,
                };
                return;
              }

              streamState.text = resolvedText;
              streamState.done = true;
              const isInterrupted = Boolean(evt.interrupted);
              recordDiagnosticEvent({
                kind: isInterrupted ? 'generation_interrupted' : 'response_ok',
                route: '/api/chat',
                outputChars: resolvedText.length,
                message: isInterrupted ? `Finish reason: ${evt.finishReason ?? 'MAX_TOKENS'}` : undefined,
              });
              if (isInterrupted || resolvedText.length > 1200) {
                saveSessionCheckpoint({
                  threadId,
                  title: isInterrupted ? 'Interrupted response checkpoint' : 'Auto progress checkpoint',
                  summary: trimmed.conversationSummary || '',
                  messages: [
                    ...nextMessages.map((m) => ({
                      id: m.id,
                      role: m.role,
                      content: m.content,
                      timestamp: m.timestamp,
                    })),
                    {
                      id: assistantMsgId,
                      role: 'assistant',
                      content: resolvedText,
                      timestamp: formatNow(),
                      interrupted: isInterrupted || undefined,
                      finishReason: evt.finishReason,
                    },
                  ],
                  partialResponse: isInterrupted ? resolvedText : undefined,
                  hasIncompleteResponse: isInterrupted,
                });
              }
              const parsedReply = parseStructuredFilesFromReply(resolvedText, {
                keepRawCode: wantsRawCode,
              });
              const displayWithContinueNote = isInterrupted
                ? `${parsedReply.displayText}\n\n_(Response stopped at output limit — reply "continue" to resume from here.)_`
                : parsedReply.displayText;
              const offerContactForm =
                !evt.pluginId &&
                parsedReply.files.length === 0 &&
                shouldOfferContactForm(parsedReply.displayText, charter, bakeryConfig);
              if (!hasInsertedBubble) {
                hasInsertedBubble = true;
                updateThreadMessages(threadId, (prev) => [
                  ...prev,
                  {
                    id: assistantMsgId,
                    role: 'assistant',
                    content: displayWithContinueNote,
                    generatedFiles:
                      parsedReply.files.length > 0 ? parsedReply.files : undefined,
                    fileBuildError: parsedReply.parseError,
                    showRawFileCode: wantsRawCode || undefined,
                    sources: verifiedSources.length > 0 ? verifiedSources : undefined,
                    showContactForm: offerContactForm,
                    interrupted: isInterrupted || undefined,
                    finishReason: evt.finishReason,
                    ...(evt.pluginId ? { pluginId: evt.pluginId } : {}),
                    ...(evt.isAutoPrompt ? { isAutoPrompt: true } : {}),
                    timestamp: formatNow(),
                    isNew: true,
                    isStreaming: false,
                  },
                ]);
              } else {
                updateThreadMessages(threadId, (prev) =>
                  prev.map((m) =>
                    m.id === assistantMsgId
                      ? {
                          ...m,
                          content: displayWithContinueNote,
                          generatedFiles:
                            parsedReply.files.length > 0 ? parsedReply.files : undefined,
                          fileBuildError: parsedReply.parseError,
                          showRawFileCode: wantsRawCode || undefined,
                          sources: verifiedSources.length > 0 ? verifiedSources : m.sources,
                          showContactForm: offerContactForm,
                          interrupted: isInterrupted || undefined,
                          finishReason: evt.finishReason,
                          ...(evt.pluginId ? { pluginId: evt.pluginId } : {}),
                          ...(evt.isAutoPrompt ? { isAutoPrompt: true } : {}),
                          isStreaming: false,
                        }
                      : m
                  )
                );
              }
            } else if (evt.type === 'error') {
              streamState.error = {
                error:
                  typeof evt.error === 'string' && evt.error.trim().length > 0
                    ? evt.error
                    : FRIENDLY_BUSY_MESSAGE,
                retryable: Boolean(evt.retryable) && !evt.timedOut,
                emptyResponse: Boolean(evt.emptyResponse),
              };
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (value) {
              buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
              let sepIndex = buffer.indexOf('\n\n');
              while (sepIndex !== -1) {
                const frame = buffer.slice(0, sepIndex);
                buffer = buffer.slice(sepIndex + 2);
                processSseFrame(frame);
                sepIndex = buffer.indexOf('\n\n');
              }
            }
            if (done) {
              buffer += decoder.decode().replace(/\r\n/g, '\n');
              if (buffer.trim().length > 0) {
                processSseFrame(buffer);
              }
              break;
            }
          }

          const streamError = streamState.error;
          if (streamError || !streamState.done || !streamState.text.trim()) {
            const isEmpty =
              Boolean(streamError?.emptyResponse) ||
              (!streamError && (!streamState.done || !streamState.text.trim()));
            const shouldRetry =
              Boolean(streamError?.retryable) || (!streamError && !hasInsertedBubble);

            if (hasInsertedBubble) {
              updateThreadMessages(threadId, (prev) =>
                prev.filter((m) => m.id !== assistantMsgId)
              );
              hasInsertedBubble = false;
            }

            if (shouldRetry && attempt < MAX_RETRY_ATTEMPTS) {
              await waitWithJitter(attempt);
              continue;
            }

            const cleanError =
              streamError && !streamError.error.trim().startsWith('{') && !streamError.retryable
                ? streamError.error
                : isEmpty
                ? "Sorry, I didn't catch that. Could you rephrase?"
                : FRIENDLY_BUSY_MESSAGE;

            updateThreadMessages(threadId, (prev) => [
              ...prev,
              {
                id: `err-${Date.now()}`,
                role: 'assistant',
                content: cleanError,
                timestamp: formatNow(),
                isError: true,
                isNew: true,
              },
            ]);
            return false;
          }

          return true;
        } catch (err: unknown) {
          if (hasInsertedBubble) {
            updateThreadMessages(threadId, (prev) =>
              prev.filter((m) => m.id !== assistantMsgId)
            );
          }

          const isAborted = err instanceof DOMException && err.name === 'AbortError';
          if (isAborted && userStoppedRef.current) {
            userStoppedRef.current = false;
            if (!hasInsertedBubble) {
              updateThreadMessages(threadId, (prev) => [
                ...prev,
                {
                  id: `stop-${Date.now()}`,
                  role: 'assistant',
                  content: 'Stopped.',
                  timestamp: formatNow(),
                  isNew: true,
                },
              ]);
            }
            return true;
          }
          if (isAborted) {
            const latestWithPhoto = [...nextMessages]
              .reverse()
              .find((m) => m.role === 'user' && (m.attachedPhotos?.length ?? 0) > 0);
            updateThreadMessages(threadId, (prev) => [
              ...prev,
              {
                id: `err-${Date.now()}`,
                role: 'assistant',
                content: latestWithPhoto
                  ? 'Photo question timed out after 60 seconds. Please try again.'
                  : 'Reply timed out. Please try again.',
                timestamp: formatNow(),
                isError: true,
                isNew: true,
              },
            ]);
            return false;
          }

          lastErrorMessage = FRIENDLY_BUSY_MESSAGE;
          if (attempt < MAX_RETRY_ATTEMPTS) {
            await waitWithJitter(attempt);
            continue;
          }

          updateThreadMessages(threadId, (prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              role: 'assistant',
              content: lastErrorMessage,
              timestamp: formatNow(),
              isError: true,
              isNew: true,
            },
          ]);
          return false;
        }
      }

      return false;
    } finally {
      activeChatAbortRef.current = null;
      inFlightRequestRef.current = false;
      setIsLoading(false);
    }
  };

  const handleStopGeneration = () => {
    userStoppedRef.current = true;
    activeChatAbortRef.current?.abort();
    activeChatAbortRef.current = null;
    inFlightRequestRef.current = false;
    setIsLoading(false);
  };

  const handleUploadPhotos = async (files: FileList): Promise<void> => {
    if (!currentUser) {
      openAuthModal('signup');
      return;
    }
    setPhotoUploadError(null);
    const maxCount = bakeryConfig.MAX_PHOTOS_PER_MESSAGE ?? MAX_PHOTOS_PER_MESSAGE;
    const maxMb = bakeryConfig.MAX_PHOTO_MB ?? MAX_PHOTO_MB;
    const remainingSlots = Math.max(0, maxCount - pendingPhotos.length);
    const selected = Array.from(files).slice(0, remainingSlots);
    if (selected.length === 0) {
      setPhotoUploadError(`You can attach up to ${maxCount} photos per message.`);
      return;
    }

    setIsUploadingPhoto(true);
    try {
      for (const file of selected) {
        if (!ALLOWED_PHOTO_MIME_TYPES.includes(file.type as (typeof ALLOWED_PHOTO_MIME_TYPES)[number])) {
          setPhotoUploadError('Only JPG, PNG, and WebP photos are allowed.');
          continue;
        }
        if (file.size > maxMb * 1024 * 1024) {
          setPhotoUploadError(`Each photo must be ${maxMb} MB or smaller.`);
          continue;
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(new Error('Could not read file.'));
          reader.readAsDataURL(file);
        });
        const uploadController = new AbortController();
        const uploadTimeoutId = window.setTimeout(() => uploadController.abort(), 60_000);
        let res: Response;
        try {
          res = await fetch(apiUrl('/api/photos/upload'), {
            method: 'POST',
            credentials: 'include',
            signal: uploadController.signal,
            headers: crustAuthHeaders({
              'Content-Type': 'application/json',
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            }),
            body: JSON.stringify({
              dataUrl,
              filename: file.name,
              mimeType: file.type,
            }),
          });
        } finally {
          window.clearTimeout(uploadTimeoutId);
        }
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          photo?: ChatPhotoAttachment;
        };
        if (!res.ok || !data.ok || !data.photo) {
          setPhotoUploadError(data.error || 'Could not upload photo.');
          continue;
        }
        setPendingPhotos((prev) => [...prev, data.photo!].slice(0, maxCount));
      }
    } catch (err: unknown) {
      const isAborted = err instanceof DOMException && err.name === 'AbortError';
      setPhotoUploadError(
        isAborted
          ? 'Photo upload timed out after 60 seconds. Please try a smaller photo.'
          : 'Could not upload photo right now.'
      );
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleRemovePendingPhoto = (photoId: string) => {
    setPendingPhotos((prev) => prev.filter((p) => p.id !== photoId));
    setPhotoUploadError(null);
  };

  const handleSendMessage = async (text: string): Promise<void> => {
    if (bakeryConfig.chatLocked) return;
    if (isLoading || inFlightRequestRef.current) return;
    if (tokenBalance && tokenBalance.totalRemaining <= 0) return;

    const targetThreadId = activeThread.id;
    const photosForTurn = [...pendingPhotos];
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      ...(photosForTurn.length > 0 ? { attachedPhotos: photosForTurn } : {}),
      timestamp: formatNow(),
      isNew: true,
    };
    const cleanedExisting = activeMessages.filter((m) => !m.isError);
    const updated = [...cleanedExisting, userMsg];
    updateThreadMessages(targetThreadId, () => updated, text);
    setPendingPhotos([]);
    setPhotoUploadError(null);

    if (photosForTurn.length === 0 && detect3DVideoRequest(text)) {
      setVideo3dInitialPrompt(text);
      updateThreadMessages(targetThreadId, (prev) => [
        ...prev,
        {
          id: `ai-video3d-${Date.now()}`,
          role: 'assistant',
          content: 'Opening the 3D Video studio with your prompt so you can preview the Three.js scene and render a downloadable MP4/WebM video.',
          timestamp: formatNow(),
          isNew: true,
        },
      ]);
      pushDraftCommand('');
      handleSelectTab('video-3d');
      return;
    }

    if (photosForTurn.length === 0 && detectUnsupportedMediaRequest(text)) {
      updateThreadMessages(targetThreadId, (prev) => [
        ...prev,
        {
          id: `ai-unsupported-${Date.now()}`,
          role: 'assistant',
          content: UNSUPPORTED_MEDIA_ONE_LINER,
          timestamp: formatNow(),
          isNew: true,
        },
      ]);
      pushDraftCommand('');
      return;
    }

    if (photosForTurn.length === 0) {
      const localFastReply = getLocalFastReply(text, lastFastReplyRef.current);
      if (localFastReply) {
        lastFastReplyRef.current = localFastReply;
        const fastAssistantMsg: ChatMessage = {
          id: `ai-fast-${Date.now()}`,
          role: 'assistant',
          content: localFastReply,
          timestamp: formatNow(),
          isNew: true,
        };
        updateThreadMessages(targetThreadId, (prev) => [...prev, fastAssistantMsg]);
        pushDraftCommand('');
        return;
      }
    }

    const succeeded = await callChatApi(targetThreadId, updated);
    if (succeeded) {
      pushDraftCommand('');
    }
    syncNotifications();
  };

  const handleRetryLastMessage = async (): Promise<void> => {
    if (isLoading || bakeryConfig.chatLocked) return;
    if (tokenBalance && tokenBalance.totalRemaining <= 0) return;
    const targetThreadId = activeThread.id;
    const cleaned = activeMessages.filter((m) => !m.isError);
    if (cleaned.length === 0) return;

    updateThreadMessages(targetThreadId, () => cleaned);
    const lastUserMessage = [...cleaned].reverse().find((m) => m.role === 'user');
    const succeeded = await callChatApi(targetThreadId, cleaned);
    if (succeeded && lastUserMessage && draftMirrorRef.current.trim() === lastUserMessage.content.trim()) {
      pushDraftCommand('');
    }
    syncNotifications();
  };

  const handleConfirmSheetDecision = async (approved: boolean) => {
    if (!pendingConfirmation || bakeryConfig.chatLocked) return;
    const { threadId, messageId, confirmation } = pendingConfirmation;

    const targetThread = threads.find((t) => t.id === threadId);
    const updatedMessages = (targetThread?.messages ?? []).map((m) =>
      m.id === messageId
        ? {
            ...m,
            confirmationStatus: (approved ? 'confirmed' : 'cancelled') as
              | 'confirmed'
              | 'cancelled',
          }
        : m
    );

    updateThreadMessages(threadId, () => updatedMessages);
    setPendingConfirmation(null);

    await callChatApi(threadId, updatedMessages, {
      actionType: confirmation.actionType,
      summary: confirmation.summary,
      target: confirmation.target,
      approved,
    });
  };

  const handleSubmitContactForm = async (submission: StaffContactSubmission) => {
    setContactFormSubmitting(true);
    setContactFormError(null);
    const targetThreadId = activeThread.id;

    try {
      const response = await fetch(apiUrl('/api/contact'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...submission,
          organization: charter.organization,
        }),
      });

      const data = (await response.json()) as {
        ok?: boolean;
        referenceId?: string;
        error?: string;
      };

      if (!response.ok || !data.ok) {
        setContactFormError(
          data.error || 'Could not send your message right now. Please try the main phone line.'
        );
        return;
      }

      setContactFormOpen(false);
      const phoneNote = charter.publicPhone
        ? ` If your request is urgent, please call our main phone line at ${charter.publicPhone} right away.`
        : '';
      const confirmationMsg: ChatMessage = {
        id: `contact-${Date.now()}`,
        role: 'assistant',
        content: `Thank you, ${submission.customerName}. I've passed along your message for the ${submission.recipientRole} through the contact form (Reference #${data.referenceId}) with your reply contact (${submission.replyContact}).${phoneNote}`,
        timestamp: formatNow(),
        isNew: true,
      };
      updateThreadMessages(
        targetThreadId,
        (prev) => [...prev, confirmationMsg],
        `Message for ${submission.recipientRole}`
      );
    } catch {
      setContactFormError(
        'Unable to submit the contact form right now. Please try calling our main phone line.'
      );
    } finally {
      setContactFormSubmitting(false);
    }
  };

  const screenTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_NAVIGATION
      : REDUCED_MOTION_TRANSITION;

  const isFixedViewportTab =
    activeTab === 'assistant' ||
    activeTab === 'code' ||
    activeTab === 'my-files' ||
    activeTab === 'workspace' ||
    activeTab === 'html-studio' ||
    activeTab === 'video-3d';

  return (
    <div
      style={
        isFixedViewportTab && keyboardViewport.constrainedHeight !== null
          ? {
              height: `${keyboardViewport.constrainedHeight}px`,
              transform:
                keyboardViewport.viewportOffsetTop > 0
                  ? `translate3d(0, ${keyboardViewport.viewportOffsetTop}px, 0)`
                  : undefined,
            }
          : undefined
      }
      className={`app-shell bg-white dark:bg-[#111111] text-zinc-950 dark:text-zinc-50 ${
        isFixedViewportTab ? 'app-shell-fixed h-dvh flex flex-col overflow-hidden' : ''
      }`}
    >
      {!isOnline && (
        <div
          role="alert"
          className="shrink-0 w-full px-4 py-2 pt-[max(env(safe-area-inset-top,0px),0.5rem)] bg-red-950 border-b border-red-800 text-red-100 text-xs font-medium text-center"
        >
          No internet connection — check your Wi-Fi or mobile data. VEX AI will reconnect automatically.
        </div>
      )}
      <HostedAccessNotice visible={Boolean(cookieIssueReason)} reason={cookieIssueReason} />
      {apiLoadError && (
        <div role="alert" className="shrink-0 app-container pt-[max(env(safe-area-inset-top,0px),0.75rem)] pb-2">
          <div className="rounded-2xl border border-red-500/30 bg-zinc-50 dark:bg-[#1B1B19] px-4 py-3.5 space-y-3 text-base sm:text-sm text-red-600 dark:text-red-400">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-medium leading-snug">{apiLoadError}</span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setApiRetryTrigger((n) => n + 1)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#962B27] text-white text-sm font-semibold cursor-pointer hover:opacity-90"
                >
                  Reload
                </button>
                <a
                  href={getBrowserLaunchUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#141413] dark:text-[#FAFAFA] text-sm font-semibold inline-flex items-center justify-center hover:opacity-90"
                >
                  Open in browser
                </a>
                <button
                  type="button"
                  aria-expanded={showApiLoadDetails}
                  onClick={() => setShowApiLoadDetails((prev) => !prev)}
                  className="min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#141413] dark:text-[#FAFAFA] text-sm font-semibold cursor-pointer hover:opacity-90"
                >
                  Details
                </button>
              </div>
            </div>
            {showApiLoadDetails && (() => {
              const detailsText = formatLoadFailureDetailsText(
                apiLoadDetails ?? {
                  url: apiUrl('/api/bakery-config'),
                  status: 'network error',
                  errorMessage: '',
                  time: new Date().toISOString(),
                  versionName: APP_VERSION,
                  versionCode: APP_VERSION_CODE,
                }
              );
              return (
                <div className="space-y-2">
                  <textarea
                    readOnly
                    rows={5}
                    aria-label="Error details"
                    value={detailsText}
                    className="w-full rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] px-3 py-2 text-xs font-mono leading-relaxed text-[#141413] dark:text-[#FAFAFA] resize-y focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextToClipboard(detailsText).then((ok) => {
                        if (!ok) return;
                        setCopiedApiLoadDetails(true);
                        window.setTimeout(() => setCopiedApiLoadDetails(false), 2000);
                      });
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#18181B] text-[#141413] dark:text-[#FAFAFA] text-xs font-semibold cursor-pointer hover:opacity-90"
                  >
                    {copiedApiLoadDetails ? 'Copied' : 'Copy'}
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      <AnimatePresence mode="wait">
        {activeTab === 'assistant' ? (
          <motion.div
            key="assistant-screen"
            initial={false}
            animate={{ opacity: 1 }}
            exit={effectiveMotion === 'off' ? undefined : { opacity: 0 }}
            transition={
              effectiveMotion === 'off'
                ? INSTANT_TRANSITION
                : REDUCED_MOTION_TRANSITION
            }
            className="flex-1 min-h-0 flex flex-col"
          >
            <AssistantView
              charter={charter}
              bakeryConfig={bakeryConfig}
              currentUser={currentUser}
              authToken={authToken}
              tokenBalance={tokenBalance}
              selectedModelId={selectedModelId}
              isUpdatingModel={isUpdatingModel}
              modelSelectionError={modelSelectionError}
              onSelectModel={(modelId) => void handleSelectModel(modelId)}
              activeVexModelId={activeVexModelId}
              activeVexEffort={activeVexEffort}
              vexModelsState={vexModelsState}
              onSelectVexModel={handleSelectVexModel}
              onSelectVexEffort={(effort) => void handleSelectVexEffort(effort)}
              onRefreshVexModelsState={(nextState) => {
                if (nextState) setVexModelsState(nextState);
                else void refreshVexModelsState();
              }}
              pluginsEnabled={pluginsEnabled}
              isUpdatingPlugin={isUpdatingPlugin}
              onTogglePlugin={(pluginId, enabled) => void handleTogglePlugin(pluginId, enabled)}
              threads={threads}
              activeThreadId={activeThread.id}
              messages={activeMessages}
              initialDraft={draftMirrorRef.current}
              draftCommand={draftCommand}
              onDraftMirror={handleDraftMirror}
              isLoading={isLoading}
              onSelectThread={(id) => setActiveThreadId(id)}
              onNewThread={handleNewThread}
              onDeleteThread={handleDeleteThread}
              onRenameThread={handleRenameThread}
              onSelectPreset={handleSelectPreset}
              onSendMessage={(text) => void handleSendMessage(text)}
              onStopGeneration={handleStopGeneration}
              onRetryLastMessage={() => void handleRetryLastMessage()}
              isKeyboardOpen={keyboardViewport.isKeyboardOpen}
              keyboardHeight={keyboardViewport.keyboardHeight}
              onNavigate={handleSelectTab}
              onConfigUpdated={(next) => setBakeryConfig(next)}
              onOpenContactForm={() => {
                setContactFormError(null);
                setContactFormOpen(true);
              }}
              onOpenAuth={(mode) => openAuthModal(mode ?? 'signup')}
              onSignOut={handleSignOut}
              onOpenConfirmation={(messageId, confirmation) =>
                setPendingConfirmation({
                  threadId: activeThread.id,
                  messageId,
                  confirmation,
                })
              }
              notifications={notifications}
              unreadNotificationCount={unreadNotificationCount}
              onMarkNotificationsRead={handleMarkNotificationsRead}
              onOpenNotificationTarget={(notif) => {
                if (notif.targetDmUserId) {
                  setActiveDmFriendId(notif.targetDmUserId);
                }
                handleSelectTab(notif.targetTab ?? 'friends');
              }}
              pendingPhotos={pendingPhotos}
              isUploadingPhoto={isUploadingPhoto}
              photoUploadError={photoUploadError}
              onUploadPhotos={(files) => void handleUploadPhotos(files)}
              onRemovePendingPhoto={handleRemovePendingPhoto}
              openHistorySignal={openHistorySignal}
              activeAiProvider={aiProviderPrefs.provider}
              onSelectAiProvider={handleSelectAiProvider}
            />
          </motion.div>
        ) : (
          <motion.div
            key="secondary-screen"
            initial={effectiveMotion === 'off' ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={effectiveMotion === 'off' ? undefined : { opacity: 0 }}
            transition={
              effectiveMotion === 'off' ? INSTANT_TRANSITION : REDUCED_MOTION_TRANSITION
            }
            className={
              activeTab === 'code' ||
              activeTab === 'video-3d' ||
              activeTab === 'workspace' ||
              activeTab === 'html-studio' ||
              activeTab === 'my-files'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : 'flex flex-col min-h-dvh pb-[max(1rem,env(safe-area-inset-bottom,0px))] md:pb-8'
            }
          >
            <TopNav
              activeTab={activeTab}
              unreadNotificationsCount={unreadNotificationCount}
              onChangeTab={handleSelectTab}
              onNewChat={handleNewThread}
            />
            <div
              className={
                activeTab === 'code' ||
                activeTab === 'video-3d' ||
                activeTab === 'workspace' ||
                activeTab === 'html-studio' ||
                activeTab === 'my-files'
                  ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                  : 'flex-1 pt-2 sm:pt-4'
              }
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={
                    effectiveMotion === 'off'
                      ? false
                      : isFullMotion
                      ? { opacity: 0, y: 6 }
                      : { opacity: 0 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    effectiveMotion === 'off'
                      ? undefined
                      : isFullMotion
                      ? { opacity: 0, y: -4 }
                      : { opacity: 0 }
                  }
                  transition={screenTransition}
                  className={
                    activeTab === 'code' ||
                    activeTab === 'workspace' ||
                    activeTab === 'html-studio' ||
                    activeTab === 'prompt-engineer' ||
                    activeTab === 'my-files' ||
                    activeTab === 'video-3d'
                      ? 'flex-1 min-h-0 flex flex-col'
                      : undefined
                  }
                >
                  {activeTab === 'workspace' && (
                    <VexWorkspaceHubView
                      authToken={authToken}
                      onResumeProjectInChat={(project) => {
                        pushDraftCommand(`Resume project "${project.name}". Let's continue with our next pending task.`);
                        handleSelectTab('assistant');
                      }}
                    />
                  )}
                  {activeTab === 'code' && <VexCodeView authToken={authToken} />}
                  {activeTab === 'my-files' && (
                    <MyFilesView
                      authToken={authToken}
                      clientId={getOrCreateVexClientId()}
                    />
                  )}
                  {activeTab === 'vex-pro' && (
                    <VexProView
                      currentUser={currentUser}
                      authToken={authToken}
                      onUserUpdated={(nextUser) => {
                        setCurrentUser(nextUser);
                        void refreshVexModelsState();
                      }}
                      onOpenAuth={(mode) => openAuthModal(mode ?? 'signup')}
                      onBackToChat={() => handleSelectTab('assistant')}
                    />
                  )}
                  {activeTab === 'video-3d' && (
                    <Video3DView
                      currentUser={currentUser}
                      authToken={authToken}
                      initialPrompt={video3dInitialPrompt}
                      onOpenProPage={() => handleSelectTab('vex-pro')}
                      onOpenAuth={(mode) => openAuthModal(mode ?? 'signup')}
                    />
                  )}
                  {activeTab === 'html-studio' && <VexHtmlStudioView />}
                  {activeTab === 'prompt-engineer' && (
                    <PromptEngineerView
                      onSendToChat={() => {
                        setActiveTab('assistant');
                      }}
                    />
                  )}
                  {activeTab === 'friends' && (
                    <FriendsView
                      currentUser={currentUser}
                      authToken={authToken}
                      initialFriendId={activeDmFriendId}
                      onUserUpdated={(nextUser) => setCurrentUser(nextUser)}
                      onOpenAuth={(mode) => openAuthModal(mode ?? 'signup')}
                      onNotificationsSynced={syncNotifications}
                    />
                  )}
                  {activeTab === 'download' && <DownloadApkView />}
                  {activeTab === 'settings' && (
                    <SettingsView
                      currentUser={currentUser}
                      authToken={authToken}
                      tokenBalance={tokenBalance}
                      selectedModelId={selectedModelId}
                      isUpdatingModel={isUpdatingModel}
                      modelSelectionError={modelSelectionError}
                      onSelectModel={(modelId) => void handleSelectModel(modelId)}
                      onUserUpdated={(nextUser) => setCurrentUser(nextUser)}
                      onNavigate={handleSelectTab}
                      onOpenAuth={(mode) => openAuthModal(mode ?? 'signup')}
                      onSignOut={handleSignOut}
                      aiProviderPrefs={aiProviderPrefs}
                      onChangeAiProviderPrefs={handleUpdateAiProviderPrefs}
                      threadCount={threads.length}
                      messageCount={threads.reduce((acc, t) => acc + t.messages.length, 0)}
                      onClearAllThreads={handleClearAllThreads}
                      isAdmin={Boolean(vexModelsState?.isAdmin)}
                      onOpenAiUpdated={() => void refreshVexModelsState()}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        initialRedirectError={authRedirectError}
        initialExistingAccountEmail={authExistingAccountEmail}
        initialGoogleSignupChallenge={authGoogleSignupChallenge}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthRedirectError(null);
          setAuthExistingAccountEmail(null);
          setAuthGoogleSignupChallenge(null);
        }}
        onAuthSuccess={(user, token, cookieSet, balance) => {
          setCurrentUser(user);
          setAuthToken(token);
          setModelSelectionError(null);
          if (balance) {
            setTokenBalance(balance);
          }
          if (cookieSet === false && areBrowserCookiesBlocked()) {
            setCookieIssueReason(
              'Sign-in succeeded in memory, but browser cookies are blocked on this origin. Open the hosted HTTPS app in your browser to keep cookies working.'
            );
          }
          setAuthModalOpen(false);
          setAuthRedirectError(null);
          setAuthExistingAccountEmail(null);
          setAuthGoogleSignupChallenge(null);
        }}
      />

      <ConfirmationSheet
        confirmation={pendingConfirmation?.confirmation ?? null}
        isSubmitting={isLoading}
        onConfirm={() => void handleConfirmSheetDecision(true)}
        onCancel={() => void handleConfirmSheetDecision(false)}
      />

      <ContactFormSheet
        open={contactFormOpen}
        charter={charter}
        isSubmitting={contactFormSubmitting}
        errorMessage={contactFormError}
        onClose={() => {
          if (!contactFormSubmitting) {
            setContactFormOpen(false);
          }
        }}
        onSubmit={(submission) => void handleSubmitContactForm(submission)}
      />
    </div>
  );
}

export default function App() {
  const isUnlistedAdminRoute =
    typeof window !== 'undefined' &&
    /^\/admin\/?$/i.test(window.location.pathname);

  return (
    <SettingsProvider>
      {isUnlistedAdminRoute ? <AdminDashboard /> : <CrustWorkspace />}
    </SettingsProvider>
  );
}
