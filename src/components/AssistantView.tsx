import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Bell,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Heart,
  Lock,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Paperclip,
  Phone,
  PhoneCall,
  Plus,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  Users,
  X,
  Image as ImageIcon,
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
import { CRUST_PRESETS, SCENARIO_PROMPTS } from '../data/presets.ts';
import { sanitizeSafeHttpUrl } from '../lib/chatLinks.ts';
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
import { ApkDownloadBannerButton } from './ApkDownloadBannerButton.tsx';
import { GeneratedFileCard } from './GeneratedFileCard.tsx';
import { LiveStatusBadge } from './LiveStatusBadge.tsx';
import { MessageArrivalText } from './MessageArrivalText.tsx';
import { ModelPicker } from './ModelPicker.tsx';
import { VexModelDropdown, VexModelSelectorModal, VexProUpgradeModal } from './VexModelSelector.tsx';
import { VexModelsAdminModal } from './VexModelsAdminModal.tsx';
import {
  classifyVexTaskComplexity,
  DEFAULT_VEX_MODEL_CONFIGS,
  estimateVexQuotaCost,
  formatQuotaPct,
  type VexModelId,
  type VexModelsPublicState,
} from '../lib/vexModels.ts';
import { PrivatePhotoImg } from './PrivatePhotoImg.tsx';
import { StaffSettingsModal } from './StaffSettingsModal.tsx';
import { VexLogoMark } from './VexLogo.tsx';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

const TIP_CARD_DISMISSED_KEY = 'crust-ai-tip-closed';
const WHATS_NEW_DISMISSED_PREFIX = 'crust-ai-whatsnew-closed:';
const FEEDBACK_DONE_KEY = 'crust-ai-feedback-closed';

