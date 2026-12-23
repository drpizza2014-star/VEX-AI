export type AiProviderId = 'helium' | 'gemini' | 'vex-pro';
export type ThinkingSpeedMode = 'fast' | 'balanced' | 'deep';
export type ValidThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface AiProviderPrefs {
  provider: AiProviderId;
  speedMode: ThinkingSpeedMode;
}

export interface AiProviderMeta {
  id: AiProviderId;
  name: string;
  shortLabel: string;
  engineLabel: string;
  badge: string;
  description: string;
  supportsThinkingMode: boolean;
  defaultSpeedMode: ThinkingSpeedMode;
}

export const AI_PROVIDER_PREFS_KEY = 'vex-ai-provider-prefs-v1';
export const AI_PROVIDER_PREFS_CHANGED_EVENT = 'vex-ai-provider-prefs-changed';

export const DEFAULT_AI_PROVIDER_PREFS: AiProviderPrefs = {
  provider: 'helium',
  speedMode: 'fast',
};

export const AI_PROVIDERS: readonly AiProviderMeta[] = [
  {
    id: 'helium',
    name: 'VEX Flash',
    shortLabel: 'VEX Flash',
    engineLabel: 'gemini-helium',
    badge: 'FAST',
    description: 'Ultra-fast responses · Free for everyone.',
    supportsThinkingMode: true,
    defaultSpeedMode: 'fast',
  },
  {
    id: 'gemini',
    name: 'VEX Intelligence',
    shortLabel: 'VEX Intelligence',
    engineLabel: 'gemini-4-hydrogen',
    badge: 'PRO',
    description: 'Advanced reasoning & deep coding · VEX Pro exclusive.',
    supportsThinkingMode: true,
    defaultSpeedMode: 'balanced',
  },
  {
    id: 'vex-pro',
    name: 'VEX Turbo',
    shortLabel: 'VEX Turbo',
    engineLabel: 'gpt-4o',
    badge: 'PRO',
    description: 'Priority high-speed intelligence · VEX Pro exclusive.',
    supportsThinkingMode: false,
    defaultSpeedMode: 'balanced',
  },
] as const;

export const SPEED_MODE_OPTIONS: ReadonlyArray<{
  id: ThinkingSpeedMode;
  label: string;
  description: string;
}> = [
  {
    id: 'fast',
    label: 'Fast',
    description: 'Lowest latency for quick mobile replies.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Solid reasoning with responsive streaming.',
  },
  {
    id: 'deep',
    label: 'Deep',
    description: 'Thorough analysis for code and complex questions.',
  },
] as const;

export function normalizeAiProviderId(value: unknown): AiProviderId {
  if (value === 'gemini' || value === 'helium' || value === 'vex-pro') {
    return value;
  }
  return 'helium';
}

export function normalizeThinkingSpeedMode(value: unknown): ThinkingSpeedMode {
  if (value === 'fast' || value === 'balanced' || value === 'deep') {
    return value;
  }
  return 'fast';
}

export function getAiProviderMeta(id: AiProviderId): AiProviderMeta {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0];
}

export function resolveThinkingLevelForProvider(
  provider: 'helium' | 'gemini',
  speedMode: ThinkingSpeedMode
): ValidThinkingLevel {
  if (provider === 'helium') {
    if (speedMode === 'deep') return 'high';
    if (speedMode === 'balanced') return 'medium';
    return 'minimal';
  }
  // gemini-4-hydrogen does not support 'minimal'
  if (speedMode === 'deep') return 'high';
  if (speedMode === 'balanced') return 'medium';
  return 'low';
}

export function readAiProviderPrefs(): AiProviderPrefs {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_AI_PROVIDER_PREFS };
  }
  try {
    const raw = window.localStorage.getItem(AI_PROVIDER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_AI_PROVIDER_PREFS };
    const parsed = JSON.parse(raw) as Partial<AiProviderPrefs>;
    return {
      provider: normalizeAiProviderId(parsed.provider),
      speedMode: normalizeThinkingSpeedMode(parsed.speedMode),
    };
  } catch {
    return { ...DEFAULT_AI_PROVIDER_PREFS };
  }
}

export function writeAiProviderPrefs(prefs: AiProviderPrefs): void {
  if (typeof window === 'undefined') return;
  const normalized: AiProviderPrefs = {
    provider: normalizeAiProviderId(prefs.provider),
    speedMode: normalizeThinkingSpeedMode(prefs.speedMode),
  };
  try {
    window.localStorage.setItem(AI_PROVIDER_PREFS_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota or private browsing errors
  }
  try {
    window.dispatchEvent(
      new CustomEvent<AiProviderPrefs>(AI_PROVIDER_PREFS_CHANGED_EVENT, {
        detail: normalized,
      })
    );
  } catch {
    // Ignore event errors
  }
}
