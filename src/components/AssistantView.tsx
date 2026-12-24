import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Bell,
  Check,
  ChevronDown,
  Clapperboard,
  Code2,
  Copy,
  Crown,
  Download,
  Edit3,
  ExternalLink,
  Globe,
  HardDrive,
  Heart,
  Layers,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Mic,
  Phone,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DEFAULT_BAKERY_CONFIG,
  getCrustModelOption,
  toPublicBakeryConfig,
} from '../config/bakeryConfig.ts';
import {
  AI_PROVIDERS,
  getAiProviderMeta,
  type AiProviderId,
} from '../config/aiProviders.ts';
import { useSettings } from '../context/SettingsContext.tsx';
import { CRUST_PRESETS } from '../data/presets.ts';
import { apiUrl } from '../lib/runtimeOrigin.ts';
import {
  getStaggerDelay,
  INSTANT_TRANSITION,
  PRESS_SCALE,
  REDUCED_MOTION_TRANSITION,
  SPRING_APPEARING,
  SPRING_MICRO,
  SPRING_NAVIGATION,
} from '../motion/motionTokens.ts';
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
  FeedbackRating,
  InAppNotification,
  PublicBakeryConfig,
  TokenBalanceInfo,
  UserPluginStates,
} from '../types/crust.ts';
import { CRUST_PLUGINS } from '../plugins/pluginRegistry.ts';
import { AppSwitcherDropdown } from './AppSwitcherDropdown.tsx';
import { ChatComposer, type ChatComposerHandle, type DraftCommand } from './ChatComposer.tsx';
import { ChatMessageList } from './ChatMessageList.tsx';
import { LiveStatusBadge } from './LiveStatusBadge.tsx';
import { ModelPicker } from './ModelPicker.tsx';
import { VexModelSelectorModal, VexProUpgradeModal } from './VexModelSelector.tsx';
import { VexModelsAdminModal } from './VexModelsAdminModal.tsx';
import {
  DEFAULT_VEX_EFFORT,
  DEFAULT_VEX_MODEL_CONFIGS,
  formatQuotaPct,
  type VexEffortLevel,
  type VexModelId,
  type VexModelsPublicState,
} from '../lib/vexModels.ts';
import { StaffSettingsModal } from './StaffSettingsModal.tsx';
import { VexLogoMark } from './VexLogo.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

const TIP_CARD_DISMISSED_KEY = 'crust-ai-tip-closed';
const WHATS_NEW_DISMISSED_PREFIX = 'crust-ai-whatsnew-closed:';
const FEEDBACK_DONE_KEY = 'crust-ai-feedback-closed';

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function getSpeechErrorMessage(code?: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was denied. Please allow microphone permission in your browser settings.';
    case 'audio-capture':
      return 'No microphone was detected. Connect a microphone and try again.';
    case 'no-speech':
      return 'No speech detected. Tap the microphone and try again.';
    case 'network':
      return 'Speech recognition needs an internet connection right now.';
    default:
      return 'Voice input could not start. Please try again.';
  }
}

