import mascotLines from './mascot_lines.json';

export const MASCOT_IDLE_SLEEP_MS = 60_000;
export const MASCOT_BUBBLE_DURATION_MS = 4_000;
export const MASCOT_WAKE_BOUNCE_MS = 400;
export const MASCOT_LONG_PRESS_MS = 700;
export const MASCOT_ASSET_PATH = '/assets/mascot/crust-mini-cute.svg';
export const MASCOT_VISIBLE_STORAGE_KEY = 'crust-ai-show-mascot-v1';
export const MASCOT_PREF_CHANGED_EVENT = 'crust-mascot-pref-changed';

export interface MascotLinesData {
  greetings: readonly string[];
  tips: readonly string[];
}

export const MASCOT_LINES: MascotLinesData = {
  greetings: Array.isArray(mascotLines.greetings) ? mascotLines.greetings : [],
  tips: Array.isArray(mascotLines.tips) ? mascotLines.tips : [],
};

export interface MascotStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getSafeStorage(storage?: MascotStorageLike | null): MascotStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readShowMascotPreference(storage?: MascotStorageLike | null): boolean {
  const target = getSafeStorage(storage);
  if (!target) return false;
  try {
    const raw = target.getItem(MASCOT_VISIBLE_STORAGE_KEY);
    if (raw === 'true' || raw === '1') return true;
    return false;
  } catch {
    return false;
  }
}

export function writeShowMascotPreference(
  show: boolean,
  storage?: MascotStorageLike | null
): boolean {
  const target = getSafeStorage(storage);
  let persisted = false;
  if (target) {
    try {
      target.setItem(MASCOT_VISIBLE_STORAGE_KEY, show ? 'true' : 'false');
      persisted = true;
    } catch {
      persisted = false;
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(MASCOT_PREF_CHANGED_EVENT, { detail: { show } }));
    } catch {
      // Ignore event dispatch failure
    }
  }
  return persisted;
}

export interface MascotTapStepInput {
  isSleeping: boolean;
  needsGreeting: boolean;
  greetingIndex: number;
  tipIndex: number;
  lines?: MascotLinesData;
}

export interface MascotTapStepResult {
  line: string;
  kind: 'greeting' | 'tip';
  nextNeedsGreeting: boolean;
  nextGreetingIndex: number;
  nextTipIndex: number;
}

export function stepMascotLine(input: MascotTapStepInput): MascotTapStepResult {
  const lines = input.lines ?? MASCOT_LINES;
  const greetings = lines.greetings.length > 0 ? lines.greetings : ["Hi! I'm Crust. Need a tip?"];
  const tips = lines.tips.length > 0 ? lines.tips : ['Use short questions for faster answers.'];

  if (input.isSleeping || input.needsGreeting) {
    const idx = ((input.greetingIndex % greetings.length) + greetings.length) % greetings.length;
    return {
      line: greetings[idx],
      kind: 'greeting',
      nextNeedsGreeting: false,
      nextGreetingIndex: (idx + 1) % greetings.length,
      nextTipIndex: input.tipIndex,
    };
  }

  const idx = ((input.tipIndex % tips.length) + tips.length) % tips.length;
  return {
    line: tips[idx],
    kind: 'tip',
    nextNeedsGreeting: false,
    nextGreetingIndex: input.greetingIndex,
    nextTipIndex: (idx + 1) % tips.length,
  };
}
