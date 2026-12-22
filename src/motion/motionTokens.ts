import type { Transition } from 'motion/react';

/**
 * Shared Motion System Tokens (React + motion/react)
 *
 * Tuning note: All spring stiffness, damping, and stagger values below are
 * calibrated starting points. Adjust stiffness for speed (higher = snappier)
 * and damping for settle behavior (lower = more overshoot).
 */

// Starting point: Appearing controls, starter chips, and staggered list items (slight bounce)
export const SPRING_APPEARING: Transition = {
  type: 'spring',
  stiffness: 300,
  damping: 20,
  mass: 0.85,
};

// Starting point: Navigation indicators, liquid tab switch, and modal sheets (no bounce)
export const SPRING_NAVIGATION: Transition = {
  type: 'spring',
  stiffness: 400,
  damping: 30,
  mass: 0.9,
};

// Starting point: Micro-feedback for button presses (scale 0.96 -> 1) and toggles (< 100 ms feel)
export const SPRING_MICRO: Transition = {
  type: 'spring',
  stiffness: 500,
  damping: 25,
  mass: 0.7,
};

// Starting point: Stagger timing between sequential list items (capped at 6 items)
export const STAGGER_ITEM_DELAY_S = 0.03; // 30 ms apart
export const STAGGER_MAX_ITEMS = 6;

// Starting point: Press scale factor
export const PRESS_SCALE = 0.96;

// Starting point: Message arrival word-by-word reveal cadence & soft glow fade
export const MESSAGE_WORD_INTERVAL_MS = 22;
export const MESSAGE_GLOW_DURATION_S = 0.65;

// Accessibility: Reduce Motion replaces all movement with cross-fades <= 150 ms
export const REDUCED_MOTION_TRANSITION: Transition = {
  duration: 0.14,
  ease: 'easeOut',
};

export const INSTANT_TRANSITION: Transition = {
  duration: 0,
};

export const MAX_INTRO_SECONDS = 0.25;

export function getStaggerDelay(index: number): number {
  return Math.min(index, STAGGER_MAX_ITEMS - 1) * STAGGER_ITEM_DELAY_S;
}
