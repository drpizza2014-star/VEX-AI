export type Video3DDuration = 5 | 10 | 15;
export type Video3DAspect = '16:9' | '9:16' | '1:1';
export type Video3DQuality = 'draft' | '720p' | '1080p';

export type Video3DJobStatus =
  | 'idle'
  | 'analyzing'
  | 'cached'
  | 'generating'
  | 'rendering'
  | 'completed'
  | 'cancelled'
  | 'failed'
  | 'fallback';

export type Video3DErrorCode =
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMIT'
  | 'API_UNAVAILABLE'
  | 'TIMEOUT'
  | 'DUPLICATE_IN_FLIGHT'
  | 'SAFETY_BLOCKED'
  | 'ABORTED'
  | 'INVALID_RESPONSE'
  | 'UNKNOWN';

export interface Video3DSceneBeat {
  index: number;
  title: string;
  startSec: number;
  endSec: number;
  description: string;
  cameraDirection: string;
}

export interface Video3DScenePlan {
  mainSubject: string;
  environment: string;
  characters: string[];
  actions: string[];
  cameraAngles: string[];
  cameraMovements: string[];
  lighting: string[];
  visualStyle: string;
  transitions: string[];
  durationSec: Video3DDuration;
  resolution: '480p' | '720p' | '1080p';
  isLongPrompt: boolean;
  beats: Video3DSceneBeat[];
}

export interface Video3DSceneSpec {
  id: string;
  title: string;
  summary: string;
  code: string;
  prompt: string;
  updatedAt: string;
  source?: 'cloud' | 'cache' | 'local-preset' | 'local-edit';
  cacheKey?: string;
  scenePlan?: Video3DScenePlan;
}

export interface Video3DHistoryEntry {
  role: 'user' | 'assistant';
  content: string;
}

export interface Video3DRenderResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
  sizeBytes: number;
  durationSec: number;
  filename: string;
  quality: Video3DQuality;
  width: number;
  height: number;
}

export interface Video3DRenderTierConfig {
  quality: Video3DQuality;
  label: string;
  shortLabel: string;
  fps: number;
  videoBitsPerSecond: number;
  enableAntialias: boolean;
  enableShadows: boolean;
  description: string;
}

export interface Video3DUsageStats {
  totalRequests: number;
  successfulGenerations: number;
  failedGenerations: number;
  cacheHits: number;
  quotaBlocked: number;
  estimatedTokensUsed: number;
  dailyRequests: number;
  dailyResetDate: string;
  lastErrorCode?: Video3DErrorCode | null;
  lastGenerationMs?: number | null;
  lastTokenSource?: 'provider' | 'estimated' | null;
}

export interface Video3DQuotaInfo {
  dailyQuota: number;
  hardDailyCap: number;
  dailyUsed: number;
  remaining: number;
  apiConfigured: boolean;
  resetDate: string;
  // Server-enforced account quota & Pro subscription fields
  plan: 'free' | 'pro';
  isProActive: boolean;
  authenticated: boolean;
  accountScope: 'account' | 'guest';
  dailyLimitTokens: number;
  tokensUsedToday: number;
  tokensRemaining: number;
  isExhausted: boolean;
  resetTimezone: 'UTC+8';
  nextResetAtIso: string;
  nextResetDisplay: string;
  proMonthlyPricePhp: number;
  proDailyQuotaLimit: number;
  subscriptionStatus?: string | null;
  subscriptionRenewsAt?: string | null;
}

export interface Video3DTokenUsage {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  source: 'provider' | 'estimated';
}

export interface Video3DCacheEntry {
  cacheKey: string;
  scene: Video3DSceneSpec;
  savedAt: string;
  hitCount: number;
}

export interface Video3DSavedProject {
  id: string;
  scene: Video3DSceneSpec;
  aspect: Video3DAspect;
  duration: Video3DDuration;
  quality: Video3DQuality;
  savedAt: string;
}

export interface Video3DActiveJobSnapshot {
  id: string;
  prompt: string;
  startedAt: string;
  mode: 'generate' | 'edit' | 'fix' | 'render';
  quality: Video3DQuality;
  aspect: Video3DAspect;
  duration: Video3DDuration;
}

export interface Video3DPromptAnalysis {
  normalizedPrompt: string;
  cacheKey: string;
  wordCount: number;
  complexity: 'simple' | 'moderate' | 'complex';
  estimatedTokens: number;
  isUnchangedFromCurrent: boolean;
  warnings: string[];
}

export const THREEJS_PINNED_VERSION = '0.170.0';

export function getVideo3DDimensions(
  aspect: Video3DAspect,
  quality: Video3DQuality
): { width: number; height: number } {
  const base = quality === '1080p' ? 1080 : quality === 'draft' ? 480 : 720;
  const wide = quality === '1080p' ? 1920 : quality === 'draft' ? 854 : 1280;
  switch (aspect) {
    case '9:16':
      return { width: base, height: wide };
    case '1:1':
      return { width: base, height: base };
    case '16:9':
    default:
      return { width: wide, height: base };
  }
}

export function getRenderTierConfig(quality: Video3DQuality): Video3DRenderTierConfig {
  switch (quality) {
    case 'draft':
      return {
        quality: 'draft',
        label: 'Draft (480p)',
        shortLabel: 'Draft',
        fps: 24,
        videoBitsPerSecond: 1_200_000,
        enableAntialias: false,
        enableShadows: false,
        description: 'Fast low-res preview, shadows and antialiasing off',
      };
    case '1080p':
      return {
        quality: '1080p',
        label: 'High (1080p)',
        shortLabel: 'High',
        fps: 30,
        videoBitsPerSecond: 5_000_000,
        enableAntialias: true,
        enableShadows: true,
        description: 'Full HD export with shadows and antialiasing (GPU)',
      };
    case '720p':
    default:
      return {
        quality: '720p',
        label: 'Standard (720p)',
        shortLabel: 'Standard',
        fps: 30,
        videoBitsPerSecond: 2_800_000,
        enableAntialias: true,
        enableShadows: true,
        description: 'Balanced HD quality and render speed',
      };
  }
}
