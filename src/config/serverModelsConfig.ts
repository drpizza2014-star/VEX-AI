import type { AccountPlan, CrustModelId } from '../types/crust.ts';
import { BUDGET_MAX_TOKENS, FREE_MAX_TOKENS } from './answerQualityConfig.ts';

/**
 * Server-only provider model mapping and per-user budget token cap.
 * Never import this file from frontend React components.
 * API keys are read exclusively on the server from process.env.GEMINI_API_KEY
 * and process.env.OPENAI_API_KEY.
 */

// Single config value for the default free-tier Gemini model ID.
// Switch models in one place here (or set GEMINI_MODEL_ID in server env vars).
export const DEFAULT_FREE_GEMINI_MODEL_ID =
  process.env.GEMINI_MODEL_ID?.trim() || 'gemini-3.5-flash-lite';

// Free-tier Gemini keys have zero quota for live Google Search grounding on gemini-3.5-flash-lite.
// Set ENABLE_GOOGLE_SEARCH_GROUNDING=true when using a billing-enabled Gemini API key.
export const ENABLE_GOOGLE_SEARCH_GROUNDING =
  process.env.ENABLE_GOOGLE_SEARCH_GROUNDING?.trim().toLowerCase() === 'true';

// Fast model for everyday Free plan questions (keeps latency low).
export const FREE_PROVIDER_MODEL_ID =
  process.env.GEMINI_FREE_MODEL_ID?.trim() || DEFAULT_FREE_GEMINI_MODEL_ID;

// Stronger reasoning model for hard questions (math, multi-step logic, code, or long analysis).
export const STRONG_PROVIDER_MODEL_ID =
  process.env.GEMINI_STRONG_MODEL_ID?.trim() || DEFAULT_FREE_GEMINI_MODEL_ID;

// VEX Code AI File Editor model ID (server-only).
export const CODE_EDITOR_MODEL_ID =
  process.env.GEMINI_CODE_MODEL_ID?.trim() || DEFAULT_FREE_GEMINI_MODEL_ID;

// Stronger OpenAI model ID for "Crust Nova (Budget plan)".
// Change this constant (or set OPENAI_BUDGET_MODEL_ID in Secrets) to switch OpenAI model IDs.
export const BUDGET_PROVIDER_MODEL_ID =
  process.env.OPENAI_BUDGET_MODEL_ID?.trim() || 'gpt-4o';

// General image generation model ID (server-only).
export const IMAGE_MODEL_ID =
  process.env.GEMINI_IMAGE_MODEL_ID?.trim() || 'gemini-3.1-flash-lite-image';

// Dedicated multimodal vision Q&A model ID (server-only, never used on text-only turns).
export const PHOTO_VISION_MODEL_ID =
  process.env.GEMINI_VISION_MODEL_ID?.trim() || DEFAULT_FREE_GEMINI_MODEL_ID;

// Dedicated 60-second timeouts for image generation and photo vision questions.
export const IMAGE_GENERATION_TIMEOUT_MS = 60_000;
export const PHOTO_VISION_TIMEOUT_MS = 60_000;

// Conservative per-user total token cap across Crust Nova (Budget plan) requests.
// Change this constant (or set BUDGET_PER_USER_TOKEN_CAP in env) to adjust the per-user cap.
export const BUDGET_PER_USER_TOKEN_CAP = (() => {
  const raw = Number(process.env.BUDGET_PER_USER_TOKEN_CAP);
  if (Number.isFinite(raw) && Number.isInteger(raw) && raw >= 100) {
    return raw;
  }
  return 50_000;
})();

// Output token cap for Free plan replies (FREE_MAX_TOKENS / MAX_FREE_TOKENS).
export const MAX_FREE_TOKENS = FREE_MAX_TOKENS;

