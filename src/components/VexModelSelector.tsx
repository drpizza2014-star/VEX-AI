import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  Crown,
  Gauge,
  History,
  Lock,
  Settings2,
  X,
  Zap,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DEFAULT_VEX_MODEL_CONFIGS,
  formatQuotaPct,
  VEX_MODEL_IDS,
  type VexModelBalance,
  type VexModelConfig,
  type VexModelId,
  type VexModelsPublicState,
} from '../lib/vexModels.ts';

function formatModelDisplayName(id: VexModelId): string {
  switch (id) {
    case 'vex-intelligence':
      return 'VEX Intelligence';
    case 'vex-turbo':
      return 'VEX Turbo';
    case 'vex-flash':
    default:
      return 'VEX Flash';
  }
}

function getTierBadgeLabel(id: VexModelId): 'FAST' | 'PRO' {
  switch (id) {
    case 'vex-intelligence':
    case 'vex-turbo':
      return 'PRO';
    case 'vex-flash':
    default:
      return 'FAST';
  }
}

function getTierAccessLabel(id: VexModelId, proLocked: boolean): string {
  if (id === 'vex-intelligence' || id === 'vex-turbo') {
    return proLocked ? 'Vex Pro' : 'Pro Active';
  }
  return 'Free';
}

function getModelTagline(id: VexModelId, proLocked: boolean): string {
  switch (id) {
    case 'vex-intelligence':
      return proLocked
        ? 'Locked · Upgrade to Vex Pro (₱100/month)'
        : 'Deep structured reasoning · Complex coding & analysis';
    case 'vex-turbo':
      return proLocked
        ? 'Locked · Upgrade to Vex Pro (₱100/month)'
        : 'Priority performance · Higher Pro usage limits';
    case 'vex-flash':
    default:
      return 'Ultra-fast responses · Free for everyone';
  }
}

function getModelIcon(id: VexModelId) {
  switch (id) {
    case 'vex-intelligence':
      return Brain;
    case 'vex-turbo':
      return Gauge;
    case 'vex-flash':
    default:
      return Zap;
  }
}

interface VexProUpgradeModalProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings?: () => void;
  onOpenProPage?: () => void;
  isSignedIn?: boolean;
}

