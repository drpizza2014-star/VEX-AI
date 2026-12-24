import type {
  AccountPlan,
  BakeryRuntimeConfig,
  CrustModelId,
  CrustModelOption,
  LanguageMode,
  PublicBakeryConfig,
  ReplyLengthMode,
} from '../types/crust.ts';
import {
  IMAGE_GENERATION_ENABLED,
  MAX_PHOTO_MB,
  MAX_PHOTOS_PER_MESSAGE,
  PHOTO_UPLOAD_ENABLED,
} from './mediaConfig.ts';
import { TIPS_ENABLED } from './tipsConfig.ts';

export const DEFAULT_BAKERY_CONFIG: BakeryRuntimeConfig = {
  BAKERY_NAME: 'VEX AI',
  ASSISTANT_NAME: 'VEX AI',
  ASSISTANT_TAGLINE: 'Your AI. Your intelligence. Your VEX.',
  GREETING: "Your AI. Your intelligence. Your VEX.",
  LANGUAGE_MODE: 'auto',
  REPLY_LENGTH: 'short',
  SEARCH_ENABLED: true,
  TIP_CARD_ENABLED: true,
  TIP_NUMBER: '0997 450 5292',
  TIP_QR_URL: '',
  PREORDER_ENABLED: true,
  LARGE_ORDER_THRESHOLD: 20,
  SHOW_TODAY_UPDATE: true,
  TODAY_SPECIALS: '',
  TODAY_SOLD_OUT: '',
  ALLERGEN_INFO:
    'Prepared in a shared stone-deck kitchen that handles wheat and sesame (not celiac-safe).',
  PERSIST_CUSTOMER_MEMORY: false,
  MAIN_PHONE: '(503) 555-0148',
  ORDER_EMAIL: 'orders@hearthandcrust.example',
  TIMEZONE: 'Asia/Manila',
  ADDRESS: '418 Alder Street, Portland, OR 97205',
  MODEL_FAST: 'crust-nova-free',
  MODEL_FULL: 'crust-nova-free',
  MAX_OUTPUT_TOKENS: 300,
  HISTORY_MESSAGES: 8,
  DAILY_TOKEN_LIMIT: 100000,
  TOKEN_WARNING_AT: 90000,
  EXPORT_DESTINATION: '',
  SHOW_TYPING_INDICATOR: true,
  TIPS_ENABLED,
  STAFF_PIN: '',
};

export const DAILY_TOKEN_LIMIT = 100000;
export const FREE_MODEL_ID = 'crust-nova-free';
export const FREE_MODEL_DISPLAY_NAME = 'VEX Flash';
export const LEGACY_FREE_MODEL_ID = 'crust-nova-legacy';

export const IMAGE_REQUEST_KEYWORDS = [
  'generate an image',
  'generate image',
  'create an image',
  'create image',
  'make a picture',
  'make an image',
  'draw a picture',
  'draw me',
  'draw ',
  'sketch ',
  'paint ',
  'illustrate ',
  'create a logo',
  'design a logo',
  'make a logo',
  'picture of',
  'image of',
  'photo of',
] as const;

export const IMAGE_AMBIGUOUS_QUESTION =
  'What subject, style, or details would you like me to include in the image?';

export function detectImageRequest(rawText: string): {
  isImageRequest: boolean;
  isAmbiguous: boolean;
  matchedKeyword?: string;
  promptText: string;
  clarificationQuestion?: string;
} {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('/')) {
    return { isImageRequest: false, isAmbiguous: false, promptText: trimmed };
  }

  const lower = trimmed.toLowerCase();
  // Keep prompt-writing requests routed to Prompt Maker / Auto-Prompt instead of generating an image directly
  if (
    /\b(write|create|make|generate|draft)\b[\w\s]{0,18}\bprompt\b/i.test(lower)
  ) {
    return { isImageRequest: false, isAmbiguous: false, promptText: trimmed };
  }

  const normalizedForTrigger = lower.replace(/^(please|can you|could you|would you|hey|hi)\s+/i, '');
  let matchedKeyword: string | undefined;

  for (const kw of IMAGE_REQUEST_KEYWORDS) {
    const trimmedKw = kw.trim();
    const pattern = kw.endsWith(' ')
      ? new RegExp(`(?:^|\\s)${trimmedKw}\\b`, 'i')
      : new RegExp(`\\b${trimmedKw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (pattern.test(normalizedForTrigger)) {
      matchedKeyword = trimmedKw;
      break;
    }
  }

  // Also allow bare "draw" or "sketch" with nothing else
  if (!matchedKeyword && /^(draw|sketch|paint|illustrate)[.!?]*$/i.test(normalizedForTrigger)) {
    matchedKeyword = normalizedForTrigger.replace(/[.!?]+$/, '');
  }

  if (!matchedKeyword) {
    return { isImageRequest: false, isAmbiguous: false, promptText: trimmed };
  }

  let remainder = normalizedForTrigger
    .replace(new RegExp(`^.*\\b${matchedKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), '')
    .replace(/^\s*(of|for me|for us|me|us|an?|the|some)\b\s*/gi, '')
    .replace(/[.!?]+$/g, '')
    .trim();

  // Strip trailing generic fillers if that's all there is
  remainder = remainder
    .replace(/^(something|anything|stuff|things|it|one|this|that)(\s+(cool|nice|random|for me|please))?$/i, '')
    .trim();

  const isAmbiguous = remainder.length < 3;
  return {
    isImageRequest: true,
    isAmbiguous,
    matchedKeyword,
    promptText: trimmed,
    ...(isAmbiguous ? { clarificationQuestion: IMAGE_AMBIGUOUS_QUESTION } : {}),
  };
}

