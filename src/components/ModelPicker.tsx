import { Check, Crown, Lock } from 'lucide-react';
import { motion } from 'motion/react';
import {
  BUDGET_UPGRADE_REQUIRED_MESSAGE,
  CRUST_MODEL_OPTIONS,
  hasPlanAccess,
} from '../config/bakeryConfig.ts';
import type { AccountPlan, CrustModelId } from '../types/crust.ts';

interface ModelPickerProps {
  selectedModelId: CrustModelId;
  userPlan?: AccountPlan;
  isSignedIn: boolean;
  isUpdating?: boolean;
  errorMessage?: string | null;
  onSelectModel: (modelId: CrustModelId) => void;
  onRequestProUpgrade?: () => void;
  title?: string;
}

export function ModelPicker({
  selectedModelId,
  userPlan = 'free',
  isSignedIn,
  isUpdating = false,
  errorMessage = null,
  onSelectModel,
  onRequestProUpgrade,
  title = 'Choose a model',
}: ModelPickerProps) {
  const effectivePlan: AccountPlan =
    userPlan === 'budget' || userPlan === 'pro' ? userPlan : 'free';

  return (
    <div className="w-full min-w-0 space-y-2.5 overflow-x-hidden text-left">
      {title && (
        <div className="flex items-center justify-between gap-3 min-w-0">
          <span className="text-sm font-semibold uppercase tracking-[0.04em] text-[#52525B] dark:text-[#A1A1AA]">
            {title}
          </span>
          {isUpdating && (
            <span className="text-sm md:text-xs text-[#52525B] dark:text-[#A1A1AA]">
              Saving…
            </span>
          )}
        </div>
      )}

      <div
        role="radiogroup"
        aria-label="VEX AI model selection"
        className="w-full min-w-0 space-y-2.5"
      >
        {CRUST_MODEL_OPTIONS.map((option) => {
          const isUnlocked =
            option.requiredPlan === 'free'
              ? isSignedIn
              : isSignedIn && hasPlanAccess(effectivePlan, option.requiredPlan);
          const isProLocked =
            option.requiredPlan !== 'free' &&
            (!isSignedIn || !hasPlanAccess(effectivePlan, option.requiredPlan));
          const isSelected = selectedModelId === option.id && !isProLocked;

          return (
            <motion.button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-disabled={!isUnlocked || isUpdating}
              disabled={isUpdating}
              whileTap={{ scale: 0.99 }}
              onClick={() => {
                if (isProLocked && onRequestProUpgrade) {
                  onRequestProUpgrade();
                  return;
                }
                onSelectModel(option.id);
              }}
              className={`w-full min-w-0 min-h-[48px] md:min-h-[44px] rounded-2xl border p-3.5 sm:p-4 text-left transition-all cursor-pointer disabled:cursor-wait ${
                isSelected
                  ? 'border-[#C86A4B] dark:border-[#D97757] bg-[#C86A4B]/[0.07] dark:bg-[#D97757]/[0.09]'
                  : isProLocked
                  ? 'border-purple-500/25 bg-[#FAFAFA] dark:bg-[#12101A] hover:border-purple-500/55'
                  : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#1B1B19] hover:border-zinc-400 dark:hover:border-zinc-600'
              }`}
            >
              <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-display text-base md:text-sm font-semibold text-[#141413] dark:text-[#FAFAFA] break-words">
                      {option.name}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-bold uppercase tracking-wider whitespace-nowrap ${
                        option.requiredPlan !== 'free'
                          ? 'border-purple-500/45 bg-purple-500/15 text-purple-600 dark:text-purple-300'
                          : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {option.badge}
                    </span>
                  </div>

                  <p className="text-sm md:text-xs leading-[1.45] text-[#52525B] dark:text-[#A1A1AA] break-words">
                    {option.description}
                  </p>

                  {isProLocked && (
                    <div className="pt-1 flex items-center gap-1.5 text-xs font-medium text-purple-600 dark:text-purple-300">
                      <Crown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="break-words">{BUDGET_UPGRADE_REQUIRED_MESSAGE}</span>
                    </div>
                  )}
                </div>

                <div className="shrink-0 pt-0.5">
                  {isSelected ? (
                    <span
                      aria-label="Selected model"
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg bg-[#C86A4B] dark:bg-[#D97757] text-white dark:text-[#141413] inline-flex items-center justify-center"
                    >
                      <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 stroke-[2.5]" aria-hidden="true" />
                    </span>
                  ) : isProLocked ? (
                    <span
                      aria-label="Locked on current plan"
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg border border-purple-500/40 bg-purple-500/15 text-purple-600 dark:text-purple-300 inline-flex items-center justify-center"
                    >
                      <Lock className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-transparent inline-flex items-center justify-center"
                    />
                  )}
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-[#962B27]/35 bg-[#962B27]/10 px-4 py-2.5 text-sm md:text-xs text-[#962B27] dark:text-[#F2B8B5] break-words"
        >
          {errorMessage}
        </div>
      )}
    </div>
  );
}
