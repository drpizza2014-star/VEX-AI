export const TIPS_ENABLED = true;

export const TIP_SECONDS = 8;

export const ROBOT_MASCOT_LABEL = 'VEX AI Tips';

export const WAKE_DURATION_MS = 6000;
export const WAKE_COOLDOWN_MS = 30_000;
export const GREETING_DURATION_MS = 6000;
export const SLEEP_BOB_INTERVAL_MS = 2000;
export const RECENT_QUOTE_HISTORY_SIZE = 5;

export const ROBOT_SPRITE_CONFIG = {
  gridSizePx: 24,
  frameCount: 5,
  sheetWidthPx: 120,
  sheetHeightPx: 24,
  displaySizePx: 48,
  palette: ['#FAFAFA', '#A1A1AA', '#52525B', '#18181B', '#09090B'] as const,
} as const;

export interface GreetingWindowConfig {
  id: string;
  /** Inclusive 24h start hour (0-23) */
  startHour: number;
  /** Inclusive 24h end hour (0-23); wraps midnight if endHour < startHour */
  endHour: number;
  text: string;
}

export const GREETING_FALLBACK_TEXT = 'Hello!';

export const GREETING_SCHEDULE: readonly GreetingWindowConfig[] = [
  { id: 'morning', startHour: 5, endHour: 11, text: 'Good morning!' },
  { id: 'afternoon', startHour: 12, endHour: 16, text: 'Good afternoon!' },
  { id: 'evening', startHour: 17, endHour: 4, text: 'Good evening!' },
];

export const CHAT_TIPS: readonly string[] = [
  'Small steps still move you forward.',
  'Done cleanly beats waiting for perfect.',
  'Start small, test early, and iterate.',
  'One clear question saves three follow-ups.',
  'Clarity comes faster than rush.',
  'Specify the output format for sharper results.',
  'Progress compounds through steady habits.',
  'Fresh perspective starts with a new chat.',
  'Ask why once more when something feels unclear.',
  'Skip the clutter — lead with the goal.',
  'Attach an image to analyze diagrams or text.',
  'Use /prompt to craft reusable instructions.',
  'VEX AI works best with concrete constraints.',
];

const TIPS_HIDDEN_PREFIX = 'crust-ai-tips-hidden:';
const RECENT_QUOTES_PREFIX = 'crust-ai-recent-quotes:';
const inMemoryRecentQuotes = new Map<string, string[]>();

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function getTipsHiddenStorageKey(userId?: string | null): string {
  const normalized = typeof userId === 'string' && userId.trim() ? userId.trim() : 'guest';
  return `${TIPS_HIDDEN_PREFIX}${normalized}`;
}

export function readTipsHiddenPreference(
  userId?: string | null,
  storage?: StorageLike | null
): boolean {
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (!targetStorage) return false;
    return targetStorage.getItem(getTipsHiddenStorageKey(userId)) === '1';
  } catch {
    return false;
  }
}

export function writeTipsHiddenPreference(
  hidden: boolean,
  userId?: string | null,
  storage?: StorageLike | null
): boolean {
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (!targetStorage) return false;
    targetStorage.setItem(getTipsHiddenStorageKey(userId), hidden ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

export function readRecentQuotes(
  userId?: string | null,
  storage?: StorageLike | null
): string[] {
  const key = getTipsHiddenStorageKey(userId).replace(TIPS_HIDDEN_PREFIX, RECENT_QUOTES_PREFIX);
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (targetStorage) {
      const raw = targetStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((q): q is string => typeof q === 'string');
          inMemoryRecentQuotes.set(key, valid.slice(-RECENT_QUOTE_HISTORY_SIZE));
          return valid.slice(-RECENT_QUOTE_HISTORY_SIZE);
        }
      }
    }
  } catch {
    // Fallback cleanly to in-memory history when storage is disabled
  }
  return [...(inMemoryRecentQuotes.get(key) ?? [])];
}

export function writeRecentQuotes(
  quotes: string[],
  userId?: string | null,
  storage?: StorageLike | null
): boolean {
  const key = getTipsHiddenStorageKey(userId).replace(TIPS_HIDDEN_PREFIX, RECENT_QUOTES_PREFIX);
  const trimmed = quotes.slice(-RECENT_QUOTE_HISTORY_SIZE);
  inMemoryRecentQuotes.set(key, trimmed);
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (!targetStorage) return false;
    targetStorage.setItem(key, JSON.stringify(trimmed));
    return true;
  } catch {
    return false;
  }
}

export function clearInMemoryRecentQuotes(): void {
  inMemoryRecentQuotes.clear();
}