// Request timeout in seconds for Free plan replies (TIMEOUT_SECONDS).
export const FREE_TIMEOUT_SECONDS = (() => {
  const raw = Number(process.env.FREE_TIMEOUT_SECONDS ?? process.env.TIMEOUT_SECONDS);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 60) {
    return Math.round(raw);
  }
  return 15;
})();

// Daily image generation limits by plan & separate token cost per generated image.
export const FREE_IMAGES_PER_DAY = (() => {
  const raw = Number(process.env.FREE_IMAGES_PER_DAY);
  if (Number.isFinite(raw) && Number.isInteger(raw) && raw >= 1) {
    return raw;
  }
  return 3;
})();

export const PAID_IMAGES_PER_DAY = (() => {
  const raw = Number(process.env.PAID_IMAGES_PER_DAY);
  if (Number.isFinite(raw) && Number.isInteger(raw) && raw >= 1) {
    return raw;
  }
  return 25;
})();

export const IMAGE_GENERATION_TOKEN_COST = (() => {
  const raw = Number(process.env.IMAGE_GENERATION_TOKEN_COST);
  if (Number.isFinite(raw) && Number.isInteger(raw) && raw >= 100) {
    return raw;
  }
  return 2500;
})();

export const FREE_MAX_OUTPUT_TOKENS = FREE_MAX_TOKENS;
export const BUDGET_MAX_OUTPUT_TOKENS = BUDGET_MAX_TOKENS;

export interface ServerModelEntry {
  crustModelId: CrustModelId;
  provider: 'gemini' | 'openai';
  modelId: string;
  strongModelId: string;
  apiKeyEnv: 'GEMINI_API_KEY' | 'OPENAI_API_KEY';
  minPlan: AccountPlan;
  maxOutputTokens: number;
}

export const SERVER_MODELS_CONFIG: Record<CrustModelId, ServerModelEntry> = {
  'crust-nova-free': {
    crustModelId: 'crust-nova-free',
    provider: 'gemini',
    modelId: FREE_PROVIDER_MODEL_ID,
    strongModelId: STRONG_PROVIDER_MODEL_ID,
    apiKeyEnv: 'GEMINI_API_KEY',
    minPlan: 'free',
    maxOutputTokens: FREE_MAX_OUTPUT_TOKENS,
  },
  'crust-nova-budget': {
    crustModelId: 'crust-nova-budget',
    provider: 'openai',
    modelId: BUDGET_PROVIDER_MODEL_ID,
    strongModelId: STRONG_PROVIDER_MODEL_ID,
    apiKeyEnv: 'OPENAI_API_KEY',
    minPlan: 'budget',
    maxOutputTokens: BUDGET_MAX_OUTPUT_TOKENS,
  },
};

export function selectGeminiModelForQuestion(params: {
  selectedModelId: CrustModelId;
  isHardQuestion: boolean;
  needsSearch?: boolean;
  hasVisionPhotos?: boolean;
}): string {
  if (params.hasVisionPhotos) {
    return PHOTO_VISION_MODEL_ID;
  }
  if (params.isHardQuestion) {
    return STRONG_PROVIDER_MODEL_ID;
  }
  return FREE_PROVIDER_MODEL_ID;
}

const PLAN_RANK: Record<AccountPlan, number> = {
  free: 0,
  budget: 1,
  pro: 2,
};

export function normalizeAccountPlan(value: unknown): AccountPlan {
  if (value === 'budget' || value === 'pro') return value;
  return 'free';
}

export function normalizeCrustModelId(value: unknown): CrustModelId {
  if (value === 'crust-nova-budget') return 'crust-nova-budget';
  return 'crust-nova-free';
}

export function isValidCrustModelId(value: unknown): value is CrustModelId {
  return value === 'crust-nova-free' || value === 'crust-nova-budget';
}

export function canAccessPlanTier(
  userPlan: AccountPlan,
  requiredPlan: AccountPlan
): boolean {
  return PLAN_RANK[userPlan] >= PLAN_RANK[requiredPlan];
}
