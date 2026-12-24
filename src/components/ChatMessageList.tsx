import React, { useMemo } from 'react';
import {
  Check,
  Download,
  MessageSquare,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { motion } from 'motion/react';
import { sanitizeSafeHttpUrl } from '../lib/chatLinks.ts';
import { apiUrl } from '../lib/runtimeOrigin.ts';
import {
  INSTANT_TRANSITION,
  PRESS_SCALE,
  REDUCED_MOTION_TRANSITION,
  SPRING_MICRO,
} from '../motion/motionTokens.ts';
import type {
  ActionConfirmation,
  AuthUser,
  ChatMessage,
} from '../types/crust.ts';
import { GeneratedFileCard } from './GeneratedFileCard.tsx';
import { MessageArrivalText } from './MessageArrivalText.tsx';
import { PrivatePhotoImg } from './PrivatePhotoImg.tsx';
import { VexLogoMark } from './VexLogo.tsx';

interface ChatMessageListProps {
  messages: ChatMessage[];
  assistantName: string;
  authToken: string | null;
  currentUser: AuthUser | null;
  isKeyboardOpen: boolean;
  isLoading: boolean;
  showTypingIndicator: boolean;
  effectiveMotion: 'full' | 'reduce' | 'off';
  copiedPromptMsgId: string | null;
  onCopyPromptText: (messageId: string, content: string) => void;
  onDownloadGeneratedImage: (imageUrl: string, prompt?: string) => void;
  onRetryLastMessage: () => void;
  onOpenContactForm: () => void;
  onOpenConfirmation: (messageId: string, confirmation: ActionConfirmation) => void;
  threadEndRef: React.RefObject<HTMLDivElement | null>;
}

export const ChatMessageList = React.memo(function ChatMessageList({
  messages,
  assistantName,
  authToken,
  currentUser,
  isKeyboardOpen,
  isLoading,
  showTypingIndicator,
  effectiveMotion,
  copiedPromptMsgId,
  onCopyPromptText,
  onDownloadGeneratedImage,
  onRetryLastMessage,
  onOpenContactForm,
  onOpenConfirmation,
  threadEndRef,
}: ChatMessageListProps) {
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

  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (msg) =>
          msg.content.trim().length > 0 ||
          (msg.attachedPhotos?.length ?? 0) > 0 ||
          Boolean(msg.imageUrl) ||
          Boolean(msg.isStreaming && msg.imagePrompt) ||
          msg.isError
      ),
    [messages]
  );

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-6 min-h-0 overflow-hidden">
        <motion.div
          key="vex-greeting"
          initial={
            effectiveMotion === 'off'
              ? false
              : { opacity: 0, y: 12, scale: 0.98 }
          }
          animate={
            effectiveMotion === 'off'
              ? { y: 0, scale: 1, opacity: 1 }
              : isKeyboardOpen
              ? { y: -40, scale: 0.9, opacity: 0.98 }
              : { y: 0, scale: 1, opacity: 1 }
          }
          transition={
            effectiveMotion === 'off'
              ? INSTANT_TRANSITION
              : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
          }
          className="flex flex-col items-center text-center gap-3.5 max-w-sm select-none"
        >
          <VexLogoMark size={52} />
          <div className="space-y-1">
            <h2 className="font-display text-2xl sm:text-[26px] font-semibold tracking-tight text-[#F5F4F0]">
              {currentUser?.name
                ? `Hey, ${currentUser.name.split(' ')[0]}`
                : 'How can I help?'}
            </h2>
            <motion.p
              initial={effectiveMotion === 'off' ? false : { opacity: 0, y: 6 }}
              animate={{
                opacity: isKeyboardOpen ? 0 : 1,
                y: isKeyboardOpen ? -6 : 0,
              }}
              transition={
                effectiveMotion === 'off'
                  ? INSTANT_TRANSITION
                  : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
              }
              className="text-sm text-[#A5A49F]"
            >
              Ask anything, write code, or attach a file.
            </motion.p>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="app-container flex flex-col min-w-0">
      <div className="space-y-6 sm:space-y-8">
        {visibleMessages.map((msg) =>
          msg.role === 'user' ? (
            <motion.div
              key={msg.id}
              initial={
                msg.isNew && effectiveMotion !== 'off'
                  ? isFullMotion
                    ? { opacity: 0, y: 12, scale: 0.985 }
                    : { opacity: 0 }
                  : false
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={
                effectiveMotion === 'off'
                  ? INSTANT_TRANSITION
                  : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
              }
              className="flex flex-col items-end"
            >
              <div className="w-fit max-w-[88%] md:max-w-[78%] rounded-2xl rounded-br-sm bg-zinc-900 text-white dark:bg-[#20201E] dark:text-zinc-100 border border-zinc-800 dark:border-[#D97757]/25 px-4 py-3 text-[0.96875rem] leading-[1.5] space-y-2 break-words shadow-sm">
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
            </motion.div>
          ) : (
            <article
              key={msg.id}
              className={`w-full max-w-[96%] md:max-w-[88%] rounded-2xl bg-zinc-50 dark:bg-[#1B1B19] border border-zinc-200 dark:border-zinc-800/90 p-4 space-y-3 min-w-0 ${
                msg.isNew && effectiveMotion !== 'off' ? 'vex-msg-enter' : ''
              }`}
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
                <div className="rounded-xl bg-white sm:bg-[#F4F4F5] dark:bg-[#141413] sm:dark:bg-[#1B1B19] border border-[#E4E4E7] dark:border-[#27272A] p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-base md:text-[0.9375rem] leading-[1.45] md:leading-[1.5] text-[#141413] dark:text-[#FAFAFA] md:max-w-[56ch] break-words">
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
                  className="rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] p-4 space-y-2 max-w-full"
                >
                  <div className="flex items-center gap-2 text-sm md:text-xs font-medium text-[#141413] dark:text-[#FAFAFA]">
                    <span className="w-2 h-2 rounded-full bg-[var(--accent-bg)] animate-pulse shrink-0" />
                    <span>{msg.content || 'Generating image...'}</span>
                  </div>
                  <p className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                    {msg.imagePrompt}
                  </p>
                </div>
              ) : msg.imageUrl ? (
                <div className="space-y-2.5 max-w-full">
                  <div className="w-full md:max-w-[460px] overflow-hidden rounded-2xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19]">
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
                        void onDownloadGeneratedImage(msg.imageUrl!, msg.imagePrompt)
                      }
                      className="min-h-[48px] md:min-h-[38px] px-4 md:px-3 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white sm:bg-[#F4F4F5] dark:bg-[#1B1B19] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-sm md:text-xs font-medium text-[#141413] dark:text-[#FAFAFA] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Download className="w-4 h-4 md:w-3.5 md:h-3.5 text-[var(--accent-text)] shrink-0" aria-hidden="true" />
                      <span>Download</span>
                    </motion.button>
                  </div>
                </div>
              ) : (
                <>
                  {msg.isAutoPrompt && !msg.isStreaming && (
                    <p className="text-base md:text-sm font-medium text-[#141413] dark:text-[#FAFAFA]">
                      Here&apos;s a ready-to-paste prompt:
                    </p>
                  )}
                  <MessageArrivalText
                    text={msg.content}
                    animateArrival={Boolean(msg.isNew)}
                    isStreaming={Boolean(msg.isStreaming)}
                    className="text-base md:text-[0.96875rem] leading-[1.5] md:leading-[1.65] text-[#141413] dark:text-[#FAFAFA] break-words"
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

                  {!msg.isStreaming &&
                    msg.content.trim().length > 0 &&
                    (msg.pluginId === 'prompt-maker' || msg.isAutoPrompt) && (
                      <motion.div
                        initial={effectiveMotion === 'off' ? false : { opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          effectiveMotion === 'off'
                            ? INSTANT_TRANSITION
                            : { duration: 0.24, delay: 0.08, ease: [0.22, 1, 0.36, 1] }
                        }
                        className="pt-1 flex flex-wrap items-center gap-2"
                      >
                        <motion.button
                          type="button"
                          whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                          transition={microTransition}
                          onClick={() => void onCopyPromptText(msg.id, msg.content)}
                          className="min-h-[34px] px-2.5 rounded-xl border border-[#343431] bg-[#141413] hover:border-[#D97757]/40 text-xs font-medium text-[#A5A49F] hover:text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          {copiedPromptMsgId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#D97757] shrink-0" aria-hidden="true" />
                              <span>Copied prompt</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#D97757]" aria-hidden="true" />
                              <span>Copy prompt</span>
                            </>
                          )}
                        </motion.button>
                      </motion.div>
                    )}

                  {msg.sources && msg.sources.length > 0 && (
                    <motion.p
                      initial={effectiveMotion === 'off' ? false : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        effectiveMotion === 'off'
                          ? INSTANT_TRANSITION
                          : { duration: 0.24, delay: 0.1, ease: [0.22, 1, 0.36, 1] }
                      }
                      className="text-sm md:text-xs leading-[1.5] md:leading-[1.6] text-[#52525B] dark:text-[#A1A1AA] break-words"
                    >
                      <span className="font-medium text-[#141413] dark:text-[#FAFAFA]">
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
                    </motion.p>
                  )}

                  {msg.showContactForm && !msg.isStreaming && (
                    <div className="pt-1">
                      <motion.button
                        type="button"
                        whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                        transition={microTransition}
                        onClick={onOpenContactForm}
                        className="min-h-[48px] md:min-h-[40px] px-4 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-white sm:bg-[#F4F4F5] dark:bg-[#1B1B19] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] text-sm md:text-xs font-medium text-[#141413] dark:text-[#FAFAFA] inline-flex items-center gap-2 cursor-pointer transition-colors duration-150"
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
                <div className="rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#1B1B19] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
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

        {showTypingIndicator && isLoading && !messages.some((m) => m.isStreaming) && (
          <div
            className="vex-msg-enter w-fit rounded-2xl bg-zinc-50 dark:bg-[#1B1B19] border border-zinc-200 dark:border-[#343431] px-4 py-3"
            aria-live="polite"
            aria-label={`${assistantName} is thinking`}
          >
            <div className="text-xs font-medium text-zinc-500 dark:text-[#A5A49F] flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="w-4 h-4 rounded-full border-2 border-[#343431] border-t-[#D97757] animate-spin shrink-0"
              />
              <span className="font-display font-semibold tracking-[0.04em] text-zinc-950 dark:text-[#F5F4F0]">
                {assistantName}
              </span>
            </div>
          </div>
        )}

        <div ref={threadEndRef} />
      </div>
    </div>
  );
});