const SIDEBAR_NAV_ITEMS: Array<{ id: ActiveTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'workspace', label: 'Workspace', icon: Layers },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'my-files', label: 'VEX Drive', icon: HardDrive },
  { id: 'video-3d', label: '3D Video', icon: Clapperboard },
  { id: 'html-studio', label: 'HTML Studio', icon: Globe },
  { id: 'prompt-engineer', label: 'Prompt Studio', icon: Wand2 },
  { id: 'vex-pro', label: 'VEX Pro', icon: Crown },
  { id: 'friends', label: 'Friends', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function formatTokenCount(count: number): string {
  return Math.max(0, Math.floor(count)).toLocaleString('en-US');
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '';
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

function getManilaDateKeyClient(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function extractPromptCodeBlock(content: string): string {
  const match = content.match(/```(?:[a-zA-Z0-9_-]*)\n([\s\S]*?)```/);
  if (match && typeof match[1] === 'string' && match[1].trim().length > 0) {
    return match[1].trim();
  }
  return content.trim();
}

interface AssistantViewProps {
  charter: CrustCharter;
  bakeryConfig?: PublicBakeryConfig;
  currentUser: AuthUser | null;
  authToken?: string | null;
  tokenBalance?: TokenBalanceInfo | null;
  selectedModelId?: CrustModelId;
  isUpdatingModel?: boolean;
  modelSelectionError?: string | null;
  onSelectModel?: (modelId: CrustModelId) => void;
  activeVexModelId?: VexModelId;
  activeVexEffort?: VexEffortLevel;
  vexModelsState?: VexModelsPublicState | null;
  onSelectVexModel?: (modelId: VexModelId) => void;
  onSelectVexEffort?: (effort: VexEffortLevel) => void;
  onRefreshVexModelsState?: (nextState?: VexModelsPublicState) => void;
  pluginsEnabled?: UserPluginStates;
  isUpdatingPlugin?: boolean;
  onTogglePlugin?: (pluginId: CrustPluginId, enabled: boolean) => void;
  threads: ChatThread[];
  activeThreadId: string;
  messages: ChatMessage[];
  initialDraft?: string;
  draftCommand?: DraftCommand;
  onDraftMirror?: (value: string) => void;
  isLoading: boolean;
  onSelectThread: (threadId: string) => void;
  onNewThread: () => void;
  onDeleteThread: (threadId: string) => void;
  onRenameThread?: (threadId: string, nextTitle: string) => void;
  onSelectPreset: (presetId: string) => void;
  onSendMessage: (text: string) => void;
  onStopGeneration?: () => void;
  onRetryLastMessage: () => void;
  isKeyboardOpen?: boolean;
  keyboardHeight?: number;
  onNavigate: (tab: ActiveTab) => void;
  onConfigUpdated: (next: PublicBakeryConfig) => void;
  onOpenContactForm: () => void;
  onOpenAuth: (mode?: 'signup' | 'login') => void;
  onSignOut: () => void;
  onOpenConfirmation: (messageId: string, confirmation: ActionConfirmation) => void;
  notifications?: InAppNotification[];
  unreadNotificationCount?: number;
  onMarkNotificationsRead?: () => void;
  onOpenNotificationTarget?: (notification: InAppNotification) => void;
  pendingPhotos?: ChatPhotoAttachment[];
  isUploadingPhoto?: boolean;
  photoUploadError?: string | null;
  onUploadPhotos?: (files: FileList) => void;
  onRemovePendingPhoto?: (photoId: string) => void;
  openHistorySignal?: number;
  activeAiProvider?: AiProviderId;
  onSelectAiProvider?: (provider: AiProviderId) => void;
}

const DATE_GROUPS: Array<ChatThread['dateGroup']> = [
  'Today',
  'Yesterday',
  'Previous 7 Days',
];

export function AssistantView({
  charter,
  bakeryConfig,
  currentUser,
  authToken = null,
  tokenBalance,
  selectedModelId = 'crust-nova-free',
  isUpdatingModel = false,
  modelSelectionError = null,
  onSelectModel,
  activeVexModelId = 'vex-flash',
  activeVexEffort = DEFAULT_VEX_EFFORT,
  vexModelsState = null,
  onSelectVexModel,
  onSelectVexEffort,
  onRefreshVexModelsState,
  pluginsEnabled,
  isUpdatingPlugin = false,
  onTogglePlugin,
  threads,
  activeThreadId,
  messages,
  initialDraft = '',
  draftCommand,
  onDraftMirror,
  isLoading,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onRenameThread,
  onSelectPreset,
  onSendMessage,
  onStopGeneration,
  onRetryLastMessage,
  isKeyboardOpen = false,
  keyboardHeight = 0,
  onNavigate,
  onConfigUpdated,
  onOpenContactForm,
  onOpenAuth,
  onSignOut,
  onOpenConfirmation,
  notifications = [],
  unreadNotificationCount = 0,
  onMarkNotificationsRead,
  onOpenNotificationTarget,
  pendingPhotos = [],
  isUploadingPhoto = false,
  photoUploadError = null,
  onUploadPhotos,
  onRemovePendingPhoto,
  openHistorySignal = 0,
  activeAiProvider = 'helium',
  onSelectAiProvider,
}: AssistantViewProps) {
  const { effectiveMotion } = useSettings();
  const { isInstalled: isInstalledApp } = usePWAInstall();
  const isFullMotion = effectiveMotion === 'full';
  const activeConfig = bakeryConfig ?? toPublicBakeryConfig(DEFAULT_BAKERY_CONFIG);
  const assistantName =
    activeConfig.ASSISTANT_NAME && !/crust|hearth/i.test(activeConfig.ASSISTANT_NAME)
      ? activeConfig.ASSISTANT_NAME
      : 'VEX AI';
  const bakeryName =
    activeConfig.BAKERY_NAME && !/crust|hearth/i.test(activeConfig.BAKERY_NAME)
      ? activeConfig.BAKERY_NAME
      : 'VEX AI';

  const manilaDateKey = getManilaDateKeyClient();
  const isChatLocked = Boolean(activeConfig.chatLocked);
  const needsVerification = Boolean(
    currentUser && currentUser.provider === 'google' && currentUser.emailVerified === false
  );
  const isOutOfTokens = Boolean(
    currentUser && tokenBalance && tokenBalance.totalRemaining <= 0
  );
  const isComposerGated = needsVerification || isOutOfTokens;

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingThreadTitle, setEditingThreadTitle] = useState('');
  const [hoursCardOpen, setHoursCardOpen] = useState(false);
  const [staffSettingsOpen, setStaffSettingsOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [vexModelModalOpen, setVexModelModalOpen] = useState(false);
  const [vexSheetInitialView, setVexSheetInitialView] = useState<'models' | 'effort'>('models');
  const [vexAdminModalOpen, setVexAdminModalOpen] = useState(false);
  const [proUpgradeModalOpen, setProUpgradeModalOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [isTipCardOpen, setIsTipCardOpen] = useState(false);
  const activeVexModelConfig = useMemo(() => {
    const found = vexModelsState?.models.find((m) => m.id === activeVexModelId);
    return found ?? DEFAULT_VEX_MODEL_CONFIGS[activeVexModelId];
  }, [vexModelsState, activeVexModelId]);
  const activeVexBalance = vexModelsState?.balances[activeVexModelId] ?? null;
  const openVexModelSheet = (view: 'models' | 'effort' = 'models') => {
    setVexSheetInitialView(view);
    setVexModelModalOpen(true);
  };
  const activeModelOption = useMemo(
    () => getCrustModelOption(selectedModelId),
    [selectedModelId]
  );
  const activeProviderMeta = useMemo(
    () =>
      getAiProviderMeta(
        selectedModelId === 'crust-nova-budget' ? 'vex-pro' : activeAiProvider
      ),
    [activeAiProvider, selectedModelId]
  );
  const [tipDismissedInSession, setTipDismissedInSession] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(TIP_CARD_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [whatsNewDismissedDate, setWhatsNewDismissedDate] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(`${WHATS_NEW_DISMISSED_PREFIX}${manilaDateKey}`) === '1'
        ? manilaDateKey
        : null;
    } catch {
      return null;
    }
  });
  const [feedbackDone, setFeedbackDone] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(FEEDBACK_DONE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackDownStep, setFeedbackDownStep] = useState(false);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackThanks, setFeedbackThanks] = useState(false);

  const [tipCopied, setTipCopied] = useState(false);
  const [copiedPromptMsgId, setCopiedPromptMsgId] = useState<string | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [qrLoadFailed, setQrLoadFailed] = useState(false);

  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [voiceModeState, setVoiceModeState] = useState<'idle' | 'listening' | 'thinking' | 'speaking' | 'error'>('idle');
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceStatusText, setVoiceStatusText] = useState('Tap the orb to start speaking');

  const composerRef = useRef<ChatComposerHandle | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const voiceModeRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceAwaitingReplyRef = useRef(false);
  const lastSpokenMsgIdRef = useRef<string | null>(null);
  const messagesContainerRef = useRef<HTMLElement | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevThreadIdRef = useRef(activeThreadId);
  const prevMessageCountRef = useRef(messages.length);

  const activeThread = threads.find((t) => t.id === activeThreadId);
  const userMessageCount = messages.filter((m) => m.role === 'user').length;

  useEffect(() => {
    if (openHistorySignal > 0) {
      setMobileSidebarOpen(true);
    }
  }, [openHistorySignal]);

  useEffect(() => {
    if (feedbackDone || feedbackOpen || isLoading || userMessageCount < 3) return;
    const timer = window.setTimeout(() => {
      setFeedbackOpen(true);
    }, 120000);
    return () => window.clearTimeout(timer);
  }, [feedbackDone, feedbackOpen, isLoading, userMessageCount, messages.length]);

  useEffect(() => {
    setQrLoadFailed(false);
  }, [activeConfig.TIP_QR_URL]);

  useEffect(() => {
    if (!tipCopied) return;
    const timer = window.setTimeout(() => setTipCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [tipCopied]);

  useEffect(() => {
    if (!copiedPromptMsgId) return;
    const timer = window.setTimeout(() => setCopiedPromptMsgId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedPromptMsgId]);

  const handleCopyPromptText = async (messageId: string, content: string) => {
    const promptText = extractPromptCodeBlock(content);
    try {
      await navigator.clipboard.writeText(promptText);
      setCopiedPromptMsgId(messageId);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = promptText;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopiedPromptMsgId(messageId);
      } catch {
        // Ignore clipboard errors in restricted environments
      }
    }
  };

  const handleDownloadGeneratedImage = async (imageUrl: string, prompt?: string) => {
    const resolved = apiUrl(imageUrl);
    const safeSlug = (prompt || 'vex-ai-image')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'vex-ai-image';
    const ext = imageUrl.toLowerCase().endsWith('.jpg') || imageUrl.toLowerCase().endsWith('.jpeg')
      ? 'jpg'
      : imageUrl.toLowerCase().endsWith('.webp')
      ? 'webp'
      : 'png';
    try {
      const res = await fetch(resolved, { credentials: 'include' });
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = `${safeSlug}.${ext}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    } catch {
      const anchor = document.createElement('a');
      anchor.href = resolved;
      anchor.download = `${safeSlug}.${ext}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    }
  };

  const recordTipCardClick = () => {
    void fetch(apiUrl('/api/metrics/tip-click'), { method: 'POST' }).catch(() => {
      // Non-fatal metric ping
    });
  };

  const handleToggleTipCard = () => {
    if (tipDismissedInSession) return;
    setIsTipCardOpen((prev) => {
      const next = !prev;
      if (next) recordTipCardClick();
      return next;
    });
  };

  const handleDismissTipCard = () => {
    setIsTipCardOpen(false);
    setTipDismissedInSession(true);
    try {
      window.sessionStorage.setItem(TIP_CARD_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const handleCopyTipNumber = async () => {
    if (!activeConfig.TIP_NUMBER) return;
    try {
      await navigator.clipboard.writeText(activeConfig.TIP_NUMBER);
      setTipCopied(true);
      recordTipCardClick();
    } catch {
      // Ignore clipboard error
    }
  };

  const microTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_MICRO
      : REDUCED_MOTION_TRANSITION;

  const navTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_NAVIGATION
      : REDUCED_MOTION_TRANSITION;

  const appearTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_APPEARING
      : REDUCED_MOTION_TRANSITION;

  const handleMessagesScroll = () => {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = messagesContainerRef.current;
      if (!el) return;
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      isNearBottomRef.current = distanceFromBottom <= 80;
      setShowScrollToBottom((prev) => {
        const next = distanceFromBottom > 140;
        return prev === next ? prev : next;
      });
    });
  };

  const scrollToLatestMessage = () => {
    const el = messagesContainerRef.current;
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: isFullMotion ? 'smooth' : 'auto' });
    } else {
      threadEndRef.current?.scrollIntoView({ behavior: isFullMotion ? 'smooth' : 'auto' });
    }
  };

  useEffect(() => {
    const el = messagesContainerRef.current;
    const threadChanged = prevThreadIdRef.current !== activeThreadId;
    const messageAdded = messages.length > prevMessageCountRef.current;
    const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null;
    const userJustSent = messageAdded && lastMessage?.role === 'user';

    prevThreadIdRef.current = activeThreadId;
    prevMessageCountRef.current = messages.length;

    if (threadChanged || userJustSent) {
      isNearBottomRef.current = true;
    }

    if (!isNearBottomRef.current) {
      return;
    }

    if (el) {
      const behavior: ScrollBehavior =
        isFullMotion && userJustSent && !threadChanged ? 'smooth' : 'auto';
      el.scrollTo({ top: el.scrollHeight, behavior });
    } else {
      threadEndRef.current?.scrollIntoView({
        behavior: isFullMotion && userJustSent && !threadChanged ? 'smooth' : 'auto',
      });
    }
  }, [activeThreadId, messages, isLoading, isFullMotion]);

  useEffect(() => {
    if (!isKeyboardOpen || messages.length === 0 || !isNearBottomRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      const el = messagesContainerRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isKeyboardOpen, keyboardHeight, messages.length]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      try {
        voiceModeRecRef.current?.abort?.();
        voiceModeRecRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopVoiceModeListening = () => {
    try {
      voiceModeRecRef.current?.abort?.();
      voiceModeRecRef.current?.stop();
    } catch {
      // Ignore cleanup errors
    }
    voiceModeRecRef.current = null;
  };

  const closeVoiceMode = () => {
    stopVoiceModeListening();
    voiceAwaitingReplyRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceModeOpen(false);
    setVoiceModeState('idle');
    setVoiceTranscript('');
  };

  const startVoiceModeListening = () => {
    if (isChatLocked || isComposerGated) {
      setVoiceModeState('error');
      setVoiceStatusText('Chat is currently unavailable.');
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceModeState('error');
      setVoiceStatusText('Voice mode requires browser speech recognition (Chrome or Edge).');
      return;
    }
    stopVoiceModeListening();
    setVoiceTranscript('');
    setVoiceModeState('listening');
    setVoiceStatusText('Listening… speak now');

    try {
      const recognition = new Ctor();
      recognition.lang = typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US';
      recognition.continuous = false;
      recognition.interimResults = true;
      let latestTranscript = '';

      recognition.onresult = (event) => {
        let collected = '';
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          if (item && item[0]?.transcript) {
            collected += item[0].transcript;
          }
        }
        latestTranscript = collected.trim();
        setVoiceTranscript(latestTranscript);
      };
      recognition.onerror = (event) => {
        if (event.error === 'aborted') return;
        setVoiceModeState('error');
        setVoiceStatusText(getSpeechErrorMessage(event.error));
        voiceModeRecRef.current = null;
      };
      recognition.onend = () => {
        voiceModeRecRef.current = null;
        if (latestTranscript) {
          voiceAwaitingReplyRef.current = true;
          setVoiceModeState('thinking');
          setVoiceStatusText('VEX is thinking…');
          onSendMessage(latestTranscript);
        } else {
          setVoiceModeState((prev) => (prev === 'error' ? prev : 'idle'));
          setVoiceStatusText((prev) =>
            prev.startsWith('Listening') ? 'Tap the orb to speak again' : prev
          );
        }
      };

      voiceModeRecRef.current = recognition;
      recognition.start();
    } catch {
      setVoiceModeState('error');
      setVoiceStatusText('Could not access the microphone. Check permissions.');
    }
  };

  const handleOpenVoiceMode = (stopDictation?: () => void) => {
    stopDictation?.();
    setVoiceModeOpen(true);
    startVoiceModeListening();
  };

  useEffect(() => {
    if (!voiceModeOpen || !voiceAwaitingReplyRef.current || isLoading) return;
    const latestAssistant = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant' && !m.isStreaming && m.content.trim().length > 0);
    if (!latestAssistant || latestAssistant.id === lastSpokenMsgIdRef.current) return;

    lastSpokenMsgIdRef.current = latestAssistant.id;
    voiceAwaitingReplyRef.current = false;

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const plain = latestAssistant.content
          .replace(/```[\s\S]*?```/g, ' ')
          .replace(/[#*_`>~]/g, '')
          .slice(0, 600)
          .trim();
        if (!plain) {
          setVoiceModeState('idle');
          setVoiceStatusText('Reply ready. Tap to speak again.');
          return;
        }
        const utterance = new SpeechSynthesisUtterance(plain);
        utterance.rate = 1.02;
        utterance.onstart = () => {
          setVoiceModeState('speaking');
          setVoiceStatusText('VEX is speaking…');
        };
        utterance.onend = () => {
          setVoiceModeState('idle');
          setVoiceStatusText('Tap the orb to continue');
        };
        utterance.onerror = () => {
          setVoiceModeState('idle');
          setVoiceStatusText('Reply ready. Tap to speak again.');
        };
        setVoiceModeState('speaking');
        setVoiceStatusText('VEX is speaking…');
        window.speechSynthesis.speak(utterance);
      } catch {
        setVoiceModeState('idle');
        setVoiceStatusText('Reply ready. Tap to speak again.');
      }
    } else {
      setVoiceModeState('idle');
      setVoiceStatusText('Reply ready in chat.');
    }
  }, [voiceModeOpen, isLoading, messages]);

  const handleDismissWhatsNew = (e: React.MouseEvent) => {
    e.stopPropagation();
    setWhatsNewDismissedDate(manilaDateKey);
    try {
      window.sessionStorage.setItem(`${WHATS_NEW_DISMISSED_PREFIX}${manilaDateKey}`, '1');
    } catch {
      // Ignore storage error
    }
  };

  const handleCloseFeedback = () => {
    setFeedbackOpen(false);
    setFeedbackDone(true);
    try {
      window.sessionStorage.setItem(FEEDBACK_DONE_KEY, '1');
    } catch {
      // Ignore storage error
    }
  };

  const submitFeedback = async (rating: FeedbackRating, comment = '') => {
    if (feedbackSubmitting) return;
    setFeedbackSubmitting(true);
    try {
      await fetch(apiUrl('/api/feedback'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, comment: comment.slice(0, 300) }),
      });
    } catch {
      // Non-fatal
    } finally {
      setFeedbackSubmitting(false);
      setFeedbackDownStep(false);
      setFeedbackThanks(true);
      setFeedbackDone(true);
      try {
        window.sessionStorage.setItem(FEEDBACK_DONE_KEY, '1');
      } catch {
        // Ignore
      }
      window.setTimeout(() => {
        setFeedbackOpen(false);
        setFeedbackThanks(false);
      }, 2200);
    }
  };

  const specialsItems = useMemo(
    () =>
      activeConfig.TODAY_SPECIALS.split(/[,\n;|]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3),
    [activeConfig.TODAY_SPECIALS]
  );

  const hasTodayUpdateContent = Boolean(
    activeConfig.SHOW_TODAY_UPDATE &&
      (activeConfig.TODAY_SPECIALS.trim() || activeConfig.TODAY_SOLD_OUT.trim())
  );
  const showWhatsNewBanner =
    hasTodayUpdateContent && whatsNewDismissedDate !== manilaDateKey;
  const whatsNewBannerText =
    specialsItems.length > 0
      ? `Updates: ${specialsItems.join(', ')}`
      : "New updates available";

  let sidebarStaggerIndex = 0;

  const sidebarContent = (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto touch-scroll bg-zinc-50 dark:bg-[#161616] border-r border-zinc-200 dark:border-[#2A2A2A]">
      {/* Sidebar Top: Brand & New Chat */}
      <div className="shrink-0 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <VexLogoMark size={30} />
            <div className="min-w-0">
              <span className="font-display text-sm font-semibold tracking-[0.06em] text-zinc-950 dark:text-white block truncate">
                {assistantName}
              </span>
            </div>
          </div>
          <motion.button
            type="button"
            whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
            transition={microTransition}
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </motion.button>
        </div>

        <motion.button
          type="button"
          whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
          transition={microTransition}
          onClick={() => {
            onNewThread();
            setMobileSidebarOpen(false);
          }}
          className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#20201E] border border-[#E4E4E7] dark:border-[#343431] hover:bg-[#E4E4E7] dark:hover:bg-[#2B2B28] text-sm font-medium text-[#141413] dark:text-[#F5F4F0] flex items-center gap-2.5 cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
        >
          <Plus className="w-4 h-4 shrink-0 text-[#52525B] dark:text-[#A1A1AA]" aria-hidden="true" />
          <span>New chat</span>
        </motion.button>
      </div>

      {/* Chat History Grouped by Date */}
      <div className="flex-1 min-h-[140px] overflow-y-auto touch-scroll px-3 pb-4 space-y-5">
        {DATE_GROUPS.map((group) => {
          const groupThreads = threads.filter((t) => t.dateGroup === group);
          if (groupThreads.length === 0) return null;
          return (
            <div key={group} className="space-y-1">
              <h2 className="px-2.5 py-1 text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                {group}
              </h2>
              <ul className="space-y-1">
                {groupThreads.map((thread) => {
                  const isActive = thread.id === activeThreadId;
                  const delay = getStaggerDelay(sidebarStaggerIndex++);
                  return (
                    <motion.li
                      key={thread.id}
                      initial={
                        effectiveMotion === 'off'
                          ? false
                          : isFullMotion
                          ? { opacity: 0, y: 6 }
                          : { opacity: 0 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ ...appearTransition, delay: effectiveMotion === 'off' ? 0 : delay }}
                      className="group relative flex items-center"
                    >
                      {editingThreadId === thread.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const trimmedTitle = editingThreadTitle.trim();
                            if (trimmedTitle && onRenameThread) {
                              onRenameThread(thread.id, trimmedTitle);
                            }
                            setEditingThreadId(null);
                          }}
                          className="w-full flex items-center gap-1 px-1 py-1"
                        >
                          <input
                            type="text"
                            value={editingThreadTitle}
                            onChange={(e) => setEditingThreadTitle(e.target.value)}
                            autoFocus
                            maxLength={80}
                            aria-label="Rename conversation"
                            className="flex-1 min-w-0 min-h-[34px] rounded-lg bg-zinc-900 border border-zinc-600 px-2 text-xs text-white focus:outline-none"
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setEditingThreadId(null);
                            }}
                          />
                          <button
                            type="submit"
                            aria-label="Save conversation title"
                            className="min-w-[30px] min-h-[30px] rounded-lg bg-white text-zinc-950 inline-flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <motion.button
                            type="button"
                            whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                            transition={microTransition}
                            onClick={() => {
                              onSelectThread(thread.id);
                              setMobileSidebarOpen(false);
                            }}
                            className={`relative w-full min-h-[44px] pl-3 ${
                              onRenameThread ? 'pr-[76px]' : 'pr-11'
                            } py-2 rounded-xl text-left text-sm truncate cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--accent-text)] ${
                              isActive
                                ? 'text-zinc-950 dark:text-white font-medium'
                                : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-900 hover:text-zinc-950 dark:hover:text-white'
                            }`}
                          >
                            {isActive && (
                              <motion.span
                                layoutId={isFullMotion ? 'sidebar-active-thread' : undefined}
                                transition={navTransition}
                                aria-hidden="true"
                                className="absolute inset-0 rounded-xl bg-zinc-200/80 dark:bg-zinc-800/90 -z-10"
                              />
                            )}
                            <span className="relative z-10">{thread.title}</span>
                          </motion.button>
                          {onRenameThread && (
                            <button
                              type="button"
                              aria-label={`Rename conversation ${thread.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingThreadId(thread.id);
                                setEditingThreadTitle(thread.title);
                              }}
                              className={`absolute ${
                                threads.length > 1 ? 'right-9' : 'right-1'
                              } min-h-[36px] min-w-[32px] rounded-lg flex items-center justify-center text-zinc-500 dark:text-zinc-400 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 hover:text-zinc-950 dark:hover:text-white cursor-pointer z-20`}
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {threads.length > 1 && (
                            <motion.button
                              type="button"
                              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                              transition={microTransition}
                              aria-label={`Delete conversation ${thread.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteThread(thread.id);
                              }}
                              className="absolute right-1 min-h-[40px] min-w-[34px] rounded-lg flex items-center justify-center text-zinc-500 dark:text-zinc-400 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 hover:text-red-500 cursor-pointer z-20"
                            >
                              <Trash2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" aria-hidden="true" />
                            </motion.button>
                          )}
                        </>
                      )}
                    </motion.li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      {/* Sidebar Plugins Section (Visible ONLY to signed-in, verified users) */}
      {Boolean(currentUser && currentUser.emailVerified) && (
        <section
          aria-label="Plugins"
          className="shrink-0 px-3 py-2.5 border-t border-[#E4E4E7] dark:border-[#27272A] space-y-2"
        >
          <div className="px-1 flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#52525B] dark:text-[#A1A1AA]">
              Plugins
            </h2>
          </div>

          <div className="space-y-2">
            {CRUST_PLUGINS.map((plugin) => {
              const isEnabled =
                typeof pluginsEnabled?.[plugin.id] === 'boolean'
                  ? Boolean(pluginsEnabled[plugin.id])
                  : plugin.defaultEnabled;

              return (
                <div
                  key={plugin.id}
                  className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#18181B] p-2.5 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-[#141413] dark:text-[#FAFAFA]">
                          {plugin.name}
                        </span>
                        <button
                          type="button"
                          disabled={!isEnabled}
                          onClick={() => {
                            if (!isEnabled) return;
                            composerRef.current?.applyPrefix(plugin.trigger);
                            setMobileSidebarOpen(false);
                          }}
                          title={
                            isEnabled
                              ? `Insert ${plugin.trigger} in message`
                              : `${plugin.name} is turned off`
                          }
                          className="px-1.5 py-0.5 rounded-md border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] font-mono text-[10px] text-[#52525B] dark:text-[#A1A1AA] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {plugin.trigger}
                        </button>
                      </div>
                      <p className="mt-1 text-xs leading-[1.4] text-[#52525B] dark:text-[#A1A1AA]">
                        {plugin.description}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      aria-label={`Toggle ${plugin.name} plugin`}
                      disabled={isUpdatingPlugin}
                      onClick={() => onTogglePlugin?.(plugin.id, !isEnabled)}
                      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
                        isEnabled
                          ? 'bg-zinc-950 dark:bg-white border-zinc-950 dark:border-white'
                          : 'bg-[#E4E4E7] dark:bg-[#27272A] border-[#D4D4D8] dark:border-[#3F3F46]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-md bg-white transition-transform ${
                          isEnabled ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Sidebar Bottom: User / Workspace Menu */}
      <div className="shrink-0 relative p-3 border-t border-[#E4E4E7] dark:border-[#27272A]">
        <AnimatePresence>
          {userMenuOpen && !isInstalledApp && (
            <motion.div
              role="menu"
              initial={
                effectiveMotion === 'off'
                  ? false
                  : isFullMotion
                  ? { opacity: 0, y: 8, scale: 0.96 }
                  : { opacity: 0 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                effectiveMotion === 'off'
                  ? undefined
                  : isFullMotion
                  ? { opacity: 0, y: 6, scale: 0.97 }
                  : { opacity: 0 }
              }
              transition={navTransition}
              className="mb-2 rounded-xl bg-white dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] p-1.5 space-y-1"
            >
              <motion.button
                type="button"
                role="menuitem"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                onClick={() => {
                  setUserMenuOpen(false);
                  setMobileSidebarOpen(false);
                  onNavigate('download');
                }}
                className="w-full min-h-[48px] md:min-h-[44px] px-3 rounded-lg flex items-center gap-2.5 text-sm text-zinc-900 dark:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <Download className="w-4 h-4 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
                <span>Android App</span>
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Full App Navigation in Sidebar (keeps all tools accessible without bottom nav) */}
        <div className="mb-2 space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setMobileSidebarOpen(false);
              openVexModelSheet('models');
            }}
            className="sm:hidden w-full min-h-[42px] px-3 rounded-xl bg-[#20201E] border border-[#343431] text-xs font-semibold text-[#F5F4F0] flex items-center justify-between gap-2 hover:bg-[#2B2B28] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-[#D97757] shrink-0" aria-hidden="true" />
              <span className="truncate">{activeVexModelConfig.name}</span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#A5A49F]" aria-hidden="true" />
          </button>

          <nav aria-label="VEX tools" className="grid grid-cols-2 gap-1.5">
            {SIDEBAR_NAV_ITEMS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  onNavigate(id);
                }}
                className="min-h-[38px] px-2.5 rounded-xl bg-[#20201E] border border-[#343431] text-xs font-medium text-[#A5A49F] hover:text-[#F5F4F0] hover:bg-[#2B2B28] inline-flex items-center gap-1.5 cursor-pointer transition-colors min-w-0"
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${id === 'vex-pro' ? 'text-[#D97757]' : ''}`}
                  aria-hidden="true"
                />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </nav>
        </div>

        {!isInstalledApp ? (
          <motion.button
            type="button"
            whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
            transition={microTransition}
            aria-expanded={userMenuOpen}
            onClick={() => setUserMenuOpen((open) => !open)}
            className="w-full min-h-[48px] md:min-h-[44px] px-2.5 py-2 rounded-xl hover:bg-zinc-200/70 dark:hover:bg-zinc-900 flex items-center gap-3 text-left cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
          >
            <VexLogoMark size={30} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-zinc-950 dark:text-white truncate">
                {currentUser ? currentUser.name : 'VEX AI'}
              </span>
              <span className="block text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Android App
              </span>
            </span>
          </motion.button>
        ) : (
          <div className="w-full min-h-[48px] md:min-h-[44px] px-2.5 py-2 rounded-xl flex items-center gap-3 text-left">
            <VexLogoMark size={30} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-zinc-950 dark:text-white truncate">
                {currentUser ? currentUser.name : 'VEX AI'}
              </span>
            </span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <motion.div
      initial={effectiveMotion === 'off' ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={
        effectiveMotion === 'off'
          ? INSTANT_TRANSITION
          : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
      }
      className="flex flex-1 min-h-0 h-full w-full overflow-hidden safe-x bg-white dark:bg-[#111111] text-[#141413] dark:text-[#F5F4F0]"
    >
      {/* Desktop Left Sidebar */}
      <aside aria-label="Chat history" className="hidden lg:block w-[264px] shrink-0 h-full safe-top safe-bottom">
        {sidebarContent}
      </aside>

      {/* Mobile Collapsible Sidebar Drawer */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <div className="lg:hidden fixed inset-0 z-40 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={effectiveMotion === 'off' ? INSTANT_TRANSITION : REDUCED_MOTION_TRANSITION}
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-black/75"
            />
            <motion.aside
              aria-label="Chat history drawer"
              initial={isFullMotion ? { x: -280 } : { opacity: 0 }}
              animate={isFullMotion ? { x: 0 } : { opacity: 1 }}
              exit={isFullMotion ? { x: -280 } : { opacity: 0 }}
              transition={navTransition}
              className="relative z-50 w-[280px] max-w-[85vw] h-full min-h-0 flex flex-col bg-[#161616] safe-top safe-bottom"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Conversation Column */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col h-full bg-white dark:bg-[#111111]">
        {/* Full-screen Safe-Area Header (padding applied outside inner bar height so Android status bar never overlaps) */}
        <header className="shrink-0 safe-top-header border-b border-[#E4E4E7] dark:border-[#242424] bg-white dark:bg-[#111111] z-30">
          <div className="h-[52px] md:h-14 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <motion.button
                type="button"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open chat history"
                className="lg:hidden min-h-[42px] min-w-[42px] -ml-1.5 rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#D4D3CE] hover:text-[#141413] dark:hover:text-[#F5F4F0] hover:bg-zinc-100 dark:hover:bg-[#1D1D1D] cursor-pointer shrink-0 transition-colors"
              >
                <Menu className="w-[21px] h-[21px]" aria-hidden="true" />
              </motion.button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <h1 className="font-display text-[17px] sm:text-[15px] md:text-sm font-semibold md:font-medium leading-tight text-[#141413] dark:text-[#F5F4F0] whitespace-nowrap shrink-0 sm:shrink sm:truncate">
                    <span className="sm:hidden">{assistantName}</span>
                    <span className="hidden sm:inline">
                      {activeThread?.title && activeThread.title !== 'New conversation'
                        ? activeThread.title
                        : 'New conversation'}
                    </span>
                  </h1>
                  <LiveStatusBadge variant="compact" />
                </div>
                <div className="hidden sm:flex items-center gap-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => openVexModelSheet('models')}
                    aria-label={`Active model: ${activeVexModelConfig.name}. Switch model or view quota`}
                    className="min-h-[40px] md:min-h-0 py-0.5 md:py-0 inline-flex items-center gap-1.5 text-sm md:text-xs leading-snug md:leading-tight font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] cursor-pointer text-left max-w-full min-w-0"
                  >
                    <span className="truncate whitespace-nowrap font-semibold text-zinc-900 dark:text-zinc-100">
                      {activeVexModelConfig.name}
                    </span>
                    <span aria-hidden="true" className="hidden sm:inline opacity-40">·</span>
                    <span className="hidden sm:inline truncate whitespace-nowrap tabular-nums">
                      {activeVexBalance ? formatQuotaPct(activeVexBalance.remainingBps) : '100%'} left
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 md:w-3 md:h-3 shrink-0" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

          <motion.div
            initial={effectiveMotion === 'off' ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={
              effectiveMotion === 'off'
                ? INSTANT_TRANSITION
                : { duration: 0.32, delay: 0.14, ease: [0.22, 1, 0.36, 1] }
            }
            className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative"
          >
            <motion.button
              type="button"
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onClick={() => onNavigate('friends')}
              aria-label="Friends and direct messages"
              className="hidden sm:flex min-h-[44px] min-w-[44px] md:px-3 rounded-xl items-center justify-center gap-1.5 text-sm md:text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#1B1B19] cursor-pointer transition-colors duration-150"
            >
              <Users className="w-5 h-5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">Friends</span>
            </motion.button>

            {currentUser && (
              <div className="relative">
                <motion.button
                  type="button"
                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                  transition={microTransition}
                  onClick={() => {
                    const nextOpen = !notifOpen;
                    setNotifOpen(nextOpen);
                    if (nextOpen && unreadNotificationCount > 0) {
                      onMarkNotificationsRead?.();
                    }
                  }}
                  aria-expanded={notifOpen}
                  aria-label={`Notifications${unreadNotificationCount > 0 ? ` (${unreadNotificationCount} unread)` : ''}`}
                  className="relative min-h-[44px] min-w-[40px] sm:min-w-[44px] px-1.5 sm:px-2 rounded-xl flex items-center justify-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#1B1B19] cursor-pointer transition-colors duration-150"
                >
                  <Bell className="w-5 h-5 sm:w-4 sm:h-4 shrink-0" aria-hidden="true" />
                  {unreadNotificationCount > 0 && (
                    <span className="font-mono text-sm md:text-xs font-semibold tabular-nums text-[var(--accent-text)]">
                      {unreadNotificationCount}
                    </span>
                  )}
                </motion.button>

                {notifOpen && (
                  <div
                    role="dialog"
                    aria-label="Notifications"
                    className="absolute right-0 mt-2 w-72 max-w-[85vw] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#1B1B19] p-3 shadow-lg z-50 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm md:text-xs font-semibold text-[#141413] dark:text-[#FAFAFA]">
                        Notifications
                      </span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="min-h-[48px] min-w-[48px] md:min-h-[28px] md:min-w-[28px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] cursor-pointer"
                      >
                        <X className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA] py-2">
                        No recent alerts.
                      </p>
                    ) : (
                      <div className="max-h-60 overflow-y-auto space-y-1.5">
                        {notifications.slice(0, 12).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              onOpenNotificationTarget?.(item);
                            }}
                            className="w-full min-h-[48px] text-left rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#141413] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] p-2.5 space-y-0.5 cursor-pointer"
                          >
                            <div className="text-sm md:text-xs font-semibold text-[#141413] dark:text-[#FAFAFA] truncate">
                              {item.title}
                            </div>
                            <div className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                              {item.body}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <motion.button
              type="button"
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onClick={() => setHoursCardOpen((prev) => !prev)}
              aria-expanded={hoursCardOpen}
              aria-label="Store location and contact"
              className="hidden sm:flex min-h-[44px] min-w-[44px] rounded-xl items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#1B1B19] cursor-pointer transition-colors duration-150"
            >
              <MapPin className="w-4 h-4" aria-hidden="true" />
            </motion.button>

            {activeConfig.TIP_CARD_ENABLED && !tipDismissedInSession && (
              <motion.button
                type="button"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                onClick={handleToggleTipCard}
                aria-expanded={isTipCardOpen}
                className="hidden md:inline-flex min-h-[44px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-xs font-medium text-[#141413] dark:text-[#FAFAFA] items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors duration-150"
              >
                <Heart className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                <span>Support us</span>
              </motion.button>
            )}

            <div className="hidden sm:block">
              <AppSwitcherDropdown
                presets={CRUST_PRESETS}
                activeCharter={charter}
                onSelectPreset={onSelectPreset}
              />
            </div>

            {currentUser ? (
              <div className="inline-flex items-center gap-3 sm:gap-1.5">
                {tokenBalance && (
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    title={
                      tokenBalance.bonusStatus === 'active' && tokenBalance.bonusExpiresAt
                        ? `Bonus expires ${formatShortDate(tokenBalance.bonusExpiresAt)}`
                        : `Base allowance resets ${formatShortDate(tokenBalance.nextAllowanceAt)}`
                    }
                    className="hidden sm:block min-h-[38px] px-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#1B1B19] hover:bg-[#F1EEE5] dark:hover:bg-[#18181B] text-left cursor-pointer transition-colors"
                  >
                    <span className="block font-mono text-xs font-semibold tabular-nums text-[#141413] dark:text-[#FAFAFA] whitespace-nowrap">
                      {formatTokenCount(tokenBalance.totalRemaining)} tokens
                    </span>
                    <span className="hidden sm:block text-xs leading-tight text-[#52525B] dark:text-[#A1A1AA] whitespace-nowrap">
                      {tokenBalance.bonusStatus === 'active' && tokenBalance.bonusExpiresAt
                        ? `Bonus exp. ${formatShortDate(tokenBalance.bonusExpiresAt)}`
                        : tokenBalance.bonusStatus === 'held_for_review'
                        ? 'Bonus in review'
                        : `Resets ${formatShortDate(tokenBalance.nextAllowanceAt)}`}
                    </span>
                  </button>
                )}
                <span className="hidden lg:inline-block max-w-[110px] truncate text-xs font-medium text-[#141413] dark:text-[#FAFAFA]">
                  {currentUser.name}
                </span>
                <motion.button
                  type="button"
                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                  transition={microTransition}
                  onClick={onSignOut}
                  aria-label="Sign out"
                  className="min-h-[38px] sm:min-h-[40px] min-w-[38px] sm:min-w-[44px] px-2.5 sm:px-3 rounded-full sm:rounded-xl border border-[#E4E4E7] dark:border-[#2E2E2E] bg-[#F4F4F5] dark:bg-[#1D1D1D] hover:bg-[#E4E4E7] dark:hover:bg-[#262626] text-sm md:text-xs font-medium text-[#141413] dark:text-[#FAFAFA] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors duration-150"
                >
                  <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Sign out</span>
                </motion.button>
              </div>
            ) : (
              <motion.button
                type="button"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                onClick={() => onOpenAuth('signup')}
                className="min-h-[36px] sm:min-h-[40px] px-3.5 sm:px-4 rounded-full sm:rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-[13px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors duration-150 shrink-0"
              >
                <UserPlus className="hidden sm:inline w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Sign up</span>
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onClick={() => setStaffSettingsOpen(true)}
              aria-label="Settings"
              className="hidden sm:flex min-h-[40px] min-w-[40px] sm:min-w-[44px] rounded-xl items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#1D1D1D] cursor-pointer transition-colors duration-150 shrink-0"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          </motion.div>
          </div>
        </header>

        {/* "What's new" One-Line Banner */}
        {showWhatsNewBanner && (
          <div className="shrink-0 py-1 sm:py-1.5 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19]">
            <div className="app-container flex items-center justify-between gap-3 sm:gap-2">
              <button
                type="button"
                disabled={isLoading || isChatLocked || isOutOfTokens}
                onClick={() => {
                  onSendMessage("What's today's special?");
                }}
                className="min-h-[48px] md:min-h-0 min-w-0 flex-1 text-left text-sm md:text-xs font-medium text-[#141413] dark:text-[#FAFAFA] truncate hover:underline cursor-pointer disabled:opacity-50 py-1"
              >
                {whatsNewBannerText}
              </button>
              <button
                type="button"
                onClick={handleDismissWhatsNew}
                aria-label="Close today's update banner"
                className="min-h-[48px] min-w-[48px] md:min-h-[28px] md:min-w-[28px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Message Thread / Smooth Home Screen Greeting */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <main
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            className={`flex-1 min-h-0 overflow-y-auto overflow-x-clip touch-scroll overscroll-y-contain ${
              messages.length === 0 ? 'flex flex-col' : 'pt-3 pb-3 sm:pt-5 sm:pb-5'
            }`}
          >
            <ChatMessageList
              messages={messages}
              assistantName={assistantName}
              authToken={authToken}
              currentUser={currentUser}
              isKeyboardOpen={isKeyboardOpen}
              isLoading={isLoading}
              showTypingIndicator={Boolean(activeConfig.SHOW_TYPING_INDICATOR)}
              effectiveMotion={effectiveMotion}
              copiedPromptMsgId={copiedPromptMsgId}
              onCopyPromptText={(messageId, content) => void handleCopyPromptText(messageId, content)}
              onDownloadGeneratedImage={(imageUrl, prompt) =>
                void handleDownloadGeneratedImage(imageUrl, prompt)
              }
              onRetryLastMessage={onRetryLastMessage}
              onOpenContactForm={onOpenContactForm}
              onOpenConfirmation={onOpenConfirmation}
              threadEndRef={threadEndRef}
            />
          </main>

          <AnimatePresence>
            {showScrollToBottom && messages.length > 0 && (
              <motion.button
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                onClick={scrollToLatestMessage}
                aria-label="Scroll to latest message"
                className="absolute bottom-3 right-3 sm:right-6 z-20 min-h-[38px] px-3 rounded-full border border-[#2E2E2E] bg-[#1D1D1D]/95 text-[#D97757] shadow-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#262626]"
              >
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Latest</span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* Seamless Floating Bottom Composer */}
        <motion.footer
          initial={effectiveMotion === 'off' ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={
            effectiveMotion === 'off'
              ? INSTANT_TRANSITION
              : { duration: 0.38, delay: 0.08, ease: [0.22, 1, 0.36, 1] }
          }
          style={{ willChange: 'transform, opacity' }}
          className={`shrink-0 px-2.5 sm:px-4 pt-1.5 bg-white dark:bg-[#111111] transition-[padding] duration-200 ease-out ${
            isKeyboardOpen
              ? 'pb-2'
              : 'pb-[max(10px,var(--vex-safe-bottom-resolved,env(safe-area-inset-bottom,0px)))]'
          }`}
        >
          <div className="max-w-3xl mx-auto w-full min-w-0 relative">
            {/* Light Feedback Prompt (3+ user msgs & ~2 min quiet, max 1 per session) */}
            <AnimatePresence>
              {feedbackOpen && (
                <motion.div
                  role="region"
                  aria-label="Chat feedback"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={microTransition}
                  className="mb-2.5 rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] p-4 sm:px-3.5 sm:py-2.5 space-y-2.5 sm:space-y-2"
                >
                  {feedbackThanks ? (
                    <p className="text-sm sm:text-xs font-medium text-zinc-950 dark:text-white">
                      Thank you for your feedback.
                    </p>
                  ) : feedbackDownStep ? (
                    <div className="space-y-2.5 sm:space-y-2">
                      <div className="flex items-center justify-between gap-3 sm:gap-2">
                        <p className="text-sm sm:text-xs font-medium text-[#141413] dark:text-[#FAFAFA]">
                          Sorry about that. What could we do better?
                        </p>
                        <button
                          type="button"
                          onClick={handleCloseFeedback}
                          aria-label="Close feedback prompt"
                          className="min-h-[48px] min-w-[48px] md:min-h-[28px] md:min-w-[28px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] cursor-pointer shrink-0"
                        >
                          <X className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex items-center gap-3 sm:gap-2">
                        <input
                          type="text"
                          maxLength={300}
                          value={feedbackComment}
                          onChange={(e) => setFeedbackComment(e.target.value)}
                          placeholder="Optional note (up to 300 chars)"
                          className="flex-1 min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#141413] text-base md:text-xs text-[#141413] dark:text-[#FAFAFA]"
                        />
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => void submitFeedback('down', feedbackComment)}
                          className="min-h-[48px] md:min-h-[36px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm md:text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="text-sm md:text-xs font-medium text-zinc-950 dark:text-white">
                        How was this conversation with {assistantName}?
                      </span>
                      <div className="flex items-center gap-3 sm:gap-1.5">
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => void submitFeedback('up')}
                          aria-label="Thumbs up"
                          className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-xl sm:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#141413] hover:bg-[#E4E4E7] text-base sm:text-sm cursor-pointer"
                        >
                          👍
                        </button>
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => void submitFeedback('neutral')}
                          aria-label="Neutral"
                          className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-xl sm:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#141413] hover:bg-[#E4E4E7] text-base sm:text-sm cursor-pointer"
                        >
                          😐
                        </button>
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => setFeedbackDownStep(true)}
                          aria-label="Thumbs down"
                          className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-xl sm:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#141413] hover:bg-[#E4E4E7] text-base sm:text-sm cursor-pointer"
                        >
                          👎
                        </button>
                        <button
                          type="button"
                          onClick={handleCloseFeedback}
                          aria-label="Close feedback prompt"
                          className="min-h-[48px] min-w-[48px] md:min-h-[32px] md:min-w-[32px] rounded-xl sm:rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] cursor-pointer"
                        >
                          <X className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Daily Quota Lock Banner */}
            {isChatLocked && (
              <div
                role="status"
                className="mb-2.5 rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] p-3.5 space-y-1.5 text-sm sm:text-xs text-[#141413] dark:text-[#FAFAFA]"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Lock className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                  <span>
                    Daily usage limit reached. Please try again after 12:00 AM.
                  </span>
                </div>
                <p className="text-[#52525B] dark:text-[#A1A1AA]">
                  Pre-orders &amp; staff help: Call{' '}
                  <span className="font-medium text-[#141413] dark:text-[#FAFAFA]">
                    {activeConfig.MAIN_PHONE}
                  </span>
                  {activeConfig.ORDER_EMAIL ? (
                    <>
                      {' '}
                      or email{' '}
                      <span className="font-medium text-[#141413] dark:text-[#FAFAFA]">
                        {activeConfig.ORDER_EMAIL}
                      </span>
                    </>
                  ) : null}
                  .
                </p>
              </div>
            )}

            <AnimatePresence>
              {activeConfig.TIP_CARD_ENABLED && !tipDismissedInSession && isTipCardOpen && (
                <motion.div
                  role="region"
                  aria-label="Support VEX AI"
                  initial={
                    effectiveMotion === 'off'
                      ? false
                      : isFullMotion
                      ? { opacity: 0, y: 8, scale: 0.98 }
                      : { opacity: 0 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    effectiveMotion === 'off'
                      ? undefined
                      : isFullMotion
                      ? { opacity: 0, y: 6, scale: 0.98 }
                      : { opacity: 0 }
                  }
                  transition={navTransition}
                  className="mb-2.5 rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[#141413] dark:text-[#FAFAFA]">
                        Support VEX AI
                      </p>
                      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                        Enjoying VEX AI? Support ongoing development.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDismissTipCard}
                      aria-label="Close support card"
                      className="min-h-[48px] min-w-[48px] md:min-h-[32px] md:min-w-[32px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {activeConfig.TIP_NUMBER && (
                    <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-2 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#141413] px-4 py-2">
                      <div className="text-sm md:text-xs">
                        <span className="text-[#52525B] dark:text-[#A1A1AA]">GCash: </span>
                        <span className="font-mono font-medium text-[#141413] dark:text-[#FAFAFA]">
                          {activeConfig.TIP_NUMBER}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyTipNumber()}
                        className="min-h-[48px] md:min-h-[32px] px-4 md:px-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-sm md:text-xs font-medium text-[#141413] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {tipCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#D97757]" aria-hidden="true" />
                            <span>Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Copy number</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {activeConfig.TIP_QR_URL && !qrLoadFailed && (
                    <div className="pt-1 flex justify-center">
                      <img
                        src={activeConfig.TIP_QR_URL}
                        alt="Support QR code"
                        onError={() => setQrLoadFailed(true)}
                        className="max-h-40 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white p-1.5 object-contain"
                      />
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {needsVerification ? (
              <div
                role="region"
                aria-label="Email verification required"
                className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#1B1B19] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="text-base md:text-sm font-semibold text-[#141413] dark:text-[#FAFAFA]">
                    Verify your Gmail address to chat.
                  </p>
                  <p className="text-sm md:text-xs leading-[1.45] text-[#52525B] dark:text-[#A1A1AA]">
                    Complete your 6-digit Gmail code check to unlock chat and 100,000 bonus tokens.
                  </p>
                </div>
                <motion.button
                  type="button"
                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                  transition={microTransition}
                  onClick={() => onOpenAuth('signup')}
                  className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm md:text-xs font-semibold inline-flex items-center justify-center cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  Verify Gmail
                </motion.button>
              </div>
            ) : isOutOfTokens && tokenBalance ? (
              <div
                role="alert"
                className="rounded-2xl border border-[#962B27]/35 bg-white dark:bg-[#1B1B19] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="text-base md:text-sm font-semibold text-[#962B27] dark:text-[#F2B8B5]">
                    Out of tokens · 0 tokens remaining
                  </p>
                  <p className="text-sm md:text-xs leading-[1.45] text-[#52525B] dark:text-[#A1A1AA]">
                    More base tokens become available on{' '}
                    <span className="font-medium text-[#141413] dark:text-[#FAFAFA]">
                      {formatShortDate(tokenBalance.nextAllowanceAt)}
                    </span>
                    .
                    {tokenBalance.bonusStatus === 'held_for_review'
                      ? ' Your 100,000 bonus tokens are currently under manual review.'
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#18181B] hover:bg-[#F1EEE5] dark:hover:bg-[#27272A] text-sm md:text-xs font-semibold text-[#141413] dark:text-[#FAFAFA] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  View balance
                </button>
              </div>
            ) : (
              <ChatComposer
                ref={composerRef}
                initialDraft={initialDraft}
                draftCommand={draftCommand}
                onDraftMirror={onDraftMirror}
                isChatLocked={isChatLocked}
                isComposerGated={isComposerGated}
                isLoading={isLoading}
                isKeyboardOpen={isKeyboardOpen}
                effectiveMotion={effectiveMotion}
                activeVexModelId={activeVexModelId}
                activeVexEffort={activeVexEffort}
                vexModelsState={vexModelsState}
                historyCount={messages.length}
                authToken={authToken}
                pendingPhotos={pendingPhotos}
                isUploadingPhoto={isUploadingPhoto}
                photoUploadError={photoUploadError}
                photoUploadEnabled={activeConfig.PHOTO_UPLOAD_ENABLED !== false}
                maxPhotosPerMessage={activeConfig.MAX_PHOTOS_PER_MESSAGE ?? 3}
                onSendMessage={onSendMessage}
                onStopGeneration={onStopGeneration}
                onUploadPhotos={onUploadPhotos}
                onRemovePendingPhoto={onRemovePendingPhoto}
                onSelectVexModel={onSelectVexModel}
                onOpenVexModelModal={() => openVexModelSheet('models')}
                onOpenVexEffortModal={() => openVexModelSheet('effort')}
                onOpenVexAdminModal={() => setVexAdminModalOpen(true)}
                onOpenProUpgradeModal={() => setProUpgradeModalOpen(true)}
                onOpenVoiceModeWithStopDictation={handleOpenVoiceMode}
              />
            )}

          </div>
        </motion.footer>
      </div>

      {/* Static Location & Contact Card */}
      <AnimatePresence>
        {hoursCardOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Store location and contact"
            onClick={() => setHoursCardOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={microTransition}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-none md:max-w-sm max-h-[85dvh] overflow-y-auto touch-scroll rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#1B1B19] p-5 space-y-4 shadow-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="font-display text-base font-semibold text-[#141413] dark:text-[#FAFAFA]">
                    {bakeryName}
                  </h2>
                  <p className="text-sm md:text-xs font-medium text-[#52525B] dark:text-[#A1A1AA]">
                    24/7 AI Assistant
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHoursCardOpen(false)}
                  aria-label="Close store location and contact"
                  className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-2.5 text-base md:text-sm text-[#141413] dark:text-[#FAFAFA]">
                {activeConfig.ADDRESS?.trim() && (
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{activeConfig.ADDRESS}</span>
                  </div>
                )}

                {activeConfig.MAIN_PHONE?.trim() && (
                  <div className="flex items-start gap-2.5">
                    <Phone className="w-4 h-4 text-[var(--accent-text)] shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{activeConfig.MAIN_PHONE}</span>
                  </div>
                )}
              </div>

              {activeConfig.ADDRESS?.trim() && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    activeConfig.ADDRESS.trim()
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-base md:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors duration-150"
                >
                  <span>Get directions</span>
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Model Picker Dialog */}
      <AnimatePresence>
        {modelPickerOpen && (
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Choose VEX AI model"
              onClick={() => setModelPickerOpen(false)}
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
            >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={microTransition}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-none md:max-w-md max-h-[85dvh] overflow-y-auto touch-scroll rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#1B1B19] p-4 sm:p-5 space-y-4 shadow-lg overflow-x-clip"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-base font-semibold text-[#141413] dark:text-[#FAFAFA]">
                    {assistantName} models
                  </h2>
                  <p className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    Your selection is saved to your account.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModelPickerOpen(false)}
                  aria-label="Close model picker"
                  className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#141413] dark:hover:text-[#FAFAFA] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {onSelectAiProvider && (
                <div className="space-y-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                  <div className="text-xs font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400">
                    VEX Engine
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {AI_PROVIDERS.filter((p) => p.id !== 'vex-pro').map((p) => {
                      const active =
                        selectedModelId !== 'crust-nova-budget' && activeAiProvider === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            onSelectAiProvider(p.id);
                            setModelPickerOpen(false);
                          }}
                          className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#D97757] bg-[#D97757]/10 text-zinc-950 dark:text-white'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <div className="text-sm font-semibold">{p.shortLabel}</div>
                          <div
                            className={`text-[11px] font-mono truncate ${
                              active ? 'text-[#C86A4B] dark:text-[#D97757]' : 'text-zinc-500 dark:text-zinc-400'
                            }`}
                          >
                            {p.badge}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <ModelPicker
                selectedModelId={selectedModelId}
                userPlan={currentUser?.plan ?? 'free'}
                isSignedIn={Boolean(currentUser)}
                isUpdating={isUpdatingModel}
                errorMessage={modelSelectionError}
                title=""
                onSelectModel={(nextId) => {
                  onSelectModel?.(nextId);
                }}
                onRequestProUpgrade={() => {
                  setModelPickerOpen(false);
                  onNavigate('vex-pro');
                }}
              />
            </motion.div>
            </motion.div>
        )}
      </AnimatePresence>

      {/* Three selectable VEX AI Models + Effort Bottom Sheet */}
      <VexModelSelectorModal
        open={vexModelModalOpen}
        initialView={vexSheetInitialView}
        onClose={() => setVexModelModalOpen(false)}
        state={vexModelsState}
        activeModelId={activeVexModelId}
        activeEffort={activeVexEffort}
        onSelectModel={(nextId) => onSelectVexModel?.(nextId)}
        onSelectEffort={(nextEffort) => onSelectVexEffort?.(nextEffort)}
        onRequestProUpgrade={() => setProUpgradeModalOpen(true)}
        isAdmin={Boolean(vexModelsState?.isAdmin)}
        onOpenAdmin={() => setVexAdminModalOpen(true)}
      />

      {/* Pro Plan Upgrade Popup for locked Vex Turbo */}
      <VexProUpgradeModal
        open={proUpgradeModalOpen}
        onClose={() => setProUpgradeModalOpen(false)}
        onOpenProPage={() => onNavigate('vex-pro')}
        onOpenSettings={() => onNavigate('settings')}
        isSignedIn={Boolean(currentUser)}
      />

      {/* Admin-only Model Configuration & Quota Control Modal */}
      <VexModelsAdminModal
        open={vexAdminModalOpen}
        onClose={() => setVexAdminModalOpen(false)}
        authToken={authToken}
        onSaved={(nextState) => onRefreshVexModelsState?.(nextState)}
      />

      {/* Staff-only Settings Modal (behind STAFF_PIN) */}
      <StaffSettingsModal
        open={staffSettingsOpen}
        hasStaffPin={Boolean(activeConfig.hasStaffPin)}
        onClose={() => setStaffSettingsOpen(false)}
        onConfigUpdated={onConfigUpdated}
      />

      {/* Voice Mode Overlay */}
      <AnimatePresence>
        {voiceModeOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="VEX Voice Mode"
            initial={effectiveMotion === 'off' ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={effectiveMotion === 'off' ? undefined : { opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#141413]/95 backdrop-blur-md flex flex-col items-center justify-between p-6 safe-top safe-bottom"
          >
            <div className="w-full max-w-md flex items-center justify-between">
              <span className="text-sm font-semibold text-[#F5F4F0]">VEX Voice</span>
              <button
                type="button"
                onClick={closeVoiceMode}
                aria-label="Close voice mode"
                className="w-10 h-10 rounded-full bg-[#30302E] hover:bg-[#3A3936] text-[#F5F4F0] flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-6 text-center max-w-sm">
              <motion.button
                type="button"
                onClick={() => {
                  if (voiceModeState === 'listening') {
                    stopVoiceModeListening();
                  } else {
                    startVoiceModeListening();
                  }
                }}
                animate={
                  voiceModeState === 'listening' || voiceModeState === 'speaking'
                    ? { scale: [1, 1.06, 1] }
                    : { scale: 1 }
                }
                transition={{
                  repeat:
                    voiceModeState === 'listening' || voiceModeState === 'speaking' ? Infinity : 0,
                  duration: 1.6,
                  ease: 'easeInOut',
                }}
                aria-label={voiceModeState === 'listening' ? 'Stop listening' : 'Speak to VEX'}
                className={`w-28 h-28 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  voiceModeState === 'listening'
                    ? 'bg-[#D97757] text-[#141413]'
                    : voiceModeState === 'speaking'
                    ? 'bg-[#F5F4F0] text-[#141413]'
                    : 'bg-[#20201E] border border-[#3A3936] text-[#F5F4F0] hover:bg-[#2B2B28]'
                }`}
              >
                <AudioLines className="w-10 h-10" aria-hidden="true" />
              </motion.button>

              <div className="space-y-2">
                <p className="text-base font-medium text-[#F5F4F0]">{voiceStatusText}</p>
                {voiceTranscript && (
                  <p className="text-sm text-[#A5A49F] leading-relaxed">“{voiceTranscript}”</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={startVoiceModeListening}
                className="min-h-[44px] px-5 rounded-full bg-[#30302E] hover:bg-[#3A3936] text-sm font-medium text-[#F5F4F0] inline-flex items-center gap-2 cursor-pointer"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                <span>Speak again</span>
              </button>
              <button
                type="button"
                onClick={closeVoiceMode}
                className="min-h-[44px] px-5 rounded-full bg-[#F5F4F0] hover:bg-[#E5E4DF] text-sm font-medium text-[#141413] cursor-pointer"
              >
                Done
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
