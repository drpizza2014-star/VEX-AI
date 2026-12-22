import { Check, Lock } from 'lucide-react';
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
  title?: string;
}

export function ModelPicker({
  selectedModelId,
  userPlan = 'free',
  isSignedIn,
  isUpdating = false,
  errorMessage = null,
  onSelectModel,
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
        aria-label="VEX Core model selection"
        className="w-full min-w-0 space-y-3 sm:space-y-2.5"
      >
        {CRUST_MODEL_OPTIONS.map((option) => {
          const isUnlocked =
            option.requiredPlan === 'free'
              ? isSignedIn
              : isSignedIn && hasPlanAccess(effectivePlan, option.requiredPlan);
          const isBudgetLocked =
            option.requiredPlan !== 'free' &&
            (!isSignedIn || !hasPlanAccess(effectivePlan, option.requiredPlan));
          const isSelected = selectedModelId === option.id && !isBudgetLocked;

          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-disabled={!isUnlocked || isUpdating}
              disabled={isUpdating}
              onClick={() => onSelectModel(option.id)}
              className={`w-full min-w-0 min-h-[48px] md:min-h-[44px] rounded-2xl border p-3 sm:p-4 text-left transition-colors cursor-pointer disabled:cursor-wait ${
                isSelected
                  ? 'border-[#09090B] dark:border-[#E4E4E7] bg-[#FAF4EE] dark:bg-[#231D19]'
                  : isBudgetLocked
                  ? 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F7F5EE] dark:bg-[#191816] hover:border-[#D3CFC0] dark:hover:border-[#3A3833]'
                  : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#FFFFFF] dark:bg-[#111113] hover:bg-[#F6F4EC] dark:hover:bg-[#18181B]'
              }`}
            >
              <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="min-w-0 flex-1 space-y-1.5 sm:space-y-1">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-display text-base md:text-sm font-semibold text-[#09090B] dark:text-[#FAFAFA] break-words">
                      {option.name}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-sm md:text-xs font-medium whitespace-nowrap ${
                        option.requiredPlan === 'budget'
                          ? 'border-[#09090B]/35 dark:border-[#D97A58]/40 bg-[#09090B]/10 dark:bg-[#D97A58]/15 text-[#27272A] dark:text-[#F4B9A2]'
                          : 'border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] text-[#52525B] dark:text-[#C4C0B5]'
                      }`}
                    >
                      {option.badge}
                    </span>
                  </div>

                  <p className="text-base md:text-xs leading-[1.45] text-[#52525B] dark:text-[#A1A1AA] break-words">
                    {option.description}
                  </p>

                  {isBudgetLocked && (
                    <div className="pt-1 flex items-start gap-2 text-sm md:text-xs leading-[1.4] font-medium text-[#7A5328] dark:text-[#E2B784]">
                      <Lock className="w-4 h-4 md:w-3.5 md:h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="break-words">{BUDGET_UPGRADE_REQUIRED_MESSAGE}</span>
                    </div>
                  )}
                </div>

                <div className="shrink-0 pt-0.5">
                  {isSelected ? (
                    <span
                      aria-label="Selected model"
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 inline-flex items-center justify-center"
                    >
                      <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                    </span>
                  ) : isBudgetLocked ? (
                    <span
                      aria-label="Locked on current plan"
                      className="w-7 h-7 sm:w-6 sm:h-6 rounded-lg border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#18181B] text-[#52525B] dark:text-[#A1A1AA] inline-flex items-center justify-center"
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
            </button>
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