export function pickNextRobotQuote(params?: {
  userId?: string | null;
  quotes?: readonly string[];
  recentHistory?: readonly string[];
  storage?: StorageLike | null;
  rng?: () => number;
}): { quote: string; nextHistory: string[] } {
  const pool = params?.quotes && params.quotes.length > 0 ? params.quotes : CHAT_TIPS;
  const history =
    params?.recentHistory !== undefined
      ? [...params.recentHistory].slice(-RECENT_QUOTE_HISTORY_SIZE)
      : readRecentQuotes(params?.userId, params?.storage);

  const recentSet = new Set(history.slice(-RECENT_QUOTE_HISTORY_SIZE));
  const candidates = pool.filter((q) => !recentSet.has(q));
  const selectable = candidates.length > 0 ? candidates : pool;
  const rngFn = params?.rng ?? Math.random;
  const rawRand = rngFn();
  const clamped = Number.isFinite(rawRand) ? Math.min(0.9999999, Math.max(0, rawRand)) : 0;
  const chosen = selectable[Math.floor(clamped * selectable.length)] ?? pool[0];
  const nextHistory = [...history, chosen].slice(-RECENT_QUOTE_HISTORY_SIZE);

  if (params?.recentHistory === undefined) {
    writeRecentQuotes(nextHistory, params?.userId, params?.storage);
  }
  return { quote: chosen, nextHistory };
}

export function getDeviceTimeZone(): string | null {
  try {
    if (typeof Intl === 'undefined' || typeof Intl.DateTimeFormat !== 'function') {
      return null;
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof tz === 'string' && tz.trim().length > 0) {
      return tz.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveLocalHourFromDevice(options?: {
  date?: Date;
  timeZone?: string | null;
}): number | null {
  try {
    const date = options?.date ?? new Date();
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      return null;
    }
    const tz = options?.timeZone !== undefined ? options.timeZone : getDeviceTimeZone();
    if (!tz) {
      return null;
    }
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      hour12: false,
    }).formatToParts(date);
    const hourStr = parts.find((p) => p.type === 'hour')?.value;
    if (!hourStr) return null;
    const hour = Number(hourStr);
    if (!Number.isFinite(hour)) return null;
    return hour === 24 ? 0 : hour;
  } catch {
    return null;
  }
}

function isHourInWindow(hour: number, startHour: number, endHour: number): boolean {
  if (startHour <= endHour) {
    return hour >= startHour && hour <= endHour;
  }
  return hour >= startHour || hour <= endHour;
}

export function resolveTimeGreeting(options?: {
  date?: Date;
  timeZone?: string | null;
  hourOverride?: number | null;
  schedule?: readonly GreetingWindowConfig[];
}): string {
  const hour =
    typeof options?.hourOverride === 'number' &&
    Number.isFinite(options.hourOverride) &&
    options.hourOverride >= 0 &&
    options.hourOverride <= 23
      ? Math.floor(options.hourOverride)
      : resolveLocalHourFromDevice({
          date: options?.date,
          timeZone: options?.timeZone,
        });

  if (hour === null) {
    return GREETING_FALLBACK_TEXT;
  }

  const schedule = options?.schedule ?? GREETING_SCHEDULE;
  for (const win of schedule) {
    if (isHourInWindow(hour, win.startHour, win.endHour)) {
      return win.text;
    }
  }
  return GREETING_FALLBACK_TEXT;
}

export function shouldShowTipsHelper(params: {
  configEnabled?: boolean;
  hiddenByUser: boolean;
  tipsCount?: number;
}): boolean {
  if (!TIPS_ENABLED) return false;
  if (params.configEnabled === false) return false;
  if (params.hiddenByUser) return false;
  const count = params.tipsCount ?? CHAT_TIPS.length;
  return count > 0;
}

export function canWakeRobotFromTap(
  lastQuoteShownAtMs: number | null,
  nowMs: number,
  cooldownMs: number = WAKE_COOLDOWN_MS
): boolean {
  if (lastQuoteShownAtMs === null) return true;
  return nowMs - lastQuoteShownAtMs >= cooldownMs;
}

export function getRobotSpriteDisplayState(params: {
  behaviorState: 'sleeping' | 'awake' | 'greeting';
  animFrameToggle: 0 | 1;
  isPageVisible: boolean;
  reduceMotion: boolean;
}): {
  isAwake: boolean;
  animationsPaused: boolean;
  spriteFrameIndex: number;
} {
  const isAwake = params.behaviorState === 'awake' || params.behaviorState === 'greeting';
  const animationsPaused = params.reduceMotion || !params.isPageVisible;
  const spriteFrameIndex = isAwake
    ? animationsPaused
      ? 2
      : 2 + params.animFrameToggle
    : animationsPaused
    ? 0
    : params.animFrameToggle;
  return { isAwake, animationsPaused, spriteFrameIndex };
}
