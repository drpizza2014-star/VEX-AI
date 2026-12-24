import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowUp,
  AudioLines,
  ChevronDown,
  Image as ImageIcon,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  Square,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  INSTANT_TRANSITION,
  PRESS_SCALE,
  REDUCED_MOTION_TRANSITION,
  SPRING_MICRO,
} from '../motion/motionTokens.ts';
import {
  classifyVexTaskComplexity,
  DEFAULT_VEX_EFFORT,
  DEFAULT_VEX_MODEL_CONFIGS,
  estimateVexQuotaCost,
  formatQuotaPct,
  VEX_EFFORT_CONFIGS,
  type VexEffortLevel,
  type VexModelId,
  type VexModelsPublicState,
} from '../lib/vexModels.ts';
import type { ChatPhotoAttachment } from '../types/crust.ts';
import { PrivatePhotoImg } from './PrivatePhotoImg.tsx';
import { VexModelDropdown } from './VexModelSelector.tsx';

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

export interface ChatComposerHandle {
  focus: () => void;
  applyPrefix: (prefix: string) => void;
  setDraftText: (text: string) => void;
}

export interface DraftCommand {
  text: string;
  seq: number;
}

interface ChatComposerProps {
  initialDraft?: string;
  draftCommand?: DraftCommand;
  onDraftMirror?: (value: string) => void;
  isChatLocked: boolean;
  isComposerGated: boolean;
  isLoading: boolean;
  isKeyboardOpen: boolean;
  effectiveMotion: 'full' | 'reduce' | 'off';
  activeVexModelId: VexModelId;
  activeVexEffort?: VexEffortLevel;
  vexModelsState: VexModelsPublicState | null;
  historyCount: number;
  authToken: string | null;
  pendingPhotos: ChatPhotoAttachment[];
  isUploadingPhoto: boolean;
  photoUploadError: string | null;
  photoUploadEnabled: boolean;
  maxPhotosPerMessage: number;
  onSendMessage: (text: string) => void;
  onStopGeneration?: () => void;
  onUploadPhotos?: (files: FileList) => void;
  onRemovePendingPhoto?: (photoId: string) => void;
  onSelectVexModel?: (modelId: VexModelId) => void;
  onOpenVexModelModal: () => void;
  onOpenVexEffortModal?: () => void;
  onOpenVexAdminModal: () => void;
  onOpenProUpgradeModal: () => void;
  onOpenVoiceModeWithStopDictation: (stopDictation: () => void) => void;
}

const SINGLE_LINE_MIN_H = 28;
const EXPANDED_MIN_H = 40;
const MAX_TEXTAREA_H = 168;