export const CRUST_MODEL_OPTIONS: CrustModelOption[] = [
  {
    id: 'crust-nova-free',
    name: 'VEX Core',
    badge: 'Free',
    headerLabel: 'VEX Core',
    description: 'Fast everyday reasoning, coding, and quick answers.',
    requiredPlan: 'free',
  },
  {
    id: 'crust-nova-budget',
    name: 'VEX Turbo',
    badge: 'PRO',
    headerLabel: 'VEX Turbo',
    description: 'Premium intelligence · Pro exclusive.',
    requiredPlan: 'pro',
  },
];

export const BUDGET_UPGRADE_REQUIRED_MESSAGE =
  'Active verified VEX Pro subscription (₱200/month) required for VEX Intelligence and VEX Turbo.';

export function hasPlanAccess(
  userPlan: AccountPlan | undefined,
  requiredPlan: AccountPlan
): boolean {
  const rank: Record<AccountPlan, number> = { free: 0, budget: 1, pro: 2 };
  const current = userPlan === 'budget' || userPlan === 'pro' ? userPlan : 'free';
  return rank[current] >= rank[requiredPlan];
}

export function getCrustModelOption(modelId?: CrustModelId | string | null): CrustModelOption {
  return (
    CRUST_MODEL_OPTIONS.find((opt) => opt.id === modelId) ?? CRUST_MODEL_OPTIONS[0]
  );
}

export function normalizeFreeModelId(model?: string | null): string {
  const trimmed = typeof model === 'string' ? model.trim() : '';
  if (!trimmed || trimmed === LEGACY_FREE_MODEL_ID || /^(gemini|gpt|openai)-/i.test(trimmed)) {
    return FREE_MODEL_ID;
  }
  return trimmed;
}

export function isValidTime24(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

export const ALLOWED_LANGUAGE_MODES: LanguageMode[] = ['auto', 'english', 'taglish'];
export const ALLOWED_REPLY_LENGTHS: ReplyLengthMode[] = ['short', 'medium', 'long'];

export type ConfigFieldErrors = Partial<Record<keyof BakeryRuntimeConfig, string>>;

export function toPublicBakeryConfig(config: BakeryRuntimeConfig): PublicBakeryConfig {
  const { STAFF_PIN: _pin, EXPORT_DESTINATION: _exportDest, ...publicConfig } = config;
  return {
    ...publicConfig,
    IMAGE_GENERATION_ENABLED,
    PHOTO_UPLOAD_ENABLED,
    MAX_PHOTO_MB,
    MAX_PHOTOS_PER_MESSAGE,
    TIPS_ENABLED: TIPS_ENABLED && config.TIPS_ENABLED !== false,
  };
}

export function isValidPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || !/^[+\d\s().-]{7,25}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function isValidEmail(value: string): boolean {
  const trimmed = value.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

export function isValidTipQrUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return false;
  return (
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  );
}

export function isValidExportDestination(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return false;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    try {
      new URL(trimmed);
      return true;
    } catch {
      return false;
    }
  }
  // Allow relative subfolder name inside server exports dir (no .. traversal)
  return !trimmed.includes('..') && !trimmed.startsWith('/') && /^[a-zA-Z0-9._/-]{1,120}$/.test(trimmed);
}

