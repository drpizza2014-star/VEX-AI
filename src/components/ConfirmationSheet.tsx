import { AlertTriangle, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useSettings } from '../context/SettingsContext.tsx';
import {
  INSTANT_TRANSITION,
  PRESS_SCALE,
  REDUCED_MOTION_TRANSITION,
  SPRING_MICRO,
  SPRING_NAVIGATION,
} from '../motion/motionTokens.ts';
import type { ActionConfirmation } from '../types/crust.ts';

interface ConfirmationSheetProps {
  confirmation: ActionConfirmation | null;
  layoutId?: string;
  isSubmitting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationSheet({
  confirmation,
  layoutId,
  isSubmitting,
  onConfirm,
  onCancel,
}: ConfirmationSheetProps) {
  const { effectiveMotion } = useSettings();
  const isFullMotion = effectiveMotion === 'full';

  const sheetTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : isFullMotion
      ? SPRING_NAVIGATION
      : REDUCED_MOTION_TRANSITION;

  const initialAnim = isFullMotion
    ? { opacity: 0, scale: 0.94, y: 12, filter: 'blur(6px)' }
    : { opacity: 0 };
  const animateAnim = isFullMotion
    ? { opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }
    : { opacity: 1 };
  const exitAnim = isFullMotion
    ? { opacity: 0, scale: 0.96, y: 8, filter: 'blur(4px)' }
    : { opacity: 0 };

  return (
    <AnimatePresence>
      {confirmation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-sheet-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-5"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={
              effectiveMotion === 'off'
                ? INSTANT_TRANSITION
                : REDUCED_MOTION_TRANSITION
            }
            onClick={onCancel}
            className="absolute inset-0 bg-[#09090B]/40 dark:bg-[#09090B]/70"
          />

          <motion.div
            layoutId={isFullMotion ? layoutId : undefined}
            initial={initialAnim}
            animate={animateAnim}
            exit={exitAnim}
            transition={sheetTransition}
            className="liquid-glass relative w-full max-w-none md:max-w-md rounded-2xl p-4 sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-tint)] flex items-center justify-center text-[var(--accent-text)] shrink-0">
                  <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="confirm-sheet-title"
                    className="font-display text-lg font-semibold leading-[1.25] text-[#09090B] dark:text-[#FAFAFA]"
                  >
                    Confirm Irreversible Action
                  </h2>
                  <p className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA] capitalize mt-0.5">
                    Action type: {confirmation.actionType}
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={isFullMotion ? SPRING_MICRO : sheetTransition}
                onClick={onCancel}
                aria-label="Close confirmation"
                className="min-h-[48px] min-w-[48px] md:min-h-[44px] md:min-w-[44px] rounded-xl flex items-center justify-center text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FAFAFA] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-text)]"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </motion.button>
            </div>

            <div className="mt-5 rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] p-4 space-y-2">
              <p className="text-base md:text-sm font-medium leading-[1.5] text-[#09090B] dark:text-[#FAFAFA]">
                {confirmation.summary}
              </p>
              <p className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA]">
                Scope target: {confirmation.target}
              </p>
            </div>

            <p className="mt-4 text-sm text-[#52525B] dark:text-[#A1A1AA] leading-[1.5] md:max-w-[65ch]">
              VEX AI boundaries require your explicit confirmation before sending, deleting, purchasing, or publishing.
            </p>

            <div className="mt-6 flex items-center justify-end gap-3">
              <motion.button
                type="button"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={isFullMotion ? SPRING_MICRO : sheetTransition}
                onClick={onCancel}
                disabled={isSubmitting}
                className="min-h-[48px] md:min-h-[44px] px-4 rounded-xl bg-[#FFFFFF] dark:bg-[#111113] border border-[#E4E4E7] dark:border-[#27272A] text-sm font-medium text-[#09090B] dark:text-[#FAFAFA] hover:bg-[#E4E4E7] dark:hover:bg-[#18181B] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                Cancel
              </motion.button>
              <motion.button
                type="button"
                whileTap={isFullMotion ? { scale: PRESS_SCALE } : undefined}
                transition={isFullMotion ? SPRING_MICRO : sheetTransition}
                onClick={onConfirm}
                disabled={isSubmitting}
                className="min-h-[48px] md:min-h-[44px] px-4 md:px-5 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-bg-hover)] text-[var(--accent-fg)] text-sm font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isSubmitting ? 'Processing...' : 'Confirm & Proceed'}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