export const ChatComposer = React.memo(
  forwardRef<ChatComposerHandle, ChatComposerProps>(function ChatComposer(
    {
      initialDraft = '',
      draftCommand,
      onDraftMirror,
      isChatLocked,
      isComposerGated,
      isLoading,
      isKeyboardOpen,
      effectiveMotion,
      activeVexModelId,
      activeVexEffort = DEFAULT_VEX_EFFORT,
      vexModelsState,
      historyCount,
      authToken,
      pendingPhotos,
      isUploadingPhoto,
      photoUploadError,
      photoUploadEnabled,
      maxPhotosPerMessage,
      onSendMessage,
      onStopGeneration,
      onUploadPhotos,
      onRemovePendingPhoto,
      onSelectVexModel,
      onOpenVexModelModal,
      onOpenVexEffortModal,
      onOpenVexAdminModal,
      onOpenProUpgradeModal,
      onOpenVoiceModeWithStopDictation,
    },
    ref
  ) {
    const [draft, setDraft] = useState<string>(initialDraft);
    const [isComposerFocused, setIsComposerFocused] = useState(false);
    const [attachMenuOpen, setAttachMenuOpen] = useState(false);
    const [isDictating, setIsDictating] = useState(false);
    const [voiceError, setVoiceError] = useState<string | null>(null);
    const [debouncedEstimateText, setDebouncedEstimateText] = useState(initialDraft);

    const draftRef = useRef(draft);
    draftRef.current = draft;

    const lastCommandSeqRef = useRef<number>(draftCommand?.seq ?? 0);
    const composerCardRef = useRef<HTMLDivElement | null>(null);
    const composerBlurTimerRef = useRef<number | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const photoInputRef = useRef<HTMLInputElement | null>(null);
    const attachMenuRef = useRef<HTMLDivElement | null>(null);
    const dictationRef = useRef<BrowserSpeechRecognition | null>(null);
    const lastTextareaHeightRef = useRef<number>(0);
    const lastExpandedStateRef = useRef<boolean>(false);

    const isFullMotion = effectiveMotion === 'full';
    const microTransition = useMemo(
      () =>
        effectiveMotion === 'off'
          ? INSTANT_TRANSITION
          : isFullMotion
          ? SPRING_MICRO
          : REDUCED_MOTION_TRANSITION,
      [effectiveMotion, isFullMotion]
    );

    const updateDraft = useCallback(
      (nextValue: string) => {
        draftRef.current = nextValue;
        setDraft(nextValue);
        onDraftMirror?.(nextValue);
      },
      [onDraftMirror]
    );

    // Sync external draft commands (send clear, new conversation, workspace resume)
    useEffect(() => {
      if (!draftCommand) return;
      if (draftCommand.seq !== lastCommandSeqRef.current) {
        lastCommandSeqRef.current = draftCommand.seq;
        updateDraft(draftCommand.text);
      }
    }, [draftCommand, updateDraft]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          textareaRef.current?.focus();
        },
        applyPrefix: (prefix: string) => {
          const current = draftRef.current;
          const next = current.trim().startsWith(prefix)
            ? current
            : `${prefix} ${current}`.trimStart();
          updateDraft(next);
          textareaRef.current?.focus();
        },
        setDraftText: (text: string) => {
          updateDraft(text);
          textareaRef.current?.focus();
        },
      }),
      [updateDraft]
    );

    const hasMultilineOrLongDraft = draft.includes('\n') || draft.length > 36;
    const isComposerExpanded =
      isKeyboardOpen || isComposerFocused || attachMenuOpen || hasMultilineOrLongDraft;

    // Pre-paint zero-flicker textarea height adjustment with cached single-line fast path
    useLayoutEffect(() => {
      const el = textareaRef.current;
      if (!el) return;

      const minH = isComposerExpanded ? EXPANDED_MIN_H : SINGLE_LINE_MIN_H;
      const expandedChanged = lastExpandedStateRef.current !== isComposerExpanded;
      lastExpandedStateRef.current = isComposerExpanded;

      if (draft.length === 0) {
        if (lastTextareaHeightRef.current !== minH || expandedChanged) {
          el.style.height = `${minH}px`;
          if (el.style.overflowY !== 'hidden') {
            el.style.overflowY = 'hidden';
          }
          lastTextareaHeightRef.current = minH;
        }
        return;
      }

      el.style.height = 'auto';
      const scrollH = el.scrollHeight;
      const nextHeight = Math.max(minH, Math.min(scrollH, MAX_TEXTAREA_H));
      const nextOverflow = scrollH > MAX_TEXTAREA_H ? 'auto' : 'hidden';

      if (lastTextareaHeightRef.current !== nextHeight || expandedChanged) {
        lastTextareaHeightRef.current = nextHeight;
      }
      el.style.height = `${nextHeight}px`;
      if (el.style.overflowY !== nextOverflow) {
        el.style.overflowY = nextOverflow;
      }
    }, [draft, isComposerExpanded]);

    // Debounce secondary token complexity estimation and ONLY compute when attach menu is open
    useEffect(() => {
      if (!attachMenuOpen) return;
      const timer = window.setTimeout(() => {
        setDebouncedEstimateText(draft);
      }, 160);
      return () => window.clearTimeout(timer);
    }, [draft, attachMenuOpen]);

    // Also sync estimate immediately upon opening the menu
    useEffect(() => {
      if (attachMenuOpen) {
        setDebouncedEstimateText(draftRef.current);
      }
    }, [attachMenuOpen]);

    useEffect(() => {
      if (!attachMenuOpen) return;
      const handleOutside = (e: MouseEvent) => {
        if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
          setAttachMenuOpen(false);
        }
      };
      const handleEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setAttachMenuOpen(false);
      };
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleEsc);
      return () => {
        document.removeEventListener('mousedown', handleOutside);
        document.removeEventListener('keydown', handleEsc);
      };
    }, [attachMenuOpen]);

    useEffect(() => {
      return () => {
        if (composerBlurTimerRef.current !== null) {
          window.clearTimeout(composerBlurTimerRef.current);
        }
        try {
          dictationRef.current?.abort?.();
          dictationRef.current?.stop();
        } catch {
          // Ignore cleanup errors
        }
      };
    }, []);

    const activeVexModelConfig = useMemo(() => {
      const found = vexModelsState?.models.find((m) => m.id === activeVexModelId);
      return found ?? DEFAULT_VEX_MODEL_CONFIGS[activeVexModelId];
    }, [vexModelsState, activeVexModelId]);

    const activeVexProLocked =
      activeVexModelConfig.requiredPlan === 'pro' &&
      vexModelsState !== null &&
      !vexModelsState.hasProAccess;

    const activeEffortCfg =
      VEX_EFFORT_CONFIGS[activeVexEffort] ?? VEX_EFFORT_CONFIGS.medium;

    const activeVexEstimate = useMemo(() => {
      if (!attachMenuOpen) {
        return { costBps: 0, extraComplexBps: 0, effortMultiplier: activeEffortCfg.multiplier };
      }
      const classified = classifyVexTaskComplexity({
        text: debouncedEstimateText,
        hasPhotos: pendingPhotos.length > 0,
        historyCount,
      });
      const cost = estimateVexQuotaCost(activeVexModelConfig, classified.complexity, activeVexEffort);
      return { ...classified, ...cost };
    }, [
      attachMenuOpen,
      activeVexModelConfig,
      activeVexEffort,
      activeEffortCfg.multiplier,
      debouncedEstimateText,
      historyCount,
      pendingPhotos.length,
    ]);

    const stopDictation = useCallback(() => {
      try {
        dictationRef.current?.stop();
      } catch {
        // Ignore stop error
      }
      dictationRef.current = null;
      setIsDictating(false);
    }, []);

    const handleToggleDictation = () => {
      if (isChatLocked || isComposerGated) return;
      setVoiceError(null);
      if (isDictating) {
        stopDictation();
        return;
      }
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setVoiceError('Voice dictation is not supported in this browser. Try Chrome or Edge.');
        return;
      }
      try {
        const recognition = new Ctor();
        recognition.lang = typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US';
        recognition.continuous = false;
        recognition.interimResults = true;
        const baseDraft = draftRef.current.trim();

        recognition.onresult = (event) => {
          let transcript = '';
          for (let i = 0; i < event.results.length; i++) {
            const item = event.results[i];
            if (item && item[0]?.transcript) {
              transcript += item[0].transcript;
            }
          }
          const combined = baseDraft ? `${baseDraft} ${transcript.trim()}` : transcript.trim();
          updateDraft(combined);
        };
        recognition.onerror = (event) => {
          if (event.error !== 'aborted') {
            setVoiceError(getSpeechErrorMessage(event.error));
          }
          setIsDictating(false);
          dictationRef.current = null;
        };
        recognition.onend = () => {
          setIsDictating(false);
          dictationRef.current = null;
          textareaRef.current?.focus();
        };

        dictationRef.current = recognition;
        setIsDictating(true);
        recognition.start();
      } catch {
        setVoiceError('Microphone access failed. Check your browser permissions.');
        setIsDictating(false);
      }
    };

    const submitMessage = () => {
      const trimmed = draftRef.current.trim();
      if (
        (!trimmed && pendingPhotos.length === 0) ||
        isLoading ||
        isUploadingPhoto ||
        isChatLocked ||
        isComposerGated
      ) {
        return;
      }
      onSendMessage(trimmed || 'Please help me check this photo.');
    };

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
        const current = draftRef.current;
        updateDraft(
          current
            ? `${current}\n\n[Attached: ${file.name}]\n${snippet}`
            : `[Attached: ${file.name}]\n${snippet}`
        );
        textareaRef.current?.focus();
      } finally {
        e.target.value = '';
      }
    };

    const hasSendableContent = draft.trim().length > 0 || pendingPhotos.length > 0;
    const composerMorphTransition =
      effectiveMotion === 'off'
        ? INSTANT_TRANSITION
        : { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const };

    return (
      <form onSubmit={handleSubmit} className="w-full space-y-2">
        {photoUploadError && (
          <p role="alert" className="px-3 text-xs text-[#F2B8B5]">
            {photoUploadError}
          </p>
        )}

        {voiceError && (
          <div
            role="alert"
            className="px-3 py-2 rounded-2xl border border-[#3A3936] bg-[#20201E] text-xs text-[#F2B8B5] flex items-center justify-between gap-2"
          >
            <span>{voiceError}</span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              aria-label="Dismiss voice error"
              className="p-1 text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {pendingPhotos.length > 0 && (
          <div className="px-2 flex flex-wrap items-center gap-2">
            {pendingPhotos.map((photo) => (
              <div key={photo.id} className="relative group">
                <PrivatePhotoImg
                  url={photo.url}
                  alt={photo.name || 'Attached photo'}
                  authToken={authToken}
                  className="w-14 h-14 object-cover rounded-xl border border-[#3A3936]"
                />
                {onRemovePendingPhoto && (
                  <button
                    type="button"
                    onClick={() => onRemovePendingPhoto(photo.id)}
                    aria-label={`Remove photo ${photo.name || ''}`}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#30302E] border border-[#3A3936] text-[#F5F4F0] flex items-center justify-center shadow cursor-pointer"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Hidden file & photo pickers triggered from the + attachment menu */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md,.csv,.json"
          onChange={handleAttachTextFile}
          className="hidden"
        />
        {photoUploadEnabled && onUploadPhotos && (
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
        )}

        {/* Two-state Expanding Pill <-> Card Composer (restored original Motion layout animation) */}
        <motion.div
          ref={composerCardRef}
          layout="size"
          transition={composerMorphTransition}
          onClick={(e) => {
            const target = e.target as HTMLElement;
            if (!target.closest('button') && !target.closest('textarea') && !isChatLocked) {
              textareaRef.current?.focus();
            }
          }}
          className={`relative flex flex-wrap items-center w-full bg-[#1D1D1D] border border-[#2E2E2E] transition-[colors,border-radius,padding] duration-200 ease-out focus-within:border-[#3F3F3F] ${
            isComposerExpanded
              ? 'rounded-[24px] px-2.5 pt-2.5 pb-2 gap-y-2 gap-x-2'
              : 'rounded-[28px] px-2 py-1.5 gap-x-2 gap-y-0'
          }`}
        >
          {/* Left controls: circular (+) attachment button + collapsible active model chip */}
          <motion.div
            layout="position"
            transition={composerMorphTransition}
            className={`flex items-center gap-1.5 shrink-0 ${
              isComposerExpanded ? 'order-2' : 'order-1'
            }`}
          >
            <div ref={attachMenuRef} className="relative shrink-0">
              <motion.button
                type="button"
                disabled={isChatLocked}
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setAttachMenuOpen((open) => !open)}
                aria-expanded={attachMenuOpen}
                aria-haspopup="menu"
                aria-label="Open attachment menu"
                className="w-9 h-9 rounded-full bg-[#2A2A2A] hover:bg-[#353535] text-[#F5F4F0] flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Plus
                  className={`w-[18px] h-[18px] transition-transform duration-150 ${
                    attachMenuOpen ? 'rotate-45' : ''
                  }`}
                  aria-hidden="true"
                />
              </motion.button>

              <AnimatePresence>
                {attachMenuOpen && (
                  <motion.div
                    role="menu"
                    initial={effectiveMotion === 'off' ? false : { opacity: 0, y: 8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={effectiveMotion === 'off' ? undefined : { opacity: 0, y: 6, scale: 0.96 }}
                    transition={microTransition}
                    className="absolute bottom-full left-0 mb-2.5 w-60 rounded-2xl border border-[#2E2E2E] bg-[#1D1D1D] p-1.5 shadow-xl z-40 space-y-1"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-2.5 text-sm text-[#F5F4F0] hover:bg-[#2B2B28] cursor-pointer text-left transition-colors"
                    >
                      <Paperclip className="w-4 h-4 text-[#A5A49F] shrink-0" aria-hidden="true" />
                      <span>Attach file</span>
                    </button>

                    {photoUploadEnabled && onUploadPhotos && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isUploadingPhoto || pendingPhotos.length >= maxPhotosPerMessage}
                        onClick={() => {
                          setAttachMenuOpen(false);
                          photoInputRef.current?.click();
                        }}
                        className="w-full min-h-[40px] px-3 rounded-xl flex items-center gap-2.5 text-sm text-[#F5F4F0] hover:bg-[#2B2B28] disabled:opacity-40 cursor-pointer text-left transition-colors"
                      >
                        <ImageIcon className="w-4 h-4 text-[#A5A49F] shrink-0" aria-hidden="true" />
                        <span>{isUploadingPhoto ? 'Uploading…' : 'Attach image'}</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-[#343431]" />

                    <div className="px-1 py-0.5">
                      <VexModelDropdown
                        state={vexModelsState}
                        activeModelId={activeVexModelId}
                        activeEffort={activeVexEffort}
                        onSelectModel={(id) => {
                          setAttachMenuOpen(false);
                          onSelectVexModel?.(id);
                        }}
                        onRequestProUpgrade={() => {
                          setAttachMenuOpen(false);
                          onOpenProUpgradeModal();
                        }}
                        disabled={isChatLocked}
                        onOpenDetails={() => {
                          setAttachMenuOpen(false);
                          onOpenVexModelModal();
                        }}
                        onOpenEffort={() => {
                          setAttachMenuOpen(false);
                          onOpenVexEffortModal?.();
                        }}
                        isAdmin={Boolean(vexModelsState?.isAdmin)}
                        onOpenAdmin={() => {
                          setAttachMenuOpen(false);
                          onOpenVexAdminModal();
                        }}
                      />
                      <p className="px-2 pt-1 text-[11px] text-[#777670] tabular-nums">
                        {!activeVexModelConfig.enabled
                          ? 'Model unavailable'
                          : activeVexProLocked
                          ? 'Pro required'
                          : activeVexEstimate.extraComplexBps > 0
                          ? `Est. ${formatQuotaPct(activeVexEstimate.costBps)} (+${formatQuotaPct(activeVexEstimate.extraComplexBps)}) · ${activeEffortCfg.multiplierLabel}`
                          : `Est. ${formatQuotaPct(activeVexEstimate.costBps)} · ${activeEffortCfg.label} (${activeEffortCfg.multiplierLabel})`}
                      </p>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <AnimatePresence initial={false}>
              {isComposerExpanded && (
                <motion.button
                  key="composer-model-chip"
                  type="button"
                  disabled={isChatLocked}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onOpenVexModelModal}
                  initial={
                    effectiveMotion === 'off'
                      ? false
                      : { opacity: 0, width: 0, scale: 0.96 }
                  }
                  animate={{ opacity: 1, width: 'auto', scale: 1 }}
                  exit={
                    effectiveMotion === 'off'
                      ? undefined
                      : { opacity: 0, width: 0, scale: 0.96 }
                  }
                  transition={composerMorphTransition}
                  aria-label={`Active model: ${activeVexModelConfig.name}, Effort ${activeEffortCfg.label} (${activeEffortCfg.multiplierLabel}). Switch model or effort`}
                  className="h-9 px-2.5 rounded-full bg-[#262626]/70 hover:bg-[#2E2E2E] text-[13px] font-medium text-[#E5E4DF] hover:text-[#F5F4F0] inline-flex items-center gap-1 whitespace-nowrap overflow-hidden cursor-pointer disabled:opacity-40 transition-colors"
                >
                  <span className="truncate max-w-[125px]">
                    {activeVexModelConfig.name}
                  </span>
                  <span className="text-[#9E9D97] font-normal text-xs tabular-nums">
                    {activeEffortCfg.label} · {activeEffortCfg.multiplierLabel}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#A5A49F] shrink-0" aria-hidden="true" />
                </motion.button>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Auto-expanding transparent text input (never unmounts so Android IME focus persists) */}
          <motion.div
            layout="position"
            transition={composerMorphTransition}
            className={`min-w-0 flex items-center ${
              isComposerExpanded ? 'order-1 basis-full w-full px-1.5 pb-1' : 'order-2 flex-1'
            }`}
          >
            <label htmlFor="chat-composer" className="sr-only">
              Reply to VEX
            </label>
            <textarea
              ref={textareaRef}
              id="chat-composer"
              rows={1}
              disabled={isChatLocked}
              value={draft}
              onChange={(e) => updateDraft(e.target.value)}
              onFocus={() => {
                if (composerBlurTimerRef.current !== null) {
                  window.clearTimeout(composerBlurTimerRef.current);
                  composerBlurTimerRef.current = null;
                }
                setIsComposerFocused(true);
              }}
              onBlur={(e) => {
                const nextTarget = e.relatedTarget as Node | null;
                if (nextTarget && composerCardRef.current?.contains(nextTarget)) {
                  return;
                }
                if (composerBlurTimerRef.current !== null) {
                  window.clearTimeout(composerBlurTimerRef.current);
                }
                composerBlurTimerRef.current = window.setTimeout(() => {
                  composerBlurTimerRef.current = null;
                  const active = document.activeElement;
                  if (active && composerCardRef.current?.contains(active)) {
                    return;
                  }
                  setIsComposerFocused(false);
                }, 90);
              }}
              onKeyDown={handleKeyDown}
              placeholder={
                isChatLocked
                  ? 'Chat unavailable right now'
                  : isDictating
                  ? 'Listening…'
                  : 'Reply to VEX'
              }
              className={`w-full min-w-0 max-h-[168px] resize-none bg-transparent border-0 text-[16px] leading-[1.45] text-[#F5F4F0] placeholder:text-[#8E8D87] focus:outline-none focus:ring-0 disabled:opacity-50 ${
                isComposerExpanded ? 'min-h-[40px] py-1 px-0.5' : 'min-h-[28px] py-1.5 px-1.5'
              }`}
            />
          </motion.div>

          {/* Right controls: Mic dictation + White Voice Mode / Send button */}
          <motion.div
            layout="position"
            transition={composerMorphTransition}
            className={`flex items-center gap-1.5 shrink-0 order-3 ${
              isComposerExpanded ? 'ml-auto' : ''
            }`}
          >
            <motion.button
              type="button"
              disabled={isChatLocked}
              whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
              transition={microTransition}
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleToggleDictation}
              aria-label={isDictating ? 'Stop voice dictation' : 'Start voice dictation'}
              title={isDictating ? 'Stop listening' : 'Voice input'}
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors ${
                isDictating
                  ? 'bg-[#D97757]/25 text-[#D97757] ring-1 ring-[#D97757]/60'
                  : 'bg-[#2A2A2A] hover:bg-[#353535] text-[#A5A49F] hover:text-[#F5F4F0]'
              }`}
            >
              {isDictating ? (
                <MicOff className="w-[17px] h-[17px]" aria-hidden="true" />
              ) : (
                <Mic className="w-[17px] h-[17px]" aria-hidden="true" />
              )}
            </motion.button>

            {isLoading && onStopGeneration ? (
              <motion.button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onStopGeneration}
                aria-label="Stop response"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                className="w-9 h-9 rounded-full bg-[#F5F4F0] hover:bg-[#E5E4DF] text-[#111111] flex items-center justify-center cursor-pointer transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              </motion.button>
            ) : hasSendableContent ? (
              <motion.button
                type="submit"
                disabled={isLoading || isUploadingPhoto || isChatLocked}
                onMouseDown={(e) => e.preventDefault()}
                aria-label="Send message"
                whileTap={
                  isLoading || isUploadingPhoto || isChatLocked || !isFullMotion
                    ? undefined
                    : { scale: PRESS_SCALE }
                }
                transition={microTransition}
                className="w-9 h-9 rounded-full bg-[#F5F4F0] hover:bg-[#E5E4DF] text-[#111111] disabled:opacity-40 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2.25} aria-hidden="true" />
              </motion.button>
            ) : (
              <motion.button
                type="button"
                disabled={isChatLocked}
                onMouseDown={(e) => e.preventDefault()}
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={microTransition}
                onClick={() => onOpenVoiceModeWithStopDictation(stopDictation)}
                aria-label="Open VEX voice mode"
                title="Voice mode"
                className="w-9 h-9 rounded-full bg-[#F5F4F0] hover:bg-[#E5E4DF] text-[#111111] disabled:opacity-40 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                <AudioLines className="w-[18px] h-[18px]" strokeWidth={2.1} aria-hidden="true" />
              </motion.button>
            )}
          </motion.div>
        </motion.div>
      </form>
    );
  })
);