export function VexProUpgradeModal({
  open,
  onClose,
  onOpenSettings,
  onOpenProPage,
  isSignedIn = false,
}: VexProUpgradeModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const handlePrimaryUpgrade = () => {
    onClose();
    if (onOpenProPage) {
      onOpenProPage();
    } else {
      onOpenSettings?.();
    }
  };

  const content = (
    <AnimatePresence>
      {open && (
        <motion.div
          key="vex-pro-upgrade-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4"
        >
          <motion.div
            key="vex-pro-upgrade-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vex-pro-upgrade-title"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-purple-500/45 bg-[#12101A] text-zinc-100 shadow-[0_24px_60px_rgba(147,51,234,0.28)] overflow-hidden"
          >
            <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-purple-500/20">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-xl bg-purple-500/20 border border-purple-500/45 flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5 text-purple-300" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 id="vex-pro-upgrade-title" className="font-display text-lg font-bold text-white">
                      Unlock Vex Pro 👑
                    </h2>
                  </div>
                  <p className="text-xs text-purple-300 font-semibold tabular-nums mt-0.5">
                    ₱100 / month
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Pro upgrade dialog"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-purple-500/15 cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="px-5 py-5 space-y-4">
              <p className="text-sm text-zinc-200 leading-relaxed">
                Get access to all premium AI models and enjoy an upgraded AI experience.
              </p>

              <div className="rounded-xl border border-purple-500/25 bg-[#09090B]/80 p-3.5 space-y-2.5 text-xs text-zinc-200">
                <div className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-purple-400 shrink-0" aria-hidden="true" />
                  <span>Access to VEX Flash, VEX Intelligence &amp; VEX Turbo</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-purple-400 shrink-0" aria-hidden="true" />
                  <span>Higher usage limits &amp; priority access</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-purple-400 shrink-0" aria-hidden="true" />
                  <span>Only ₱100 / month · Backend-verified subscription</span>
                </div>
              </div>

              {!isSignedIn && (
                <p className="text-[11px] text-zinc-400">
                  Already subscribed? Sign in with your verified VEX Pro account to unlock VEX Intelligence and VEX Turbo.
                </p>
              )}

              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 rounded-xl border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
                >
                  Keep VEX Flash
                </button>
                {(onOpenProPage || onOpenSettings) && (
                  <button
                    type="button"
                    onClick={handlePrimaryUpgrade}
                    className="min-h-[44px] px-5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shadow-[0_6px_20px_rgba(147,51,234,0.35)]"
                  >
                    <Crown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Upgrade to Vex Pro</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const portalTarget =
    mounted &&
    typeof document !== 'undefined' &&
    typeof HTMLElement !== 'undefined' &&
    document.body instanceof HTMLElement
      ? document.body
      : null;

  return portalTarget ? createPortal(content, portalTarget) : null;
}

interface VexModelDropdownProps {
  state: VexModelsPublicState | null;
  activeModelId: VexModelId;
  onSelectModel: (id: VexModelId) => void;
  onRequestProUpgrade?: () => void;
  disabled?: boolean;
  onOpenDetails: () => void;
  isAdmin: boolean;
  onOpenAdmin: () => void;
}

export function VexModelDropdown({
  state,
  activeModelId,
  onSelectModel,
  onRequestProUpgrade,
  disabled = false,
  onOpenDetails,
  isAdmin,
  onOpenAdmin,
}: VexModelDropdownProps) {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const [menuStyle, setMenuStyle] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    width: number;
    maxHeight: number;
    placement: 'top' | 'bottom';
  }>({
    left: 16,
    bottom: 80,
    width: 320,
    maxHeight: 400,
    placement: 'top',
  });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const rafPosRef = useRef<number | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const margin = 12;
    const gap = 8;

    const maxAllowedWidth = Math.max(240, vw - margin * 2);
    const width = Math.min(350, maxAllowedWidth);

    const rawLeft = rect.left;
    const maxLeft = Math.max(margin, vw - width - margin);
    const left = Math.round(Math.min(Math.max(margin, rawLeft), maxLeft));

    const spaceAbove = Math.max(0, rect.top - margin - gap);
    const spaceBelow = Math.max(0, vh - rect.bottom - margin - gap);
    const estimatedHeight = 330;

    const openAbove =
      spaceAbove >= estimatedHeight || (spaceBelow < estimatedHeight && spaceAbove >= spaceBelow);
    const placement: 'top' | 'bottom' = openAbove ? 'top' : 'bottom';
    const availableHeight = openAbove ? spaceAbove : spaceBelow;
    const maxHeight = Math.round(Math.max(180, Math.min(440, availableHeight)));

    if (openAbove) {
      setMenuStyle({
        left,
        bottom: Math.round(Math.max(margin, window.innerHeight - rect.top + gap)),
        width: Math.round(width),
        maxHeight,
        placement,
      });
    } else {
      setMenuStyle({
        left,
        top: Math.round(Math.max(margin, rect.bottom + gap)),
        width: Math.round(width),
        maxHeight,
        placement,
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      const target = event.target as Node | null;
      if (containerRef.current && (path.includes(containerRef.current) || (target && containerRef.current.contains(target)))) {
        return;
      }
      if (menuRef.current && (path.includes(menuRef.current) || (target && menuRef.current.contains(target)))) {
        return;
      }
      setOpen(false);
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const schedulePositionSync = () => {
      if (rafPosRef.current !== null) return;
      rafPosRef.current = window.requestAnimationFrame(() => {
        rafPosRef.current = null;
        updatePosition();
      });
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', schedulePositionSync);
    window.visualViewport?.addEventListener('resize', schedulePositionSync);

    return () => {
      if (rafPosRef.current !== null) {
        window.cancelAnimationFrame(rafPosRef.current);
        rafPosRef.current = null;
      }
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', schedulePositionSync);
      window.visualViewport?.removeEventListener('resize', schedulePositionSync);
    };
  }, [open, updatePosition]);

  const models: VexModelConfig[] = state?.models?.length
    ? state.models
    : VEX_MODEL_IDS.map((id) => DEFAULT_VEX_MODEL_CONFIGS[id]);
  const activeConfig =
    models.find((m) => m.id === activeModelId) ?? DEFAULT_VEX_MODEL_CONFIGS[activeModelId];
  const ActiveIcon = getModelIcon(activeModelId);
  const activeBal = state?.balances?.[activeModelId] ?? null;
  const activeProLocked =
    activeConfig.requiredPlan === 'pro' && !state?.hasProAccess;

  const menuContent = (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="vex-model-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => setOpen(false)}
            aria-hidden="true"
            className="fixed inset-0 z-[65] bg-black/45 sm:hidden"
          />
          <motion.div
            key="vex-model-listbox"
            ref={menuRef}
            role="listbox"
            aria-label="Choose VEX AI model"
            initial={{
              opacity: 0,
              y: menuStyle.placement === 'top' ? 8 : -8,
              scale: 0.97,
            }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: menuStyle.placement === 'top' ? 6 : -6,
              scale: 0.97,
            }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            style={{
              position: 'fixed',
              left: `${menuStyle.left}px`,
              top: menuStyle.top !== undefined ? `${menuStyle.top}px` : undefined,
              bottom: menuStyle.bottom !== undefined ? `${menuStyle.bottom}px` : undefined,
              width: `${menuStyle.width}px`,
              maxWidth: 'calc(100vw - 24px)',
              maxHeight: `${menuStyle.maxHeight}px`,
              boxSizing: 'border-box',
              zIndex: 70,
            }}
            className="flex flex-col rounded-2xl border border-zinc-800 bg-[#111113] text-zinc-100 shadow-2xl overflow-hidden"
          >
            <div className="px-3.5 py-2.5 border-b border-zinc-800/80 bg-[#09090B] flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-400">
                Select VEX Model
              </span>
              <span
                className={`text-[11px] font-semibold ${
                  state?.hasProAccess ? 'text-purple-300' : 'text-[#4ADE80]'
                }`}
              >
                {state?.hasProAccess ? 'Vex Pro 👑' : 'Vex Free'}
              </span>
            </div>

            <div className="p-2 space-y-1.5 overflow-y-auto touch-scroll min-h-0">
              {models.map((model) => {
                const Icon = getModelIcon(model.id);
                const bal = state?.balances?.[model.id];
                const proLocked = model.requiredPlan === 'pro' && !state?.hasProAccess;
                const isSelected = model.id === activeModelId && !proLocked;
                const tierBadge = getTierBadgeLabel(model.id);
                const accessLabel = getTierAccessLabel(model.id, proLocked);

                return (
                  <button
                    key={model.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={proLocked || undefined}
                    onClick={() => {
                      if (proLocked) {
                        setOpen(false);
                        onRequestProUpgrade?.();
                        return;
                      }
                      onSelectModel(model.id);
                      setOpen(false);
                    }}
                    className={`relative w-full box-border rounded-xl px-3 py-2.5 text-left flex items-center justify-between gap-2.5 border transition-colors cursor-pointer ${
                      isSelected
                        ? model.requiredPlan === 'pro'
                          ? 'bg-purple-500/15 border-purple-500/65 text-white'
                          : 'bg-[#22C55E]/10 border-[#22C55E]/65 text-white'
                        : proLocked
                        ? 'border-zinc-800/80 bg-[#09090B]/70 text-zinc-300 hover:border-purple-500/50'
                        : 'border-transparent text-zinc-200 hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                          isSelected
                            ? model.requiredPlan === 'pro'
                              ? 'bg-purple-600 text-white border-purple-500'
                              : 'bg-[#22C55E] text-[#041D0E] border-[#22C55E]'
                            : proLocked
                            ? 'bg-purple-500/10 text-purple-300 border-purple-500/30'
                            : 'bg-zinc-900 text-zinc-300 border-zinc-800'
                        }`}
                      >
                        {proLocked ? (
                          <Lock className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-display text-sm font-semibold leading-tight text-white">
                            {formatModelDisplayName(model.id)}
                          </span>
                          {proLocked && (
                            <span aria-label="Locked for free users" className="text-xs leading-none">
                              🔒
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                              tierBadge === 'PRO'
                                ? 'bg-purple-500/20 border-purple-500/50 text-purple-300'
                                : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                            }`}
                          >
                            {tierBadge}
                          </span>
                          <span className="text-[10px] font-medium text-zinc-400">
                            {accessLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 leading-snug mt-0.5 line-clamp-1">
                          {getModelTagline(model.id, proLocked)}
                          {!proLocked && bal ? ` · ${formatQuotaPct(bal.remainingBps)} left` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isSelected ? (
                        <span
                          className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                            model.requiredPlan === 'pro'
                              ? 'bg-purple-600 text-white'
                              : 'bg-[#22C55E] text-[#041D0E]'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                        </span>
                      ) : proLocked ? (
                        <span className="px-2 py-1 rounded-lg border border-purple-500/45 bg-purple-500/15 text-[10px] font-semibold text-purple-200">
                          Unlock
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 border-t border-zinc-800 bg-[#09090B] px-3 py-2.5 flex items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenDetails();
                }}
                className="text-zinc-400 hover:text-purple-300 transition-colors cursor-pointer text-left truncate min-w-0 font-medium"
              >
                {activeBal
                  ? `Compare models & quota (${formatQuotaPct(activeBal.remainingBps)} left)`
                  : 'Compare models & quota'}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenAdmin();
                  }}
                  className="text-zinc-300 hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Settings2 className="w-3 h-3" aria-hidden="true" />
                  Admin
                </button>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );

  const portalTarget =
    mounted &&
    typeof document !== 'undefined' &&
    typeof HTMLElement !== 'undefined' &&
    document.body instanceof HTMLElement
      ? document.body
      : null;

  return (
    <div ref={containerRef} className="relative min-w-0 shrink">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!open) updatePosition();
          setOpen((prev) => !prev);
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Select AI model. Current: ${formatModelDisplayName(activeModelId)}`}
        className={`min-h-[38px] sm:min-h-[36px] max-w-[165px] sm:max-w-[240px] px-2.5 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap ${
          open
            ? 'border-[#22C55E]/70 bg-[#22C55E]/10 text-zinc-950 dark:text-white'
            : 'border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#161619] hover:border-[#22C55E]/45 text-zinc-900 dark:text-zinc-100'
        }`}
      >
        {activeProLocked ? (
          <Lock className="w-3.5 h-3.5 shrink-0 text-purple-500 dark:text-purple-400" aria-hidden="true" />
        ) : (
          <ActiveIcon className="w-3.5 h-3.5 shrink-0 text-[#16A34A] dark:text-[#4ADE80]" aria-hidden="true" />
        )}
        <span className="truncate font-semibold min-w-0">{formatModelDisplayName(activeModelId)}</span>
        <span className="hidden sm:inline px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/5 text-[9px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 shrink-0">
          {getTierBadgeLabel(activeModelId)}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-zinc-500 dark:text-zinc-400 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {portalTarget ? createPortal(menuContent, portalTarget) : null}
    </div>
  );
}

interface VexModelSelectorModalProps {
  open: boolean;
  onClose: () => void;
  state: VexModelsPublicState | null;
  activeModelId: VexModelId;
  onSelectModel: (id: VexModelId) => void;
  onRequestProUpgrade?: () => void;
  isAdmin: boolean;
  onOpenAdmin: () => void;
}

export function VexModelSelectorModal({
  open,
  onClose,
  state,
  activeModelId,
  onSelectModel,
  onRequestProUpgrade,
  isAdmin,
  onOpenAdmin,
}: VexModelSelectorModalProps) {
  const [tab, setTab] = useState<'models' | 'history'>('models');

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !state) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Select VEX AI model"
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-[#111113] text-zinc-100 shadow-2xl overflow-hidden max-h-[86dvh] flex flex-col"
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-4 border-b border-zinc-800 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-bold text-white">VEX AI Models</h2>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                  state.hasProAccess
                    ? 'bg-purple-500/20 border-purple-500/45 text-purple-300'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                }`}
              >
                {state.hasProAccess ? 'Vex Pro 👑' : 'Vex Free'}
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              VEX Flash is Free. VEX Intelligence &amp; VEX Turbo are exclusive to VEX Pro (₱100/month).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close model selector"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-2.5 border-b border-zinc-800 bg-[#09090B] shrink-0">
          <div className="inline-flex items-center gap-1 rounded-xl bg-[#111113] p-1 border border-zinc-800">
            <button
              type="button"
              onClick={() => setTab('models')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tab === 'models'
                  ? 'bg-[#22C55E] text-[#041D0E] font-bold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Models
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'history'
                  ? 'bg-[#22C55E] text-[#041D0E] font-bold'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Usage ({state.history.length})
            </button>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAdmin();
              }}
              className="px-3 py-1.5 rounded-xl border border-zinc-800 bg-[#111113] hover:bg-zinc-900 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#4ADE80]" />
              Admin
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto touch-scroll p-4 sm:p-5 space-y-3">
          {tab === 'models' ? (
            state.models.map((model: VexModelConfig) => {
              const Icon = getModelIcon(model.id);
              const bal: VexModelBalance = state.balances[model.id];
              const providerReady = state.providerAvailability[model.provider];
              const proLocked = model.requiredPlan === 'pro' && !state.hasProAccess;
              const unavailable = !model.enabled || !providerReady || proLocked;
              const isSelected = activeModelId === model.id && !proLocked;
              const pctRemaining = bal
                ? Math.min(100, Math.round((bal.remainingBps / Math.max(1, bal.maxBps)) * 100))
                : 100;
              const latency = state.latencyStats[model.id];
              const tierBadge = getTierBadgeLabel(model.id);
              const accessLabel = getTierAccessLabel(model.id, proLocked);

              return (
                <motion.button
                  key={model.id}
                  type="button"
                  disabled={!model.enabled || !providerReady}
                  aria-disabled={proLocked || undefined}
                  whileTap={{ scale: 0.99 }}
                  onClick={() => {
                    if (proLocked) {
                      onClose();
                      onRequestProUpgrade?.();
                      return;
                    }
                    onSelectModel(model.id);
                    onClose();
                  }}
                  className={`relative w-full text-left rounded-2xl border p-4 transition-all ${
                    !model.enabled || !providerReady
                      ? 'border-zinc-800/80 bg-[#09090B]/60 opacity-65 cursor-not-allowed'
                      : proLocked
                      ? 'border-purple-500/25 bg-[#0D0B14] hover:border-purple-500/60 cursor-pointer'
                      : isSelected
                      ? model.requiredPlan === 'pro'
                        ? 'border-purple-500 bg-purple-500/10 shadow-[0_0_0_1px_rgba(168,85,247,0.35)] cursor-pointer'
                        : 'border-[#22C55E] bg-[#22C55E]/[0.08] shadow-[0_0_0_1px_rgba(34,197,94,0.3)] cursor-pointer'
                      : 'border-zinc-800 bg-[#09090B] hover:border-zinc-600 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
                          isSelected && !unavailable
                            ? model.requiredPlan === 'pro'
                              ? 'bg-purple-600 text-white border-purple-500'
                              : 'bg-[#22C55E] text-[#041D0E] border-[#22C55E]'
                            : proLocked
                            ? 'bg-purple-500/15 text-purple-300 border-purple-500/35'
                            : 'bg-zinc-900 text-zinc-200 border-zinc-800'
                        }`}
                      >
                        {proLocked ? <Lock className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm sm:text-base font-bold text-white inline-flex items-center gap-1.5">
                            <span>{formatModelDisplayName(model.id)}</span>
                            {proLocked && <span aria-hidden="true">🔒</span>}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${
                              tierBadge === 'PRO'
                                ? 'border-purple-500/50 bg-purple-500/20 text-purple-200'
                                : 'border-zinc-700 bg-zinc-900 text-zinc-200'
                            }`}
                          >
                            {tierBadge}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              proLocked ? 'text-purple-300' : 'text-[#4ADE80]'
                            }`}
                          >
                            {accessLabel}
                          </span>
                          {!unavailable && (
                            <span className="text-[11px] font-medium text-[#4ADE80]">
                              · Ready
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">
                          {model.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400 tabular-nums pt-0.5">
                          <span>
                            Standard: <strong className="text-zinc-200">{formatQuotaPct(model.standardCostBps)}</strong>
                          </span>
                          <span>
                            Complex: <strong className="text-zinc-200">{formatQuotaPct(model.complexCostBps)}</strong>
                          </span>
                          <span>
                            Context: <strong className="text-zinc-200">{model.contextHistoryLimit} msgs</strong>
                          </span>
                          {latency?.samples > 0 && latency.avgLatencyMs !== null && (
                            <span>Avg {(latency.avgLatencyMs / 1000).toFixed(1)}s</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 flex flex-col items-end gap-1.5">
                      {isSelected && !unavailable ? (
                        <span
                          className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                            model.requiredPlan === 'pro'
                              ? 'bg-purple-600 text-white'
                              : 'bg-[#22C55E] text-[#041D0E]'
                          }`}
                        >
                          <Check className="w-4 h-4 stroke-[2.5]" />
                        </span>
                      ) : proLocked ? (
                        <span className="px-2.5 py-1 rounded-lg bg-purple-500/20 border border-purple-500/45 text-[10px] font-semibold text-purple-200 inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" />
                          Pro
                        </span>
                      ) : null}
                      <span className="text-xs font-mono font-semibold text-white tabular-nums">
                        {bal ? formatQuotaPct(bal.remainingBps) : '100%'}
                      </span>
                    </div>
                  </div>

                  {/* Independent quota bar */}
                  <div className="mt-3 space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                      <div
                        className={`h-full transition-all duration-300 ${
                          model.requiredPlan === 'pro'
                            ? 'bg-purple-500'
                            : isSelected
                            ? 'bg-[#22C55E]'
                            : 'bg-zinc-400'
                        }`}
                        style={{ width: `${pctRemaining}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-zinc-500">
                      <span>{model.separateProQuota ? 'Dedicated Vex Pro pool' : 'Vex Free allowance'}</span>
                      <span className="tabular-nums">
                        {bal ? `${bal.usedPct}`.replace(/\.0$/, '') : '0'}% used
                      </span>
                    </div>
                  </div>

                  {unavailable && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-purple-500/30 bg-[#12101A] px-3 py-2 text-[11px] text-zinc-200">
                      <span className="inline-flex items-center gap-1.5">
                        {proLocked ? (
                          <Crown className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        )}
                        <span>
                          {proLocked
                            ? 'Tap to unlock Vex Pro 👑 (₱100/month) and access this model.'
                            : !model.enabled
                            ? model.statusMessage || 'Temporarily disabled by an administrator.'
                            : 'Model service is temporarily unavailable on the server.'}
                        </span>
                      </span>
                    </div>
                  )}
                </motion.button>
              );
            })
          ) : state.history.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              No model usage history yet. Charged requests and unbilled failures will appear here.
            </div>
          ) : (
            <div className="space-y-2">
              {state.history.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-zinc-800 bg-[#09090B] px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-white">
                        {formatModelDisplayName(entry.modelId)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-300 capitalize">
                        {entry.complexity}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          entry.status === 'charged'
                            ? 'bg-[#22C55E]/15 text-[#4ADE80]'
                            : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                        }`}
                      >
                        {entry.status === 'charged'
                          ? 'Charged'
                          : entry.status === 'refunded'
                          ? 'Refunded'
                          : entry.status === 'blocked'
                          ? 'Blocked (0%)'
                          : 'Failed (0%)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 truncate">
                      {new Date(entry.timestamp).toLocaleString()}
                      {entry.latencyMs ? ` · ${(entry.latencyMs / 1000).toFixed(1)}s` : ''}
                      {entry.note ? ` · ${entry.note}` : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <p className={`font-semibold ${entry.costPct > 0 ? 'text-white' : 'text-zinc-400'}`}>
                      {entry.costPct > 0 ? `-${formatQuotaPct(entry.costBps)}` : '0%'}
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      {formatQuotaPct(entry.balanceAfterBps)} left
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