export function validateBakeryConfig(
  candidate: Partial<BakeryRuntimeConfig>,
  fallback: BakeryRuntimeConfig = DEFAULT_BAKERY_CONFIG
): {
  valid: boolean;
  errors: ConfigFieldErrors;
  sanitized: BakeryRuntimeConfig;
} {
  const errors: ConfigFieldErrors = {};
  const merged = { ...fallback, ...candidate };

  const checkNonEmpty = (key: keyof BakeryRuntimeConfig, label: string): string => {
    const raw = merged[key];
    const str = typeof raw === 'string' ? raw.trim() : '';
    if (!str) {
      errors[key] = `${label} cannot be empty.`;
      return String(fallback[key]);
    }
    return str;
  };

  const checkPositiveInt = (
    key:
      | 'LARGE_ORDER_THRESHOLD'
      | 'MAX_OUTPUT_TOKENS'
      | 'HISTORY_MESSAGES'
      | 'DAILY_TOKEN_LIMIT'
      | 'TOKEN_WARNING_AT',
    label: string,
    max?: number
  ): number => {
    const num = Number(merged[key]);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
      errors[key] = `${label} must be a positive whole number.`;
      return fallback[key];
    }
    if (max && num > max) {
      errors[key] = `${label} must be ${max} or less.`;
      return fallback[key];
    }
    return num;
  };

  const BAKERY_NAME = checkNonEmpty('BAKERY_NAME', 'Bakery name');
  const ASSISTANT_NAME = checkNonEmpty('ASSISTANT_NAME', 'Assistant name');
  const ASSISTANT_TAGLINE =
    typeof merged.ASSISTANT_TAGLINE === 'string' ? merged.ASSISTANT_TAGLINE.trim() : '';
  const GREETING = checkNonEmpty('GREETING', 'Greeting');
  const MODEL_FAST = checkNonEmpty('MODEL_FAST', 'Fast model');
  const MODEL_FULL = checkNonEmpty('MODEL_FULL', 'Full model');

  let LANGUAGE_MODE: LanguageMode = fallback.LANGUAGE_MODE;
  if (ALLOWED_LANGUAGE_MODES.includes(merged.LANGUAGE_MODE as LanguageMode)) {
    LANGUAGE_MODE = merged.LANGUAGE_MODE as LanguageMode;
  } else {
    errors.LANGUAGE_MODE = 'Language mode must be auto, english, or taglish.';
  }

  let REPLY_LENGTH: ReplyLengthMode = fallback.REPLY_LENGTH;
  if (ALLOWED_REPLY_LENGTHS.includes(merged.REPLY_LENGTH as ReplyLengthMode)) {
    REPLY_LENGTH = merged.REPLY_LENGTH as ReplyLengthMode;
  } else {
    errors.REPLY_LENGTH = 'Reply length must be short, medium, or long.';
  }

  let MAIN_PHONE = fallback.MAIN_PHONE;
  if (typeof merged.MAIN_PHONE === 'string' && isValidPhone(merged.MAIN_PHONE)) {
    MAIN_PHONE = merged.MAIN_PHONE.trim();
  } else {
    errors.MAIN_PHONE = 'Enter a valid phone number (at least 7 digits).';
  }

  let ORDER_EMAIL = fallback.ORDER_EMAIL;
  if (typeof merged.ORDER_EMAIL === 'string' && isValidEmail(merged.ORDER_EMAIL)) {
    ORDER_EMAIL = merged.ORDER_EMAIL.trim();
  } else {
    errors.ORDER_EMAIL = 'Enter a valid email address.';
  }

  const TIP_CARD_ENABLED = Boolean(merged.TIP_CARD_ENABLED);
  let TIP_NUMBER = fallback.TIP_NUMBER;
  if (typeof merged.TIP_NUMBER === 'string' && isValidPhone(merged.TIP_NUMBER)) {
    TIP_NUMBER = merged.TIP_NUMBER.trim();
  } else if (!TIP_CARD_ENABLED && typeof merged.TIP_NUMBER === 'string' && !merged.TIP_NUMBER.trim()) {
    TIP_NUMBER = '';
  } else {
    errors.TIP_NUMBER = 'Enter a valid GCash / tip phone number.';
  }

  let TIP_QR_URL = fallback.TIP_QR_URL;
  const rawQr = typeof merged.TIP_QR_URL === 'string' ? merged.TIP_QR_URL.trim() : '';
  if (isValidTipQrUrl(rawQr)) {
    TIP_QR_URL = rawQr;
  } else {
    errors.TIP_QR_URL = 'Enter an image URL (https://...) or path (/...).';
  }

  let EXPORT_DESTINATION = fallback.EXPORT_DESTINATION;
  const rawExportDest =
    typeof merged.EXPORT_DESTINATION === 'string' ? merged.EXPORT_DESTINATION.trim() : '';
  if (isValidExportDestination(rawExportDest)) {
    EXPORT_DESTINATION = rawExportDest;
  } else {
    errors.EXPORT_DESTINATION =
      'Enter an https:// Drive/folder link or a relative subfolder name (e.g., daily-exports).';
  }

  let STAFF_PIN = '';
  const rawPin = typeof merged.STAFF_PIN === 'string' ? merged.STAFF_PIN.trim() : '';
  if (rawPin) {
    if (rawPin.length >= 4 && rawPin.length <= 24) {
      STAFF_PIN = rawPin;
    } else {
      errors.STAFF_PIN = 'Staff PIN must be 4 to 24 characters.';
    }
  }

  const LARGE_ORDER_THRESHOLD = checkPositiveInt(
    'LARGE_ORDER_THRESHOLD',
    'Large order threshold',
    5000
  );
  const MAX_OUTPUT_TOKENS = checkPositiveInt('MAX_OUTPUT_TOKENS', 'Max output tokens', 4096);
  const HISTORY_MESSAGES = checkPositiveInt('HISTORY_MESSAGES', 'History messages', 50);
  const DAILY_TOKEN_LIMIT_VAL = checkPositiveInt('DAILY_TOKEN_LIMIT', 'Daily token limit', 10000000);
  let TOKEN_WARNING_AT = checkPositiveInt('TOKEN_WARNING_AT', 'Token warning threshold', 10000000);
  if (TOKEN_WARNING_AT > DAILY_TOKEN_LIMIT_VAL) {
    errors.TOKEN_WARNING_AT = 'Warning threshold cannot exceed the daily token limit.';
    TOKEN_WARNING_AT = Math.min(fallback.TOKEN_WARNING_AT, DAILY_TOKEN_LIMIT_VAL);
  }

  const sanitized: BakeryRuntimeConfig = {
    BAKERY_NAME,
    ASSISTANT_NAME,
    ASSISTANT_TAGLINE,
    GREETING,
    LANGUAGE_MODE,
    REPLY_LENGTH,
    SEARCH_ENABLED: Boolean(merged.SEARCH_ENABLED),
    TIP_CARD_ENABLED,
    TIP_NUMBER,
    TIP_QR_URL,
    PREORDER_ENABLED: Boolean(merged.PREORDER_ENABLED),
    LARGE_ORDER_THRESHOLD,
    SHOW_TODAY_UPDATE: Boolean(merged.SHOW_TODAY_UPDATE),
    TODAY_SPECIALS: typeof merged.TODAY_SPECIALS === 'string' ? merged.TODAY_SPECIALS.trim() : '',
    TODAY_SOLD_OUT: typeof merged.TODAY_SOLD_OUT === 'string' ? merged.TODAY_SOLD_OUT.trim() : '',
    ALLERGEN_INFO: typeof merged.ALLERGEN_INFO === 'string' ? merged.ALLERGEN_INFO.trim() : '',
    PERSIST_CUSTOMER_MEMORY: Boolean(merged.PERSIST_CUSTOMER_MEMORY),
    MAIN_PHONE,
    ORDER_EMAIL,
    TIMEZONE:
      typeof merged.TIMEZONE === 'string' && merged.TIMEZONE.trim()
        ? merged.TIMEZONE.trim()
        : 'Asia/Manila',
    ADDRESS: typeof merged.ADDRESS === 'string' ? merged.ADDRESS.trim() : '',
    MODEL_FAST,
    MODEL_FULL,
    MAX_OUTPUT_TOKENS,
    HISTORY_MESSAGES,
    DAILY_TOKEN_LIMIT: DAILY_TOKEN_LIMIT_VAL,
    TOKEN_WARNING_AT,
    EXPORT_DESTINATION,
    SHOW_TYPING_INDICATOR: Boolean(merged.SHOW_TYPING_INDICATOR),
    TIPS_ENABLED: typeof merged.TIPS_ENABLED === 'boolean' ? merged.TIPS_ENABLED : fallback.TIPS_ENABLED ?? true,
    STAFF_PIN,
  };

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized,
  };
}