const QUICK_REPLY_BUTTONS = [
  'Find official Python download link',
  'Write a copy-ready JS debounce script',
  'Create a secret code word system',
  'Explain REST vs GraphQL briefly',
] as const;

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
  vexModelsState?: VexModelsPublicState | null;
  onSelectVexModel?: (modelId: VexModelId) => void;
  onRefreshVexModelsState?: (nextState?: VexModelsPublicState) => void;
  pluginsEnabled?: UserPluginStates;
  isUpdatingPlugin?: boolean;
  onTogglePlugin?: (pluginId: CrustPluginId, enabled: boolean) => void;
  threads: ChatThread[];
  activeThreadId: string;
  messages: ChatMessage[];
  draft: string;
  onDraftChange: (value: string) => void;
  isLoading: boolean;
  onSelectThread: (threadId: string) => void;
  onNewThread: () => void;
  onDeleteThread: (threadId: string) => void;
  onRenameThread?: (threadId: string, nextTitle: string) => void;
  onSelectPreset: (presetId: string) => void;
  onSendMessage: (text: string) => void;
  onStopGeneration?: () => void;
  onRetryLastMessage: () => void;
  onEditAndResendMessage?: (messageId: string, nextContent: string) => void;
  onRegenerateMessage?: (assistantMessageId: string) => void;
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
  vexModelsState = null,
  onSelectVexModel,
  onRefreshVexModelsState,
  pluginsEnabled,
  isUpdatingPlugin = false,
  onTogglePlugin,
  threads,
  activeThreadId,
  messages,
  draft,
  onDraftChange,
  isLoading,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onRenameThread,
  onSelectPreset,
  onSendMessage,
  onStopGeneration,
  onRetryLastMessage,
  onEditAndResendMessage,
  onRegenerateMessage,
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
    activeConfig.ASSISTANT_NAME && activeConfig.ASSISTANT_NAME !== 'Crust AI'
      ? activeConfig.ASSISTANT_NAME
      : 'VEX AI';
  const bakeryName =
    activeConfig.BAKERY_NAME && activeConfig.BAKERY_NAME !== 'Hearth & Crust Bakery'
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
  const [vexAdminModalOpen, setVexAdminModalOpen] = useState(false);
  const [proUpgradeModalOpen, setProUpgradeModalOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [isTipCardOpen, setIsTipCardOpen] = useState(false);
  const [introExpanded, setIntroExpanded] = useState(false);
  const activeVexModelConfig = useMemo(() => {
    const found = vexModelsState?.models.find((m) => m.id === activeVexModelId);
    return found ?? DEFAULT_VEX_MODEL_CONFIGS[activeVexModelId];
  }, [vexModelsState, activeVexModelId]);
  const activeVexBalance = vexModelsState?.balances[activeVexModelId] ?? null;
  const activeVexProLocked =
    activeVexModelConfig.requiredPlan === 'pro' &&
    vexModelsState !== null &&
    !vexModelsState.hasProAccess;
  const activeVexEstimate = useMemo(() => {
    const classified = classifyVexTaskComplexity({
      text: draft,
      hasPhotos: pendingPhotos.length > 0,
      historyCount: messages.length,
    });
    const cost = estimateVexQuotaCost(activeVexModelConfig, classified.complexity);
    return { ...classified, ...cost };
  }, [activeVexModelConfig, draft, messages.length, pendingPhotos.length]);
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
  const [copiedAiMsgId, setCopiedAiMsgId] = useState<string | null>(null);
  const [editingUserMsgId, setEditingUserMsgId] = useState<string | null>(null);
  const [editingUserMsgText, setEditingUserMsgText] = useState('');
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [qrLoadFailed, setQrLoadFailed] = useState(false);
  const [mascotActivityTick, setMascotActivityTick] = useState(0);
  const mascotMountRef = useRef(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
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
    if (!mascotMountRef.current) {
      mascotMountRef.current = true;
      return;
    }
    setMascotActivityTick((prev) => prev + 1);
  }, [messages.length, isLoading, draft]);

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

  useEffect(() => {
    if (!copiedAiMsgId) return;
    const timer = window.setTimeout(() => setCopiedAiMsgId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedAiMsgId]);

  const handleCopyMessageText = async (messageId: string, content: string) => {
    const clean = content.trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedAiMsgId(messageId);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = clean;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopiedAiMsgId(messageId);
      } catch {
        // Ignore clipboard errors in restricted environments
      }
    }
  };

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
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= 80;
    setShowScrollToBottom(distanceFromBottom > 140);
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
        isFullMotion && (userJustSent || messageAdded) && !threadChanged ? 'smooth' : 'auto';
      el.scrollTo({ top: el.scrollHeight, behavior });
    } else {
      threadEndRef.current?.scrollIntoView({
        behavior: isFullMotion && !threadChanged ? 'smooth' : 'auto',
      });
    }
  }, [activeThreadId, messages, isLoading, isFullMotion]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 168);
    el.style.height = `${Math.max(nextHeight, 44)}px`;
  }, [draft]);

  const submitMessage = () => {
    const trimmed = draft.trim();
    if ((!trimmed && pendingPhotos.length === 0) || isLoading || isUploadingPhoto || isChatLocked || isComposerGated) {
      return;
    }
    onSendMessage(trimmed || 'Please help me check this photo.');
  };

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMessage();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
    }
  };

  const handleAttachTextFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const snippet = text.slice(0, 2000).trim();
      onDraftChange(
        draft
          ? `${draft}\n\n[Attached: ${file.name}]\n${snippet}`
          : `[Attached: ${file.name}]\n${snippet}`
      );
      textareaRef.current?.focus();
    } finally {
      e.target.value = '';
    }
  };

  let sidebarStaggerIndex = 0;

  const sidebarContent = (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto touch-scroll bg-zinc-50 dark:bg-[#0D0D0F] border-r border-zinc-200 dark:border-zinc-800">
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
            className="lg:hidden min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer"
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
          className="w-full min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#18181B] border border-[#E4E4E7] dark:border-[#27272A] hover:bg-[#E4E4E7] dark:hover:bg-[#27272A] text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] flex items-center gap-2.5 cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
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
                        <span className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
                          {plugin.name}
                        </span>
                        <button
                          type="button"
                          disabled={!isEnabled}
                          onClick={() => {
                            if (!isEnabled) return;
                            onDraftChange(
                              draft.trim().startsWith(plugin.trigger)
                                ? draft
                                : `${plugin.trigger} ${draft}`.trimStart()
                            );
                            setMobileSidebarOpen(false);
                            textareaRef.current?.focus();
                          }}
                          title={
                            isEnabled
                              ? `Insert ${plugin.trigger} in message`
                              : `${plugin.name} is turned off`
                          }
                          className="px-1.5 py-0.5 rounded-md border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] font-mono text-[10px] text-[#52525B] dark:text-[#A1A1AA] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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

        {/* Quick Navigation Strip in Sidebar */}
        <div className="mb-2 space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setMobileSidebarOpen(false);
              setVexModelModalOpen(true);
            }}
            className="sm:hidden w-full min-h-[44px] px-3 rounded-xl bg-zinc-100 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center justify-between gap-2 hover:border-[#22C55E]/50 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-[#22C55E] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
              <span className="truncate">{activeVexModelConfig.name}</span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSidebarOpen(false);
              onNavigate('friends');
            }}
            className="sm:hidden w-full min-h-[44px] px-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center justify-center gap-2 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Friends</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileSidebarOpen(false);
              onNavigate('code');
            }}
            className="w-full min-h-[44px] px-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center justify-center gap-2 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>VEX Code Editor</span>
          </button>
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
    <div className="flex flex-1 min-h-0 h-full w-full overflow-hidden safe-x bg-white dark:bg-[#09090B] text-[#09090B] dark:text-[#FAFAFA]">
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
              className="fixed inset-0 bg-black/70"
            />
            <motion.aside
              aria-label="Chat history drawer"
              initial={isFullMotion ? { x: -280 } : { opacity: 0 }}
              animate={isFullMotion ? { x: 0 } : { opacity: 1 }}
              exit={isFullMotion ? { x: -280 } : { opacity: 0 }}
              transition={navTransition}
              className="relative z-50 w-[280px] max-w-[85vw] h-full min-h-0 flex flex-col safe-top safe-bottom"
            >
              {sidebarContent}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Conversation Column */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col h-full">
        {/* Minimal Calm Header */}
        <header className="min-h-16 md:min-h-14 py-1.5 sm:py-0 sm:h-14 shrink-0 safe-top-header px-4 sm:px-6 border-b border-[#E4E4E7] dark:border-[#27272A] flex items-center justify-between gap-2 sm:gap-4 bg-white dark:bg-[#09090B]">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <motion.button
              type="button"
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open chat history"
              className="lg:hidden min-h-[44px] min-w-[40px] sm:min-w-[44px] sm:-ml-1 rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </motion.button>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <h1 className="font-display text-base md:text-sm font-semibold md:font-medium leading-tight text-[#09090B] dark:text-[#FAFAFA] whitespace-nowrap shrink-0 sm:shrink sm:truncate">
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
                  onClick={() => setVexModelModalOpen(true)}
                  aria-label={`Active model: ${activeVexModelConfig.name}. Switch model or view quota`}
                  className="min-h-[40px] md:min-h-0 py-0.5 md:py-0 inline-flex items-center gap-1.5 text-sm md:text-xs leading-snug md:leading-tight font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer text-left max-w-full min-w-0"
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

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
            <motion.button
              type="button"
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onClick={() => onNavigate('friends')}
              aria-label="Friends and direct messages"
              className="hidden sm:flex min-h-[44px] min-w-[44px] md:px-3 rounded-xl items-center justify-center gap-1.5 text-sm md:text-xs font-medium text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#111113] cursor-pointer transition-colors duration-150"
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
                  className="relative min-h-[44px] min-w-[40px] sm:min-w-[44px] px-1.5 sm:px-2 rounded-xl flex items-center justify-center gap-1 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#111113] cursor-pointer transition-colors duration-150"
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
                    className="absolute right-0 mt-2 w-72 max-w-[85vw] rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#111113] p-3 shadow-lg z-50 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm md:text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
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
                            className="w-full min-h-[48px] text-left rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#09090B] hover:bg-[#F4F4F5] dark:hover:bg-[#18181B] p-2.5 space-y-0.5 cursor-pointer"
                          >
                            <div className="text-sm md:text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] truncate">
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
              className="hidden sm:flex min-h-[44px] min-w-[44px] rounded-xl items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#111113] cursor-pointer transition-colors duration-150"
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
                className="hidden md:inline-flex min-h-[44px] px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors duration-150"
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
                    className="hidden sm:block min-h-[38px] px-2.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#111113] hover:bg-[#F1EEE5] dark:hover:bg-[#18181B] text-left cursor-pointer transition-colors"
                  >
                    <span className="block font-mono text-xs font-semibold tabular-nums text-[#09090B] dark:text-[#FAFAFA] whitespace-nowrap">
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
                <span className="hidden lg:inline-block max-w-[110px] truncate text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                  {currentUser.name}
                </span>
                <motion.button
                  type="button"
                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                  transition={microTransition}
                  onClick={onSignOut}
                  aria-label="Sign out"
                  className="min-h-[44px] min-w-[40px] sm:min-w-[44px] px-2.5 sm:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-sm md:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors duration-150"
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
                className="min-h-[40px] sm:min-h-[44px] px-3 sm:px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-xs sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors duration-150 shrink-0"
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
              aria-label="Staff settings"
              className="min-h-[44px] min-w-[40px] sm:min-w-[44px] rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] hover:bg-[#F4F4F5] dark:hover:bg-[#111113] cursor-pointer transition-colors duration-150 shrink-0"
            >
              <Settings className="w-5 h-5 sm:w-4 sm:h-4" aria-hidden="true" />
            </motion.button>
          </div>
        </header>

        {/* "What's new" One-Line Banner */}
        {showWhatsNewBanner && (
          <div className="shrink-0 py-1 sm:py-1.5 border-b border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113]">
            <div className="app-container flex items-center justify-between gap-3 sm:gap-2">
              <button
                type="button"
                disabled={isLoading || isChatLocked || isOutOfTokens}
                onClick={() => {
                  onSendMessage("What's today's special?");
                }}
                className="min-h-[48px] md:min-h-0 min-w-0 flex-1 text-left text-sm md:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] truncate hover:underline cursor-pointer disabled:opacity-50 py-1"
              >
                {whatsNewBannerText}
              </button>
              <button
                type="button"
                onClick={handleDismissWhatsNew}
                aria-label="Close today's update banner"
                className="min-h-[48px] min-w-[48px] md:min-h-[28px] md:min-w-[28px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Message Thread (100% phone width, <=720px desktop) */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <main
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            className="flex-1 min-h-0 overflow-y-auto overflow-x-clip touch-scroll overscroll-y-auto pt-5 pb-6 sm:pt-8 sm:pb-8"
          >
            <div className="app-container flex flex-col min-w-0">
            {messages.length === 0 ? (
              <div className="my-auto py-8 sm:py-12 text-center space-y-4 sm:space-y-5">
                <div className="flex justify-center">
                  <VexLogoMark size={52} />
                </div>
                <motion.h2
                  initial={isFullMotion ? { opacity: 0, y: 8 } : false}
                  animate={{ opacity: 1, y: 0 }}
                  transition={appearTransition}
                  className="font-display text-2xl sm:text-3xl font-semibold leading-[1.18] tracking-tight text-zinc-950 dark:text-white [text-wrap:balance]"
                >
                  {activeConfig.GREETING &&
                  !activeConfig.GREETING.includes('Hearth & Crust') &&
                  activeConfig.GREETING.trim() !== 'Gemini. Helium. Speed.'
                    ? activeConfig.GREETING
                    : 'Your AI. Your intelligence. Your VEX.'}
                </motion.h2>
                <div className="mx-auto md:max-w-[52ch] space-y-1.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[#16A34A] dark:text-[#4ADE80]">
                    Your AI. Your intelligence. Your VEX.
                  </p>
                  <p
                    className={`text-sm sm:text-base leading-relaxed text-zinc-600 dark:text-zinc-400 ${
                      introExpanded ? '' : 'line-clamp-2 sm:line-clamp-none'
                    }`}
                  >
                    Code generation, structured reasoning, VEX Drive workspace files, and instant answers.
                  </p>
                </div>

                <div className="pt-1 flex justify-center">
                  <ApkDownloadBannerButton
                    onNavigate={onNavigate}
                    variant="primary"
                    className="flex flex-col items-center"
                  />
                </div>

                {onSelectModel && (
                  <div className="hidden sm:block mx-auto w-full md:max-w-md pt-1">
                    <ModelPicker
                      selectedModelId={selectedModelId}
                      userPlan={currentUser?.plan ?? 'free'}
                      isSignedIn={Boolean(currentUser)}
                      isUpdating={isUpdatingModel}
                      errorMessage={modelSelectionError}
                      onSelectModel={onSelectModel}
                    />
                  </div>
                )}

                <div className="pt-1 sm:pt-2 flex flex-wrap items-center justify-center gap-2">
                  {QUICK_REPLY_BUTTONS.map((label, idx) => (
                    <motion.button
                      key={label}
                      type="button"
                      disabled={isLoading || isChatLocked || isOutOfTokens}
                      initial={
                        effectiveMotion === 'off'
                          ? false
                          : isFullMotion
                          ? { opacity: 0, y: 8 }
                          : { opacity: 0 }
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        ...appearTransition,
                        delay: effectiveMotion === 'off' ? 0 : getStaggerDelay(idx),
                      }}
                      whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                      onClick={() => {
                        onSendMessage(label);
                      }}
                      className="min-h-[48px] md:min-h-[44px] px-4 py-2 md:py-0 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-base md:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-normal md:whitespace-nowrap transition-colors duration-150"
                    >
                      {label}
                    </motion.button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-6 sm:space-y-8">
                {messages
                  .filter(
                    (msg) =>
                      msg.content.trim().length > 0 ||
                      (msg.attachedPhotos?.length ?? 0) > 0 ||
                      Boolean(msg.imageUrl) ||
                      Boolean(msg.isStreaming && msg.imagePrompt) ||
                      msg.isError
                  )
                  .map((msg) =>
                  msg.role === 'user' ? (
                    <motion.div
                      key={msg.id}
                      initial={
                        msg.isNew && effectiveMotion !== 'off'
                          ? isFullMotion
                            ? { opacity: 0, y: 6 }
                            : { opacity: 0 }
                          : false
                      }
                      animate={{ opacity: 1, y: 0 }}
                      transition={navTransition}
                      className="group flex flex-col items-end gap-1.5 vex-msg-enter"
                    >
                      {editingUserMsgId === msg.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const trimmed = editingUserMsgText.trim();
                            if (!trimmed || isLoading) return;
                            setEditingUserMsgId(null);
                            onEditAndResendMessage?.(msg.id, trimmed);
                          }}
                          className="w-full max-w-[92%] md:max-w-[82%] rounded-2xl border border-[#22C55E]/50 bg-zinc-950 dark:bg-[#111113] p-3.5 space-y-2.5"
                        >
                          <textarea
                            value={editingUserMsgText}
                            onChange={(e) => setEditingUserMsgText(e.target.value)}
                            rows={3}
                            autoFocus
                            aria-label="Edit message"
                            className="w-full rounded-xl bg-zinc-900 border border-zinc-700 p-2.5 text-sm text-white focus:outline-none focus:border-[#22C55E]"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingUserMsgId(null)}
                              className="min-h-[34px] px-3 rounded-lg border border-zinc-700 text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={!editingUserMsgText.trim() || isLoading}
                              className="min-h-[34px] px-3.5 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Save &amp; Resend
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="w-fit max-w-[88%] md:max-w-[78%] rounded-2xl rounded-br-sm bg-zinc-900 text-white dark:bg-[#161619] dark:text-zinc-100 border border-zinc-800 dark:border-[#22C55E]/25 px-4 py-3 text-[0.96875rem] leading-[1.5] space-y-2 break-words shadow-sm">
                            {msg.attachedPhotos && msg.attachedPhotos.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {msg.attachedPhotos.map((photo) => (
                                  <PrivatePhotoImg
                                    key={photo.id}
                                    url={photo.url}
                                    alt={photo.name || 'Uploaded photo'}
                                    authToken={authToken}
                                    className="w-28 h-28 object-cover rounded-xl border border-zinc-700"
                                  />
                                ))}
                              </div>
                            )}
                            {msg.content && (
                              <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                            )}
                          </div>
                          {onEditAndResendMessage && !isLoading && !isChatLocked && msg.content.trim().length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUserMsgId(msg.id);
                                setEditingUserMsgText(msg.content);
                              }}
                              aria-label="Edit and resend message"
                              className="opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity text-[11px] text-zinc-500 dark:text-zinc-400 hover:text-[#16A34A] dark:hover:text-[#4ADE80] inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                          )}
                        </>
                      )}
                    </motion.div>
                  ) : (
                    <article
                      key={msg.id}
                      className="vex-msg-enter w-full max-w-[96%] md:max-w-[88%] rounded-2xl bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800/90 p-4 space-y-3 min-w-0"
                    >
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
                        <VexLogoMark size={18} />
                        <span className="font-display font-semibold tracking-[0.04em] text-zinc-950 dark:text-white">
                          {assistantName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{msg.timestamp}</span>
                      </div>

                      {msg.isError ? (
                        <div className="rounded-xl bg-white sm:bg-[#F4F4F5] dark:bg-[#09090B] sm:dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-4 flex flex-wrap items-center justify-between gap-3">
                          <p className="text-base md:text-[0.9375rem] leading-[1.45] md:leading-[1.5] text-[#09090B] dark:text-[#FAFAFA] md:max-w-[56ch] break-words">
                            {msg.content}
                          </p>
                          <motion.button
                            type="button"
                            disabled={isLoading}
                            whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                            transition={microTransition}
                            onClick={onRetryLastMessage}
                            className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] text-sm md:text-xs font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <RotateCcw className="w-4 h-4 md:w-3.5 md:h-3.5 shrink-0" aria-hidden="true" />
                            <span>Try again</span>
                          </motion.button>
                        </div>
                      ) : msg.isStreaming && msg.imagePrompt && !msg.imageUrl ? (
                        <div
                          role="status"
                          aria-live="polite"
                          className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] p-4 space-y-2 max-w-full"
                        >
                          <div className="flex items-center gap-2 text-sm md:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
                            <span className="w-2 h-2 rounded-full bg-[var(--accent-bg)] animate-pulse shrink-0" />
                            <span>{msg.content || 'Generating image...'}</span>
                          </div>
                          <p className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                            {msg.imagePrompt}
                          </p>
                        </div>
                      ) : msg.imageUrl ? (
                        <div className="space-y-2.5 max-w-full">
                          <div className="w-full md:max-w-[460px] overflow-hidden rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113]">
                            <img
                              src={apiUrl(msg.imageUrl)}
                              alt={msg.imageAlt || msg.imagePrompt || 'Generated image'}
                              className="block w-full max-w-full h-auto object-contain"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-3 sm:gap-2">
                            <motion.button
                              type="button"
                              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                              transition={microTransition}
                              onClick={() =>
                                void handleDownloadGeneratedImage(msg.imageUrl!, msg.imagePrompt)
                              }
                              className="min-h-[48px] md:min-h-[38px] px-4 md:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white sm:bg-[#F4F4F5] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-sm md:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Download className="w-4 h-4 md:w-3.5 md:h-3.5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                              <span>Download</span>
                            </motion.button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {msg.isAutoPrompt && !msg.isStreaming && (
                            <p className="text-base md:text-sm font-medium text-[#09090B] dark:text-[#FAFAFA]">
                              Here&apos;s a ready-to-paste prompt:
                            </p>
                          )}
                          <MessageArrivalText
                            text={msg.content}
                            animateArrival={Boolean(msg.isNew)}
                            isStreaming={Boolean(msg.isStreaming)}
                            className="text-base md:text-[0.96875rem] leading-[1.5] md:leading-[1.65] text-[#09090B] dark:text-[#FAFAFA] break-words"
                          />

                          {msg.generatedFiles && msg.generatedFiles.length > 0 && (
                            <div className="pt-1.5 space-y-2.5 max-w-full">
                              {msg.generatedFiles.map((fileSpec) => (
                                <GeneratedFileCard
                                  key={fileSpec.id}
                                  spec={fileSpec}
                                  source="chat"
                                  onRetry={onRetryLastMessage}
                                />
                              ))}
                            </div>
                          )}

                          {msg.fileBuildError && (
                            <div className="pt-1.5 rounded-xl border border-red-900/70 bg-red-950/40 p-3 flex flex-wrap items-center justify-between gap-2 max-w-lg">
                              <p className="text-xs text-red-200 flex-1 min-w-[160px]">
                                {msg.fileBuildError}
                              </p>
                              <button
                                type="button"
                                disabled={isLoading}
                                onClick={onRetryLastMessage}
                                className="min-h-[36px] px-3 rounded-lg bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                Retry
                              </button>
                            </div>
                          )}

                          {!msg.isStreaming && msg.content.trim().length > 0 && (
                            <div className="pt-1 flex flex-wrap items-center gap-2">
                              <motion.button
                                type="button"
                                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                                transition={microTransition}
                                onClick={() => void handleCopyMessageText(msg.id, msg.content)}
                                className="min-h-[34px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0D0F] hover:border-[#22C55E]/40 text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                              >
                                {copiedAiMsgId === msg.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
                                    <span className="text-[#16A34A] dark:text-[#4ADE80]">Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </motion.button>

                              {onRegenerateMessage && !isChatLocked && (
                                <motion.button
                                  type="button"
                                  disabled={isLoading}
                                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                                  transition={microTransition}
                                  onClick={() => onRegenerateMessage(msg.id)}
                                  className="min-h-[34px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0D0F] hover:border-[#22C55E]/40 text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                                >
                                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>Regenerate</span>
                                </motion.button>
                              )}

                              {(msg.pluginId === 'prompt-maker' || msg.isAutoPrompt) && (
                                <motion.button
                                  type="button"
                                  whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                                  transition={microTransition}
                                  onClick={() => void handleCopyPromptText(msg.id, msg.content)}
                                  className="min-h-[34px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0D0F] hover:border-[#22C55E]/40 text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                                >
                                  {copiedPromptMsgId === msg.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#4ADE80] shrink-0" aria-hidden="true" />
                                      <span>Copied prompt</span>
                                    </>
                                  ) : (
                                    <>
                                      <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#16A34A] dark:text-[#4ADE80]" aria-hidden="true" />
                                      <span>Copy prompt</span>
                                    </>
                                  )}
                                </motion.button>
                              )}
                            </div>
                          )}

                          {msg.sources && msg.sources.length > 0 && (
                            <p className="text-sm md:text-xs leading-[1.5] md:leading-[1.6] text-[#52525B] dark:text-[#A1A1AA] break-words">
                              <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                                Sources:{' '}
                              </span>
                              {msg.sources.slice(0, 3).map((src, index) => {
                                const safeSrcUrl = sanitizeSafeHttpUrl(src.url);
                                return (
                                  <React.Fragment key={`${src.url}-${index}`}>
                                    {index > 0 && <span aria-hidden="true"> · </span>}
                                    {safeSrcUrl ? (
                                      <a
                                        href={safeSrcUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="underline underline-offset-2 text-[var(--accent-text)] hover:opacity-80 break-words"
                                      >
                                        {src.title}
                                      </a>
                                    ) : (
                                      <span>{src.title}</span>
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            </p>
                          )}

                          {msg.showContactForm && !msg.isStreaming && (
                            <div className="pt-1">
                              <motion.button
                                type="button"
                                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                                transition={microTransition}
                                onClick={onOpenContactForm}
                                className="min-h-[48px] md:min-h-[40px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white sm:bg-[#F4F4F5] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-sm md:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center gap-2 cursor-pointer transition-colors duration-150"
                              >
                                <MessageSquare className="w-4 h-4 md:w-3.5 md:h-3.5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                                <span>Open Contact Form</span>
                              </motion.button>
                            </div>
                          )}
                        </>
                      )}

                      {msg.safetyEscalation?.triggered && (
                        <div className="rounded-xl bg-[#FAF4E4] dark:bg-[#282115] border border-[#E6D4A1] dark:border-[#6E5321] p-4 text-sm text-[#5E4311] dark:text-[#EFE0B4]">
                          <div className="flex items-center gap-2 font-semibold">
                            <PhoneCall className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Immediate Care & Escalation</span>
                          </div>
                          <p className="mt-1.5 leading-[1.5]">
                            If someone is in immediate danger, contact local emergency services right away. Escalate to {msg.safetyEscalation.contact}.
                          </p>
                        </div>
                      )}

                      {msg.actionConfirmation?.required && (
                        <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA]">
                            <ShieldAlert className="w-4 h-4 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                            <span>
                              {msg.confirmationStatus === 'confirmed'
                                ? 'Action confirmed by you'
                                : msg.confirmationStatus === 'cancelled'
                                ? 'Action cancelled'
                                : `Confirmation required: ${msg.actionConfirmation.actionType}`}
                            </span>
                          </div>
                          {msg.confirmationStatus === 'pending' && (
                            <motion.button
                              type="button"
                              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                              transition={microTransition}
                              onClick={() =>
                                msg.actionConfirmation &&
                                onOpenConfirmation(msg.id, msg.actionConfirmation)
                              }
                              className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-zinc-950 dark:bg-white hover:bg-zinc-800 dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-sm md:text-xs font-medium cursor-pointer whitespace-nowrap"
                            >
                              Review & Confirm
                            </motion.button>
                          )}
                        </div>
                      )}
                    </article>
                  )
                )}

                {activeConfig.SHOW_TYPING_INDICATOR && isLoading && !messages.some((m) => m.isStreaming) && (
                  <div className="vex-msg-enter w-fit rounded-2xl bg-zinc-50 dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800/90 px-4 py-3 space-y-1.5" aria-live="polite" aria-label={`${assistantName} is thinking`}>
                    <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
                      <VexLogoMark size={18} />
                      <span className="font-display font-semibold tracking-[0.04em] text-zinc-950 dark:text-white">{assistantName}</span>
                      <span className="inline-flex items-center gap-1 ml-1" aria-hidden="true">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] vex-typing-dot" />
                        <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] vex-typing-dot" />
                        <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E] vex-typing-dot" />
                      </span>
                    </div>
                  </div>
                )}

                <div ref={threadEndRef} />
              </div>
            )}
            </div>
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
                className="absolute bottom-3 right-4 sm:right-6 z-20 min-h-[38px] px-3 rounded-xl border border-[#22C55E]/40 bg-[#111113]/95 text-[#4ADE80] shadow-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#161619]"
              >
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Latest</span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>

        {/* Pinned Bottom Rounded Composer */}
        <footer className="chat-composer-sticky shrink-0 safe-bottom-home pt-2 bg-white dark:bg-[#09090B]">
          <div className="app-container min-w-0 relative">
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
                  className="mb-2.5 rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] p-4 sm:px-3.5 sm:py-2.5 space-y-2.5 sm:space-y-2"
                >
                  {feedbackThanks ? (
                    <p className="text-sm sm:text-xs font-medium text-zinc-950 dark:text-white">
                      Thank you for your feedback.
                    </p>
                  ) : feedbackDownStep ? (
                    <div className="space-y-2.5 sm:space-y-2">
                      <div className="flex items-center justify-between gap-3 sm:gap-2">
                        <p className="text-sm sm:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA]">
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
                          className="flex-1 min-h-[48px] md:min-h-[36px] px-4 md:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#09090B] text-base md:text-xs text-[#09090B] dark:text-[#FAFAFA]"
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
                          className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-xl sm:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#09090B] hover:bg-[#E4E4E7] text-base sm:text-sm cursor-pointer"
                        >
                          👍
                        </button>
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => void submitFeedback('neutral')}
                          aria-label="Neutral"
                          className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-xl sm:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#09090B] hover:bg-[#E4E4E7] text-base sm:text-sm cursor-pointer"
                        >
                          😐
                        </button>
                        <button
                          type="button"
                          disabled={feedbackSubmitting}
                          onClick={() => setFeedbackDownStep(true)}
                          aria-label="Thumbs down"
                          className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-xl sm:rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#09090B] hover:bg-[#E4E4E7] text-base sm:text-sm cursor-pointer"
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
                className="mb-2.5 rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] p-3.5 space-y-1.5 text-sm sm:text-xs text-[#09090B] dark:text-[#FAFAFA]"
              >
                <div className="flex items-center gap-2 font-semibold">
                  <Lock className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                  <span>
                    Daily usage limit reached. Please try again after 12:00 AM.
                  </span>
                </div>
                <p className="text-[#52525B] dark:text-[#A1A1AA]">
                  Pre-orders &amp; staff help: Call{' '}
                  <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
                    {activeConfig.MAIN_PHONE}
                  </span>
                  {activeConfig.ORDER_EMAIL ? (
                    <>
                      {' '}
                      or email{' '}
                      <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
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
                  className="mb-2.5 rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA]">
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
                      className="min-h-[48px] min-w-[48px] md:min-h-[32px] md:min-w-[32px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4 md:w-3.5 md:h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {activeConfig.TIP_NUMBER && (
                    <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-2 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#09090B] px-4 py-2">
                      <div className="text-sm md:text-xs">
                        <span className="text-[#52525B] dark:text-[#A1A1AA]">GCash: </span>
                        <span className="font-mono font-medium text-[#09090B] dark:text-[#FAFAFA]">
                          {activeConfig.TIP_NUMBER}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyTipNumber()}
                        className="min-h-[48px] md:min-h-[32px] px-4 md:px-2.5 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-sm md:text-xs font-medium text-[#09090B] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {tipCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#166A35] dark:text-[#72C792]" aria-hidden="true" />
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
                className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#111113] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="text-base md:text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA]">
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
                className="rounded-2xl border border-[#962B27]/35 bg-white dark:bg-[#111113] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="text-base md:text-sm font-semibold text-[#962B27] dark:text-[#F2B8B5]">
                    Out of tokens · 0 tokens remaining
                  </p>
                  <p className="text-sm md:text-xs leading-[1.45] text-[#52525B] dark:text-[#A1A1AA]">
                    More base tokens become available on{' '}
                    <span className="font-medium text-[#09090B] dark:text-[#FAFAFA]">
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
                  className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#18181B] hover:bg-[#F1EEE5] dark:hover:bg-[#27272A] text-sm md:text-xs font-semibold text-[#09090B] dark:text-[#FAFAFA] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  View balance
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#111113] px-3 py-2.5 sm:p-2.5 flex flex-col gap-2"
              >

                {photoUploadError && (
                  <p role="alert" className="px-2 text-sm sm:text-xs text-[#962B27] dark:text-[#F2B8B5]">
                    {photoUploadError}
                  </p>
                )}

                {pendingPhotos.length > 0 && (
                  <div className="px-2 pt-1 flex flex-wrap items-center gap-3 sm:gap-2">
                    {pendingPhotos.map((photo) => (
                      <div key={photo.id} className="relative group">
                        <PrivatePhotoImg
                          url={photo.url}
                          alt={photo.name || 'Attached photo'}
                          authToken={authToken}
                          className="w-16 h-16 object-cover rounded-xl border border-[#E4E4E7] dark:border-[#27272A]"
                        />
                        {onRemovePendingPhoto && (
                          <button
                            type="button"
                            onClick={() => onRemovePendingPhoto(photo.id)}
                            aria-label={`Remove photo ${photo.name || ''}`}
                            className="absolute -top-1.5 -right-1.5 w-6 h-6 sm:w-5 sm:h-5 rounded-full bg-[#09090B] text-white flex items-center justify-center shadow cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5 sm:w-3 sm:h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <label htmlFor="chat-composer" className="sr-only">
                  Message VEX AI
                </label>
                <textarea
                  ref={textareaRef}
                  id="chat-composer"
                  rows={1}
                  disabled={isChatLocked}
                  value={draft}
                  onChange={(e) => onDraftChange(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    isChatLocked
                      ? 'Chat is currently unavailable. Please try again later.'
                      : 'Message VEX AI...'
                  }
                  className="w-full min-h-[48px] md:min-h-[44px] resize-none bg-transparent px-1 sm:px-2 pt-2 pb-1 text-base leading-[1.5] text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none disabled:opacity-50"
                />

                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.md,.csv,.json"
                      onChange={handleAttachTextFile}
                      className="hidden"
                    />
                    <motion.button
                      type="button"
                      disabled={isChatLocked}
                      whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                      transition={microTransition}
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Attach file"
                      title="Attach file"
                      className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150"
                    >
                      <Paperclip className="w-[18px] h-[18px]" aria-hidden="true" />
                    </motion.button>

                    {activeConfig.PHOTO_UPLOAD_ENABLED !== false && onUploadPhotos && (
                      <>
                        <input
                          ref={photoInputRef}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          multiple
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              onUploadPhotos(e.target.files);
                            }
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                        <motion.button
                          type="button"
                          disabled={
                            isChatLocked ||
                            isUploadingPhoto ||
                            pendingPhotos.length >= (activeConfig.MAX_PHOTOS_PER_MESSAGE ?? 3)
                          }
                          whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                          transition={microTransition}
                          onClick={() => photoInputRef.current?.click()}
                          aria-label="Attach image from gallery"
                          title="Gallery (JPG, PNG, WebP)"
                          className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150"
                        >
                          <ImageIcon className="w-[18px] h-[18px]" aria-hidden="true" />
                        </motion.button>
                      </>
                    )}

                    <VexModelDropdown
                      state={vexModelsState}
                      activeModelId={activeVexModelId}
                      onSelectModel={(id) => onSelectVexModel?.(id)}
                      onRequestProUpgrade={() => setProUpgradeModalOpen(true)}
                      disabled={isChatLocked}
                      onOpenDetails={() => setVexModelModalOpen(true)}
                      isAdmin={Boolean(vexModelsState?.isAdmin)}
                      onOpenAdmin={() => setVexAdminModalOpen(true)}
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="hidden md:inline-block text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                      {!activeVexModelConfig.enabled
                        ? 'Unavailable'
                        : activeVexProLocked
                        ? 'Pro required'
                        : activeVexEstimate.extraComplexBps > 0
                        ? `Est. ${formatQuotaPct(activeVexEstimate.costBps)} (+${formatQuotaPct(activeVexEstimate.extraComplexBps)})`
                        : `Est. ${formatQuotaPct(activeVexEstimate.costBps)}`}
                    </span>

                  {isLoading && onStopGeneration ? (
                    <motion.button
                      type="button"
                      onClick={onStopGeneration}
                      aria-label="Stop response"
                      whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                      transition={microTransition}
                      className="min-h-[48px] min-w-[48px] md:min-h-[44px] md:min-w-[44px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-800 border border-zinc-700 text-white hover:bg-zinc-800 dark:hover:bg-zinc-700 text-base md:text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      <Square className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                      <span>Stop</span>
                    </motion.button>
                  ) : (
                    <motion.button
                      type="submit"
                      disabled={(!draft.trim() && pendingPhotos.length === 0) || isLoading || isUploadingPhoto || isChatLocked}
                      aria-label="Send message"
                      whileTap={
                        (!draft.trim() && pendingPhotos.length === 0) || isLoading || isUploadingPhoto || isChatLocked || !isFullMotion
                          ? undefined
                          : { scale: PRESS_SCALE }
                      }
                      transition={microTransition}
                      className="min-h-[48px] min-w-[48px] md:min-h-[44px] md:min-w-[44px] px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] disabled:bg-[#E4E4E7] disabled:text-[#52525B] dark:disabled:bg-[#27272A] dark:disabled:text-[#A1A1AA] disabled:opacity-100 text-base md:text-sm font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-bg)]"
                    >
                      <span>{isUploadingPhoto ? 'Uploading…' : 'Send'}</span>
                      <ArrowUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </motion.button>
                  )}
                  </div>
                </div>
              </form>
            )}

          </div>
        </footer>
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
              className="w-full max-w-none md:max-w-sm max-h-[85dvh] overflow-y-auto touch-scroll rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#111113] p-5 space-y-4 shadow-lg"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="font-display text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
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
                  className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="space-y-2.5 text-base md:text-sm text-[#09090B] dark:text-[#FAFAFA]">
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
              className="w-full max-w-none md:max-w-md max-h-[85dvh] overflow-y-auto touch-scroll rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-white dark:bg-[#111113] p-4 sm:p-5 space-y-4 shadow-lg overflow-x-clip"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-base font-semibold text-[#09090B] dark:text-[#FAFAFA]">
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
                  className="min-h-[48px] min-w-[48px] md:min-h-[34px] md:min-w-[34px] rounded-lg flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {onSelectAiProvider && (
                <div className="space-y-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                  <div className="text-xs font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400">
                    VEX Engine Speed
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
                              ? 'border-[#22C55E] bg-[#22C55E]/10 text-zinc-950 dark:text-white'
                              : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <div className="text-sm font-semibold">{p.shortLabel}</div>
                          <div
                            className={`text-[11px] font-mono truncate ${
                              active ? 'text-[#16A34A] dark:text-[#4ADE80]' : 'text-zinc-500 dark:text-zinc-400'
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

      {/* Three selectable VEX AI Models Modal (FLASH / INTELLIGENCE / TURBO) */}
      <VexModelSelectorModal
        open={vexModelModalOpen}
        onClose={() => setVexModelModalOpen(false)}
        state={vexModelsState}
        activeModelId={activeVexModelId}
        onSelectModel={(nextId) => onSelectVexModel?.(nextId)}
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
    </div>
  );
}
