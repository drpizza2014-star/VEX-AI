import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useSettings } from '../context/SettingsContext.tsx';
import type { CrustCharter } from '../types/crust.ts';

interface AppSwitcherDropdownProps {
  presets: CrustCharter[];
  activeCharter: CrustCharter;
  onSelectPreset: (presetId: string) => void;
}

export function AppSwitcherDropdown({
  presets,
  activeCharter,
  onSelectPreset,
}: AppSwitcherDropdownProps) {
  const { effectiveMotion } = useSettings();
  const isFullMotion = effectiveMotion === 'full';
  const isInstant = effectiveMotion === 'off';

  const [isOpen, setIsOpen] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();

  const options = presets.some((p) => p.id === activeCharter.id)
    ? presets
    : [...presets, activeCharter];

  const selectedIndex = Math.max(
    0,
    options.findIndex((p) => p.id === activeCharter.id)
  );

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setHoveredId(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        setHoveredId(null);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && focusedIndex >= 0) {
      optionRefs.current[focusedIndex]?.focus();
    }
  }, [isOpen, focusedIndex]);

  const openMenu = (initialIndex = selectedIndex) => {
    setFocusedIndex(initialIndex);
    setHoveredId(options[initialIndex]?.id ?? null);
    setIsOpen(true);
  };

  const closeMenu = (restoreFocus = false) => {
    setIsOpen(false);
    setHoveredId(null);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const handleSelect = (presetId: string) => {
    onSelectPreset(presetId);
    closeMenu(true);
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        openMenu(selectedIndex);
      }
    }
  };

  const handleOptionKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = (idx + 1) % options.length;
      setFocusedIndex(next);
      setHoveredId(options[next].id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = (idx - 1 + options.length) % options.length;
      setFocusedIndex(prev);
      setHoveredId(options[prev].id);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setFocusedIndex(0);
      setHoveredId(options[0].id);
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = options.length - 1;
      setFocusedIndex(last);
      setHoveredId(options[last].id);
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  const activeHighlightId = hoveredId ?? activeCharter.id;

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        id="header-preset-select"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-label={`Active workspace preset: ${activeCharter.presetName}`}
        onClick={() => (isOpen ? closeMenu(false) : openMenu(selectedIndex))}
        onKeyDown={handleTriggerKeyDown}
        className={`switcher-glass group min-h-[40px] max-w-[220px] rounded-full px-3.5 py-1.5 inline-flex items-center justify-between gap-2.5 text-xs font-medium text-[#FFFFFF] cursor-pointer select-none transition-all duration-200 focus-visible:outline-none ${
          isOpen
            ? 'border-[#D98B3A]/80 shadow-[0_0_0_3px_rgba(217,139,58,0.20),0_6px_18px_rgba(217,139,58,0.16)]'
            : 'hover:border-[#D98B3A]/75 hover:shadow-[0_0_0_3px_rgba(217,139,58,0.16),0_4px_14px_rgba(217,139,58,0.12)] focus-visible:border-[#D98B3A]/85 focus-visible:shadow-[0_0_0_3px_rgba(217,139,58,0.22),0_4px_14px_rgba(217,139,58,0.14)]'
        }`}
      >
        <span className="truncate">{activeCharter.presetName}</span>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={
            isInstant
              ? { duration: 0 }
              : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
          }
          className="inline-flex items-center justify-center text-[#E6DDD0]/80 group-hover:text-[#D98B3A] transition-colors duration-200 shrink-0"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </motion.span>
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            id={listboxId}
            role="listbox"
            aria-label="Workspace templates"
            aria-activedescendant={`switcher-option-${activeCharter.id}`}
            initial={
              isInstant
                ? false
                : isFullMotion
                ? { opacity: 0, scale: 0.96, y: 8 }
                : { opacity: 0 }
            }
            animate={
              isFullMotion ? { opacity: 1, scale: 1, y: 0 } : { opacity: 1 }
            }
            exit={
              isInstant
                ? undefined
                : isFullMotion
                ? {
                    opacity: 0,
                    scale: 0.96,
                    y: 8,
                    transition: { duration: 0.15, ease: 'easeIn' },
                  }
                : { opacity: 0, transition: { duration: 0.15 } }
            }
            transition={
              isInstant
                ? { duration: 0 }
                : { duration: 0.2, ease: [0.16, 1, 0.3, 1] }
            }
            className="switcher-glass-menu absolute right-0 top-[calc(100%+8px)] z-50 min-w-[244px] rounded-2xl p-1.5 origin-top-right shadow-[0_16px_40px_-10px_rgba(16,14,12,0.5),0_2px_10px_rgba(16,14,12,0.22)]"
          >
            <div className="space-y-0.5">
              {options.map((preset, idx) => {
                const isSelected = preset.id === activeCharter.id;
                const isHighlighted = activeHighlightId === preset.id;

                return (
                  <motion.button
                    key={preset.id}
                    id={`switcher-option-${preset.id}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    initial={
                      isInstant
                        ? false
                        : isFullMotion
                        ? { opacity: 0, y: 4 }
                        : { opacity: 0 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      isInstant
                        ? { duration: 0 }
                        : {
                            duration: 0.16,
                            delay: isFullMotion ? idx * 0.03 : 0,
                            ease: 'easeOut',
                          }
                    }
                    onMouseEnter={() => setHoveredId(preset.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onFocus={() => setHoveredId(preset.id)}
                    onKeyDown={(e) => handleOptionKeyDown(e, idx)}
                    onClick={() => handleSelect(preset.id)}
                    className={`group relative w-full min-h-[40px] px-3 py-2 rounded-xl text-left text-xs cursor-pointer flex items-center justify-between gap-3 transition-colors duration-150 focus-visible:outline-none ${
                      isSelected
                        ? 'text-[#FFFFFF] font-medium'
                        : 'text-[#E8E2D7] hover:text-[#FFFFFF]'
                    }`}
                  >
                    {isHighlighted && (
                      <motion.span
                        layoutId={
                          isFullMotion ? 'app-switcher-hover-highlight' : undefined
                        }
                        initial={isFullMotion ? undefined : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={
                          isInstant
                            ? { duration: 0 }
                            : { duration: 0.16, ease: 'easeOut' }
                        }
                        aria-hidden="true"
                        className={`absolute inset-0 rounded-xl ${
                          isSelected && hoveredId !== preset.id
                            ? 'bg-[#D98B3A]/16 border border-[#D98B3A]/30'
                            : 'bg-white/[0.09] border border-white/[0.08]'
                        }`}
                      />
                    )}

                    <span
                      className={`relative z-10 truncate transition-transform duration-150 ease-out ${
                        isFullMotion ? 'group-hover:-translate-x-1 group-focus-visible:-translate-x-1' : ''
                      }`}
                    >
                      {preset.presetName}
                    </span>

                    <span className="relative z-10 w-4 h-4 flex items-center justify-center shrink-0">
                      {isSelected && (
                        <Check
                          className="w-3.5 h-3.5 text-[#D98B3A]"
                          strokeWidth={2.4}
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
