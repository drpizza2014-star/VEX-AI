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
    name: 'Gemini Helium',
    shortLabel: 'Helium',
    engineLabel: 'gemini-helium',
    badge: 'Fastest',
    description:
      'Ultra-fast streaming responses optimized for instant mobile answers and low-latency chat.',
    supportsThinkingMode: true,
    defaultSpeedMode: 'fast',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    shortLabel: 'Gemini',
    engineLabel: 'gemini-4-hydrogen',
    badge: 'Reasoning',
    description:
      'Balanced intelligence and deeper code, analysis, and multi-step reasoning via Gemini 4 Hydrogen.',
    supportsThinkingMode: true,
    defaultSpeedMode: 'balanced',
  },
  {
    id: 'vex-pro',
    name: 'VEX Pro',
    shortLabel: 'VEX Pro',
    engineLabel: 'gpt-4o',
    badge: 'OpenAI',
    description:
      'Optional OpenAI provider available on Budget and Pro accounts when configured on the server.',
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
