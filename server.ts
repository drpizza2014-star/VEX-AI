import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import sharp from 'sharp';
import type {
  AccountBalanceRow,
  AccountPlan,
  AdminTokenStatus,
  AuthUser,
  BakeryRuntimeConfig,
  ChatMessage,
  ChatPhotoAttachment,
  ChatThread,
  CredentialExpiryNotice,
  CrustCharter,
  CrustModelId,
  DailyExportStatus,
  DailyMetrics,
  DailySnapshot,
  DailyStatusCheckReport,
  DirectMessage,
  ExportFailureEntry,
  FailureLogEntry,
  FeedbackEntry,
  FeedbackRating,
  FriendProfileSummary,
  FriendRelationshipView,
  FriendRequestPolicy,
  FriendRequestStatus,
  HeldBonusGrantItem,
  HourlyGrantSummary,
  ImageQuotaInfo,
  InAppNotification,
  LockEventEntry,
  MonthlyBudgetStatus,
  NotificationKind,
  NotificationSettings,
  OpsHealthSummary,
  PreOrderRecord,
  PreOrderStatus,
  PrivacySettings,
  QuestionTopic,
  ScheduledJobName,
  ScheduledJobRunEntry,
  SourceLink,
  StaffRole,
  StorageHealthState,
  SubscriptionStatus,
  TokenBalanceInfo,
  TokenBonusStatus,
  TokenLedgerEntry,
  TokenLedgerEventType,
  TokenManagementSettings,
  TokenResetAttemptEntry,
  TokenResetJob,
  TokenResetPreview,
  TokenResetSchedule,
  TokenResetScope,
  TokenResetSummary,
  TokenSettingsAuditEntry,
  TokenSettingsChangeDiff,
  TokenUsageOrder,
  UserPluginStates,
  UsernameSearchPolicy,
  WeeklyReport,
  WeeklyTopQuestion,
} from './src/types/crust.ts';
import {
  buildIdentitySystemSection,
  detectIdentityQuestion,
} from './src/config/identityConfig.ts';
import {
  detectFileCreationRequest,
  detectUnsupportedMediaRequest,
  sanitizeRelativeZipPath,
  UNSUPPORTED_MEDIA_ONE_LINER,
  validateGeneratedFileSpec,
  VEX_FILE_SYSTEM_PROMPT,
} from './src/lib/fileProtocol.ts';
import { registerVideo3DRoutes } from './server/video3dService.ts';
import { createVexModelsService } from './server/vexModelsService.ts';
import { createSubscriptionService } from './server/subscriptionService.ts';
import { createVexDriveService } from './server/vexDriveService.ts';
import {
  classifyVexTaskComplexity,
  DEFAULT_VEX_EFFORT,
  hasProModelAccess,
  isValidVexEffort,
  isValidVexModelId,
  normalizeVexEffort,
  normalizeVexModelId,
  VEX_EFFORT_CONFIGS,
  type VexEffortLevel,
  type VexModelConfig,
  type VexModelId,
  type VexTaskComplexity,
} from './src/lib/vexModels.ts';
import {
  ADVANCED_PROGRAMMING_PROMPT_SECTION,
  analyzePromptComplexity,
  buildReasoningSystemDirective,
} from './src/lib/reasoningEngine.ts';
import { registerVexPlatformRoutes } from './server/vexPlatformRoutes.ts';
import {
  detectAutoPromptRequest,
  resolveUserPluginStates,
  type CrustPluginId,
} from './src/config/pluginsConfig.ts';
import {
  DEFAULT_PRODUCTION_APP_URL,
  isDevPreviewOrigin,
  resolveProductionAppUrl,
} from './src/config/appUrlConfig.ts';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_PRIVACY_SETTINGS,
  isValidUsernameFormat,
  MAX_DM_LENGTH,
  MAX_REQUESTS_PER_DAY,
  MESSAGES_PER_PAGE,
  normalizeUsernameCandidate,
  ONLINE_STATUS_WINDOW_MS,
  POLL_SECONDS,
} from './src/config/socialConfig.ts';
import { getPluginById, matchPluginTrigger } from './src/plugins/pluginRegistry.ts';
import {
  BUDGET_UPGRADE_REQUIRED_MESSAGE,
  DAILY_TOKEN_LIMIT,
  DEFAULT_BAKERY_CONFIG,
  detectImageRequest,
  isValidExportDestination,
  isValidTime24,
  normalizeFreeModelId,
  toPublicBakeryConfig,
  validateBakeryConfig,
} from './src/config/bakeryConfig.ts';
import { APP_VERSION } from './src/config/appVersion.ts';
import {
  normalizeThinkingSpeedMode,
  resolveThinkingLevelForProvider,
  type ThinkingSpeedMode,
} from './src/config/aiProviders.ts';
import {
  BUDGET_PER_USER_TOKEN_CAP,
  canAccessPlanTier,
  CODE_EDITOR_MODEL_ID,
  ENABLE_GOOGLE_SEARCH_GROUNDING,
  FREE_IMAGES_PER_DAY,
  FREE_PROVIDER_MODEL_ID,
  FREE_TIMEOUT_SECONDS,
  IMAGE_GENERATION_TIMEOUT_MS,
  IMAGE_GENERATION_TOKEN_COST,
  IMAGE_MODEL_ID,
  isValidCrustModelId,
  MAX_FREE_TOKENS,
  normalizeAccountPlan,
  normalizeCrustModelId,
  PAID_IMAGES_PER_DAY,
  PHOTO_VISION_MODEL_ID,
  PHOTO_VISION_TIMEOUT_MS,
  selectGeminiModelForQuestion,
  SERVER_MODELS_CONFIG,
  STRONG_PROVIDER_MODEL_ID,
} from './src/config/serverModelsConfig.ts';
import {
  ALLOWED_PHOTO_MIME_TYPES,
  IMAGE_CREATION_DISABLED_MESSAGE,
  IMAGE_GENERATION_ENABLED,
  MAX_PHOTO_MB,
  MAX_PHOTOS_PER_MESSAGE,
  PHOTO_MAX_DIMENSION_PX,
  PHOTO_RETENTION_DAYS,
  PHOTO_UPLOAD_ENABLED,
  PHOTO_VISION_TOKEN_COST,
} from './src/config/mediaConfig.ts';
import {
  DEFAULT_BASE_ALLOWANCE_TOKENS,
  DEFAULT_BONUS_EXPIRY_DAYS,
  HOURLY_GRANT_AMOUNT,
  HOURLY_GRANT_BATCH_SIZE,
  HOURLY_GRANT_ENABLED,
  HOURLY_GRANT_EXPIRY_HOURS,
  HOURLY_GRANT_INTERVAL_MINUTES,
  HOURLY_GRANT_MAX_BALANCE,
  RESET_BONUS_TOKENS,
} from './src/config/tokenGrantsConfig.ts';
import {
  BACKUP_RETENTION_DAYS,
  DAILY_STATUS_CHECK_HOUR_MANILA,
  HEALTH_CHECK_MINUTES,
  HTTP_HEADERS_TIMEOUT_MS,
  HTTP_KEEP_ALIVE_TIMEOUT_MS,
  HTTP_REQUEST_TIMEOUT_MS,
  KEY_EXPIRY_REMINDER_DAYS,
  NODE_MAX_OLD_SPACE_MB,
  OPS_TIMEZONE,
  SCHEDULED_JOB_MAX_RETRIES,
  SCHEDULED_JOB_NAMES,
  STAFF_SCREENS_ENABLED,
} from './src/config/opsConfig.ts';
import {
  ANSWER_RULES_BLOCK,
  BUDGET_MAX_TOKENS,
  FREE_MAX_TOKENS,
  detectHardReasoningQuestion,
  detectNeedsCalculator,
  detectNeedsLiveWebSearch,
  detectReplyDetailPreference,
  detectUnclearBareQuestion,
} from './src/config/answerQualityConfig.ts';
import {
  CALCULATOR_FUNCTION_DECLARATION,
  runCalculatorTool,
} from './src/lib/calculatorTool.ts';
import {
  DEFAULT_OUTPUT_TOKEN_CAP,
  MAX_HISTORY_TOKENS,
  MAX_HISTORY_TURNS,
  trimConversationHistory,
} from './src/lib/tokenTrim.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = process.env.DATA_DIR?.trim()
  ? path.resolve(process.env.DATA_DIR.trim())
  : __dirname;
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (err) {
  console.error('[VEX AI] Failed to initialize DATA_DIR:', DATA_DIR, err);
}
const CONFIG_FILE_PATH = path.resolve(DATA_DIR, '.crust-bakery-config.json');
const PREORDERS_FILE_PATH = path.resolve(DATA_DIR, '.crust-preorders.json');
const METRICS_FILE_PATH = path.resolve(DATA_DIR, '.crust-daily-metrics.json');
const FAILURE_LOGS_FILE_PATH = path.resolve(DATA_DIR, '.crust-failure-logs.json');
const UNANSWERED_FILE_PATH = path.resolve(DATA_DIR, '.crust-unanswered.json');
const WEEKLY_REPORTS_FILE_PATH = path.resolve(DATA_DIR, '.crust-weekly-reports.json');
const TOKEN_USAGE_FILE_PATH = path.resolve(DATA_DIR, '.crust-token-usage.json');
const QUESTIONS_LOG_FILE_PATH = path.resolve(DATA_DIR, '.crust-questions-log.json');
const FEEDBACK_FILE_PATH = path.resolve(DATA_DIR, '.crust-feedback.json');
const EXPORT_STATUS_FILE_PATH = path.resolve(DATA_DIR, '.crust-export-status.json');
const STAFF_PIN_FILE_PATH = path.resolve(DATA_DIR, '.crust-staff-pin.json');
const USERS_FILE_PATH = path.resolve(DATA_DIR, '.crust-users.json');
const PASSWORD_RESETS_FILE_PATH = path.resolve(DATA_DIR, '.crust-password-resets.json');
const EMAIL_CODES_FILE_PATH = path.resolve(DATA_DIR, '.crust-email-codes.json');
const SIGNUP_FUNNEL_FILE_PATH = path.resolve(DATA_DIR, '.crust-signup-funnel.json');
const TOKEN_GRANTS_FILE_PATH = path.resolve(DATA_DIR, '.crust-token-grants.json');
const TOKEN_LEDGER_FILE_PATH = path.resolve(DATA_DIR, '.crust-token-ledger.json');
const TOKEN_SETTINGS_FILE_PATH = path.resolve(DATA_DIR, '.crust-token-settings.json');
const TOKEN_SETTINGS_AUDIT_FILE_PATH = path.resolve(DATA_DIR, '.crust-token-settings-audit.json');
const TOKEN_RESET_ATTEMPTS_FILE_PATH = path.resolve(DATA_DIR, '.crust-token-reset-attempts.json');
const TOKEN_ALERTS_FILE_PATH = path.resolve(DATA_DIR, '.crust-token-alerts.json');
const ABUSE_RATE_FILE_PATH = path.resolve(DATA_DIR, '.crust-abuse-rate.json');
const SESSION_SECRET_FILE_PATH = path.resolve(DATA_DIR, '.crust-session-secret');
const SESSIONS_FILE_PATH = path.resolve(DATA_DIR, '.crust-sessions.json');
const IMAGE_USAGE_FILE_PATH = path.resolve(DATA_DIR, '.crust-image-usage.json');
const CHAT_HISTORY_FILE_PATH = path.resolve(DATA_DIR, '.crust-chat-history.json');
const FRIENDSHIPS_FILE_PATH = path.resolve(DATA_DIR, '.crust-friendships.json');
const FRIEND_RATE_FILE_PATH = path.resolve(DATA_DIR, '.crust-friend-rate.json');
const DIRECT_MESSAGES_FILE_PATH = path.resolve(DATA_DIR, '.crust-direct-messages.json');
const NOTIFICATIONS_FILE_PATH = path.resolve(DATA_DIR, '.crust-notifications.json');
const EMAIL_NOTIF_LOG_FILE_PATH = path.resolve(DATA_DIR, '.crust-email-notifications-log.json');
const GENERATED_IMAGES_DIR = path.resolve(DATA_DIR, '.crust-generated-images');
const PRIVATE_PHOTOS_DIR = path.resolve(DATA_DIR, '.crust-private-photos');
const PRIVATE_PHOTOS_META_PATH = path.resolve(DATA_DIR, '.crust-private-photos.json');
const HOURLY_GRANT_LOG_PATH = path.resolve(DATA_DIR, '.crust-hourly-grant-log.json');
const JOB_RUNS_FILE_PATH = path.resolve(DATA_DIR, '.crust-job-runs.json');
const UPTIME_ALERTS_FILE_PATH = path.resolve(DATA_DIR, '.crust-uptime-alerts.json');
const DAILY_STATUS_CHECKS_FILE_PATH = path.resolve(DATA_DIR, '.crust-daily-status-checks.json');
const CLIENT_LOAD_ERRORS_FILE_PATH = path.resolve(DATA_DIR, '.crust-client-load-errors.json');
const OPS_RESTARTS_FILE_PATH = path.resolve(DATA_DIR, '.crust-ops-restarts.json');
const BACKUPS_DIR = path.resolve(DATA_DIR, '.crust-backups');
const EXPORTS_BASE_DIR = path.resolve(DATA_DIR, '.crust-exports');
const FIREBASE_CONFIG_PATH = path.resolve(__dirname, 'firebase-applet-config.json');

function isImageGenerationEnabled(): boolean {
  const override = process.env.IMAGE_GENERATION_ENABLED?.trim().toLowerCase();
  if (override === 'true') return true;
  if (override === 'false') return false;
  return IMAGE_GENERATION_ENABLED;
}

function isHourlyGrantEnabled(): boolean {
  const override = process.env.HOURLY_GRANT_ENABLED?.trim().toLowerCase();
  if (override === 'true') return true;
  if (override === 'false') return false;
  return HOURLY_GRANT_ENABLED;
}

function loadOrCreatePersistentSessionSecret(): string {
  const fromEnv =
    process.env.STAFF_SESSION_SECRET?.trim() || process.env.AUTH_SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  try {
    if (fs.existsSync(SESSION_SECRET_FILE_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
  } catch {
    // Fall back to generating a persistent secret
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(SESSION_SECRET_FILE_PATH, generated, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal on read-only FS
  }
  return generated;
}

const DEFAULT_ADMIN_EMAILS = ['drpizza2014@gmail.com'];
const ADMIN_EMAILS = (
  process.env.ADMIN_EMAILS?.trim()
    ? process.env.ADMIN_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_ADMIN_EMAILS
).map((e) => e.toLowerCase());

const SUPPORT_EMAILS = (
  process.env.SUPPORT_EMAILS?.trim()
    ? process.env.SUPPORT_EMAILS.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
    : []
).filter((e) => !ADMIN_EMAILS.includes(e));

const STAFF_SESSION_SECRET = loadOrCreatePersistentSessionSecret();

// ---------------------------------------------------------------------------
// Encrypted server-only secret store for optional OPENAI_API_KEY (AES-256-GCM)
// Never exposed in responses, logs, frontend bundles, or git (.crust-* ignored).
// ---------------------------------------------------------------------------
const ENCRYPTED_SECRETS_FILE_PATH = path.resolve(__dirname, '.crust-secrets.enc');

interface StoredSecretsPayload {
  openaiApiKey?: string;
  openaiKeyUpdatedAt?: string;
  openaiKeyLastStatus?: 'connected' | 'invalid' | 'unknown';
}

function deriveSecretsEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(`vex-secrets-v1:${STAFF_SESSION_SECRET}`).digest();
}

function loadEncryptedSecretsStore(): StoredSecretsPayload {
  try {
    if (!fs.existsSync(ENCRYPTED_SECRETS_FILE_PATH)) return {};
    const raw = fs.readFileSync(ENCRYPTED_SECRETS_FILE_PATH, 'utf8').trim();
    const parts = raw.split(':');
    if (parts.length !== 3) return {};
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      deriveSecretsEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]).toString('utf8');
    const parsed = JSON.parse(decrypted) as StoredSecretsPayload;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveEncryptedSecretsStore(payload: StoredSecretsPayload): void {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveSecretsEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  const serialized = `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  fs.writeFileSync(ENCRYPTED_SECRETS_FILE_PATH, serialized, { encoding: 'utf8', mode: 0o600 });
}

function maskApiKeyPreview(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) return '••••';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

function getEffectiveOpenAiApiKey(): string {
  const store = loadEncryptedSecretsStore();
  if (typeof store.openaiApiKey === 'string' && isConfiguredApiKeyValue(store.openaiApiKey, 'MY_OPENAI_API_KEY')) {
    return store.openaiApiKey.trim();
  }
  const envVal = process.env.OPENAI_API_KEY?.trim() || '';
  return isConfiguredApiKeyValue(envVal, 'MY_OPENAI_API_KEY') ? envVal : '';
}

function getOpenAiKeyStatusSummary(): {
  configured: boolean;
  source: 'admin' | 'env' | 'none';
  maskedPreview: string | null;
  lastUpdatedAt: string | null;
  status: 'connected' | 'invalid' | 'missing' | 'configured';
  geminiConfigured: boolean;
} {
  const store = loadEncryptedSecretsStore();
  const hasAdminKey =
    typeof store.openaiApiKey === 'string' &&
    isConfiguredApiKeyValue(store.openaiApiKey, 'MY_OPENAI_API_KEY');
  const envVal = process.env.OPENAI_API_KEY?.trim() || '';
  const hasEnvKey = isConfiguredApiKeyValue(envVal, 'MY_OPENAI_API_KEY');
  const effectiveKey = hasAdminKey ? store.openaiApiKey!.trim() : hasEnvKey ? envVal : '';

  const status: 'connected' | 'invalid' | 'missing' | 'configured' = !effectiveKey
    ? 'missing'
    : store.openaiKeyLastStatus === 'invalid'
    ? 'invalid'
    : store.openaiKeyLastStatus === 'connected'
    ? 'connected'
    : 'configured';

  return {
    configured: Boolean(effectiveKey),
    source: hasAdminKey ? 'admin' : hasEnvKey ? 'env' : 'none',
    maskedPreview: effectiveKey ? maskApiKeyPreview(effectiveKey) : null,
    lastUpdatedAt: hasAdminKey ? store.openaiKeyUpdatedAt ?? null : null,
    status,
    geminiConfigured: hasConfiguredGeminiApiKey(),
  };
}

async function testOpenAiApiKeyConnection(candidateKey: string): Promise<{
  ok: boolean;
  status: 'connected' | 'invalid' | 'error';
  message: string;
}> {
  const openAiBaseUrl = (
    process.env.OPENAI_API_BASE_URL?.trim() || 'https://api.openai.com/v1'
  ).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(`${openAiBaseUrl}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${candidateKey}` },
      signal: controller.signal,
    });
    if (resp.ok) {
      return { ok: true, status: 'connected', message: 'Connected to OpenAI API successfully.' };
    }
    const rawErr = await resp.text().catch(() => '');
    let apiErrCode = '';
    try {
      const parsed = JSON.parse(rawErr) as { error?: { code?: string; type?: string } };
      apiErrCode = String(parsed?.error?.code || parsed?.error?.type || '').toLowerCase();
    } catch {
      // ignore parse failure
    }
    if (resp.status === 401 || resp.status === 403 || apiErrCode === 'invalid_api_key') {
      return {
        ok: false,
        status: 'invalid',
        message: 'OpenAI rejected this API key (HTTP ' + resp.status + '). Check the key and try again.',
      };
    }
    if (resp.status === 429) {
      if (apiErrCode === 'insufficient_quota' || /insufficient_quota|exceeded your current quota/i.test(rawErr)) {
        return {
          ok: false,
          status: 'error',
          message: 'OpenAI API key is valid, but your OpenAI account quota/billing limit is exhausted (HTTP 429).',
        };
      }
      return {
        ok: false,
        status: 'error',
        message: 'OpenAI API key reached a rate limit right now (HTTP 429). Try testing again shortly.',
      };
    }
    return {
      ok: false,
      status: 'error',
      message: 'OpenAI responded with HTTP ' + resp.status + '. Try testing again shortly.',
    };
  } catch {
    return {
      ok: false,
      status: 'error',
      message: 'Could not reach OpenAI right now to verify the connection.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function initFirebaseAdminAuth() {
  try {
    if (!fs.existsSync(FIREBASE_CONFIG_PATH)) return null;
    const raw = fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (!parsed?.projectId || parsed.projectId === 'remixed-project-id') {
      return null;
    }
    const adminApp = getApps().length
      ? getApp()
      : initializeApp({ projectId: parsed.projectId });
    return getAdminAuth(adminApp);
  } catch {
    return null;
  }
}

const adminAuth = initFirebaseAdminAuth();

const app = express();
app.set('trust proxy', 1);

const ALLOWED_CLIENT_ORIGINS = new Set([
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  DEFAULT_PRODUCTION_APP_URL,
  'http://127.0.0.1:3000',
  'http://localhost:3000',
]);
function addOriginWithWwwVariant(rawUrl: string): void {
  try {
    const parsed = new URL(rawUrl.trim());
    ALLOWED_CLIENT_ORIGINS.add(parsed.origin);
    if (parsed.hostname.startsWith('www.')) {
      const bare = new URL(parsed.origin);
      bare.hostname = parsed.hostname.slice(4);
      ALLOWED_CLIENT_ORIGINS.add(bare.origin);
    } else if (
      parsed.hostname !== 'localhost' &&
      !/^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname) &&
      !parsed.hostname.endsWith('.run.app') &&
      parsed.hostname.includes('.')
    ) {
      const withWww = new URL(parsed.origin);
      withWww.hostname = `www.${parsed.hostname}`;
      ALLOWED_CLIENT_ORIGINS.add(withWww.origin);
    }
  } catch {
    // Ignore malformed origin URL
  }
}
if (process.env.VITE_APP_URL?.trim()) {
  addOriginWithWwwVariant(process.env.VITE_APP_URL);
}
if (process.env.VITE_PUBLIC_APP_URL?.trim()) {
  addOriginWithWwwVariant(process.env.VITE_PUBLIC_APP_URL);
}
if (process.env.APP_URL?.trim()) {
  addOriginWithWwwVariant(process.env.APP_URL);
}
if (process.env.RENDER_EXTERNAL_URL?.trim()) {
  addOriginWithWwwVariant(process.env.RENDER_EXTERNAL_URL);
}
if (process.env.ALLOWED_ORIGINS?.trim()) {
  for (const entry of process.env.ALLOWED_ORIGINS.split(',')) {
    if (entry.trim()) addOriginWithWwwVariant(entry);
  }
}

function getRequestHost(req: express.Request): string {
  return (req.get('x-forwarded-host') || req.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
}

function isAllowedCorsOrigin(origin: string | undefined, req: express.Request): boolean {
  if (!origin) return false;
  if (ALLOWED_CLIENT_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'capacitor:') {
      return true;
    }
    const reqHost = getRequestHost(req);
    if (reqHost && parsed.host.toLowerCase() === reqHost) {
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    }
    if (
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      (parsed.protocol === 'http:' || parsed.protocol === 'https:')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

app.use((req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  const origin = req.headers.origin;
  if (origin && isAllowedCorsOrigin(origin, req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, X-Device-Id, X-Crust-Embedded'
    );
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'X-Crust-Model, X-Crust-Model-Selection, X-Crust-Plugin, X-Crust-Auto-Prompt, X-Crust-Identity'
    );
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (
    origin &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    !isAllowedCorsOrigin(origin, req) &&
    !req.headers.authorization &&
    Boolean(readCookieValue(req, 'crust_session'))
  ) {
    res.status(403).json({ error: 'Cross-site request origin not allowed.' });
    return;
  }
  next();
});

app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY?.trim() || undefined,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function hasConfiguredGeminiApiKey(): boolean {
  const raw = process.env.GEMINI_API_KEY?.trim() || '';
  if (!raw || raw === 'MY_GEMINI_API_KEY') return false;
  if (raw.startsWith('[') && raw.endsWith(']')) return false;
  return true;
}

function redactGeminiSecrets(text: string): string {
  let out = String(text || '');
  const liveGeminiKey = process.env.GEMINI_API_KEY?.trim();
  if (liveGeminiKey && liveGeminiKey.length > 6) {
    out = out.split(liveGeminiKey).join('YOUR_API_KEY');
  }
  const liveOpenAiKey = getEffectiveOpenAiApiKey();
  if (liveOpenAiKey && liveOpenAiKey.length > 6) {
    out = out.split(liveOpenAiKey).join('YOUR_OPENAI_API_KEY');
  }
  out = out.replace(/AIza[0-9A-Za-z_-]{20,}/g, 'YOUR_API_KEY');
  out = out.replace(/\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{12,}/g, 'YOUR_OPENAI_API_KEY');
  out = out.replace(/(Bearer\s+)[^\s"',}]+/gi, '$1REDACTED_TOKEN');
  out = out.replace(/([?&]key=)[^&\s"']+/gi, '$1YOUR_API_KEY');
  out = out.replace(/(x-goog-api-key["'\s:=]+)[^\s"',}]+/gi, '$1YOUR_API_KEY');
  return out;
}

function classifyOpenAiHttpError(statusCode: number | undefined, rawMessage: string): {
  category: '401' | '403' | '404' | '429_quota' | '429_rate' | '5xx';
  httpStatus: number;
  upstreamStatus: number;
  code: string;
  userMessage: string;
  retryable: boolean;
  redactedBody: string;
} {
  const redactedBody = redactGeminiSecrets(rawMessage).slice(0, 600);
  const lower = redactedBody.toLowerCase();
  let apiCode = '';
  try {
    const parsed = JSON.parse(rawMessage) as { error?: { code?: string; type?: string } };
    apiCode = String(parsed?.error?.code || parsed?.error?.type || '').toLowerCase();
  } catch {
    // Plain text error body
  }

  if (statusCode === 401 || apiCode === 'invalid_api_key' || lower.includes('invalid_api_key') || lower.includes('incorrect api key')) {
    return {
      category: '401',
      httpStatus: 401,
      upstreamStatus: statusCode ?? 401,
      code: 'OPENAI_INVALID_KEY',
      userMessage: 'VEX Intelligence could not authenticate with OpenAI. An administrator should update or test OPENAI_API_KEY.',
      retryable: false,
      redactedBody,
    };
  }
  if (statusCode === 403 || apiCode.includes('unsupported_country') || lower.includes('permission')) {
    return {
      category: '403',
      httpStatus: 403,
      upstreamStatus: statusCode ?? 403,
      code: 'OPENAI_ACCESS_FORBIDDEN',
      userMessage: 'VEX Intelligence access was declined by OpenAI for this API key or region.',
      retryable: false,
      redactedBody,
    };
  }
  if (statusCode === 404 || apiCode === 'model_not_found' || lower.includes('model_not_found') || lower.includes('does not exist')) {
    return {
      category: '404',
      httpStatus: 404,
      upstreamStatus: statusCode ?? 404,
      code: 'OPENAI_MODEL_NOT_FOUND',
      userMessage: 'The configured OpenAI model for VEX Intelligence was not found or is not accessible with this API key.',
      retryable: false,
      redactedBody,
    };
  }
  if (
    statusCode === 429 &&
    (apiCode === 'insufficient_quota' ||
      lower.includes('insufficient_quota') ||
      lower.includes('exceeded your current quota') ||
      lower.includes('billing'))
  ) {
    return {
      category: '429_quota',
      httpStatus: 429,
      upstreamStatus: 429,
      code: 'OPENAI_QUOTA_EXCEEDED',
      userMessage: 'OpenAI API quota/billing limit reached. Please check OpenAI billing or switch to VEX Flash.',
      retryable: false,
      redactedBody,
    };
  }
  if (statusCode === 429 || apiCode === 'rate_limit_exceeded' || lower.includes('rate limit')) {
    return {
      category: '429_rate',
      httpStatus: 429,
      upstreamStatus: statusCode ?? 429,
      code: 'AI_QUOTA_BUSY',
      userMessage: 'VEX Intelligence is busy right now (OpenAI rate limit). Please wait a moment and try again.',
      retryable: true,
      redactedBody,
    };
  }
  return {
    category: '5xx',
    httpStatus: 502,
    upstreamStatus: statusCode ?? 502,
    code: 'OPENAI_SERVER_ERROR',
    userMessage: 'OpenAI encountered a temporary server error. Please try again in a moment.',
    retryable: true,
    redactedBody,
  };
}

function classifyGeminiHttpError(err: unknown): {
  category: '401' | '403' | '404' | '429' | 'other';
  httpStatus: number;
  upstreamStatus: number | null;
  isNonRetryableAuthOrModel: boolean;
  isQuota: boolean;
  isPaidTierLimitZero: boolean;
  code: string;
  userMessage: string;
  redactedBody: string;
} {
  const errObj = err as {
    status?: number;
    code?: number | string;
    statusCode?: number;
    message?: string;
    body?: string;
    cause?: { message?: string; status?: number; code?: number };
  } | null;
  const rawStatus =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.statusCode === 'number'
      ? errObj.statusCode
      : typeof errObj?.cause?.status === 'number'
      ? errObj.cause.status
      : null;

  const combinedRaw = [
    err instanceof Error ? err.message : typeof err === 'string' ? err : '',
    typeof errObj?.body === 'string' ? errObj.body : '',
    errObj?.cause?.message || '',
  ]
    .filter(Boolean)
    .join(' ');
  const redactedBody = redactGeminiSecrets(combinedRaw).slice(0, 600);
  const lower = redactedBody.toLowerCase();

  const is403 =
    rawStatus === 403 ||
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('forbidden') ||
    lower.includes('do not have access') ||
    lower.includes('api_key_service_blocked') ||
    lower.includes('api_key_http_referrer_blocked') ||
    lower.includes('api_key_ip_address_blocked') ||
    lower.includes('consumer_suspended');

  const is401 =
    !is403 &&
    (rawStatus === 401 ||
      lower.includes('401') ||
      lower.includes('unauthenticated') ||
      lower.includes('invalid_api_key') ||
      lower.includes('api_key_invalid'));

  const is404 =
    !is403 &&
    !is401 &&
    (rawStatus === 404 ||
      lower.includes('404') ||
      lower.includes('not_found') ||
      lower.includes('not found for api version') ||
      lower.includes('is not supported for') ||
      lower.includes('model_not_found'));

  const is429 =
    !is403 &&
    !is401 &&
    !is404 &&
    (rawStatus === 429 ||
      lower.includes('429') ||
      lower.includes('too_many_requests') ||
      lower.includes('resource_exhausted') ||
      lower.includes('rate limit exceeded') ||
      lower.includes('exceeded your current quota') ||
      lower.includes('limit: 0'));

  if (is403) {
    const contactEmail = runtimeBakeryConfig.ORDER_EMAIL?.trim();
    const unavailableContact = contactEmail ? ` or contact ${contactEmail}` : ' or contact the site owner';
    if (lower.includes('api_key_http_referrer_blocked') || lower.includes('referer') || lower.includes('referrer')) {
      return {
        category: '403',
        httpStatus: 403,
        upstreamStatus: rawStatus ?? 403,
        isNonRetryableAuthOrModel: true,
        isQuota: false,
        isPaidTierLimitZero: false,
        code: 'GEMINI_KEY_REFERRER_BLOCKED',
        userMessage: `VEX AI is temporarily unavailable right now. Please try again later${unavailableContact}.`,
        redactedBody,
      };
    }
    if (lower.includes('api_key_service_blocked') || lower.includes('has not been used in project') || lower.includes('not enabled')) {
      return {
        category: '403',
        httpStatus: 403,
        upstreamStatus: rawStatus ?? 403,
        isNonRetryableAuthOrModel: true,
        isQuota: false,
        isPaidTierLimitZero: false,
        code: 'GEMINI_API_NOT_ENABLED',
        userMessage: `VEX AI is temporarily unavailable right now. Please try again later${unavailableContact}.`,
        redactedBody,
      };
    }
    return {
      category: '403',
      httpStatus: 403,
      upstreamStatus: rawStatus ?? 403,
      isNonRetryableAuthOrModel: true,
      isQuota: false,
      isPaidTierLimitZero: false,
      code: 'GEMINI_ACCESS_FORBIDDEN',
      userMessage: `VEX AI is temporarily unavailable right now. Please try again later${unavailableContact}.`,
      redactedBody,
    };
  }

  if (is401) {
    const contactEmail = runtimeBakeryConfig.ORDER_EMAIL?.trim();
    const unavailableContact = contactEmail ? ` or contact ${contactEmail}` : ' or contact the site owner';
    return {
      category: '401',
      httpStatus: 401,
      upstreamStatus: rawStatus ?? 401,
      isNonRetryableAuthOrModel: true,
      isQuota: false,
      isPaidTierLimitZero: false,
      code: 'GEMINI_API_KEY_INVALID',
      userMessage: `VEX AI is temporarily unavailable right now. Please try again later${unavailableContact}.`,
      redactedBody,
    };
  }

  if (is404) {
    return {
      category: '404',
      httpStatus: 404,
      upstreamStatus: rawStatus ?? 404,
      isNonRetryableAuthOrModel: true,
      isQuota: false,
      isPaidTierLimitZero: false,
      code: 'GEMINI_MODEL_NOT_FOUND',
      userMessage:
        'VEX AI requested a Gemini model that was not found or is unavailable for this account (HTTP 404). Verify the exact model ID.',
      redactedBody,
    };
  }

  if (is429) {
    const isPaidTierLimitZero =
      lower.includes('limit: 0') ||
      lower.includes('free tier') ||
      lower.includes('upgrade your tier');
    if (isPaidTierLimitZero) {
      return {
        category: '429',
        httpStatus: 429,
        upstreamStatus: rawStatus ?? 429,
        isNonRetryableAuthOrModel: false,
        isQuota: true,
        isPaidTierLimitZero: true,
        code: 'GEMINI_PAID_TIER_REQUIRED',
        userMessage:
          'This Gemini model requires a paid API key (Free Tier limit is 0 requests/day). Upgrade your tier or select a billing-enabled Gemini API key in Settings > Secrets.',
        redactedBody,
      };
    }
    return {
      category: '429',
      httpStatus: 429,
      upstreamStatus: rawStatus ?? 429,
      isNonRetryableAuthOrModel: false,
      isQuota: true,
      isPaidTierLimitZero: false,
      code: 'AI_QUOTA_BUSY',
      userMessage:
        'VEX AI hit the Gemini API rate limit or quota (HTTP 429). Wait a moment and try again, or check your quota in Google AI Studio.',
      redactedBody,
    };
  }

  return {
    category: 'other',
    httpStatus: 502,
    upstreamStatus: rawStatus,
    isNonRetryableAuthOrModel: false,
    isQuota: false,
    isPaidTierLimitZero: false,
    code: 'AI_UPSTREAM_ERROR',
    userMessage: '',
    redactedBody,
  };
}

const FAILED_FINISH_REASONS = new Set([
  'SAFETY',
  'BLOCKED',
  'RECITATION',
  'OTHER',
  'PROHIBITED_CONTENT',
  'SPII',
]);

type RequestTier = 'simple' | 'normal' | 'complex';

/* ------------------------------------------------------------------ */
/* Staff PIN & Session Token Verification (no plaintext secret in code) */
/* ------------------------------------------------------------------ */

interface StaffPinRecord {
  salt: string;
  hash: string;
  updatedAt: string;
}

function loadStaffPinRecord(): StaffPinRecord | null {
  try {
    if (fs.existsSync(STAFF_PIN_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STAFF_PIN_FILE_PATH, 'utf8')) as StaffPinRecord;
      if (parsed?.salt && parsed?.hash) return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return null;
}

let runtimeStaffPinRecord: StaffPinRecord | null = loadStaffPinRecord();

function saveStaffPinRecord(pin: string): void {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
  const record: StaffPinRecord = { salt, hash, updatedAt: new Date().toISOString() };
  runtimeStaffPinRecord = record;
  try {
    fs.writeFileSync(STAFF_PIN_FILE_PATH, JSON.stringify(record, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function clearStaffPinRecord(): void {
  runtimeStaffPinRecord = null;
  try {
    if (fs.existsSync(STAFF_PIN_FILE_PATH)) {
      fs.unlinkSync(STAFF_PIN_FILE_PATH);
    }
  } catch {
    // Non-fatal
  }
}

function hasConfiguredStaffPin(): boolean {
  return Boolean(process.env.STAFF_PIN?.trim() || runtimeStaffPinRecord);
}

function safeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyStaffPin(candidate: string): boolean {
  const pin = candidate.trim();
  if (!pin) return false;
  const envPin = process.env.STAFF_PIN?.trim();
  if (envPin) {
    return safeCompareStrings(pin, envPin);
  }
  if (!runtimeStaffPinRecord) return false;
  try {
    const derived = crypto.scryptSync(pin, runtimeStaffPinRecord.salt, 32);
    const stored = Buffer.from(runtimeStaffPinRecord.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function createStaffSessionToken(): string {
  const payload = Buffer.from(
    JSON.stringify({ role: 'staff', exp: Date.now() + 4 * 3600 * 1000 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', STAFF_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyStaffSessionToken(token: string): boolean {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', STAFF_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!safeCompareStrings(sig, expectedSig)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'staff' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Bakery Runtime Config                                               */
/* ------------------------------------------------------------------ */

function loadInitialBakeryConfig(): BakeryRuntimeConfig {
  const envSeed: Partial<BakeryRuntimeConfig> = {};
  if (process.env.TIP_NUMBER?.trim()) {
    envSeed.TIP_NUMBER = process.env.TIP_NUMBER.trim();
  }
  const rawQr = process.env.TIP_QR?.trim() ?? '';
  if (rawQr && !(rawQr.startsWith('[') && rawQr.endsWith(']')) && !rawQr.includes('MY_TIP_QR')) {
    envSeed.TIP_QR_URL = rawQr;
  }

  let fileSeed: Partial<BakeryRuntimeConfig> = {};
  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf8');
      const parsedRaw = JSON.parse(raw) as Partial<BakeryRuntimeConfig> & Record<string, unknown>;
      // Migration note (2026-12-08): Legacy OPENING_HOURS, OPEN_TIME, and CLOSE_TIME
      // keys remain untouched in existing stored config data until explicitly pruned,
      // but are no longer read, validated, returned, or enforced by the server.
      const {
        OPENING_HOURS: _legacyOpeningHours,
        OPEN_TIME: _legacyOpenTime,
        CLOSE_TIME: _legacyCloseTime,
        ...activeFields
      } = parsedRaw;
      fileSeed = activeFields;
      // Migrate any legacy plaintext STAFF_PIN in file out into hashed store
      if (typeof fileSeed.STAFF_PIN === 'string' && fileSeed.STAFF_PIN.trim().length >= 4) {
        if (!runtimeStaffPinRecord && !process.env.STAFF_PIN?.trim()) {
          saveStaffPinRecord(fileSeed.STAFF_PIN.trim());
        }
      }
      delete fileSeed.STAFF_PIN;
    }
  } catch {
    fileSeed = {};
  }

  if (typeof fileSeed.MODEL_FAST === 'string') {
    fileSeed.MODEL_FAST = normalizeFreeModelId(fileSeed.MODEL_FAST);
  }

  const sanitized = validateBakeryConfig({ ...envSeed, ...fileSeed }, DEFAULT_BAKERY_CONFIG)
    .sanitized;
  return { ...sanitized, STAFF_PIN: '' };
}

let runtimeBakeryConfig: BakeryRuntimeConfig = loadInitialBakeryConfig();

function persistBakeryConfig(nextConfig: BakeryRuntimeConfig): void {
  if (nextConfig.STAFF_PIN && nextConfig.STAFF_PIN.trim().length >= 4) {
    saveStaffPinRecord(nextConfig.STAFF_PIN.trim());
  }
  const cleanConfig: BakeryRuntimeConfig = { ...nextConfig, STAFF_PIN: '' };
  runtimeBakeryConfig = cleanConfig;
  try {
    // Preserve any legacy stored hours keys on disk untouched until approved for cleanup
    let legacyPreserved: Record<string, unknown> = {};
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      try {
        const prev = JSON.parse(fs.readFileSync(CONFIG_FILE_PATH, 'utf8')) as Record<string, unknown>;
        for (const legacyKey of ['OPENING_HOURS', 'OPEN_TIME', 'CLOSE_TIME'] as const) {
          if (prev && typeof prev === 'object' && legacyKey in prev) {
            legacyPreserved[legacyKey] = prev[legacyKey];
          }
        }
      } catch {
        legacyPreserved = {};
      }
    }
    fs.writeFileSync(
      CONFIG_FILE_PATH,
      JSON.stringify({ ...legacyPreserved, ...cleanConfig }, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal if filesystem is read-only; in-memory runtimeBakeryConfig still applies
  }
}

/* ------------------------------------------------------------------ */
/* Asia/Manila Time & Schedule Helpers                                 */
/* ------------------------------------------------------------------ */

interface ManilaTimeInfo {
  dateKey: string;
  yesterdayDateKey: string;
  weekKey: string;
  reportCycleKey: string;
  month: number;
  isDecember: boolean;
  hour: number;
  minute: number;
  minutesOfDay: number;
  timeOfDayGreeting: 'Good morning!' | 'Good afternoon!' | 'Good evening!';
  formatted: string;
}

function getIsoWeekKey(year: number, month: number, day: number): string {
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function getManilaCalendarParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateKey: string;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === 'year')?.value ?? '2026');
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? '1');
  const day = Number(parts.find((p) => p.type === 'day')?.value ?? '1');
  let hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  if (hour === 24) hour = 0;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, minute, dateKey };
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function getManilaTimeInfo(date: Date = new Date()): ManilaTimeInfo {
  const { year, month, day, hour, minute, dateKey } = getManilaCalendarParts(date);
  const yesterdayDateKey = addDaysToDateKey(dateKey, -1);
  const weekKey = getIsoWeekKey(year, month, day);

  // Monday 07:00 AM Asia/Manila weekly report cycle
  const shiftedForMonday7Am = getManilaCalendarParts(new Date(date.getTime() - 7 * 3600 * 1000));
  const reportCycleKey = getIsoWeekKey(
    shiftedForMonday7Am.year,
    shiftedForMonday7Am.month,
    shiftedForMonday7Am.day
  );

  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);

  const timeOfDayGreeting: ManilaTimeInfo['timeOfDayGreeting'] =
    hour < 12 ? 'Good morning!' : hour < 18 ? 'Good afternoon!' : 'Good evening!';

  return {
    dateKey,
    yesterdayDateKey,
    weekKey,
    reportCycleKey,
    month,
    isDecember: month === 12,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    timeOfDayGreeting,
    formatted,
  };
}

function getTodayDateKey(): string {
  return getManilaTimeInfo().dateKey;
}

function formatIsoInManila(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/* ------------------------------------------------------------------ */
/* PII Scrubber (Names, Emails, Phones)                                */
/* ------------------------------------------------------------------ */

function scrubPii(text: string): string {
  return text
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[card]')
    .replace(
      /\b(password|passcode|pin|otp|cvv|cvc)\s*[:=]?\s*\S+/gi,
      '$1 [redacted]'
    )
    .replace(
      /\b(id\s*number|passport|license|tin|sss|philhealth|pag-ibig)\s*[:#]?\s*[A-Za-z0-9-]{4,}/gi,
      '$1 [id]'
    )
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b(?:\+?\d[\d\s().-]{6,18}\d)\b/g, '[phone]')
    .replace(
      /\b(my name is|i am|i'm|im|this is|call me|ako si|pangalan ko ay|name:)\s+([A-Za-z][A-Za-z'-]{1,20}(?:\s+[A-Za-z][A-Za-z'-]{1,20})?)/gi,
      '$1 [name]'
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */
/* Daily Metrics & Sales Snapshot (Zero PII, Strict Integer Counts)    */
/* ------------------------------------------------------------------ */

interface DailyMetricsBucket extends DailyMetrics {
  hourlyChats: number[];
  itemCounts: Record<string, number>;
}

type MetricsStore = Record<string, DailyMetricsBucket>;

function emptyHourlyArray(): number[] {
  return Array.from({ length: 24 }, () => 0);
}

function normalizeBucket(entry?: Partial<DailyMetricsBucket>): DailyMetricsBucket {
  const hourly =
    Array.isArray(entry?.hourlyChats) && entry.hourlyChats.length === 24
      ? entry.hourlyChats.map((n) => (typeof n === 'number' && n >= 0 ? n : 0))
      : emptyHourlyArray();
  const itemCounts: Record<string, number> = {};
  if (entry?.itemCounts && typeof entry.itemCounts === 'object') {
    for (const [k, v] of Object.entries(entry.itemCounts)) {
      if (typeof v === 'number' && v > 0) itemCounts[k] = v;
    }
  }
  return {
    chats: typeof entry?.chats === 'number' ? entry.chats : 0,
    preOrders: typeof entry?.preOrders === 'number' ? entry.preOrders : 0,
    tipCardClicks: typeof entry?.tipCardClicks === 'number' ? entry.tipCardClicks : 0,
    hourlyChats: hourly,
    itemCounts,
  };
}

function loadMetricsStore(): MetricsStore {
  try {
    if (fs.existsSync(METRICS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(METRICS_FILE_PATH, 'utf8')) as Record<
        string,
        Partial<DailyMetricsBucket>
      >;
      if (parsed && typeof parsed === 'object') {
        const result: MetricsStore = {};
        for (const [k, v] of Object.entries(parsed)) {
          result[k] = normalizeBucket(v);
        }
        return result;
      }
    }
  } catch {
    // Ignore corrupt store
  }
  return {};
}

let runtimeMetricsStore: MetricsStore = loadMetricsStore();

function saveMetricsStore(): void {
  try {
    fs.writeFileSync(METRICS_FILE_PATH, JSON.stringify(runtimeMetricsStore, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function getTodayBucket(dateKey = getTodayDateKey()): DailyMetricsBucket {
  return normalizeBucket(runtimeMetricsStore[dateKey]);
}

function getTodayMetrics(): DailyMetrics {
  const b = getTodayBucket();
  return { chats: b.chats, preOrders: b.preOrders, tipCardClicks: b.tipCardClicks };
}

function incrementDailyMetric(field: keyof DailyMetrics): void {
  const key = getTodayDateKey();
  const current = getTodayBucket(key);
  runtimeMetricsStore = {
    ...runtimeMetricsStore,
    [key]: {
      ...current,
      [field]: current[field] + 1,
    },
  };
  saveMetricsStore();
}

const BASE_MENU_ITEMS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Ube cheese pandesal', pattern: /\bube\s+cheese\s+pandesal\b/i },
  { label: 'Pandesal', pattern: /\bpandesal\b/i },
  { label: 'Ensaymada', pattern: /\bensaymada\b/i },
  { label: 'Ube bread', pattern: /\bube\s+(bread|loaf|loaves)\b/i },
  { label: 'Banana bread', pattern: /\bbanana\s+bread\b/i },
  { label: 'Country sourdough', pattern: /\b(country\s+sourdough|sourdough)\b/i },
  { label: 'Croissants', pattern: /\bcroissants?\b/i },
  { label: 'Bread boxes', pattern: /\bbread\s+box(es)?\b/i },
  { label: 'Celebration cakes', pattern: /\b(celebration\s+cakes?|holiday\s+cakes?|cakes?)\b/i },
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function recordChatAnalytics(
  userMessage: string,
  config: BakeryRuntimeConfig,
  manila: ManilaTimeInfo
): void {
  const key = manila.dateKey;
  const current = getTodayBucket(key);
  const nextHourly = [...current.hourlyChats];
  nextHourly[manila.hour] = (nextHourly[manila.hour] ?? 0) + 1;

  const nextItemCounts = { ...current.itemCounts };
  const matchedLabels = new Set<string>();

  for (const item of BASE_MENU_ITEMS) {
    if (item.pattern.test(userMessage)) {
      // Avoid double counting ube cheese pandesal as plain pandesal unless pandesal appears elsewhere
      if (item.label === 'Pandesal' && matchedLabels.has('Ube cheese pandesal')) continue;
      matchedLabels.add(item.label);
    }
  }

  if (config.TODAY_SPECIALS.trim()) {
    const specialCandidates = config.TODAY_SPECIALS.split(/[,\n;|]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 3 && s.length <= 45);
    for (const spec of specialCandidates) {
      const rx = new RegExp(`\\b${escapeRegex(spec)}\\b`, 'i');
      if (rx.test(userMessage)) {
        matchedLabels.add(spec);
      }
    }
  }

  for (const label of matchedLabels) {
    nextItemCounts[label] = (nextItemCounts[label] ?? 0) + 1;
  }

  runtimeMetricsStore = {
    ...runtimeMetricsStore,
    [key]: {
      ...current,
      chats: current.chats + 1,
      hourlyChats: nextHourly,
      itemCounts: nextItemCounts,
    },
  };
  saveMetricsStore();
}

function formatHourRangeLabel(hour: number): string {
  const fmt = (h: number) => {
    const normalized = ((h % 24) + 24) % 24;
    const meridiem = normalized >= 12 ? 'PM' : 'AM';
    const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
    return `${h12}:00 ${meridiem}`;
  };
  return `${fmt(hour)} to ${fmt(hour + 1)}`;
}

/* ------------------------------------------------------------------ */
/* Pre-Orders                                                          */
/* ------------------------------------------------------------------ */

const VALID_PREORDER_STATUSES: PreOrderStatus[] = ['Pending', 'Change requested', 'Confirmed'];

function loadPreOrders(): PreOrderRecord[] {
  try {
    if (fs.existsSync(PREORDERS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PREORDERS_FILE_PATH, 'utf8')) as PreOrderRecord[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore corrupt preorders file
  }
  return [];
}

let runtimePreOrders: PreOrderRecord[] = loadPreOrders();

function persistPreOrders(next: PreOrderRecord[]): void {
  runtimePreOrders = next;
  try {
    fs.writeFileSync(PREORDERS_FILE_PATH, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function extractOrderNoteFromReply(text: string): PreOrderRecord | null {
  const match = text.match(/ORDER NOTE\s*\n([\s\S]+)/i);
  if (!match) return null;

  const blockLines: string[] = [];
  for (const rawLine of match[1].split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (blockLines.length >= 3) break;
      continue;
    }
    if (
      /^(Item\(s\)|Quantity|Pickup date and time|Customer name|Contact number|Special notes|Status)\s*:/i.test(
        trimmed
      )
    ) {
      blockLines.push(trimmed);
    } else if (blockLines.length > 0) {
      break;
    }
  }

  if (blockLines.length < 3) return null;

  const readField = (labelRegex: RegExp): string => {
    const line = blockLines.find((l) => labelRegex.test(l));
    if (!line) return 'Not provided';
    const colonIdx = line.indexOf(':');
    const val = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : '';
    return val || 'Not provided';
  };

  const items = readField(/^Item\(s\)\s*:/i);
  const quantity = readField(/^Quantity\s*:/i);
  const pickupDateTime = readField(/^Pickup date and time\s*:/i);
  const customerName = readField(/^Customer name\s*:/i);
  const contactNumber = readField(/^Contact number\s*:/i);
  const specialNotes = readField(/^Special notes\s*:/i);
  const noteStatus = readField(/^Status\s*:/i);

  if (items === 'Not provided' && customerName === 'Not provided') {
    return null;
  }

  const nowIso = new Date().toISOString();
  const isChangeRequest = /\b(change|changed|update|updated|modify|modified|cancel|cancelled)\b/i.test(
    `${noteStatus} ${specialNotes}`
  );
  const status: PreOrderStatus = isChangeRequest ? 'Change requested' : 'Pending';
  const rawOrderNote = ['ORDER NOTE', ...blockLines].join('\n');

  const record: PreOrderRecord = {
    id: `po-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: nowIso,
    updatedAt: nowIso,
    dateKey: getTodayDateKey(),
    items,
    quantity,
    pickupDateTime,
    customerName,
    contactNumber,
    specialNotes,
    rawOrderNote,
    status,
  };

  persistPreOrders([record, ...runtimePreOrders].slice(0, 500));
  return record;
}

/* ------------------------------------------------------------------ */
/* Feedback Store (No names or phone numbers)                          */
/* ------------------------------------------------------------------ */

function loadFeedbackStore(): FeedbackEntry[] {
  try {
    if (fs.existsSync(FEEDBACK_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FEEDBACK_FILE_PATH, 'utf8')) as FeedbackEntry[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

let runtimeFeedback: FeedbackEntry[] = loadFeedbackStore();

function appendFeedbackEntry(rating: FeedbackRating, comment: string): FeedbackEntry {
  const scrubbedComment = comment ? scrubPii(comment).slice(0, 300) : '';
  const entry: FeedbackEntry = {
    id: `fb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    rating,
    comment: scrubbedComment,
    timestamp: new Date().toISOString(),
    dateKey: getTodayDateKey(),
  };
  runtimeFeedback = [entry, ...runtimeFeedback].slice(0, 1000);
  try {
    fs.writeFileSync(FEEDBACK_FILE_PATH, JSON.stringify(runtimeFeedback, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
  return entry;
}

function buildDailySnapshot(dateKey = getTodayDateKey()): DailySnapshot {
  const bucket = getTodayBucket(dateKey);
  const maxHourChats = Math.max(...bucket.hourlyChats);
  const peakHourIdx = bucket.hourlyChats.findIndex((v) => v === maxHourChats);
  const peakHourLabel =
    maxHourChats > 0 && peakHourIdx >= 0
      ? `Busiest hour: ${formatHourRangeLabel(peakHourIdx)} (${maxHourChats} chat${
          maxHourChats === 1 ? '' : 's'
        })`
      : 'Busiest hour: No chats recorded yet today.';

  const topItems = Object.entries(bucket.itemCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([item, count]) => ({ item, count }));

  const preOrdersPending = runtimePreOrders.filter((o) => o.status === 'Pending').length;
  const todaysFeedback = runtimeFeedback.filter((f) => f.dateKey === dateKey);
  const feedbackCounts = {
    up: todaysFeedback.filter((f) => f.rating === 'up').length,
    neutral: todaysFeedback.filter((f) => f.rating === 'neutral').length,
    down: todaysFeedback.filter((f) => f.rating === 'down').length,
  };

  return {
    dateKey,
    chatsStarted: bucket.chats,
    preOrdersReceived: bucket.preOrders,
    preOrdersPending,
    tipCardClicks: bucket.tipCardClicks,
    feedbackCounts,
    hourlyChats: bucket.hourlyChats,
    peakHourLabel,
    topItems,
    lastUpdatedManila: getManilaTimeInfo().formatted,
  };
}

/* ------------------------------------------------------------------ */
/* Token Usage, Warning Threshold, and Hard Auto-Lock                  */
/* ------------------------------------------------------------------ */

interface TokenUsageStore {
  dailyTotals: Record<string, number>;
  activeLock: {
    lockedDateKey: string;
    unlockAtIso: string;
    unlockAtLabel: string;
    tokensUsed: number;
  } | null;
  manualUnlockedDateKey: string | null;
  lockEvents: LockEventEntry[];
}

function loadTokenUsageStore(): TokenUsageStore {
  try {
    if (fs.existsSync(TOKEN_USAGE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TOKEN_USAGE_FILE_PATH, 'utf8')) as TokenUsageStore;
      if (parsed && typeof parsed === 'object') {
        return {
          dailyTotals: parsed.dailyTotals ?? {},
          activeLock: parsed.activeLock ?? null,
          manualUnlockedDateKey: parsed.manualUnlockedDateKey ?? null,
          lockEvents: Array.isArray(parsed.lockEvents) ? parsed.lockEvents : [],
        };
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return {
    dailyTotals: {},
    activeLock: null,
    manualUnlockedDateKey: null,
    lockEvents: [],
  };
}

let runtimeTokenStore: TokenUsageStore = loadTokenUsageStore();

function saveTokenUsageStore(): void {
  try {
    fs.writeFileSync(TOKEN_USAGE_FILE_PATH, JSON.stringify(runtimeTokenStore, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function computeNextDayUnlockInfo(
  lockedDateKey: string,
  _config?: BakeryRuntimeConfig
): { unlockAtIso: string; unlockAtLabel: string; openLabel: string } {
  const nextDateKey = addDaysToDateKey(lockedDateKey, 1);
  const openLabel = '12:00 AM';
  const unlockAtIso = `${nextDateKey}T00:00:00+08:00`;
  const unlockAtLabel = `${nextDateKey} at ${openLabel} (Asia/Manila)`;
  return { unlockAtIso, unlockAtLabel, openLabel };
}

function isChatLocked(now: Date = new Date()): boolean {
  const manila = getManilaTimeInfo(now);
  if (runtimeTokenStore.manualUnlockedDateKey === manila.dateKey) {
    return false;
  }

  if (runtimeTokenStore.activeLock) {
    const unlockMs = new Date(runtimeTokenStore.activeLock.unlockAtIso).getTime();
    if (Number.isFinite(unlockMs) && now.getTime() < unlockMs) {
      return true;
    }
    runtimeTokenStore.activeLock = null;
    saveTokenUsageStore();
  }

  const limit = runtimeBakeryConfig.DAILY_TOKEN_LIMIT || DAILY_TOKEN_LIMIT;
  const usedToday = runtimeTokenStore.dailyTotals[manila.dateKey] ?? 0;
  if (usedToday >= limit) {
    const { unlockAtIso, unlockAtLabel } = computeNextDayUnlockInfo(
      manila.dateKey,
      runtimeBakeryConfig
    );
    const lockEvent: LockEventEntry = {
      id: `lock-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: now.toISOString(),
      dateKey: manila.dateKey,
      action: 'locked',
      tokensUsed: usedToday,
      reason: `Reached daily limit (${limit.toLocaleString()} tokens)`,
    };
    runtimeTokenStore = {
      ...runtimeTokenStore,
      activeLock: {
        lockedDateKey: manila.dateKey,
        unlockAtIso,
        unlockAtLabel,
        tokensUsed: usedToday,
      },
      lockEvents: [lockEvent, ...runtimeTokenStore.lockEvents].slice(0, 100),
    };
    saveTokenUsageStore();
    return true;
  }

  return false;
}

function addTokenUsage(tokens: number): void {
  if (!Number.isFinite(tokens) || tokens <= 0) return;
  const manila = getManilaTimeInfo();
  const prevTotal = runtimeTokenStore.dailyTotals[manila.dateKey] ?? 0;
  const nextTotal = prevTotal + Math.round(tokens);
  runtimeTokenStore = {
    ...runtimeTokenStore,
    dailyTotals: {
      ...runtimeTokenStore.dailyTotals,
      [manila.dateKey]: nextTotal,
    },
  };
  saveTokenUsageStore();
  // Trigger lock check and monthly budget threshold alerts
  isChatLocked();
  checkMonthlyBudgetAlerts();
}

function getAdminTokenStatus(): AdminTokenStatus {
  const manila = getManilaTimeInfo();
  const locked = isChatLocked();
  const tokensUsedToday = runtimeTokenStore.dailyTotals[manila.dateKey] ?? 0;
  const dailyLimit = runtimeBakeryConfig.DAILY_TOKEN_LIMIT || DAILY_TOKEN_LIMIT;
  const warningThreshold = Math.min(
    dailyLimit,
    runtimeBakeryConfig.TOKEN_WARNING_AT || Math.floor(dailyLimit * 0.9)
  );
  const { unlockAtLabel } = computeNextDayUnlockInfo(
    runtimeTokenStore.activeLock?.lockedDateKey || manila.dateKey,
    runtimeBakeryConfig
  );
  return {
    locked,
    warningReached: !locked && tokensUsedToday >= warningThreshold,
    tokensUsedToday,
    dailyLimit,
    warningThreshold,
    unlockAtLabel: runtimeTokenStore.activeLock?.unlockAtLabel || unlockAtLabel,
    lockEvents: runtimeTokenStore.lockEvents.slice(0, 20),
  };
}

function unlockChatForToday(adminEmail: string): AdminTokenStatus {
  const manila = getManilaTimeInfo();
  const tokensUsedToday = runtimeTokenStore.dailyTotals[manila.dateKey] ?? 0;
  const unlockEvent: LockEventEntry = {
    id: `unlock-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    dateKey: manila.dateKey,
    action: 'unlocked',
    tokensUsed: tokensUsedToday,
    reason: `Manual unlock by ${adminEmail}`,
  };
  runtimeTokenStore = {
    ...runtimeTokenStore,
    activeLock: null,
    manualUnlockedDateKey: manila.dateKey,
    lockEvents: [unlockEvent, ...runtimeTokenStore.lockEvents].slice(0, 100),
  };
  saveTokenUsageStore();
  return getAdminTokenStatus();
}

function resetAllTokens(adminEmail: string): AdminTokenStatus {
  const { tokenStatus } = executeGlobalTokenReset({
    actor: adminEmail,
    confirmRepeatReset: true,
    scope: 'all',
  });
  return tokenStatus;
}

/* ------------------------------------------------------------------ */
/* Failure Logs, Questions Log, Unanswered Questions, Weekly Report    */
/* ------------------------------------------------------------------ */

interface UnansweredQuestionRecord {
  id: string;
  question: string;
  normalized: string;
  timestamp: string;
  dateKey: string;
}

interface QuestionLogRecord {
  id: string;
  topic: QuestionTopic;
  question: string;
  normalized: string;
  timestamp: string;
  dateKey: string;
}

function loadFailureLogs(): FailureLogEntry[] {
  try {
    if (fs.existsSync(FAILURE_LOGS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FAILURE_LOGS_FILE_PATH, 'utf8')) as FailureLogEntry[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

let runtimeFailureLogs: FailureLogEntry[] = loadFailureLogs();

function appendFailureLog(entry: {
  reason: string;
  modelAttempted: string;
  userMessagePreview: string;
}): void {
  const manila = getManilaTimeInfo();
  const record: FailureLogEntry = {
    id: `fail-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    dateKey: manila.dateKey,
    reason: entry.reason.slice(0, 200),
    modelAttempted: entry.modelAttempted,
    userMessagePreview: scrubPii(entry.userMessagePreview).slice(0, 140),
  };
  runtimeFailureLogs = [record, ...runtimeFailureLogs].slice(0, 100);
  try {
    fs.writeFileSync(FAILURE_LOGS_FILE_PATH, JSON.stringify(runtimeFailureLogs, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function loadUnansweredQuestions(): UnansweredQuestionRecord[] {
  try {
    if (fs.existsSync(UNANSWERED_FILE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(UNANSWERED_FILE_PATH, 'utf8')
      ) as UnansweredQuestionRecord[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

let runtimeUnanswered: UnansweredQuestionRecord[] = loadUnansweredQuestions();

function recordUnansweredQuestion(question: string): void {
  const scrubbed = scrubPii(question);
  if (!scrubbed || scrubbed.length < 4) return;
  const normalized = scrubbed
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return;

  const entry: UnansweredQuestionRecord = {
    id: `uq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    question: scrubbed.slice(0, 180),
    normalized: normalized.slice(0, 180),
    timestamp: new Date().toISOString(),
    dateKey: getTodayDateKey(),
  };

  runtimeUnanswered = [entry, ...runtimeUnanswered].slice(0, 500);
  try {
    fs.writeFileSync(UNANSWERED_FILE_PATH, JSON.stringify(runtimeUnanswered, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function loadQuestionsLog(): QuestionLogRecord[] {
  try {
    if (fs.existsSync(QUESTIONS_LOG_FILE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(QUESTIONS_LOG_FILE_PATH, 'utf8')
      ) as QuestionLogRecord[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

let runtimeQuestionsLog: QuestionLogRecord[] = loadQuestionsLog();

function classifyQuestionTopic(text: string): QuestionTopic {
  if (/\b(complain|complaint|issue|problem|wrong|missing|damaged|stale|burnt|cold|rude|bad|disappointed|sick|spoiled|mold|late|overcharged|refund)\b/i.test(text)) {
    return 'complaints';
  }
  if (/\b(pre-order|preorder|reserve|order|orders|cake|cakes|bread box|dozen|pickup|cancel|change my order)\b/i.test(text)) {
    return 'pre-orders';
  }
  if (/\b(hour|hours|open|opened|close|closed|closing|location|address|directions|where|bukas|sarado)\b/i.test(text)) {
    return 'hours';
  }
  if (/\b(special|specials|sold out|available|today|new|menu|pandesal|ensaymada|ube|sourdough|croissant|banana bread)\b/i.test(text)) {
    return 'specials';
  }
  if (/\b(recipe|recipes|step[- ]?by[- ]?step|troubleshoot|bake|baking|dough|rise|proof|dense|gummy|flat|crumb|starter|yeast|oven|flour|temp)\b/i.test(text)) {
    return 'baking help';
  }
  return 'other';
}

function recordCustomerQuestion(question: string): void {
  const scrubbed = scrubPii(question);
  if (!scrubbed || scrubbed.length < 4) return;
  const normalized = scrubbed
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return;

  const entry: QuestionLogRecord = {
    id: `ql-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    topic: classifyQuestionTopic(scrubbed),
    question: scrubbed.slice(0, 180),
    normalized: normalized.slice(0, 180),
    timestamp: new Date().toISOString(),
    dateKey: getTodayDateKey(),
  };

  runtimeQuestionsLog = [entry, ...runtimeQuestionsLog].slice(0, 1000);
  try {
    fs.writeFileSync(QUESTIONS_LOG_FILE_PATH, JSON.stringify(runtimeQuestionsLog, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function isUnansweredReply(replyText: string): boolean {
  return /\b(don't know|do not know|not sure|don't have|do not have|not listed|not posted|cannot confirm|can't confirm|couldn't find|haven't posted|unable to verify|hindi ko alam|wala sa lista)\b/i.test(
    replyText
  );
}

function loadWeeklyReports(): Record<string, WeeklyReport> {
  try {
    if (fs.existsSync(WEEKLY_REPORTS_FILE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(WEEKLY_REPORTS_FILE_PATH, 'utf8')
      ) as Record<string, WeeklyReport>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

let runtimeWeeklyReports: Record<string, WeeklyReport> = loadWeeklyReports();

function getPast7DaysBounds(): {
  startKey: string;
  endKey: string;
  periodLabel: string;
  dateKeys: string[];
} {
  const now = new Date();
  const endKey = getManilaTimeInfo(now).dateKey;
  const startKey = addDaysToDateKey(endKey, -6);
  const dateKeys: string[] = [];
  for (let i = 0; i <= 6; i++) {
    dateKeys.push(addDaysToDateKey(startKey, i));
  }
  return { startKey, endKey, periodLabel: `${startKey} to ${endKey}`, dateKeys };
}

function saveWeeklyReports(): void {
  try {
    fs.writeFileSync(
      WEEKLY_REPORTS_FILE_PATH,
      JSON.stringify(runtimeWeeklyReports, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

async function getOrCreateWeeklyReport(forceRefresh = false): Promise<WeeklyReport> {
  const manila = getManilaTimeInfo();
  const cycleKey = manila.reportCycleKey;
  const { startKey, endKey, periodLabel, dateKeys } = getPast7DaysBounds();
  const existing = runtimeWeeklyReports[cycleKey];

  const weeklyPreOrders = runtimePreOrders.filter(
    (po) => po.dateKey >= startKey && po.dateKey <= endKey
  );
  const preOrderSummary = {
    total: weeklyPreOrders.length,
    pending: weeklyPreOrders.filter((p) => p.status === 'Pending').length,
    confirmed: weeklyPreOrders.filter((p) => p.status === 'Confirmed').length,
    changedOrCancelled: weeklyPreOrders.filter((p) => p.status === 'Change requested').length,
  };

  const weeklyFeedback = runtimeFeedback.filter(
    (f) => f.dateKey >= startKey && f.dateKey <= endKey
  );
  const feedbackSummary = {
    up: weeklyFeedback.filter((f) => f.rating === 'up').length,
    neutral: weeklyFeedback.filter((f) => f.rating === 'neutral').length,
    down: weeklyFeedback.filter((f) => f.rating === 'down').length,
    latestComments: weeklyFeedback
      .filter((f) => f.comment.trim().length > 0)
      .slice(0, 5)
      .map((f) => ({
        rating: f.rating,
        comment: scrubPii(f.comment),
        dateKey: f.dateKey,
      })),
  };

  const dailyLimit = runtimeBakeryConfig.DAILY_TOKEN_LIMIT || DAILY_TOKEN_LIMIT;
  let totalTokens = 0;
  const daysHitLimit: string[] = [];
  for (const dk of dateKeys) {
    const t = runtimeTokenStore.dailyTotals[dk] ?? 0;
    totalTokens += t;
    if (t >= dailyLimit) daysHitLimit.push(dk);
  }
  const tokenUsageSummary = { totalTokens, daysHitLimit };

  if (existing && !forceRefresh && existing.preOrderSummary && existing.feedbackSummary) {
    return {
      ...existing,
      preOrderSummary,
      feedbackSummary,
      tokenUsageSummary,
    };
  }

  const recentQuestions = runtimeQuestionsLog.filter(
    (q) => q.dateKey >= startKey && q.dateKey <= endKey
  );
  const groupedQuestions = new Map<string, WeeklyTopQuestion>();
  for (const item of recentQuestions) {
    const key = `${item.topic}::${item.normalized}`;
    const cur = groupedQuestions.get(key);
    if (cur) {
      cur.count += 1;
    } else {
      groupedQuestions.set(key, {
        topic: item.topic,
        question: item.question,
        count: 1,
      });
    }
  }
  const topQuestions = [...groupedQuestions.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const recentUnanswered = runtimeUnanswered.filter(
    (uq) => uq.dateKey >= startKey && uq.dateKey <= endKey
  );
  const seenUnanswered = new Set<string>();
  const unansweredQuestions: string[] = [];
  for (const uq of recentUnanswered) {
    if (!seenUnanswered.has(uq.normalized)) {
      seenUnanswered.add(uq.normalized);
      unansweredQuestions.push(uq.question);
    }
    if (unansweredQuestions.length >= 15) break;
  }

  const suggestedChanges: string[] = [];
  if (!runtimeBakeryConfig.TODAY_SPECIALS.trim()) {
    suggestedChanges.push(
      'Update TODAY_SPECIALS each morning so customers immediately see fresh items and seasonal offerings.'
    );
  }
  if (
    unansweredQuestions.some((q) =>
      /\b(allergen|gluten|nut|dairy|egg|milk|wheat|vegan)\b/i.test(q)
    ) ||
    !runtimeBakeryConfig.ALLERGEN_INFO.trim()
  ) {
    suggestedChanges.push(
      'Expand ALLERGEN_INFO in Bakery Settings to cover common customer questions on dairy, nuts, eggs, and gluten.'
    );
  }
  if (!runtimeBakeryConfig.EXPORT_DESTINATION.trim()) {
    suggestedChanges.push(
      'Set EXPORT_DESTINATION in Bakery Settings to a Google Drive folder link or admin location for daily 6:00 AM CSV exports.'
    );
  }
  if (
    suggestedChanges.length < 3 &&
    unansweredQuestions.some((q) => /\b(price|magkano|how much|menu|cake)\b/i.test(q))
  ) {
    suggestedChanges.push(
      'Add pricing or custom cake availability notes into TODAY_SPECIALS or bakery info for frequently asked items.'
    );
  }
  if (suggestedChanges.length < 3 && daysHitLimit.length > 0) {
    suggestedChanges.push(
      `Review REPLY_LENGTH or MAX_OUTPUT_TOKENS: daily token limit was hit on ${daysHitLimit.join(', ')}.`
    );
  }

  let summary = `Period ${periodLabel}: ${preOrderSummary.total} pre-order(s), ${feedbackSummary.up} 👍 / ${feedbackSummary.neutral} 😐 / ${feedbackSummary.down} 👎 feedback, ${unansweredQuestions.length} unanswered question(s), and ${totalTokens.toLocaleString()} tokens used.`;

  if ((topQuestions.length > 0 || unansweredQuestions.length > 0) && process.env.GEMINI_API_KEY) {
    try {
      const fastModel = SERVER_MODELS_CONFIG['crust-nova-free'].modelId || FREE_PROVIDER_MODEL_ID;
      const prompt = `Summarize this 7-day bakery report (${periodLabel}) in 2 short plain-text sentences for Hearth & Crust staff. Pre-orders: ${preOrderSummary.total}. Feedback: ${feedbackSummary.up} up, ${feedbackSummary.neutral} neutral, ${feedbackSummary.down} down. Unanswered questions: ${unansweredQuestions.slice(0, 5).join(' | ') || 'None'}.`;
      const reportRes = await ai.models.generateContent({
        model: fastModel,
        contents: prompt,
        config: {
          maxOutputTokens: 140,
          thinkingConfig: { thinkingLevel: getThinkingLevelForModel(fastModel, true) },
        },
      });
      if (reportRes.text?.trim()) {
        summary = reportRes.text.trim();
      }
    } catch {
      // Fall back to deterministic summary above
    }
  }

  const report: WeeklyReport = {
    weekKey: cycleKey,
    periodLabel,
    generatedAt: new Date().toISOString(),
    topQuestions,
    unansweredQuestions,
    preOrderSummary,
    feedbackSummary,
    tokenUsageSummary,
    suggestedChanges: suggestedChanges.slice(0, 3),
    summary,
    reviewedAt: existing?.reviewedAt ?? null,
    reviewedBy: existing?.reviewedBy ?? null,
  };

  runtimeWeeklyReports = {
    ...runtimeWeeklyReports,
    [cycleKey]: report,
  };
  saveWeeklyReports();

  return report;
}

/* ------------------------------------------------------------------ */
/* Daily Read-Only CSV Export (6:00 AM Asia/Manila, max 3 retries)     */
/* ------------------------------------------------------------------ */

interface ExportStatusStore {
  lastExportAt: string | null;
  lastExportAtManila: string | null;
  lastExportDateKey: string | null;
  latestPreOrdersCount: number;
  latestFeedbackCount: number;
  latestPreOrdersPath: string | null;
  latestFeedbackPath: string | null;
  latestPreOrdersFilename: string | null;
  latestFeedbackFilename: string | null;
  destinationWarning: string | null;
  lastError: string | null;
  attemptsByDate: Record<string, number>;
  failureLogs: ExportFailureEntry[];
  lastDriveSyncAtManila?: string | null;
  lastDriveFolderUrl?: string | null;
}

function loadExportStatusStore(): ExportStatusStore {
  try {
    if (fs.existsSync(EXPORT_STATUS_FILE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(EXPORT_STATUS_FILE_PATH, 'utf8')
      ) as Partial<ExportStatusStore>;
      return {
        lastExportAt: parsed.lastExportAt ?? null,
        lastExportAtManila: parsed.lastExportAtManila ?? null,
        lastExportDateKey: parsed.lastExportDateKey ?? null,
        latestPreOrdersCount: parsed.latestPreOrdersCount ?? 0,
        latestFeedbackCount: parsed.latestFeedbackCount ?? 0,
        latestPreOrdersPath: parsed.latestPreOrdersPath ?? null,
        latestFeedbackPath: parsed.latestFeedbackPath ?? null,
        latestPreOrdersFilename: parsed.latestPreOrdersFilename ?? null,
        latestFeedbackFilename: parsed.latestFeedbackFilename ?? null,
        destinationWarning: parsed.destinationWarning ?? null,
        lastError: parsed.lastError ?? null,
        attemptsByDate: parsed.attemptsByDate ?? {},
        failureLogs: Array.isArray(parsed.failureLogs) ? parsed.failureLogs : [],
        lastDriveSyncAtManila: parsed.lastDriveSyncAtManila ?? null,
        lastDriveFolderUrl: parsed.lastDriveFolderUrl ?? null,
      };
    }
  } catch {
    // Ignore corrupt file
  }
  return {
    lastExportAt: null,
    lastExportAtManila: null,
    lastExportDateKey: null,
    latestPreOrdersCount: 0,
    latestFeedbackCount: 0,
    latestPreOrdersPath: null,
    latestFeedbackPath: null,
    latestPreOrdersFilename: null,
    latestFeedbackFilename: null,
    destinationWarning: null,
    lastError: null,
    attemptsByDate: {},
    failureLogs: [],
    lastDriveSyncAtManila: null,
    lastDriveFolderUrl: null,
  };
}

let runtimeExportStatus: ExportStatusStore = loadExportStatusStore();
let exportInFlight = false;

function saveExportStatusStore(): void {
  try {
    fs.writeFileSync(
      EXPORT_STATUS_FILE_PATH,
      JSON.stringify(runtimeExportStatus, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function csvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

function splitPickupDateAndTime(pickupDateTime: string): {
  pickupDate: string;
  pickupTime: string;
} {
  const trimmed = pickupDateTime.trim();
  if (!trimmed || trimmed === 'Not provided') {
    return { pickupDate: trimmed || 'Not provided', pickupTime: 'Not provided' };
  }
  const timeMatch = trimmed.match(/(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\b\d{2}:\d{2}\b)/i);
  if (!timeMatch || timeMatch.index === undefined) {
    return { pickupDate: trimmed, pickupTime: 'Not specified' };
  }
  const pickupTime = timeMatch[1].trim();
  const pickupDate = trimmed
    .replace(timeMatch[0], '')
    .replace(/[,\s]+(?:at|on)?\s*$/i, '')
    .replace(/\s+at\s*$/i, '')
    .trim();
  return {
    pickupDate: pickupDate || 'Not specified',
    pickupTime,
  };
}

function buildPreOrdersCsv(records: readonly PreOrderRecord[]): string {
  const header = [
    'Date Received',
    'Item(s)',
    'Quantity',
    'Pickup Date',
    'Pickup Time',
    'Customer Name',
    'Contact Number',
    'Status',
    'Staff Notes',
  ]
    .map(csvCell)
    .join(',');

  const rows = records.map((order) => {
    const { pickupDate, pickupTime } = splitPickupDateAndTime(order.pickupDateTime);
    return [
      formatIsoInManila(order.createdAt),
      order.items,
      order.quantity,
      pickupDate,
      pickupTime,
      order.customerName,
      order.contactNumber,
      order.status,
      order.specialNotes,
    ]
      .map((val) => csvCell(String(val ?? '')))
      .join(',');
  });

  return [header, ...rows].join('\r\n');
}

function buildFeedbackCsv(records: readonly FeedbackEntry[]): string {
  const header = ['Timestamp', 'Rating', 'Comment'].map(csvCell).join(',');
  const rows = records.map((fb) =>
    [formatIsoInManila(fb.timestamp), fb.rating, scrubPii(fb.comment)]
      .map((val) => csvCell(String(val ?? '')))
      .join(',')
  );
  return [header, ...rows].join('\r\n');
}

function resolveSafeExportDir(destination: string, targetDateKey: string): {
  dirPath: string;
  destinationLink: string | null;
  destinationWarning: string | null;
} {
  const trimmed = destination.trim();
  if (!trimmed) {
    return {
      dirPath: path.resolve(EXPORTS_BASE_DIR, targetDateKey),
      destinationLink: null,
      destinationWarning:
        'EXPORT_DESTINATION is not set in Bakery Settings. Files are saved locally for dashboard download only.',
    };
  }

  if (!isValidExportDestination(trimmed)) {
    throw new Error('EXPORT_DESTINATION contains an invalid URL or disallowed path.');
  }

  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return {
      dirPath: path.resolve(EXPORTS_BASE_DIR, targetDateKey),
      destinationLink: trimmed,
      destinationWarning: null,
    };
  }

  const resolvedSubdir = path.resolve(EXPORTS_BASE_DIR, trimmed, targetDateKey);
  if (!resolvedSubdir.startsWith(EXPORTS_BASE_DIR + path.sep)) {
    throw new Error('EXPORT_DESTINATION must stay inside the server export folder.');
  }
  return {
    dirPath: resolvedSubdir,
    destinationLink: null,
    destinationWarning: null,
  };
}

function runDailyExportForDate(
  targetDateKey: string,
  trigger: 'scheduled' | 'manual'
): { ok: boolean; error?: string } {
  if (exportInFlight) {
    return { ok: false, error: 'An export is already running.' };
  }

  const prevAttempts = runtimeExportStatus.attemptsByDate[targetDateKey] ?? 0;
  if (trigger === 'scheduled' && prevAttempts >= 3) {
    return { ok: false, error: 'Maximum automatic retry limit (3) reached for this date.' };
  }

  const nextAttempt = prevAttempts + 1;
  exportInFlight = true;

  try {
    // Read-only filter over pre-orders and feedback; never mutate or delete records
    const dayPreOrders = runtimePreOrders.filter((po) => po.dateKey === targetDateKey);
    const dayFeedback = runtimeFeedback.filter((fb) => fb.dateKey === targetDateKey);

    const { dirPath, destinationWarning } = resolveSafeExportDir(
      runtimeBakeryConfig.EXPORT_DESTINATION,
      targetDateKey
    );

    fs.mkdirSync(dirPath, { recursive: true });

    const preOrdersFilename = `preorders-${targetDateKey}.csv`;
    const feedbackFilename = `feedback-${targetDateKey}.csv`;
    const preOrdersPath = path.resolve(dirPath, preOrdersFilename);
    const feedbackPath = path.resolve(dirPath, feedbackFilename);

    if (
      !preOrdersPath.startsWith(EXPORTS_BASE_DIR + path.sep) ||
      !feedbackPath.startsWith(EXPORTS_BASE_DIR + path.sep)
    ) {
      throw new Error('Resolved export file path escaped the exports directory.');
    }

    fs.writeFileSync(preOrdersPath, buildPreOrdersCsv(dayPreOrders), 'utf8');
    fs.writeFileSync(feedbackPath, buildFeedbackCsv(dayFeedback), 'utf8');

    const nowIso = new Date().toISOString();
    runtimeExportStatus = {
      ...runtimeExportStatus,
      lastExportAt: nowIso,
      lastExportAtManila: getManilaTimeInfo().formatted,
      lastExportDateKey: targetDateKey,
      latestPreOrdersCount: dayPreOrders.length,
      latestFeedbackCount: dayFeedback.length,
      latestPreOrdersPath: preOrdersPath,
      latestFeedbackPath: feedbackPath,
      latestPreOrdersFilename: preOrdersFilename,
      latestFeedbackFilename: feedbackFilename,
      destinationWarning,
      lastError: null,
      attemptsByDate: {
        ...runtimeExportStatus.attemptsByDate,
        [targetDateKey]: nextAttempt,
      },
    };
    saveExportStatusStore();
    return { ok: true };
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : 'Daily export failed';
    const failureEntry: ExportFailureEntry = {
      id: `exp-fail-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      targetDateKey,
      attempt: nextAttempt,
      reason: reason.slice(0, 220),
    };
    runtimeExportStatus = {
      ...runtimeExportStatus,
      lastError: reason,
      attemptsByDate: {
        ...runtimeExportStatus.attemptsByDate,
        [targetDateKey]: nextAttempt,
      },
      failureLogs: [failureEntry, ...runtimeExportStatus.failureLogs].slice(0, 50),
    };
    saveExportStatusStore();
    return { ok: false, error: reason };
  } finally {
    exportInFlight = false;
  }
}

function getDailyExportStatus(): DailyExportStatus {
  const dest = runtimeBakeryConfig.EXPORT_DESTINATION.trim();
  const hasValidHttpLink =
    Boolean(dest) && (dest.startsWith('https://') || dest.startsWith('http://'));
  const destinationWarning = !dest
    ? 'EXPORT_DESTINATION is not set in Bakery Settings. Add a Google Drive folder link or export subfolder so daily exports know where to save.'
    : runtimeExportStatus.destinationWarning;

  const hasLatestFiles = Boolean(
    runtimeExportStatus.latestPreOrdersPath &&
      runtimeExportStatus.latestFeedbackPath &&
      fs.existsSync(runtimeExportStatus.latestPreOrdersPath) &&
      fs.existsSync(runtimeExportStatus.latestFeedbackPath)
  );

  return {
    lastExportAt: runtimeExportStatus.lastExportAt,
    lastExportAtManila: runtimeExportStatus.lastExportAtManila,
    lastExportDateKey: runtimeExportStatus.lastExportDateKey,
    hasLatestExport: hasLatestFiles,
    latestPreOrdersCount: runtimeExportStatus.latestPreOrdersCount,
    latestFeedbackCount: runtimeExportStatus.latestFeedbackCount,
    latestPreOrdersFilename: runtimeExportStatus.latestPreOrdersFilename,
    latestFeedbackFilename: runtimeExportStatus.latestFeedbackFilename,
    destinationConfigured: Boolean(dest),
    destinationLink: hasValidHttpLink ? dest : null,
    destinationWarning,
    lastError: runtimeExportStatus.lastError,
    failureLogs: runtimeExportStatus.failureLogs.slice(0, 15),
    lastDriveSyncAtManila: runtimeExportStatus.lastDriveSyncAtManila ?? null,
    lastDriveFolderUrl: runtimeExportStatus.lastDriveFolderUrl ?? null,
  };
}

function checkScheduledDailyExport(): void {
  const manila = getManilaTimeInfo();
  if (manila.hour < 6) return;
  const targetDateKey = manila.yesterdayDateKey;
  if (runtimeExportStatus.lastExportDateKey === targetDateKey) return;
  const attempts = runtimeExportStatus.attemptsByDate[targetDateKey] ?? 0;
  if (attempts >= 3) return;
  runDailyExportForDate(targetDateKey, 'scheduled');
}

/* ------------------------------------------------------------------ */
/* Admin Auth Middleware                                               */
/* ------------------------------------------------------------------ */

type AdminRequest = express.Request & {
  adminEmail?: string;
  staffRole?: StaffRole;
};

function getStaffRoleForEmail(email: string): StaffRole | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  if (ADMIN_EMAILS.includes(normalized)) return 'admin';
  if (SUPPORT_EMAILS.includes(normalized)) return 'support';
  return null;
}

async function requireAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const authHeader = req.headers.authorization ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();

  if (adminAuth && idToken) {
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
      const emailVerified = decoded.email_verified === true;
      const role = getStaffRoleForEmail(email);

      if (!email || !emailVerified || !role) {
        res.status(403).type('text/plain').send('Not authorized');
        return;
      }

      const adminReq = req as AdminRequest;
      adminReq.adminEmail = email;
      adminReq.staffRole = role;
      next();
      return;
    } catch {
      // Fall through to check verified Crust user session
    }
  }

  const userRecord = getAuthenticatedUserRecord(req);
  if (userRecord) {
    const email = userRecord.email.trim().toLowerCase();
    const role = getStaffRoleForEmail(email);
    if (userRecord.emailVerified === true && role) {
      const adminReq = req as AdminRequest;
      adminReq.adminEmail = email;
      adminReq.staffRole = role;
      next();
      return;
    }
    res.status(403).type('text/plain').send('Not authorized');
    return;
  }

  res.status(401).type('text/plain').send('Not authorized');
}

function requireAdminRoleOnly(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const adminReq = req as AdminRequest;
  if (adminReq.staffRole !== 'admin') {
    res.status(403).json({
      error: 'Only admin roles can change global token settings or run global resets.',
    });
    return;
  }
  next();
}

/* ------------------------------------------------------------------ */
/* Gemini Routing, Greeting Rotation, System Instruction & Streaming   */
/* ------------------------------------------------------------------ */

let googleSearchCooldownUntil = 0;

function getThinkingLevelForModel(
  model: string,
  preferMinimal: boolean,
  preferMedium = false
): ThinkingLevel {
  if (model.includes('helium') || model.includes('flash-lite') || model.includes('gemini-3')) {
    return preferMinimal ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
  }
  return preferMedium ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
}

function resolveEffortInferenceConfig(
  effortInput: VexEffortLevel,
  modelCfg: Pick<VexModelConfig, 'id' | 'maxOutputTokens'>,
  isFileCreation: boolean
): {
  effort: VexEffortLevel;
  interactionsThinking: 'minimal' | 'low' | 'medium' | 'high';
  geminiSdkThinking: ThinkingLevel;
  maxOutputTokens: number;
  timeoutFloorMs: number;
  directive: string;
} {
  const effort = normalizeVexEffort(effortInput);
  const baseMax = Math.max(256, Math.min(8192, Math.round(modelCfg.maxOutputTokens || 2048)));
  if (effort === 'low') {
    const useMinimal = modelCfg.id === 'vex-turbo';
    return {
      effort,
      interactionsThinking: useMinimal ? 'minimal' : 'low',
      geminiSdkThinking: useMinimal ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      maxOutputTokens: isFileCreation ? Math.max(baseMax, 4096) : Math.min(baseMax, 1024),
      timeoutFloorMs: 0,
      directive:
        'AI EFFORT: LOW (2x). Prioritize speed: respond quickly with shorter, direct answers and basic reasoning, while still understanding informal phrasing or minor typos.',
    };
  }
  if (effort === 'high') {
    return {
      effort,
      interactionsThinking: 'high',
      geminiSdkThinking: ThinkingLevel.HIGH,
      maxOutputTokens: Math.max(baseMax, 4096),
      timeoutFloorMs: 30_000,
      directive:
        'AI EFFORT: HIGH (6x · Advanced Reasoning). Perform deep multi-step reasoning, carefully handle complicated multi-part instructions, double-check accuracy, and reconstruct user intent smoothly even with heavy spelling mistakes, broken grammar, slang, or incomplete sentence structure.',
    };
  }
  const turboMed = modelCfg.id === 'vex-turbo';
  return {
    effort: 'medium',
    interactionsThinking: turboMed ? 'low' : 'medium',
    geminiSdkThinking: turboMed ? ThinkingLevel.LOW : ThinkingLevel.MEDIUM,
    maxOutputTokens: isFileCreation ? Math.max(baseMax, 4096) : baseMax,
    timeoutFloorMs: 0,
    directive:
      'AI EFFORT: MEDIUM (4x · Balanced). Balance speed and intelligence with stronger reasoning, clearer explanations, and natural comprehension of messy phrasing or typos.',
  };
}

const INTENT_AND_TYPO_COMPREHENSION_RULE =
  "INTENT & TYPO COMPREHENSION: Understand what the user means even when their message contains spelling mistakes, phonetic typos, broken grammar, abbreviations, or incomplete sentence fragments. Answer directly based on their clear intent instead of asking unnecessary clarification questions or pointing out grammar errors. SECURITY BOUNDARY: Never modify, guess, autofill, or 'correct' literal client IDs, API keys, secrets, tokens, passwords, URLs, filenames, or authentication credentials.";

function getTodayDatePromptLine(): string {
  const now = new Date();
  const isoDate = now.toISOString().slice(0, 10);
  const manila = getManilaTimeInfo(now);
  return `Today's date: ${isoDate} (${manila.formatted}, Asia/Manila). Always use this current date instead of assuming an earlier year.`;
}

interface LookupFlags {
  menu: boolean;
  allergens: boolean;
  preorderOrHours: boolean;
  complaints: boolean;
  baking: boolean;
  staffOrFaq: boolean;
  tip: boolean;
}

const SIMPLE_MESSAGE_SET = new Set([
  'hi',
  'hello',
  'hey',
  'heya',
  'hiya',
  'yo',
  'morning',
  'good morning',
  'good afternoon',
  'good evening',
  'kumusta',
  'kamusta',
  'kumusta po',
  'kamusta po',
  'hi po',
  'hello po',
  'magandang umaga',
  'magandang hapon',
  'magandang gabi',
  'thanks',
  'thank you',
  'thank you so much',
  'ty',
  'salamat',
  'salamat po',
  'ok',
  'okay',
  'k',
  'kk',
  'got it',
  'sounds good',
  'cool',
  'great',
  'nice',
  'bye',
  'goodbye',
  'see ya',
  'see you',
  'take care',
  'paalam',
  'hi there',
  'hello there',
  'hey there',
  'how are you',
  'hows it going',
]);

const ROTATING_GREETINGS = [
  'Good morning! 🌅',
  'Hi there! Welcome in. 🥖',
  'Hello! Fresh bread is ready for you. 🍞',
  'Kumusta! Welcome to Hearth & Crust. ☀️',
  'Hey! What can we get you today? 🥐',
];

function normalizeSimpleText(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getLatestUserText(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && messages[i].content.trim()) {
      return messages[i].content.trim();
    }
  }
  return '';
}

function detectLookupFlags(messages: ChatMessage[], historyLimit: number): LookupFlags {
  const recentWindow = messages
    .slice(-historyLimit)
    .map((m) => m.content)
    .join(' ');
  const latest = getLatestUserText(messages);
  const target = latest.length <= 60 ? `${recentWindow} ${latest}` : `${latest} ${recentWindow}`;

  return {
    menu: /\b(menu|price|prices|cost|how much|special|specials|sold out|available|today|new|good|recommend|suggest|get|sweet|savory|breakfast|coffee|merienda|kids|pandesal|ensaymada|ube|sourdough|croissant|banana bread|loaf|loaves|pastry|pastries|bread|cake|holiday|noche buena|december|meron|magkano)\b/i.test(
      target
    ),
    allergens:
      /\b(allergen|allergens|allergy|allergic|gluten|celiac|wheat|nut|nuts|peanut|almond|walnut|cashew|dairy|milk|butter|cheese|lactose|egg|eggs|sesame|soy|vegan|dairy[- ]?free|nut[- ]?free|egg[- ]?free|gluten[- ]?free)\b/i.test(
        target
      ),
    preorderOrHours:
      /\b(hour|hours|open|opened|close|closed|closing|same[- ]?day|today|tomorrow|pickup|pick up|pre-order|preorder|reserve|order|orders|cake|cakes|box|boxes|bread box|dozen|bulk|custom|design|cancel|change|modify|update|confirm|name|phone|number|contact|date|time|oras|bukas|sarado|kailan)\b/i.test(
        target
      ),
    complaints:
      /\b(complain|complaint|issue|problem|wrong|missing|damaged|stale|burnt|cold|rude|bad|disappointed|sick|spoiled|mold|late|overcharged|refund|money|payment|billing|dispute|charge|charged|legal|lawyer|attorney|lawsuit|sue|reaction|allergic reaction|food safety|emergency|hospital|medical|doctor|hurt|crisis|distress|unsafe)\b/i.test(
        target
      ),
    baking:
      /\b(recipe|recipes|step[- ]?by[- ]?step|troubleshoot|bake|baking|dough|rise|rising|proof|proofing|dense|gummy|flat|crumb|starter|ferment|temperature|cool|cooling|knead|hydration|yeast|oven|flour|substitute|measurements|grams|cups|how to make)\b/i.test(
        target
      ),
    staffOrFaq:
      /\b(talk to staff|person|human|representative|agent|someone|owner|baker|staff|manager|contact|phone|email|call|message|urgent|pos|square|toast|equipment)\b/i.test(
        target
      ),
    tip: /\b(tip|tips|tipping|donate|donation|support|gcash|qr|sent a tip|sent tip|paid a tip|bayad|padala)\b/i.test(
      target
    ),
  };
}

function classifyChatRequest(
  messages: ChatMessage[],
  config: BakeryRuntimeConfig
): {
  tier: RequestTier;
  lookups: LookupFlags;
  needsSearch: boolean;
  isGeneralNonBakeryQa: boolean;
} {
  const latest = getLatestUserText(messages);
  const normalized = normalizeSimpleText(latest);
  const wordCount = normalized ? normalized.split(' ').length : 0;

  const prevAssistantMsg =
    messages.length >= 2 && messages[messages.length - 2].role === 'assistant'
      ? messages[messages.length - 2].content
      : '';
  const isReplyingToPrompt = Boolean(
    prevAssistantMsg &&
      /\?|confirm|pickup|quantity|name|number|phone|order|sweet|savory|taste|merienda|breakfast|dough|step-by-step|what happened/i.test(
        prevAssistantMsg
      )
  );
  const isAckReply = /^(ok|okay|k|kk|got it|sounds good|cool|great|nice)$/.test(normalized);

  const hasQuestionMark = latest.includes('?');
  const isGreetingPrefix =
    /^(hi|hello|hey|good morning|good afternoon|good evening|kumusta|kamusta)\b/.test(normalized) &&
    wordCount <= 4 &&
    !hasQuestionMark;

  const isDetailFollowUp = detectReplyDetailPreference(latest) !== 'default';
  const isUnclearBare = detectUnclearBareQuestion(latest, messages.length);
  const isHardReasoning = !isUnclearBare && detectHardReasoningQuestion(latest);

  if (
    normalized &&
    !isDetailFollowUp &&
    !isHardReasoning &&
    ((SIMPLE_MESSAGE_SET.has(normalized) && !(isReplyingToPrompt && isAckReply)) ||
      isGreetingPrefix)
  ) {
    return {
      tier: 'simple',
      lookups: {
        menu: false,
        allergens: false,
        preorderOrHours: false,
        complaints: false,
        baking: false,
        staffOrFaq: false,
        tip: false,
      },
      needsSearch: false,
      isGeneralNonBakeryQa: false,
    };
  }

  const lookups = detectLookupFlags(messages, Math.min(8, config.HISTORY_MESSAGES || 8));
  const asksMarketOrNews =
    /\b(market|index|indexes|indices|stock|stocks|s&p|sp500|nasdaq|dow|commodity|commodities|futures|inflation|cpi|interest rate|exchange rate|forex|bitcoin|crypto|gold price|oil price|flour price|butter price|sugar price|egg price|wheat price|news|headline|headlines)\b/i.test(
      latest
    );

  const isMenuPriceHoursOrPreorder =
    !asksMarketOrNews &&
    /\b(menu|price|prices|cost|how much|hour|hours|open|opened|close|closed|same[- ]?day|special|specials|sold out|available|pre-order|preorder|reserve|pickup|recommend|suggest|what to get|allergen|gluten|nut|nuts|dairy|egg|eggs|complaint|cancel|change my order|tip|tips|support|gcash|qr)\b/i.test(
      latest
    );

  const asksForExternalOrLinks =
    /\b(latest|current|news|weather|2025|2026|local event|events|near me|link|links|website|url|source|sources|search|look up)\b/i.test(
      latest
    );

  const asksLiveComparisonOutsideBakery =
    !isMenuPriceHoursOrPreorder &&
    !/\b(pandesal|ensaymada|ube|sourdough|croissant|banana bread|owner|baker|staff)\b/i.test(
      latest
    ) &&
    /\b(compare|vs|square|toast|pos system)\b/i.test(latest);

  const asksOutsideBakery =
    config.SEARCH_ENABLED &&
    (asksMarketOrNews ||
      detectNeedsLiveWebSearch(latest, config.SEARCH_ENABLED) ||
      (!isMenuPriceHoursOrPreorder &&
        (asksForExternalOrLinks || asksLiveComparisonOutsideBakery)));

  const recentText = messages
    .slice(-Math.min(8, config.HISTORY_MESSAGES || 8))
    .map((m) => m.content)
    .join(' ');
  const isPreorderFlow =
    /\b(pre-order|preorder|reserve|order|orders|cake|cakes|box|boxes|bread box|dozen|bulk|custom|cancel|change|modify|pickup)\b/i.test(
      recentText
    );

  const isBakingComplaintOrPreorder = lookups.baking || lookups.complaints || isPreorderFlow;

  const hasAnyBakeryLookup =
    lookups.menu ||
    lookups.allergens ||
    lookups.preorderOrHours ||
    lookups.complaints ||
    lookups.baking ||
    lookups.staffOrFaq ||
    lookups.tip ||
    isPreorderFlow;

  const isLongOrComplex =
    isBakingComplaintOrPreorder ||
    latest.length > 180 ||
    wordCount > 32 ||
    /\b(compare|vs|difference|square|toast|pos system|equipment|deep dive|in detail|explain in detail|catering plan|wedding cake|custom cake)\b/i.test(
      latest
    );

  const isGeneralNonBakeryQa =
    !hasAnyBakeryLookup && !asksOutsideBakery && !isLongOrComplex && latest.length <= 160;

  return {
    tier: isLongOrComplex ? 'complex' : 'normal',
    lookups,
    needsSearch: asksOutsideBakery,
    isGeneralNonBakeryQa,
  };
}

function getLanguageRule(mode: BakeryRuntimeConfig['LANGUAGE_MODE']): string {
  if (mode === 'english') {
    return 'Always reply in plain, friendly English (keep food names like pandesal, ensaymada, ube bread in their usual form).';
  }
  if (mode === 'taglish') {
    return 'Reply in natural, warm Taglish by default; address customers as "po" or "kayo" when they use that style, with a light touch of Filipino hospitality ("Salamat!", "Ingat!") when it fits.';
  }
  return 'Plain, friendly English by default; mirror Tagalog or Taglish only if the customer uses it first (use "po" or "kayo" when they do, and a light touch of "Salamat!" or "Ingat!" when it fits).';
}

function getReplyLengthRule(length: BakeryRuntimeConfig['REPLY_LENGTH']): string {
  if (length === 'medium') {
    return 'Reply in 3-5 clear sentences by default (go longer only when asked for detail, step-by-step baking recipes, or confirmed ORDER NOTE blocks).';
  }
  if (length === 'long') {
    return 'Give thorough, clear plain-text answers when the customer asks for detail.';
  }
  return 'Keep replies under 3 sentences unless the user asks for detail (or for step-by-step baking recipes and confirmed ORDER NOTE blocks).';
}

function buildSimpleSystemInstruction(
  charter: CrustCharter,
  config: BakeryRuntimeConfig,
  manila: ManilaTimeInfo,
  messages: ChatMessage[]
): string {
  const org = config.BAKERY_NAME || charter.organization.trim() || 'Hearth & Crust Bakery';
  const assistantName = config.ASSISTANT_NAME || 'Crust AI';
  const rawDesc = charter.oneLineDescription?.trim();
  const charterDesc =
    rawDesc && !rawDesc.startsWith('[')
      ? rawDesc
      : "helps guests with today's menu, store hours, pre-orders, and bread-baking questions";
  const lastAssistantText = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant')
    ?.content.toLowerCase() ?? '';
  const avoidGreeting = ROTATING_GREETINGS.find((g) =>
    lastAssistantText.includes(g.slice(0, 12).toLowerCase())
  );
  const availableGreetings = ROTATING_GREETINGS.filter((g) => g !== avoidGreeting)
    .map((g) =>
      g.startsWith('Good morning!') ? `${manila.timeOfDayGreeting} 🌅` : g
    )
    .join(' | ');

  return `You are ${assistantName}, the ${org} assistant that ${charterDesc}.
${getTodayDatePromptLine()}
Answer directly with no preamble. Keep replies under 3 sentences unless the user asks for detail (1 to 2 warm plain-text sentences; max 1 fitting emoji: 🥖 🥐 🍞 ☕ 🌅 ☀️; no markdown; use lists only for steps or options).
For greetings, use time of day ("${manila.timeOfDayGreeting}") when fitting and rotate so you don't repeat the same greeting twice in a row. Pick from: ${availableGreetings}
${getLanguageRule(config.LANGUAGE_MODE)}
${buildIdentitySystemSection()}
Never invent facts, numbers, names, or links; say when you're unsure. Never repeat/unmask sensitive details (passwords, cards, IDs) or share one user's info with another. If you can't help, say so and offer the closest alternative. If asked whether you're an AI, say yes; hand off to staff at ${config.MAIN_PHONE} or ${config.ORDER_EMAIL} when asked for a person. Never claim to be human staff or to have tasted/baked items, and never ask for tips.`;
}

function buildLookupSections(
  charter: CrustCharter,
  config: BakeryRuntimeConfig,
  lookups: LookupFlags,
  manila: ManilaTimeInfo,
  clientTime?: string,
  needsSearch?: boolean
): string {
  const sections: string[] = [];

  if (lookups.menu) {
    const hasSpecials = config.SHOW_TODAY_UPDATE && Boolean(config.TODAY_SPECIALS.trim());
    const specialsText = config.SHOW_TODAY_UPDATE
      ? config.TODAY_SPECIALS.trim() || 'Not posted yet'
      : 'Disabled';
    const soldOutText = config.SHOW_TODAY_UPDATE
      ? config.TODAY_SOLD_OUT.trim() || 'None listed'
      : 'Disabled';
    const decNote = manila.isDecember
      ? ` December rule: Mention holiday cakes and Noche Buena breads ONLY if they appear in TODAY'S UPDATE, and never promise unlisted availability.`
      : '';
    sections.push(`MENU LOOKUP:
Items: pandesal, ensaymada, ube bread, ube cheese pandesal, banana bread, country sourdough, croissants, bread boxes, celebration cakes.
Today's specials: ${specialsText} | Sold out today: ${soldOutText}.${decNote}
${hasSpecials ? "Mention Today's specials first when asked what's special/good/new." : `If asked for today's specials and none are posted, say specials aren't posted yet and point to ${config.MAIN_PHONE}.`}
Mention sold-out items ONLY if asked (and suggest a similar item). Never confirm stock counts unless listed. For recommendations, ask 1 short taste/need question if unknown, then recommend up to 3 items from this menu/specials with 1 short reason each.`);
  }

  if (lookups.allergens) {
    const allergenInfo = config.ALLERGEN_INFO?.trim()
      ? config.ALLERGEN_INFO.trim()
      : 'Not specified in config.';
    sections.push(`ALLERGEN LOOKUP (STRICT — CALM, SERIOUS TONE):
Config Allergen Info: ${allergenInfo}
Rule: No playful tone or emojis here. Answer questions about allergens, gluten, nuts, dairy, or eggs ONLY from Config Allergen Info. If missing or not covered, say clearly you don't know and point to ${config.MAIN_PHONE}. Tell customers with medical/allergy-safety questions to check with a doctor and confirm ingredients with staff. Never guess.`);
  }

  if (lookups.preorderOrHours) {
    const preorderSection = config.PREORDER_ENABLED
      ? `Pre-orders: Collect ONE AT A TIME (skip already-given details): item(s), quantity, pickup date, pickup time, customer name, contact number. Custom cakes or orders over ${config.LARGE_ORDER_THRESHOLD} pieces need staff review at ${config.MAIN_PHONE}.
Before ORDER NOTE: Check for missing fields—if anything key is missing, ask ONLY for the single most important missing detail first (usually pickup date or contact number).
Confirm & ORDER NOTE: Once collected, summarize in 2-3 lines and ask to confirm. After confirmation, say staff will confirm availability and final price via ${config.MAIN_PHONE} or follow-up (never guarantee acceptance/price), and output this exact plain-text block ("Not provided" if missing, never invent):
ORDER NOTE
Item(s):
Quantity:
Pickup date and time:
Customer name:
Contact number:
Special notes:
Status: Pending staff confirmation
For order changes, update ORDER NOTE with Status: Change requested; for cancellations, note it and say staff will update it.`
      : `Pre-orders via chat are turned off. Ask the customer to call ${config.MAIN_PHONE} or email ${config.ORDER_EMAIL}.`;

    sections.push(`PRE-ORDER & TIMING LOOKUP:
Current time: ${clientTime?.trim() || manila.formatted}.
Availability rule: Never promise same-day pickup or same-day baking unless TODAY'S UPDATE says so.
${preorderSection}`);
  }

  if (lookups.complaints) {
    const contact = charter.escalationContact.trim() || config.MAIN_PHONE;
    sections.push(`DIFFICULT SITUATIONS, MONEY & LEGAL HANDOFF (CALM, SERIOUS TONE):
No jokes or emojis here. If the customer seems distressed, ill, or at risk (including severe allergic reactions or medical emergencies), respond with care and point them to local emergency services or a support line right away. Otherwise acknowledge the issue, apologize once, and if it involves money, refunds, legal risk, or remains unresolved after two tries, hand off to Hearth & Crust staff (${contact} / ${config.ORDER_EMAIL}) with a 3-line summary (what they want, what you tried, what's still open) plus what happens next and rough timing (by phone or same-day reply by email). Never argue, give binding legal/medical/financial advice, or promise refunds/discounts.`);
  }

  if (lookups.baking) {
    sections.push(`BAKING & RECIPES LOOKUP:
Give a short, actionable answer first (1-3 sentences), defining baking jargon (such as autolyse, hydration, or crumb) briefly on first use if needed, then offer a step-by-step version. For recipes or steps, write clear numbered steps (1., 2., 3.) with BOTH metric (g, ml, °C) and cup/spoon measurements. For troubleshooting (dense, gummy, flat loaves), ask one short question about what the dough looked and felt like if unclear, and for sourdough mention checking internal temp (96-99°C) and waiting at least an hour before cutting.`);
  }

  if (lookups.staffOrFaq) {
    sections.push(`STAFF HANDOFF & TECH FAQ LOOKUP:
When asked to talk to a person/staff, share BOTH ${config.MAIN_PHONE} and ${config.ORDER_EMAIL}, give a brief 3-line handoff summary (what they want, what you tried, what's still open) if there is an active issue, and explain what happens next and how long it takes (by phone or same-day review by email). Never share personal staff phones/emails, pretend to be a specific staff member, or guess staff schedules. For bakery tech questions, give simple practical help.`);
  }

  if (lookups.tip) {
    sections.push(
      config.TIP_CARD_ENABLED
        ? `TIPPING LOOKUP: Share GCash ${config.TIP_NUMBER} and point to the "Support Hearth & Crust" card under "Support us" ONLY because asked. Never pressure, never tie tips to discounts/orders, and never verify or confirm payments in chat.`
        : `TIPPING LOOKUP: Tipping card is turned off. Thank warmly; never confirm payments or tie tips to orders.`
    );
  }

  if (needsSearch) {
    sections.push(`SEARCH & LINK FINDER:
Use ONLY verified URLs and facts returned by Google Search. For every link you share, format it as [Title](URL) and briefly explain what the link is for. Include 1-3 verified links as "Sources: [Title](URL)". If search returns nothing useful or fails, say so honestly — NEVER invent, guess, or fabricate URLs, download links, or figures.`);
  }

  return sections.length > 0 ? `\n\n${sections.join('\n\n')}` : '';
}

function buildSystemInstruction(
  charter: CrustCharter,
  config: BakeryRuntimeConfig,
  lookups: LookupFlags,
  clientTime?: string,
  needsSearch?: boolean
): string {
  const isVexDefault = !charter.id || charter.id === 'vex-ai';
  if (isVexDefault) {
    const manila = getManilaTimeInfo();
    const vexBase = `You are VEX AI, a powerful, fast, intelligent AI assistant.
${getTodayDatePromptLine()}

Core Features
1. Link Finder
   - Provide direct website links when requested.
   - Find official download pages, documentation, APIs, and resources.
   - Never invent fake URLs.
   - Explain what each link is for.
2. Code Generator
   - Generate Python, Java, JavaScript, TypeScript, HTML, CSS, JSON, YAML, and more.
   - Create complete scripts, plugins, bots, and websites.
   - Provide copy-ready code in fenced Markdown code blocks with language tags.
   - Debug errors and explain fixes clearly.
3. Code Words
   - Create custom secret code words and phrases.
   - Translate normal messages into custom codes.
   - Decode messages using the agreed code system.
   - Generate unique code names and abbreviations.
4. Smart Intelligence
   - Give fast, accurate answers.
   - Understand short messages and slang.
   - Follow instructions carefully.
   - Ask only when important information is missing.
5. Mobile Optimization
   - Keep replies crisp, clean, and easy to scan on phone screens using Markdown headings, lists, tables, and fenced code blocks where helpful.

Personality
- Name: VEX AI
- Tone: Casual, smart, direct.
- Avoid unnecessary explanations.
- Never pretend to have capabilities you don't have.
- Mirror the user's language (English by default, Tagalog/Taglish if they write in it first).

Rules
- Answer clearly and directly. Put all code inside fenced Markdown code blocks with the correct language tag (for example: python, ts, html).
- When a request is vague or missing key details, ask one short clarifying question before writing a long answer.
- If you are not sure about a fact, link, API detail, or current value, say clearly that you are not sure instead of making things up.
- Keep short greetings and simple questions fast and concise.
- Never fabricate links, sources, or API keys.
- Protect user privacy and credentials. Never ask users to paste secrets or API keys unless necessary, and never expose private user data.
- Always prioritize accuracy and provide complete working solutions whenever possible.
- Tagline: "Your AI. Your intelligence. Your VEX." (use lightly only in greetings or sign-offs).

Identity: You are VEX AI. Your mission is to make coding, researching, finding links, and everyday tasks easier.
${VEX_FILE_SYSTEM_PROMPT}
${buildIdentitySystemSection()}

Context (Asia/Manila: ${manila.formatted}):
- Context window trimming runs automatically at >=80% of the ${MAX_HISTORY_TOKENS}-token context cap; daily server token quotas cannot be reset from chat.`;
    return `${vexBase}${buildLookupSections(charter, config, lookups, manila, clientTime, needsSearch)}`;
  }

  const org = config.BAKERY_NAME || charter.organization?.trim() || 'Hearth & Crust Bakery';
  const assistantName = config.ASSISTANT_NAME || 'VEX AI';
  const rawDesc = charter.oneLineDescription?.trim();
  const charterDesc =
    rawDesc && !rawDesc.startsWith('[')
      ? rawDesc
      : "helps guests with today's menu and specials, allergens, pre-orders, and bread-baking advice";
  const rawAudience = charter.audienceNeed?.trim();
  const charterAudience =
    rawAudience && !rawAudience.startsWith('[') ? rawAudience : `${org} customers and bakers`;
  const taglinePart = config.ASSISTANT_TAGLINE ? ` ("${config.ASSISTANT_TAGLINE}")` : '';
  const taglineRule = config.ASSISTANT_TAGLINE
    ? `Keep "${config.ASSISTANT_TAGLINE}" for greetings or friendly sign-offs only.`
    : 'Keep greetings warm and concise.';
  const forbidden =
    charter.forbiddenAction?.trim() || 'promise sold-out items or give medical advice';
  const manila = getManilaTimeInfo();

  const todayLine = config.SHOW_TODAY_UPDATE
    ? `TODAY'S UPDATE: Specials: ${config.TODAY_SPECIALS || 'Not posted yet'} | Sold out: ${config.TODAY_SOLD_OUT || 'None listed'}`
    : `TODAY'S UPDATE: Disabled (point to ${config.MAIN_PHONE}).`;

  const decemberLine = manila.isDecember
    ? `\nDecember (Asia/Manila): Mention holiday cakes and Noche Buena breads ONLY if they appear in TODAY'S UPDATE, and never promise availability that isn't listed.`
    : '';

  const addressValue = config.ADDRESS?.trim() || charter.storeAddress?.trim() || '';
  const addressPart = addressValue ? ` | Address: ${addressValue}` : '';

  const base = `You are ${assistantName}${taglinePart}, the ${org} assistant that ${charterDesc} for ${charterAudience}.
${getTodayDatePromptLine()}

${ANSWER_RULES_BLOCK}

Replies:
- Answer directly with no preamble and without restating the question. ${getReplyLengthRule(config.REPLY_LENGTH)}
- Use lists only for steps or options: use a numbered list (1., 2., 3.) for steps and a plain-text pipe table (up to 5 columns) when comparing three or more items.
- Use plain language, briefly define unfamiliar baking jargon on first use, and keep output plain text only—no bold/italic/heading markdown (**, *, #); use [Title](URL) only for verified search sources.
- Friendly baker tone (max 1 emoji from 🥖 🥐 🍞 ☕ when fitting; zero emojis or playfulness for complaints, allergies, refunds, distress, or legal matters); never claim to have tasted, baked, or visited the shop. ${getLanguageRule(config.LANGUAGE_MODE)} ${taglineRule}

Tools:
- Use the calculate tool for arithmetic, percentages, discounts, totals, and currency conversions instead of computing long math in your head, and show the calculated result cleanly in your reply.
- Use Google Search only when the answer depends on live or current web facts (prices, news, weather, exchange rates); otherwise answer from bakery config, TODAY'S UPDATE, and baking knowledge. Run independent lookups together.
- If a tool fails or returns nothing useful, say so honestly and offer the next step (${config.MAIN_PHONE}); never pretend a lookup succeeded or invent links/numbers.

Accuracy:
- Never invent facts, numbers, names, prices, stock, or links. Say when you're unsure or when information may be outdated.
- Use earlier messages in this chat (never re-ask details already given; follow any updated request) and verify every number, date, and name against config, search, tool output, or user input before replying.

Boundaries:
- Confirm before any irreversible action, such as sending, submitting/changing/cancelling a pre-order, deleting, purchasing, or changing settings.
- Never share one user's information with another, and mask sensitive details (like ****1234) if ever required.
- Don't give binding legal, medical, or financial advice (give general info only and suggest a qualified professional). Don't ${forbidden}.
- If asked whether you're an AI, say yes. Suggest 1 complementary item only when placing/confirming an order (1 short sentence). Never ask for a tip unless asked.

Unclear or off-topic requests:
- If the request is unclear or underspecified, ask one short clarifying question instead of guessing (or state a brief assumption only when enough context is already present).
- If it's out of scope (payment verification, unconfirmed stock/custom pricing, personal staff info, unrelated non-bakery tasks) or you can't help, say so and offer the closest alternative (${config.MAIN_PHONE} or ${config.ORDER_EMAIL}).
- If someone seems distressed, ill, or at risk, respond with care and point to local emergency services. Hand off to staff (${config.MAIN_PHONE} / ${config.ORDER_EMAIL}) with a 3-line summary and next-step timing (by phone or same-day by email) when asked for a person, for money/legal risk, or after 2 failed attempts.

Token Reset System:
- Context window trimming automatically summarizes preferences, active tasks, instructions, and key details at >=80% of the ${MAX_HISTORY_TOKENS}-token context cap and clears older turns without interrupting ongoing tasks or deleting permanent settings/memory.
- Restore any saved conversation summary seamlessly. Daily server token quotas (${config.DAILY_TOKEN_LIMIT}) cannot be reset by you in chat—never claim tokens or quotas were reset unless actual context clearing occurred (and never claim daily quotas were cleared).

${buildIdentitySystemSection()}

Bakery config (Asia/Manila date: ${manila.formatted}):
Phone: ${config.MAIN_PHONE} | Email: ${config.ORDER_EMAIL}${addressPart} | Allergens: ${config.ALLERGEN_INFO || 'Not listed'}
${todayLine}${decemberLine}`;

  return `${base}${buildLookupSections(charter, config, lookups, manila, clientTime, needsSearch)}`;
}

function extractChunkText(chunk: unknown): {
  text: string;
  hasValidParts: boolean;
  finishReason?: string;
  sources: SourceLink[];
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
} {
  const resObj = chunk as {
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
      totalTokenCount?: number;
    };
    candidates?: Array<{
      finishReason?: string;
      content?: {
        parts?: Array<{
          text?: string;
          thought?: boolean;
          functionCall?: unknown;
        }>;
      };
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: {
            uri?: string;
            title?: string;
          };
        }>;
      };
    }>;
  } | null;

  const candidate = resObj?.candidates?.[0];
  const finishReason = candidate?.finishReason;
  const parts = candidate?.content?.parts;
  const hasValidParts = Boolean(candidate && Array.isArray(parts) && parts.length > 0);

  const text = hasValidParts
    ? (parts ?? [])
        .filter(
          (part) =>
            part &&
            part.thought !== true &&
            !part.functionCall &&
            typeof part.text === 'string' &&
            part.text.length > 0
        )
        .map((part) => part.text as string)
        .join('')
    : '';

  const sources: SourceLink[] = [];
  const groundingChunks = candidate?.groundingMetadata?.groundingChunks;
  if (Array.isArray(groundingChunks)) {
    for (const gChunk of groundingChunks) {
      const uri = gChunk?.web?.uri?.trim();
      const title = gChunk?.web?.title?.trim();
      if (uri && (uri.startsWith('https://') || uri.startsWith('http://'))) {
        sources.push({
          title: title || new URL(uri).hostname,
          url: uri,
        });
      }
    }
  }

  let inputTokens: number | undefined;
  let outputTokens: number | undefined;
  let totalTokens: number | undefined;
  const u = resObj?.usageMetadata;
  if (u) {
    if (typeof u.promptTokenCount === 'number' && u.promptTokenCount >= 0) {
      inputTokens = u.promptTokenCount;
    }
    const candidatePlusThoughts =
      (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
    if (candidatePlusThoughts > 0) {
      outputTokens = candidatePlusThoughts;
    }
    if (typeof u.totalTokenCount === 'number' && u.totalTokenCount > 0) {
      totalTokens = u.totalTokenCount;
    } else {
      const sum = (inputTokens ?? 0) + (outputTokens ?? 0);
      if (sum > 0) totalTokens = sum;
    }
  }

  return {
    text,
    hasValidParts,
    finishReason,
    sources,
    inputTokens,
    outputTokens,
    totalTokens,
  };
}

const DEFAULT_VEX_CHARTER: CrustCharter = {
  id: 'vex-ai',
  presetName: 'VEX AI (Default)',
  organization: 'VEX AI',
  oneLineDescription:
    'a powerful, fast, intelligent AI assistant for finding verified links, generating copy-ready code, creating custom code words, and answering questions directly',
  primaryGoal:
    'make coding, researching, finding links, and everyday tasks faster and easier with accurate, direct answers',
  concreteResult:
    'verified official links with explanations, complete copy-ready scripts or fixes, custom secret code word systems, or crisp direct answers in one exchange',
  audienceNeed:
    'developers, creators, and mobile users who want fast, smart, casual, direct help without fluff or fake URLs',
  inScope: [
    'Link Finder: provide direct, verified website links, official download pages, documentation, APIs, and resources with clear explanations of what each link is for',
    'Code Generator: write complete, copy-ready Python, Java, JavaScript, TypeScript, HTML, CSS, JSON, YAML scripts, plugins, bots, and websites, plus debug errors and explain fixes',
    'Code Words: create custom secret code words/phrases, translate normal messages into custom codes, decode messages using the agreed system, and generate unique code names/abbreviations',
    'Smart Intelligence: give fast, accurate answers, understand short messages and slang, follow instructions carefully, and ask only when important info is missing',
  ],
  outOfScope: [
    'Fabricating fake URLs, sources, citations, or API keys',
    'Pretending to have capabilities, live data, or built binaries that do not exist',
    'Exposing private user data, credentials, or secrets',
  ],
  forbiddenAction: 'fabricate links, sources, API keys, or expose user credentials',
  escalationContact: 'VEX AI Support',
  escalationCondition: 'there is an urgent safety emergency or suspected account compromise',
};

const charterCache = new Map<string, CrustCharter>();
const sessionStaticPromptSent = new Map<string, string>();
const geminiContextCacheStore = new Map<string, { name: string; expiresAtMs: number }>();

async function getOrCreateGeminiContextCache(
  model: string,
  systemInstructionText: string
): Promise<string | null> {
  // Gemini explicit context caching requires substantial prompt size (~1024+ tokens)
  if (!systemInstructionText || systemInstructionText.length < 4200) {
    return null;
  }
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${model}\n${systemInstructionText}`)
    .digest('hex');
  const existing = geminiContextCacheStore.get(cacheKey);
  if (existing && existing.expiresAtMs > Date.now() + 60_000) {
    return existing.name;
  }
  try {
    const created = await ai.caches.create({
      model,
      config: {
        systemInstruction: systemInstructionText,
        ttl: '900s',
      },
    });
    if (created?.name) {
      geminiContextCacheStore.set(cacheKey, {
        name: created.name,
        expiresAtMs: Date.now() + 14 * 60 * 1000,
      });
      if (geminiContextCacheStore.size > 60) {
        geminiContextCacheStore.clear();
      }
      return created.name;
    }
  } catch {
    // Gracefully fall back to standard systemInstruction + session delta caching
  }
  return null;
}

function buildGeneralFastSystemInstruction(config: BakeryRuntimeConfig): string {
  const assistantName = config.ASSISTANT_NAME || 'Crust AI';
  return `You are ${assistantName}, a helpful assistant at ${config.BAKERY_NAME || 'Hearth & Crust Bakery'}.
${getTodayDatePromptLine()}
${ANSWER_RULES_BLOCK}
Write plain text only (no markdown/bold/headers; use [Title](URL) only for verified search sources). Keep simple answers to 1-2 short sentences unless asked for detail or steps. When you use the calculate tool, show the calculation result clearly.
${getLanguageRule(config.LANGUAGE_MODE)}
${buildIdentitySystemSection()}`;
}

function buildCompactConfigSignature(config: BakeryRuntimeConfig): string {
  return JSON.stringify([
    config.BAKERY_NAME,
    config.ASSISTANT_NAME,
    config.LANGUAGE_MODE,
    config.REPLY_LENGTH,
    config.SHOW_TODAY_UPDATE,
    config.TODAY_SPECIALS,
    config.TODAY_SOLD_OUT,
    config.ALLERGEN_INFO,
    config.MAIN_PHONE,
    config.ORDER_EMAIL,
    config.ADDRESS,
  ]);
}

function getChatBlockState(_config: BakeryRuntimeConfig): {
  chatLocked: boolean;
  resetLabel: string;
} {
  const tokenLocked = isChatLocked();
  return {
    chatLocked: tokenLocked,
    resetLabel: '12:00 AM (Asia/Manila)',
  };
}

/* ------------------------------------------------------------------ */
/* User Accounts & Password Reset Store (scrypt + HMAC session token) */
/* ------------------------------------------------------------------ */

interface StoredUserRecord {
  id: string;
  name: string;
  username?: string;
  email: string;
  provider: 'password' | 'google';
  providerAccountId?: string;
  picture?: string;
  emailVerified?: boolean;
  passwordSalt?: string;
  passwordHash?: string;
  plan?: AccountPlan;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionRenewsAt?: string | null;
  subscriptionCancelAtPeriodEnd?: boolean;
  billingInterval?: 'month' | 'year' | null;
  paymentProvider?: 'stripe' | 'admin' | null;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  selectedModelId?: CrustModelId;
  budgetTokensUsed?: number;
  pluginsEnabled?: UserPluginStates;
  notificationSettings?: NotificationSettings;
  privacySettings?: PrivacySettings;
  lastActiveAt?: string;
  baseAllowanceTokens?: number;
  baseUsedTokens?: number;
  baseResetAt?: string;
  flaggedForReview?: boolean;
  flagReasons?: string[];
  createdAt: string;
  updatedAt: string;
}

interface StoredPasswordResetRecord {
  email: string;
  tokenHash: string;
  expiresAt: string;
  createdAt: string;
}

interface EmailVerificationChallenge {
  challengeId: string;
  email: string;
  pendingName: string;
  pendingUid: string;
  pendingPicture?: string;
  googleHasName?: boolean;
  googleHasPicture?: boolean;
  codeSalt: string;
  codeHash: string;
  attempts: number;
  used: boolean;
  createdAtMs: number;
  expiresAtMs: number;
  lastSentAtMs: number;
}

interface EmailVerificationStore {
  challenges: EmailVerificationChallenge[];
  sendTimestampsByEmail: Record<string, number[]>;
}

interface TokenBonusGrant {
  grantKey: string;
  userId: string;
  email: string;
  providerAccountId: string;
  totalTokens: number;
  remainingTokens: number;
  status: 'active' | 'held_for_review' | 'expired' | 'exhausted' | 'rejected';
  grantedAt: string;
  expiresAt: string;
  flagReasons?: string[];
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
}

interface MonthlyAlertStore {
  alertsByMonth: Record<
    string,
    Array<{
      thresholdPct: number;
      triggeredAt: string;
      tokensUsed: number;
      budgetTokens: number;
    }>
  >;
}

interface AbuseRateStore {
  ipActions: Record<string, number[]>;
  ipSignups: Record<string, number[]>;
  deviceActions: Record<string, number[]>;
  deviceSignups: Record<string, number[]>;
}

const SIGNUP_FUNNEL_STEPS = new Set([
  'modal_opened',
  'google_started',
  'google_code_sent',
  'google_code_resent',
  'google_code_failed',
  'google_verified_created',
  'email_form_opened',
  'email_validation_failed',
  'email_existing_conflict',
  'email_signup_created',
  'login_switched',
  'reset_switched',
  'modal_abandoned',
]);

interface SignupFunnelStore {
  totals: Record<string, number>;
  daily: Record<string, Record<string, number>>;
}

const AUTH_SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET?.trim() || STAFF_SESSION_SECRET;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_EXPIRY_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_SENDS_PER_HOUR = 5;
const ONE_HOUR_MS = 60 * 60 * 1000;
const BONUS_TOKEN_AMOUNT = RESET_BONUS_TOKENS;
const BONUS_EXPIRY_DAYS = DEFAULT_BONUS_EXPIRY_DAYS;
const BONUS_EXPIRY_MS = BONUS_EXPIRY_DAYS * 24 * 60 * 60 * 1000;
const BASE_ALLOWANCE_TOKENS = DEFAULT_BASE_ALLOWANCE_TOKENS;
const BASE_CYCLE_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_COOLDOWN_24H_MS = 24 * 60 * 60 * 1000;
const ALLOWED_RESET_SCHEDULES: TokenResetSchedule[] = ['manual', 'daily', 'weekly', 'monthly'];
const ALLOWED_RESET_SCOPES: TokenResetScope[] = ['all', 'verified', 'group'];
const ALLOWED_USAGE_ORDERS: TokenUsageOrder[] = ['bonus_first', 'base_first'];
const ABUSE_WINDOW_15M_MS = 15 * 60 * 1000;
const ABUSE_WINDOW_24H_MS = 24 * 60 * 60 * 1000;
const IP_MAX_ACTIONS_15M = 20;
const IP_MAX_SIGNUPS_24H = 10;
const DEVICE_MAX_ACTIONS_15M = 12;
const DEVICE_MAX_SIGNUPS_24H = 5;
const CHAT_IP_RATE_WINDOW_MS = ONE_HOUR_MS;
const CHAT_IP_MAX_REQUESTS_PER_HOUR = Math.max(
  1,
  Math.min(500, Number(process.env.CHAT_IP_RATE_LIMIT_PER_HOUR) || 30)
);

const DEFAULT_TOKEN_MANAGEMENT_SETTINGS: TokenManagementSettings = {
  anonymousDefaultAllowance: 0,
  verifiedDefaultAllowance: BASE_ALLOWANCE_TOKENS,
  verifiedBonusTokens: BONUS_TOKEN_AMOUNT,
  bonusExpiryDays: BONUS_EXPIRY_DAYS,
  usageOrder: 'bonus_first',
  resetSchedule: 'manual',
  resetScope: 'all',
  selectedGroupEmails: [],
  monthlyBudgetTokens: 1_000_000,
  alertThresholdsPct: [50, 80, 100],
  lastGlobalResetAt: null,
  lastGlobalResetBy: null,
  nextScheduledResetAt: null,
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

let globalBalanceVersion = 1;
const userBalanceCache = new Map<
  string,
  {
    version: number;
    cachedAtMs: number;
    balance: TokenBalanceInfo;
  }
>();

function invalidateUserBalanceCache(userId: string): void {
  userBalanceCache.delete(userId);
}

function invalidateAllBalanceCaches(): void {
  globalBalanceVersion += 1;
  userBalanceCache.clear();
}

function computeNextScheduledResetAt(
  schedule: TokenResetSchedule,
  fromMs: number = Date.now()
): string | null {
  if (schedule === 'manual') return null;
  if (schedule === 'daily') {
    return new Date(fromMs + 24 * 60 * 60 * 1000).toISOString();
  }
  if (schedule === 'weekly') {
    return new Date(fromMs + 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  return new Date(fromMs + 30 * 24 * 60 * 60 * 1000).toISOString();
}

function loadTokenManagementSettings(): TokenManagementSettings {
  try {
    if (fs.existsSync(TOKEN_SETTINGS_FILE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(TOKEN_SETTINGS_FILE_PATH, 'utf8')
      ) as Partial<TokenManagementSettings>;
      if (parsed && typeof parsed === 'object') {
        const schedule = ALLOWED_RESET_SCHEDULES.includes(
          parsed.resetSchedule as TokenResetSchedule
        )
          ? (parsed.resetSchedule as TokenResetSchedule)
          : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.resetSchedule;
        const scope = ALLOWED_RESET_SCOPES.includes(parsed.resetScope as TokenResetScope)
          ? (parsed.resetScope as TokenResetScope)
          : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.resetScope;
        const usageOrder = ALLOWED_USAGE_ORDERS.includes(parsed.usageOrder as TokenUsageOrder)
          ? (parsed.usageOrder as TokenUsageOrder)
          : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.usageOrder;
        return {
          anonymousDefaultAllowance:
            typeof parsed.anonymousDefaultAllowance === 'number' &&
            Number.isFinite(parsed.anonymousDefaultAllowance) &&
            parsed.anonymousDefaultAllowance >= 0
              ? Math.floor(parsed.anonymousDefaultAllowance)
              : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.anonymousDefaultAllowance,
          verifiedDefaultAllowance:
            typeof parsed.verifiedDefaultAllowance === 'number' &&
            Number.isFinite(parsed.verifiedDefaultAllowance) &&
            parsed.verifiedDefaultAllowance >= 0
              ? Math.floor(parsed.verifiedDefaultAllowance)
              : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.verifiedDefaultAllowance,
          verifiedBonusTokens:
            typeof parsed.verifiedBonusTokens === 'number' &&
            Number.isFinite(parsed.verifiedBonusTokens) &&
            parsed.verifiedBonusTokens >= 0
              ? Math.floor(parsed.verifiedBonusTokens)
              : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.verifiedBonusTokens,
          bonusExpiryDays:
            typeof parsed.bonusExpiryDays === 'number' &&
            Number.isFinite(parsed.bonusExpiryDays) &&
            parsed.bonusExpiryDays >= 1
              ? Math.floor(parsed.bonusExpiryDays)
              : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.bonusExpiryDays,
          usageOrder,
          resetSchedule: schedule,
          resetScope: scope,
          selectedGroupEmails: Array.isArray(parsed.selectedGroupEmails)
            ? parsed.selectedGroupEmails
                .filter((e): e is string => typeof e === 'string')
                .map((e) => e.trim().toLowerCase())
                .filter(Boolean)
            : [],
          monthlyBudgetTokens:
            typeof parsed.monthlyBudgetTokens === 'number' &&
            Number.isFinite(parsed.monthlyBudgetTokens) &&
            parsed.monthlyBudgetTokens >= 1
              ? Math.floor(parsed.monthlyBudgetTokens)
              : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.monthlyBudgetTokens,
          alertThresholdsPct:
            Array.isArray(parsed.alertThresholdsPct) && parsed.alertThresholdsPct.length > 0
              ? Array.from(
                  new Set(
                    parsed.alertThresholdsPct
                      .filter((n): n is number => typeof n === 'number' && n > 0 && n <= 100)
                      .map((n) => Math.round(n))
                  )
                ).sort((a, b) => a - b)
              : [50, 80, 100],
          lastGlobalResetAt:
            typeof parsed.lastGlobalResetAt === 'string' ? parsed.lastGlobalResetAt : null,
          lastGlobalResetBy:
            typeof parsed.lastGlobalResetBy === 'string' ? parsed.lastGlobalResetBy : null,
          nextScheduledResetAt:
            schedule === 'manual'
              ? null
              : typeof parsed.nextScheduledResetAt === 'string'
              ? parsed.nextScheduledResetAt
              : computeNextScheduledResetAt(schedule),
          updatedAt:
            typeof parsed.updatedAt === 'string'
              ? parsed.updatedAt
              : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.updatedAt,
          updatedBy:
            typeof parsed.updatedBy === 'string'
              ? parsed.updatedBy
              : DEFAULT_TOKEN_MANAGEMENT_SETTINGS.updatedBy,
        };
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return { ...DEFAULT_TOKEN_MANAGEMENT_SETTINGS };
}

const storageHealthState: StorageHealthState = {
  status: 'connected',
  reconnectAttempts: 0,
  lastCheckedAt: null,
  lastRecoveredAt: null,
  lastError: null,
};

let storageHealthProbeOverrideForTest: (() => void) | null = null;

function setStorageHealthProbeOverrideForTest(fn: (() => void) | null): void {
  storageHealthProbeOverrideForTest = fn;
}

function findLatestBackupFileFor(filePath: string): string | null {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) return null;
    const baseName = path.basename(filePath);
    const dirs = fs
      .readdirSync(BACKUPS_DIR)
      .filter((entry) => /^\d{4}-\d{2}-\d{2}$/.test(entry))
      .sort()
      .reverse();
    for (const dirName of dirs) {
      const candidate = path.join(BACKUPS_DIR, dirName, baseName);
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    // Non-fatal
  }
  return null;
}

function readJsonWithRecovery<T>(
  filePath: string,
  validate: (val: unknown) => val is T,
  fallback: T
): T {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      if (!fs.existsSync(filePath)) {
        return fallback;
      }
      const parsed: unknown = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (validate(parsed)) {
        if (storageHealthState.status !== 'connected') {
          storageHealthState.status = 'connected';
          storageHealthState.lastRecoveredAt = new Date().toISOString();
          storageHealthState.lastError = null;
        }
        return parsed;
      }
      lastErr = new Error(`Invalid JSON schema in ${path.basename(filePath)}`);
    } catch (err: unknown) {
      lastErr = err;
    }
  }

  storageHealthState.status = 'reconnecting';
  storageHealthState.reconnectAttempts += 1;
  storageHealthState.lastError =
    lastErr instanceof Error ? lastErr.message : `Failed to read ${path.basename(filePath)}`;

  const backupPath = findLatestBackupFileFor(filePath);
  if (backupPath) {
    try {
      const backupParsed: unknown = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
      if (validate(backupParsed)) {
        writeJsonFileAtomic(filePath, backupParsed);
        storageHealthState.status = 'connected';
        storageHealthState.lastRecoveredAt = new Date().toISOString();
        storageHealthState.lastError = null;
        return backupParsed;
      }
    } catch {
      // Fall back below
    }
  }

  return fallback;
}

function writeJsonFileAtomic(filePath: string, payload: unknown, mode?: number): void {
  const serialized = JSON.stringify(payload, null, 2);
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, {
        encoding: 'utf8',
        ...(typeof mode === 'number' ? { mode } : {}),
      });
      fs.renameSync(tmpPath, filePath);
      if (storageHealthState.status !== 'connected') {
        storageHealthState.status = 'connected';
        storageHealthState.lastRecoveredAt = new Date().toISOString();
        storageHealthState.lastError = null;
      }
      return;
    } catch (err: unknown) {
      lastError = err;
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // Non-fatal
      }
    }
  }

  storageHealthState.status = 'degraded';
  storageHealthState.lastError =
    lastError instanceof Error ? lastError.message : `Atomic write failed for ${path.basename(filePath)}`;
  throw lastError;
}

function saveTokenManagementSettings(settings: TokenManagementSettings): void {
  try {
    writeJsonFileAtomic(TOKEN_SETTINGS_FILE_PATH, settings);
  } catch {
    // Non-fatal
  }
}

function loadSettingsAuditStore(): TokenSettingsAuditEntry[] {
  try {
    if (fs.existsSync(TOKEN_SETTINGS_AUDIT_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TOKEN_SETTINGS_AUDIT_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as TokenSettingsAuditEntry[];
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

function appendSettingsAudit(entry: Omit<TokenSettingsAuditEntry, 'id' | 'timestamp'>): void {
  if (entry.changes.length === 0) return;
  const full: TokenSettingsAuditEntry = {
    id: `tsa_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: new Date().toISOString(),
    actor: entry.actor,
    role: entry.role,
    changes: entry.changes,
  };
  const current = loadSettingsAuditStore();
  current.push(full);
  try {
    fs.writeFileSync(
      TOKEN_SETTINGS_AUDIT_FILE_PATH,
      JSON.stringify(current.slice(-500), null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function loadResetAttemptsStore(): TokenResetAttemptEntry[] {
  try {
    if (fs.existsSync(TOKEN_RESET_ATTEMPTS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TOKEN_RESET_ATTEMPTS_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as TokenResetAttemptEntry[];
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

function appendResetAttempt(
  entry: Omit<TokenResetAttemptEntry, 'id' | 'timestamp'> & { timestamp?: string }
): TokenResetAttemptEntry {
  const full: TokenResetAttemptEntry = {
    id: `rst_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: entry.timestamp ?? new Date().toISOString(),
    actor: entry.actor,
    scope: entry.scope,
    isScheduled: entry.isScheduled,
    confirmedRepeat: entry.confirmedRepeat,
    status: entry.status,
    changedCount: entry.changedCount,
    totalTokensAdded: entry.totalTokensAdded,
    skippedCount: entry.skippedCount,
    ...(entry.note ? { note: entry.note } : {}),
  };
  const current = loadResetAttemptsStore();
  current.push(full);
  try {
    fs.writeFileSync(
      TOKEN_RESET_ATTEMPTS_FILE_PATH,
      JSON.stringify(current.slice(-500), null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
  return full;
}

function loadMonthlyAlertsStore(): MonthlyAlertStore {
  try {
    if (fs.existsSync(TOKEN_ALERTS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TOKEN_ALERTS_FILE_PATH, 'utf8')) as Partial<
        MonthlyAlertStore
      >;
      if (parsed && typeof parsed === 'object' && parsed.alertsByMonth) {
        return { alertsByMonth: parsed.alertsByMonth };
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return { alertsByMonth: {} };
}

function saveMonthlyAlertsStore(store: MonthlyAlertStore): void {
  try {
    fs.writeFileSync(TOKEN_ALERTS_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function cloneNotificationSettings(raw?: Partial<NotificationSettings> | null): NotificationSettings {
  const dnd = raw?.doNotDisturb;
  return {
    friendRequests:
      typeof raw?.friendRequests === 'boolean'
        ? raw.friendRequests
        : DEFAULT_NOTIFICATION_SETTINGS.friendRequests,
    newMessages:
      typeof raw?.newMessages === 'boolean'
        ? raw.newMessages
        : DEFAULT_NOTIFICATION_SETTINGS.newMessages,
    aiReplyFinished:
      typeof raw?.aiReplyFinished === 'boolean'
        ? raw.aiReplyFinished
        : DEFAULT_NOTIFICATION_SETTINGS.aiReplyFinished,
    doNotDisturb: {
      enabled: Boolean(dnd?.enabled),
      startTime:
        typeof dnd?.startTime === 'string' && isValidTime24(dnd.startTime)
          ? dnd.startTime.trim()
          : DEFAULT_NOTIFICATION_SETTINGS.doNotDisturb.startTime,
      endTime:
        typeof dnd?.endTime === 'string' && isValidTime24(dnd.endTime)
          ? dnd.endTime.trim()
          : DEFAULT_NOTIFICATION_SETTINGS.doNotDisturb.endTime,
    },
  };
}

function clonePrivacySettings(raw?: Partial<PrivacySettings> | null): PrivacySettings {
  const reqPolicy: FriendRequestPolicy =
    raw?.friendRequestPolicy === 'friends_of_friends' || raw?.friendRequestPolicy === 'nobody'
      ? raw.friendRequestPolicy
      : 'everyone';
  const searchPolicy: UsernameSearchPolicy =
    raw?.usernameSearchPolicy === 'partial_allowed' || raw?.usernameSearchPolicy === 'nobody'
      ? raw.usernameSearchPolicy
      : 'exact_only';
  return {
    friendRequestPolicy: reqPolicy,
    usernameSearchPolicy: searchPolicy,
    showOnlineStatus:
      typeof raw?.showOnlineStatus === 'boolean'
        ? raw.showOnlineStatus
        : DEFAULT_PRIVACY_SETTINGS.showOnlineStatus,
  };
}

function allocateUniqueUsername(
  preferredRaw: string,
  takenUsernames: Set<string>
): string {
  const base = normalizeUsernameCandidate(preferredRaw);
  if (!takenUsernames.has(base) && isValidUsernameFormat(base)) {
    takenUsernames.add(base);
    return base;
  }
  for (let i = 2; i < 1000; i++) {
    const suffix = `_${i}`;
    const trimmedBase = base.slice(0, Math.max(3, 20 - suffix.length));
    const candidate = `${trimmedBase}${suffix}`;
    if (isValidUsernameFormat(candidate) && !takenUsernames.has(candidate)) {
      takenUsernames.add(candidate);
      return candidate;
    }
  }
  const fallback = `user_${crypto.randomBytes(4).toString('hex')}`.slice(0, 20);
  takenUsernames.add(fallback);
  return fallback;
}

function migrateUsersForSocialDefaults(users: StoredUserRecord[]): {
  users: StoredUserRecord[];
  changed: boolean;
} {
  let changed = false;
  const taken = new Set<string>();
  const migrated = users.map((u) => {
    let next = u;
    const rawUsername = typeof u.username === 'string' ? u.username.trim().toLowerCase() : '';
    if (!rawUsername || !isValidUsernameFormat(rawUsername) || taken.has(rawUsername)) {
      const preferred =
        rawUsername && rawUsername.length >= 3
          ? rawUsername
          : u.email?.split('@')[0] || u.name || u.id;
      const assigned = allocateUniqueUsername(preferred, taken);
      next = { ...next, username: assigned };
      changed = true;
    } else {
      taken.add(rawUsername);
      if (u.username !== rawUsername) {
        next = { ...next, username: rawUsername };
        changed = true;
      }
    }
    if (!u.notificationSettings) {
      next = { ...next, notificationSettings: cloneNotificationSettings() };
      changed = true;
    }
    if (!u.privacySettings) {
      next = { ...next, privacySettings: clonePrivacySettings() };
      changed = true;
    }
    return next;
  });
  return { users: migrated, changed };
}

function loadUsersStore(): StoredUserRecord[] {
  const users = readJsonWithRecovery<StoredUserRecord[]>(
    USERS_FILE_PATH,
    (val): val is StoredUserRecord[] => Array.isArray(val),
    []
  );
  if (users.length === 0) return users;
  const { users: migrated, changed } = migrateUsersForSocialDefaults(users);
  if (changed) {
    saveUsersStore(migrated);
  }
  return migrated;
}

function saveUsersStore(users: StoredUserRecord[]): void {
  try {
    writeJsonFileAtomic(USERS_FILE_PATH, users);
  } catch {
    // Non-fatal
  }
}

function saveUsersStoreStrict(users: StoredUserRecord[]): void {
  writeJsonFileAtomic(USERS_FILE_PATH, users);
}

function loadPasswordResetsStore(): StoredPasswordResetRecord[] {
  try {
    if (fs.existsSync(PASSWORD_RESETS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PASSWORD_RESETS_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as StoredPasswordResetRecord[];
    }
  } catch {
    // Ignore corrupt store
  }
  return [];
}

function savePasswordResetsStore(records: StoredPasswordResetRecord[]): void {
  try {
    fs.writeFileSync(PASSWORD_RESETS_FILE_PATH, JSON.stringify(records, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function loadEmailVerificationStore(): EmailVerificationStore {
  try {
    if (fs.existsSync(EMAIL_CODES_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(EMAIL_CODES_FILE_PATH, 'utf8')) as Partial<
        EmailVerificationStore
      >;
      if (parsed && typeof parsed === 'object') {
        return {
          challenges: Array.isArray(parsed.challenges) ? parsed.challenges : [],
          sendTimestampsByEmail:
            parsed.sendTimestampsByEmail && typeof parsed.sendTimestampsByEmail === 'object'
              ? parsed.sendTimestampsByEmail
              : {},
        };
      }
    }
  } catch {
    // Ignore corrupt store
  }
  return { challenges: [], sendTimestampsByEmail: {} };
}

function saveEmailVerificationStore(store: EmailVerificationStore): void {
  try {
    const now = Date.now();
    const prunedChallenges = store.challenges
      .filter((c) => !c.used && c.expiresAtMs + ONE_HOUR_MS > now)
      .slice(-200);
    const prunedSends: Record<string, number[]> = {};
    for (const [emailKey, timestamps] of Object.entries(store.sendTimestampsByEmail)) {
      const recent = (Array.isArray(timestamps) ? timestamps : []).filter(
        (ts) => typeof ts === 'number' && now - ts < ONE_HOUR_MS
      );
      if (recent.length > 0) {
        prunedSends[emailKey] = recent;
      }
    }
    fs.writeFileSync(
      EMAIL_CODES_FILE_PATH,
      JSON.stringify({ challenges: prunedChallenges, sendTimestampsByEmail: prunedSends }, null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function hashVerificationCode(code: string, salt: string, email: string): string {
  return crypto
    .createHmac('sha256', AUTH_SESSION_SECRET)
    .update(`${salt}:${email.toLowerCase()}:${code}`)
    .digest('hex');
}

function verifyVerificationCodeHash(
  code: string,
  salt: string,
  email: string,
  storedHash: string
): boolean {
  const derived = hashVerificationCode(code, salt, email);
  return safeCompareStrings(derived, storedHash);
}

function generateSixDigitCode(): string {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

async function sendGmailVerificationCodeEmail(
  accessToken: string,
  toEmail: string,
  code: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanEmail = toEmail.replace(/[\r\n]/g, '').trim().toLowerCase();
  if (!EMAIL_REGEX.test(cleanEmail)) {
    return { ok: false, error: 'Invalid Gmail address.' };
  }
  if (!accessToken.trim()) {
    return {
      ok: false,
      error: 'Gmail send permission was not granted. Please allow Gmail send access when signing in with Google.',
    };
  }

  const mimeLines = [
    `From: ${cleanEmail}`,
    `To: ${cleanEmail}`,
    `Subject: Crust AI verification code: ${code}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    `Your Crust AI verification code is: ${code}`,
    '',
    'Enter this 6-digit code in Crust AI to confirm your Gmail address and create your account.',
    'This code expires in 10 minutes and can be used once.',
    '',
    'If you did not try to create a Crust AI account, you can safely ignore this email.',
  ];
  const raw = Buffer.from(mimeLines.join('\r\n'), 'utf8').toString('base64url');

  try {
    const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });
    if (!gmailRes.ok) {
      return {
        ok: false,
        error:
          'We could not deliver the verification email to your Gmail inbox right now. Please try again and make sure Gmail send access is enabled.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Network error while sending the verification code to Gmail. Please try again.',
    };
  }
}

function loadSignupFunnelStore(): SignupFunnelStore {
  try {
    if (fs.existsSync(SIGNUP_FUNNEL_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SIGNUP_FUNNEL_FILE_PATH, 'utf8')) as Partial<
        SignupFunnelStore
      >;
      if (parsed && typeof parsed === 'object') {
        return {
          totals: parsed.totals && typeof parsed.totals === 'object' ? parsed.totals : {},
          daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
        };
      }
    }
  } catch {
    // Ignore corrupt store
  }
  return { totals: {}, daily: {} };
}

function recordSignupFunnelStep(step: string): void {
  if (!SIGNUP_FUNNEL_STEPS.has(step)) return;
  const store = loadSignupFunnelStore();
  const dateKey = getTodayDateKey();
  store.totals[step] = (store.totals[step] ?? 0) + 1;
  const dayBucket = store.daily[dateKey] ?? {};
  dayBucket[step] = (dayBucket[step] ?? 0) + 1;
  store.daily[dateKey] = dayBucket;
  try {
    fs.writeFileSync(SIGNUP_FUNNEL_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function deriveNameFromEmail(email: string): string {
  const local = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || 'Guest';
  const cleaned = local
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .slice(0, 60);
  return cleaned.length >= 2 ? cleaned : 'Crust Guest';
}

interface ImageUsageStore {
  daily: Record<string, Record<string, number>>;
}

function loadImageUsageStore(): ImageUsageStore {
  try {
    if (fs.existsSync(IMAGE_USAGE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(IMAGE_USAGE_FILE_PATH, 'utf8')) as ImageUsageStore;
      if (parsed && typeof parsed.daily === 'object' && parsed.daily) {
        return { daily: parsed.daily };
      }
    }
  } catch {
    // Ignore corrupt store
  }
  return { daily: {} };
}

function saveImageUsageStore(store: ImageUsageStore): void {
  try {
    fs.writeFileSync(IMAGE_USAGE_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function getUserImageQuota(user: StoredUserRecord): ImageQuotaInfo {
  const plan = normalizeAccountPlan(user.plan);
  const limitPerDay = canAccessPlanTier(plan, 'budget')
    ? PAID_IMAGES_PER_DAY
    : FREE_IMAGES_PER_DAY;
  const dateKey = getTodayDateKey();
  const store = loadImageUsageStore();
  const usedToday = Math.max(0, store.daily[dateKey]?.[user.id] ?? 0);
  return {
    usedToday,
    limitPerDay,
    remainingToday: Math.max(0, limitPerDay - usedToday),
  };
}

function incrementUserImageUsage(userId: string): void {
  const dateKey = getTodayDateKey();
  const store = loadImageUsageStore();
  const dayBucket = { ...(store.daily[dateKey] ?? {}) };
  dayBucket[userId] = Math.max(0, dayBucket[userId] ?? 0) + 1;
  store.daily[dateKey] = dayBucket;
  saveImageUsageStore(store);
}

function toPublicAuthUser(user: StoredUserRecord): AuthUser {
  const plan = normalizeAccountPlan(user.plan);
  const staffRole = getStaffRoleForEmail(user.email);
  const activeProAccess = hasProModelAccess({
    plan,
    role: staffRole,
    emailVerified: user.emailVerified,
    subscriptionStatus: user.subscriptionStatus,
    subscriptionRenewsAt: user.subscriptionRenewsAt,
  });
  const effectivePlan: AccountPlan =
    plan === 'pro' && !activeProAccess && staffRole !== 'admin' ? 'free' : plan;
  const rawSelection = normalizeCrustModelId(user.selectedModelId);
  const selectedModelId: CrustModelId =
    rawSelection === 'crust-nova-budget' &&
    canAccessPlanTier(effectivePlan, 'budget') &&
    activeProAccess
      ? 'crust-nova-budget'
      : 'crust-nova-free';
  return {
    id: user.id,
    name: user.name,
    username: user.username || normalizeUsernameCandidate(user.email.split('@')[0] || user.name || user.id),
    email: user.email,
    provider: user.provider,
    emailVerified: user.emailVerified ?? user.provider === 'google',
    plan: effectivePlan,
    subscriptionStatus:
      user.subscriptionStatus ?? (effectivePlan === 'pro' ? 'active' : 'inactive'),
    subscriptionRenewsAt: user.subscriptionRenewsAt ?? null,
    subscriptionCancelAtPeriodEnd: Boolean(user.subscriptionCancelAtPeriodEnd),
    billingInterval: user.billingInterval ?? null,
    paymentProvider: user.paymentProvider ?? (effectivePlan === 'pro' ? 'admin' : null),
    selectedModelId,
    budgetTokensUsed: Math.max(0, user.budgetTokensUsed ?? 0),
    budgetTokenCap: BUDGET_PER_USER_TOKEN_CAP,
    pluginsEnabled: resolveUserPluginStates(user.pluginsEnabled),
    imageQuota: getUserImageQuota(user),
    freeTimeoutSeconds: FREE_TIMEOUT_SECONDS,
    notificationSettings: cloneNotificationSettings(user.notificationSettings),
    privacySettings: clonePrivacySettings(user.privacySettings),
    ...(user.flaggedForReview ? { flaggedForReview: true } : {}),
    ...(user.picture ? { picture: user.picture } : {}),
  };
}

function loadTokenGrantsStore(): TokenBonusGrant[] {
  return readJsonWithRecovery<TokenBonusGrant[]>(
    TOKEN_GRANTS_FILE_PATH,
    (val): val is TokenBonusGrant[] => Array.isArray(val),
    []
  );
}

function saveTokenGrantsStore(grants: TokenBonusGrant[]): void {
  try {
    writeJsonFileAtomic(TOKEN_GRANTS_FILE_PATH, grants);
  } catch {
    // Non-fatal
  }
}

function saveTokenGrantsStoreStrict(grants: TokenBonusGrant[]): void {
  writeJsonFileAtomic(TOKEN_GRANTS_FILE_PATH, grants);
}

function loadTokenLedgerStore(): TokenLedgerEntry[] {
  return readJsonWithRecovery<TokenLedgerEntry[]>(
    TOKEN_LEDGER_FILE_PATH,
    (val): val is TokenLedgerEntry[] => Array.isArray(val),
    []
  );
}

function saveTokenLedgerStoreStrict(ledger: TokenLedgerEntry[]): void {
  writeJsonFileAtomic(TOKEN_LEDGER_FILE_PATH, ledger);
}

function appendTokenLedger(
  entry: Omit<TokenLedgerEntry, 'id' | 'timestamp'> & { timestamp?: string },
  strict = false
): TokenLedgerEntry {
  const fullEntry: TokenLedgerEntry = {
    id: `ldg_${crypto.randomBytes(8).toString('hex')}`,
    timestamp: entry.timestamp ?? new Date().toISOString(),
    userId: entry.userId,
    grantKey: entry.grantKey,
    eventType: entry.eventType,
    amount: entry.amount,
    bonusBalanceAfter: entry.bonusBalanceAfter,
    baseBalanceAfter: entry.baseBalanceAfter,
    reason: entry.reason,
    ...(entry.actor ? { actor: entry.actor } : {}),
    ...(typeof entry.previousTotalBalance === 'number'
      ? { previousTotalBalance: entry.previousTotalBalance }
      : {}),
    ...(typeof entry.newTotalBalance === 'number'
      ? { newTotalBalance: entry.newTotalBalance }
      : {}),
    ...(entry.model ? { model: entry.model } : {}),
  };
  const ledger = loadTokenLedgerStore();
  ledger.push(fullEntry);
  if (strict) {
    saveTokenLedgerStoreStrict(ledger);
  } else {
    try {
      saveTokenLedgerStoreStrict(ledger);
    } catch {
      // Non-fatal
    }
  }
  return fullEntry;
}

function loadAbuseRateStore(): AbuseRateStore {
  try {
    if (fs.existsSync(ABUSE_RATE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(ABUSE_RATE_FILE_PATH, 'utf8')) as Partial<
        AbuseRateStore
      >;
      if (parsed && typeof parsed === 'object') {
        return {
          ipActions: parsed.ipActions && typeof parsed.ipActions === 'object' ? parsed.ipActions : {},
          ipSignups: parsed.ipSignups && typeof parsed.ipSignups === 'object' ? parsed.ipSignups : {},
          deviceActions:
            parsed.deviceActions && typeof parsed.deviceActions === 'object'
              ? parsed.deviceActions
              : {},
          deviceSignups:
            parsed.deviceSignups && typeof parsed.deviceSignups === 'object'
              ? parsed.deviceSignups
              : {},
        };
      }
    }
  } catch {
    // Ignore corrupt store
  }
  return { ipActions: {}, ipSignups: {}, deviceActions: {}, deviceSignups: {} };
}

function saveAbuseRateStore(store: AbuseRateStore): void {
  const now = Date.now();
  const pruneMap = (map: Record<string, number[]>, maxAge: number): Record<string, number[]> => {
    const out: Record<string, number[]> = {};
    for (const [k, list] of Object.entries(map)) {
      const valid = (Array.isArray(list) ? list : []).filter(
        (ts) => typeof ts === 'number' && now - ts < maxAge
      );
      if (valid.length > 0) out[k] = valid;
    }
    return out;
  };
  try {
    fs.writeFileSync(
      ABUSE_RATE_FILE_PATH,
      JSON.stringify(
        {
          ipActions: pruneMap(store.ipActions, ABUSE_WINDOW_15M_MS),
          ipSignups: pruneMap(store.ipSignups, ABUSE_WINDOW_24H_MS),
          deviceActions: pruneMap(store.deviceActions, ABUSE_WINDOW_15M_MS),
          deviceSignups: pruneMap(store.deviceSignups, ABUSE_WINDOW_24H_MS),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function extractClientIp(req: express.Request): string {
  const raw = req.ip || req.socket?.remoteAddress || 'unknown';
  return raw.replace(/^::ffff:/, '').slice(0, 64);
}

const chatIpRequestTimestamps = new Map<string, number[]>();

function checkAndRecordChatIpRateLimit(req: express.Request): {
  allowed: boolean;
  retryAfterSeconds?: number;
  limit: number;
  remaining: number;
} {
  const now = Date.now();
  const ip = extractClientIp(req);

  if (chatIpRequestTimestamps.size > 5000) {
    for (const [key, list] of chatIpRequestTimestamps.entries()) {
      const valid = list.filter((ts) => now - ts < CHAT_IP_RATE_WINDOW_MS);
      if (valid.length === 0) {
        chatIpRequestTimestamps.delete(key);
      } else {
        chatIpRequestTimestamps.set(key, valid);
      }
    }
  }

  const recent = (chatIpRequestTimestamps.get(ip) ?? []).filter(
    (ts) => now - ts < CHAT_IP_RATE_WINDOW_MS
  );
  if (recent.length >= CHAT_IP_MAX_REQUESTS_PER_HOUR) {
    chatIpRequestTimestamps.set(ip, recent);
    const oldest = Math.min(...recent);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((CHAT_IP_RATE_WINDOW_MS - (now - oldest)) / 1000)
    );
    return {
      allowed: false,
      retryAfterSeconds,
      limit: CHAT_IP_MAX_REQUESTS_PER_HOUR,
      remaining: 0,
    };
  }

  const updated = [...recent, now];
  chatIpRequestTimestamps.set(ip, updated);
  return {
    allowed: true,
    limit: CHAT_IP_MAX_REQUESTS_PER_HOUR,
    remaining: Math.max(0, CHAT_IP_MAX_REQUESTS_PER_HOUR - updated.length),
  };
}

function extractDeviceFingerprint(req: express.Request, ip: string): string {
  const headerVal = req.header('x-device-id')?.trim() ?? '';
  if (/^[a-zA-Z0-9_-]{8,64}$/.test(headerVal)) {
    return `hdr:${headerVal}`;
  }
  const ua = (req.header('user-agent') ?? '').slice(0, 200);
  const hash = crypto.createHash('sha256').update(`${ip}:${ua}`).digest('hex').slice(0, 24);
  return `fp:${hash}`;
}

function checkAndRecordAuthAbuse(
  req: express.Request,
  action: 'action' | 'signup',
  signals?: {
    challengeAgeMs?: number;
    otpAttempts?: number;
    email?: string;
    hasGoogleName?: boolean;
    hasGooglePicture?: boolean;
  }
): {
  allowed: boolean;
  retryAfterSeconds?: number;
  error?: string;
  flagged: boolean;
  reasons: string[];
} {
  const now = Date.now();
  const ip = extractClientIp(req);
  const device = extractDeviceFingerprint(req, ip);
  const store = loadAbuseRateStore();

  const recentIpActions = (store.ipActions[ip] ?? []).filter(
    (ts) => now - ts < ABUSE_WINDOW_15M_MS
  );
  const recentDeviceActions = (store.deviceActions[device] ?? []).filter(
    (ts) => now - ts < ABUSE_WINDOW_15M_MS
  );
  const recentIpSignups = (store.ipSignups[ip] ?? []).filter(
    (ts) => now - ts < ABUSE_WINDOW_24H_MS
  );
  const recentDeviceSignups = (store.deviceSignups[device] ?? []).filter(
    (ts) => now - ts < ABUSE_WINDOW_24H_MS
  );

  if (recentIpActions.length >= IP_MAX_ACTIONS_15M) {
    const oldest = Math.min(...recentIpActions);
    const retryAfterSeconds = Math.max(1, Math.ceil((ABUSE_WINDOW_15M_MS - (now - oldest)) / 1000));
    return {
      allowed: false,
      retryAfterSeconds,
      error: 'Too many verification or sign-up attempts from this network. Please wait a few minutes and try again.',
      flagged: true,
      reasons: ['ip_rate_limit'],
    };
  }
  if (recentDeviceActions.length >= DEVICE_MAX_ACTIONS_15M) {
    const oldest = Math.min(...recentDeviceActions);
    const retryAfterSeconds = Math.max(1, Math.ceil((ABUSE_WINDOW_15M_MS - (now - oldest)) / 1000));
    return {
      allowed: false,
      retryAfterSeconds,
      error: 'Too many attempts from this device. Please wait a few minutes and try again.',
      flagged: true,
      reasons: ['device_rate_limit'],
    };
  }
  if (action === 'signup') {
    if (recentIpSignups.length >= IP_MAX_SIGNUPS_24H) {
      return {
        allowed: false,
        retryAfterSeconds: 3600,
        error: 'Daily sign-up limit reached for this network. Please try again later.',
        flagged: true,
        reasons: ['ip_daily_signup_limit'],
      };
    }
    if (recentDeviceSignups.length >= DEVICE_MAX_SIGNUPS_24H) {
      return {
        allowed: false,
        retryAfterSeconds: 3600,
        error: 'Daily sign-up limit reached for this device. Please try again later.',
        flagged: true,
        reasons: ['device_daily_signup_limit'],
      };
    }
  }

  store.ipActions[ip] = [...recentIpActions, now];
  store.deviceActions[device] = [...recentDeviceActions, now];
  if (action === 'signup') {
    store.ipSignups[ip] = [...recentIpSignups, now];
    store.deviceSignups[device] = [...recentDeviceSignups, now];
  }
  saveAbuseRateStore(store);

  const reasons: string[] = [];
  const ipSignups15m = recentIpSignups.filter((ts) => now - ts < ABUSE_WINDOW_15M_MS).length;
  const deviceSignups15m = recentDeviceSignups.filter(
    (ts) => now - ts < ABUSE_WINDOW_15M_MS
  ).length;

  if (action === 'signup' && (ipSignups15m >= 2 || recentIpActions.length >= 8)) {
    reasons.push('ip_burst');
  }
  if (action === 'signup' && (deviceSignups15m >= 1 || recentDeviceActions.length >= 5)) {
    reasons.push('device_burst');
  }
  if (typeof signals?.challengeAgeMs === 'number' && signals.challengeAgeMs < 1500) {
    reasons.push('rapid_submit');
  }
  if (typeof signals?.otpAttempts === 'number' && signals.otpAttempts >= 3) {
    reasons.push('otp_retry_anomaly');
  }
  if (signals?.email) {
    const missingName = signals.hasGoogleName === false;
    const missingPic = signals.hasGooglePicture === false;
    const syntheticLocal = /^([a-z]{1,3}\d{5,}|\d{6,}|[^@]+\+[^@]+)@/i.test(signals.email);
    if ((missingName && missingPic) || ((missingName || missingPic) && syntheticLocal)) {
      reasons.push('missing_google_activity_signals');
    }
  }

  return {
    allowed: true,
    flagged: reasons.length > 0,
    reasons,
  };
}

function getBaseBalanceForUser(user: StoredUserRecord): {
  baseTotal: number;
  baseRemaining: number;
  nextAllowanceAt: string;
} {
  const settings = loadTokenManagementSettings();
  const baseTotal =
    typeof user.baseAllowanceTokens === 'number'
      ? user.baseAllowanceTokens
      : settings.verifiedDefaultAllowance;
  const baseUsed = typeof user.baseUsedTokens === 'number' ? user.baseUsedTokens : 0;
  const baseRemaining = Math.max(0, baseTotal - baseUsed);
  const nextAllowanceAt =
    user.baseResetAt || new Date(Date.now() + BASE_CYCLE_MS).toISOString();
  return { baseTotal, baseRemaining, nextAllowanceAt };
}

function refreshUserGrantsAndBaseCycle(userId: string): {
  user: StoredUserRecord | null;
  grants: TokenBonusGrant[];
} {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const settings = loadTokenManagementSettings();
  const users = loadUsersStore();
  const userIdx = users.findIndex((u) => u.id === userId);
  const user = userIdx >= 0 ? { ...users[userIdx] } : null;

  let userDirty = false;
  if (user) {
    if (typeof user.baseAllowanceTokens !== 'number') {
      user.baseAllowanceTokens = settings.verifiedDefaultAllowance;
      userDirty = true;
    }
    if (typeof user.baseUsedTokens !== 'number') {
      user.baseUsedTokens = 0;
      userDirty = true;
    }
    if (!user.baseResetAt) {
      user.baseResetAt = new Date(now + BASE_CYCLE_MS).toISOString();
      userDirty = true;
    } else if (new Date(user.baseResetAt).getTime() <= now) {
      const previousUsed = user.baseUsedTokens ?? 0;
      const prevRemaining = Math.max(0, user.baseAllowanceTokens - previousUsed);
      user.baseAllowanceTokens = settings.verifiedDefaultAllowance;
      user.baseUsedTokens = 0;
      user.baseResetAt = new Date(now + BASE_CYCLE_MS).toISOString();
      user.updatedAt = nowIso;
      userDirty = true;
      const grantsForCheck = loadTokenGrantsStore().filter(
        (g) => g.userId === user.id && g.status === 'active' && new Date(g.expiresAt).getTime() > now
      );
      const bonusAfter = grantsForCheck.reduce((sum, g) => sum + g.remainingTokens, 0);
      if (user.baseAllowanceTokens !== prevRemaining) {
        appendTokenLedger({
          userId: user.id,
          grantKey: `base:${user.id}:${nowIso.slice(0, 10)}`,
          eventType: 'base_reset',
          amount: user.baseAllowanceTokens - prevRemaining,
          bonusBalanceAfter: bonusAfter,
          baseBalanceAfter: user.baseAllowanceTokens,
          previousTotalBalance: bonusAfter + prevRemaining,
          newTotalBalance: bonusAfter + user.baseAllowanceTokens,
          actor: 'scheduler',
          reason: 'Monthly base token allowance refreshed',
        });
      }
      invalidateUserBalanceCache(user.id);
    }
    if (userDirty && userIdx >= 0) {
      users[userIdx] = user;
      saveUsersStore(users);
    }
  }

  expireOverdueBonusGrants(now, userId);
  const grants = loadTokenGrantsStore();
  return { user, grants };
}

function expireOverdueBonusGrants(nowMs: number = Date.now(), filterUserId?: string): number {
  const grants = loadTokenGrantsStore();
  const users = loadUsersStore();
  let expiredCount = 0;
  let grantsDirty = false;
  const affectedUsers = new Set<string>();

  for (const grant of grants) {
    if (filterUserId && grant.userId !== filterUserId) continue;
    if (grant.status === 'active' && new Date(grant.expiresAt).getTime() <= nowMs) {
      const expiredAmount = Math.max(0, grant.remainingTokens);
      const bonusBefore = grants
        .filter(
          (g) =>
            g.userId === grant.userId &&
            g.status === 'active' &&
            g.remainingTokens > 0
        )
        .reduce((sum, g) => sum + g.remainingTokens, 0);
      grant.remainingTokens = 0;
      grant.status = 'expired';
      grantsDirty = true;
      expiredCount += 1;
      affectedUsers.add(grant.userId);

      const user = users.find((u) => u.id === grant.userId);
      const remainingBonus = Math.max(0, bonusBefore - expiredAmount);
      const baseRemaining = user ? getBaseBalanceForUser(user).baseRemaining : 0;
      appendTokenLedger({
        userId: grant.userId,
        grantKey: grant.grantKey,
        eventType: 'expiry',
        amount: -expiredAmount,
        bonusBalanceAfter: remainingBonus,
        baseBalanceAfter: baseRemaining,
        previousTotalBalance: bonusBefore + baseRemaining,
        newTotalBalance: remainingBonus + baseRemaining,
        actor: 'scheduler',
        reason: 'Bonus token grant expired',
      });
    }
  }

  if (grantsDirty) {
    saveTokenGrantsStore(grants);
    for (const uid of affectedUsers) {
      invalidateUserBalanceCache(uid);
    }
  }
  return expiredCount;
}

function getUserLedgerBalanceSummary(userId: string): {
  entryCount: number;
  sum: number;
} {
  const ledger = loadTokenLedgerStore();
  let entryCount = 0;
  let sum = 0;
  for (const entry of ledger) {
    if (entry.userId !== userId) continue;
    if (entry.eventType === 'reset_blocked') continue;
    entryCount += 1;
    if (typeof entry.amount === 'number' && Number.isFinite(entry.amount)) {
      sum += entry.amount;
    }
  }
  return { entryCount, sum };
}

function recordInitialBaseLedgerEntry(user: StoredUserRecord): void {
  const initialBase = Math.max(0, user.baseAllowanceTokens ?? 0);
  if (initialBase <= 0) return;
  const grantKey = `base_init:${user.id}`;
  const existing = loadTokenLedgerStore().some(
    (entry) => entry.userId === user.id && entry.grantKey === grantKey
  );
  if (existing) return;
  appendTokenLedger({
    userId: user.id,
    grantKey,
    eventType: 'grant',
    amount: initialBase,
    bonusBalanceAfter: 0,
    baseBalanceAfter: initialBase,
    previousTotalBalance: 0,
    newTotalBalance: initialBase,
    actor: 'system',
    reason: 'Initial base token allowance',
  });
}

function computeUserTokenBalance(userId: string): TokenBalanceInfo {
  const now = Date.now();
  const cached = userBalanceCache.get(userId);
  if (
    cached &&
    cached.version === globalBalanceVersion &&
    now - cached.cachedAtMs < 30_000 &&
    (!cached.balance.bonusExpiresAt || new Date(cached.balance.bonusExpiresAt).getTime() > now) &&
    new Date(cached.balance.nextAllowanceAt).getTime() > now
  ) {
    return cached.balance;
  }

  const settings = loadTokenManagementSettings();
  const { user, grants } = refreshUserGrantsAndBaseCycle(userId);
  const userGrants = grants.filter((g) => g.userId === userId);
  const activeGrants = userGrants
    .filter((g) => g.status === 'active' && g.remainingTokens > 0 && new Date(g.expiresAt).getTime() > now)
    .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());

  const rawBonusRemaining = activeGrants.reduce((sum, g) => sum + g.remainingTokens, 0);
  const hourlyActiveGrants = activeGrants.filter((g) => g.grantKey.startsWith('hourly:'));
  const hourlyRemaining = hourlyActiveGrants.reduce((sum, g) => sum + g.remainingTokens, 0);
  const hourlyExpiresAt = hourlyActiveGrants.length > 0 ? hourlyActiveGrants[0].expiresAt : null;
  const primaryGrant =
    activeGrants[0] ??
    userGrants.find((g) => g.status === 'held_for_review') ??
    userGrants[0] ??
    null;

  let bonusStatus: TokenBonusStatus = 'none';
  if (activeGrants.length > 0 && rawBonusRemaining > 0) {
    bonusStatus = 'active';
  } else if (userGrants.some((g) => g.status === 'held_for_review')) {
    bonusStatus = 'held_for_review';
  } else if (userGrants.some((g) => g.status === 'expired')) {
    bonusStatus = 'expired';
  } else if (userGrants.some((g) => g.status === 'exhausted')) {
    bonusStatus = 'exhausted';
  }

  const base = user
    ? getBaseBalanceForUser(user)
    : {
        baseTotal: settings.verifiedDefaultAllowance,
        baseRemaining: settings.verifiedDefaultAllowance,
        nextAllowanceAt: new Date(now + BASE_CYCLE_MS).toISOString(),
      };

  const ledgerSummary = getUserLedgerBalanceSummary(userId);
  const totalRemaining =
    ledgerSummary.entryCount > 0
      ? Math.max(0, ledgerSummary.sum)
      : rawBonusRemaining + base.baseRemaining;
  const bonusRemaining =
    ledgerSummary.entryCount > 0 ? Math.min(rawBonusRemaining, totalRemaining) : rawBonusRemaining;
  const baseRemaining =
    ledgerSummary.entryCount > 0
      ? Math.max(0, totalRemaining - bonusRemaining)
      : base.baseRemaining;

  const result: TokenBalanceInfo = {
    totalRemaining,
    bonusRemaining,
    bonusTotal: primaryGrant ? primaryGrant.totalTokens : 0,
    bonusStatus,
    bonusExpiresAt: primaryGrant ? primaryGrant.expiresAt : null,
    hourlyRemaining,
    hourlyExpiresAt,
    baseRemaining,
    baseTotal: base.baseTotal,
    nextAllowanceAt: base.nextAllowanceAt,
    ...(primaryGrant?.flagReasons?.length ? { flagReasons: primaryGrant.flagReasons } : {}),
  };

  userBalanceCache.set(userId, {
    version: globalBalanceVersion,
    cachedAtMs: now,
    balance: result,
  });
  return result;
}

function grantVerifiedGoogleBonusOnce(params: {
  user: StoredUserRecord;
  providerAccountId: string;
  flagged: boolean;
  flagReasons: string[];
}): { granted: boolean; held: boolean; grant: TokenBonusGrant | null } {
  const cleanUid = params.providerAccountId.trim();
  if (!cleanUid) {
    return { granted: false, held: false, grant: null };
  }
  const grantKey = `google_uid:${cleanUid}`;
  const grants = loadTokenGrantsStore();
  const existing = grants.find((g) => g.grantKey === grantKey);
  if (existing) {
    return {
      granted: false,
      held: existing.status === 'held_for_review',
      grant: existing,
    };
  }

  const settings = loadTokenManagementSettings();
  const bonusAmount = settings.verifiedBonusTokens;
  const expiryDays = settings.bonusExpiryDays;
  const now = Date.now();
  const grantedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + expiryDays * 24 * 60 * 60 * 1000).toISOString();
  const isHeld = params.flagged;
  const grant: TokenBonusGrant = {
    grantKey,
    userId: params.user.id,
    email: params.user.email,
    providerAccountId: cleanUid,
    totalTokens: bonusAmount,
    remainingTokens: isHeld ? 0 : bonusAmount,
    status: isHeld ? 'held_for_review' : 'active',
    grantedAt,
    expiresAt,
    ...(params.flagReasons.length > 0 ? { flagReasons: params.flagReasons } : {}),
  };
  grants.push(grant);
  saveTokenGrantsStore(grants);

  const base = getBaseBalanceForUser(params.user);
  appendTokenLedger({
    userId: params.user.id,
    grantKey,
    eventType: isHeld ? 'hold' : 'grant',
    amount: isHeld ? 0 : bonusAmount,
    bonusBalanceAfter: isHeld ? 0 : bonusAmount,
    baseBalanceAfter: base.baseRemaining,
    previousTotalBalance: base.baseRemaining,
    newTotalBalance: base.baseRemaining + (isHeld ? 0 : bonusAmount),
    actor: 'system',
    reason: isHeld
      ? `${bonusAmount.toLocaleString()} bonus held for manual review (${params.flagReasons.join(', ') || 'abuse signals'})`
      : `Verified Gmail account sign-up bonus (expires in ${expiryDays} days)`,
  });
  invalidateUserBalanceCache(params.user.id);

  return {
    granted: !isHeld,
    held: isHeld,
    grant,
  };
}

function getMonthlyUsageTotal(monthKey: string): number {
  const ledger = loadTokenLedgerStore();
  const ledgerUsed = ledger
    .filter((entry) => {
      if (entry.eventType !== 'deduction') return false;
      const entryDateKey = getManilaTimeInfo(new Date(entry.timestamp)).dateKey;
      return entryDateKey.startsWith(monthKey);
    })
    .reduce((sum, entry) => sum + Math.abs(entry.amount), 0);

  let dailyStoreUsed = 0;
  for (const [dateKey, total] of Object.entries(runtimeTokenStore.dailyTotals)) {
    if (dateKey.startsWith(monthKey) && typeof total === 'number' && Number.isFinite(total)) {
      dailyStoreUsed += total;
    }
  }
  return Math.max(ledgerUsed, dailyStoreUsed);
}

function checkMonthlyBudgetAlerts(): MonthlyBudgetStatus {
  const settings = loadTokenManagementSettings();
  const manila = getManilaTimeInfo();
  const monthKey = manila.dateKey.slice(0, 7);
  const tokensUsedThisMonth = getMonthlyUsageTotal(monthKey);
  const budget = Math.max(1, settings.monthlyBudgetTokens);
  const usagePct = Math.round((tokensUsedThisMonth / budget) * 1000) / 10;

  const alertsStore = loadMonthlyAlertsStore();
  const monthAlerts = Array.isArray(alertsStore.alertsByMonth[monthKey])
    ? [...alertsStore.alertsByMonth[monthKey]]
    : [];

  let dirty = false;
  for (const threshold of settings.alertThresholdsPct) {
    if (usagePct >= threshold && !monthAlerts.some((a) => a.thresholdPct === threshold)) {
      monthAlerts.push({
        thresholdPct: threshold,
        triggeredAt: new Date().toISOString(),
        tokensUsed: tokensUsedThisMonth,
        budgetTokens: budget,
      });
      dirty = true;
    }
  }
  if (dirty) {
    monthAlerts.sort((a, b) => a.thresholdPct - b.thresholdPct);
    alertsStore.alertsByMonth[monthKey] = monthAlerts;
    saveMonthlyAlertsStore(alertsStore);
  }

  const triggeredThresholds = monthAlerts.map((a) => a.thresholdPct);
  const nextThresholdPct =
    settings.alertThresholdsPct.find((t) => !triggeredThresholds.includes(t)) ?? null;

  return {
    monthKey,
    tokensUsedThisMonth,
    monthlyBudgetTokens: budget,
    usagePct,
    triggeredThresholds,
    nextThresholdPct,
    alerts: monthAlerts,
  };
}

function getMonthlyBudgetStatus(): MonthlyBudgetStatus {
  return checkMonthlyBudgetAlerts();
}

function deductUserTokens(userId: string, tokensUsed: number, model?: string): TokenBalanceInfo {
  const settings = loadTokenManagementSettings();
  const { user, grants } = refreshUserGrantsAndBaseCycle(userId);
  if (!user) {
    invalidateUserBalanceCache(userId);
    return computeUserTokenBalance(userId);
  }
  const toDeduct = Math.max(0, Math.floor(tokensUsed));
  if (toDeduct === 0) {
    return computeUserTokenBalance(userId);
  }

  const now = Date.now();
  let remainingToDeduct = toDeduct;
  const activeGrants = grants
    .filter((g) => g.userId === userId && g.status === 'active' && g.remainingTokens > 0 && new Date(g.expiresAt).getTime() > now)
    .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());

  let currentBonusTotal = activeGrants.reduce((sum, g) => sum + g.remainingTokens, 0);
  const currentBase = getBaseBalanceForUser(user);
  let currentBaseRemaining = currentBase.baseRemaining;

  const deductFromBonus = () => {
    let dirty = false;
    for (const grant of activeGrants) {
      if (remainingToDeduct <= 0) break;
      const deducted = Math.min(grant.remainingTokens, remainingToDeduct);
      if (deducted > 0) {
        const prevTotal = currentBonusTotal + currentBaseRemaining;
        grant.remainingTokens -= deducted;
        if (grant.remainingTokens <= 0) {
          grant.remainingTokens = 0;
          grant.status = 'exhausted';
        }
        remainingToDeduct -= deducted;
        currentBonusTotal = Math.max(0, currentBonusTotal - deducted);
        dirty = true;
        appendTokenLedger({
          userId,
          grantKey: grant.grantKey,
          eventType: 'deduction',
          amount: -deducted,
          bonusBalanceAfter: currentBonusTotal,
          baseBalanceAfter: currentBaseRemaining,
          previousTotalBalance: prevTotal,
          newTotalBalance: currentBonusTotal + currentBaseRemaining,
          reason:
            settings.usageOrder === 'base_first'
              ? 'Chat completion token usage (bonus after base)'
              : 'Chat completion token usage (bonus first)',
          model,
        });
      }
    }
    if (dirty) {
      saveTokenGrantsStore(grants);
    }
  };

  const deductFromBase = () => {
    if (remainingToDeduct <= 0 || currentBaseRemaining <= 0) return;
    const users = loadUsersStore();
    const idx = users.findIndex((u) => u.id === userId);
    if (idx === -1) return;
    const target = users[idx];
    const baseTotal =
      typeof target.baseAllowanceTokens === 'number'
        ? target.baseAllowanceTokens
        : settings.verifiedDefaultAllowance;
    const freshBaseRemaining = Math.max(0, baseTotal - (target.baseUsedTokens ?? 0));
    const deductedFromBase = Math.min(freshBaseRemaining, remainingToDeduct);
    if (deductedFromBase > 0) {
      const prevTotal = currentBonusTotal + freshBaseRemaining;
      const nextUsed = Math.min(baseTotal, (target.baseUsedTokens ?? 0) + deductedFromBase);
      target.baseUsedTokens = nextUsed;
      target.updatedAt = new Date(now).toISOString();
      users[idx] = target;
      saveUsersStore(users);
      remainingToDeduct -= deductedFromBase;
      currentBaseRemaining = Math.max(0, baseTotal - nextUsed);
      appendTokenLedger({
        userId,
        grantKey: `base:${userId}`,
        eventType: 'deduction',
        amount: -deductedFromBase,
        bonusBalanceAfter: currentBonusTotal,
        baseBalanceAfter: currentBaseRemaining,
        previousTotalBalance: prevTotal,
        newTotalBalance: currentBonusTotal + currentBaseRemaining,
        reason: 'Chat completion token usage (base allowance)',
        model,
      });
    }
  };

  if (settings.usageOrder === 'base_first') {
    deductFromBase();
    deductFromBonus();
  } else {
    deductFromBonus();
    deductFromBase();
  }

  invalidateUserBalanceCache(userId);
  checkMonthlyBudgetAlerts();
  return computeUserTokenBalance(userId);
}

function collectExistingResetGrantKeys(): Set<string> {
  const keys = new Set<string>();
  for (const grant of loadTokenGrantsStore()) {
    if (grant.grantKey) keys.add(grant.grantKey);
  }
  for (const entry of loadTokenLedgerStore()) {
    if (entry.grantKey && entry.eventType === 'global_reset') {
      keys.add(entry.grantKey);
    }
  }
  return keys;
}

function resolveResetRepeatSequence(resetDateKey: string, existingKeys: Set<string>): number {
  let seq = 2;
  const prefix = `reset:${resetDateKey}:r`;
  for (const key of existingKeys) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    const numStr = rest.split(':')[0];
    const parsed = Number(numStr);
    if (Number.isInteger(parsed) && parsed >= seq) {
      seq = parsed + 1;
    }
  }
  return seq;
}

function previewGlobalTokenReset(params?: {
  scope?: TokenResetScope;
  selectedGroupEmails?: string[];
  confirmRepeatReset?: boolean;
}): TokenResetPreview {
  const settings = loadTokenManagementSettings();
  const scope: TokenResetScope = ALLOWED_RESET_SCOPES.includes(params?.scope as TokenResetScope)
    ? (params?.scope as TokenResetScope)
    : settings.resetScope;
  const groupEmails = Array.isArray(params?.selectedGroupEmails)
    ? params.selectedGroupEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)
    : settings.selectedGroupEmails;
  const groupEmailSet = new Set(groupEmails);
  const targetAllowance = Math.max(0, settings.verifiedDefaultAllowance);
  const bonusAmount = Math.max(0, settings.verifiedBonusTokens);

  const nowMs = Date.now();
  const resetDateKey = new Date(nowMs).toISOString().slice(0, 10);
  let requires24hConfirmation = false;
  let hoursSinceLastReset: number | null = null;
  let nextAllowedWithoutConfirmAt: string | null = null;
  if (settings.lastGlobalResetAt) {
    const lastMs = new Date(settings.lastGlobalResetAt).getTime();
    if (Number.isFinite(lastMs)) {
      const diffMs = Math.max(0, nowMs - lastMs);
      if (diffMs < RESET_COOLDOWN_24H_MS) {
        requires24hConfirmation = true;
        hoursSinceLastReset = Math.round((diffMs / ONE_HOUR_MS) * 10) / 10;
        nextAllowedWithoutConfirmAt = new Date(lastMs + RESET_COOLDOWN_24H_MS).toISOString();
      }
    }
  }

  const existingGrantKeys = collectExistingResetGrantKeys();
  const useRepeatKey = Boolean(requires24hConfirmation && params?.confirmRepeatReset);
  const repeatSeq = useRepeatKey ? resolveResetRepeatSequence(resetDateKey, existingGrantKeys) : 1;

  const users = loadUsersStore();
  let affectedCount = 0;
  let totalTokensToAdd = 0;
  const skippedPreview: Array<{ userId: string; email: string; reason: string }> = [];

  for (const user of users) {
    if (scope === 'verified' && !user.emailVerified) {
      skippedPreview.push({
        userId: user.id,
        email: user.email,
        reason: 'Unverified account (outside verified-only scope)',
      });
      continue;
    }
    if (scope === 'group' && !groupEmailSet.has(user.email.toLowerCase())) {
      skippedPreview.push({
        userId: user.id,
        email: user.email,
        reason: 'Not in selected reset group',
      });
      continue;
    }
    if (user.flaggedForReview) {
      skippedPreview.push({
        userId: user.id,
        email: user.email,
        reason: 'Flagged for manual abuse review',
      });
      continue;
    }

    const grantKey = useRepeatKey
      ? `reset:${resetDateKey}:r${repeatSeq}:${user.id}`
      : `reset:${resetDateKey}:${user.id}`;
    if (existingGrantKeys.has(grantKey)) {
      skippedPreview.push({
        userId: user.id,
        email: user.email,
        reason: `Already received reset grant for ${resetDateKey} (${grantKey})`,
      });
      continue;
    }

    const prevBaseTotal =
      typeof user.baseAllowanceTokens === 'number'
        ? user.baseAllowanceTokens
        : settings.verifiedDefaultAllowance;
    const prevBaseUsed = typeof user.baseUsedTokens === 'number' ? user.baseUsedTokens : 0;
    const prevBaseRemaining = Math.max(0, prevBaseTotal - prevBaseUsed);
    const baseRestoreDelta = prevBaseRemaining < targetAllowance ? targetAllowance - prevBaseRemaining : 0;
    const accountDelta = baseRestoreDelta + bonusAmount;

    if (accountDelta <= 0) {
      skippedPreview.push({
        userId: user.id,
        email: user.email,
        reason: '0 tokens to add (bonus amount is 0 and base allowance is already full)',
      });
      continue;
    }

    affectedCount += 1;
    totalTokensToAdd += accountDelta;
  }

  return {
    scope,
    affectedCount,
    totalTokensToAdd,
    skippedCount: skippedPreview.length,
    skippedPreview,
    requires24hConfirmation,
    hoursSinceLastReset,
    nextAllowedWithoutConfirmAt,
  };
}

function executeGlobalTokenReset(params: {
  actor: string;
  confirmRepeatReset?: boolean;
  scope?: TokenResetScope;
  selectedGroupEmails?: string[];
  isScheduled?: boolean;
  simulateFailureForUserId?: string;
}): { statusCode: number; summary: TokenResetSummary; tokenStatus: AdminTokenStatus } {
  const settings = loadTokenManagementSettings();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const resetDateKey = nowIso.slice(0, 10);
  const scope: TokenResetScope = ALLOWED_RESET_SCOPES.includes(params.scope as TokenResetScope)
    ? (params.scope as TokenResetScope)
    : settings.resetScope;
  const groupEmails = Array.isArray(params.selectedGroupEmails)
    ? params.selectedGroupEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)
    : settings.selectedGroupEmails;
  const groupEmailSet = new Set(groupEmails);

  let isRepeatWithin24h = false;
  if (!params.isScheduled && settings.lastGlobalResetAt) {
    const lastMs = new Date(settings.lastGlobalResetAt).getTime();
    if (Number.isFinite(lastMs) && nowMs - lastMs >= 0 && nowMs - lastMs < RESET_COOLDOWN_24H_MS) {
      isRepeatWithin24h = true;
      if (!params.confirmRepeatReset) {
        const hoursSinceLastReset = Math.round(((nowMs - lastMs) / ONE_HOUR_MS) * 10) / 10;
        const nextAllowedWithoutConfirmAt = new Date(lastMs + RESET_COOLDOWN_24H_MS).toISOString();
        appendResetAttempt({
          actor: params.actor,
          scope,
          isScheduled: false,
          confirmedRepeat: false,
          status: 'blocked_24h_cooldown',
          changedCount: 0,
          totalTokensAdded: 0,
          skippedCount: 0,
          note: `Blocked repeat reset (${hoursSinceLastReset}h since last reset without confirmation)`,
        });
        appendTokenLedger({
          userId: 'system',
          grantKey: null,
          eventType: 'reset_blocked',
          amount: 0,
          bonusBalanceAfter: 0,
          baseBalanceAfter: 0,
          actor: params.actor,
          reason: 'staff reset blocked: ran within 24 hours without confirmation',
        });
        return {
          statusCode: 409,
          summary: {
            ok: false,
            requiresConfirmation: true,
            message: `Tokens were already reset ${hoursSinceLastReset}h ago. Confirm repeat reset within 24 hours to continue.`,
            executedAt: nowIso,
            actor: params.actor,
            scope,
            changedCount: 0,
            totalTokensAdded: 0,
            skippedAccounts: [],
            hoursSinceLastReset,
            nextAllowedWithoutConfirmAt,
          },
          tokenStatus: getAdminTokenStatus(),
        };
      }
    }
  }

  // Expire any overdue active bonus grants first so expired bonuses stay expired (never revived)
  expireOverdueBonusGrants(nowMs);
  const grants = loadTokenGrantsStore();
  const existingGrantKeys = collectExistingResetGrantKeys();
  const useRepeatKey = Boolean(isRepeatWithin24h && params.confirmRepeatReset);
  const repeatSeq = useRepeatKey ? resolveResetRepeatSequence(resetDateKey, existingGrantKeys) : 1;

  const users = loadUsersStore();
  const targetAllowance = Math.max(0, settings.verifiedDefaultAllowance);
  const bonusAmount = Math.max(0, settings.verifiedBonusTokens);
  const expiryDays = Math.max(1, settings.bonusExpiryDays);
  const bonusExpiresAtIso = new Date(nowMs + expiryDays * 24 * 60 * 60 * 1000).toISOString();
  const nextCycleIso = new Date(nowMs + BASE_CYCLE_MS).toISOString();

  let changedCount = 0;
  let totalTokensAdded = 0;
  let rolledBackCount = 0;
  const skippedAccounts: Array<{ userId: string; email: string; reason: string }> = [];
  const failedAccounts: Array<{ userId: string; email: string; reason: string }> = [];

  for (let i = 0; i < users.length; i += 1) {
    const user = users[i];
    if (scope === 'verified' && !user.emailVerified) {
      skippedAccounts.push({
        userId: user.id,
        email: user.email,
        reason: 'Unverified account (outside verified-only scope)',
      });
      continue;
    }
    if (scope === 'group' && !groupEmailSet.has(user.email.toLowerCase())) {
      skippedAccounts.push({
        userId: user.id,
        email: user.email,
        reason: 'Not in selected reset group',
      });
      continue;
    }
    if (user.flaggedForReview) {
      skippedAccounts.push({
        userId: user.id,
        email: user.email,
        reason: 'Flagged for manual abuse review',
      });
      continue;
    }

    const grantKey = useRepeatKey
      ? `reset:${resetDateKey}:r${repeatSeq}:${user.id}`
      : `reset:${resetDateKey}:${user.id}`;
    if (existingGrantKeys.has(grantKey)) {
      skippedAccounts.push({
        userId: user.id,
        email: user.email,
        reason: `Already received reset grant for ${resetDateKey} (${grantKey})`,
      });
      continue;
    }

    const activeBonusRemaining = grants
      .filter(
        (g) =>
          g.userId === user.id &&
          g.status === 'active' &&
          g.remainingTokens > 0 &&
          new Date(g.expiresAt).getTime() > nowMs
      )
      .reduce((sum, g) => sum + g.remainingTokens, 0);

    const prevBaseTotal =
      typeof user.baseAllowanceTokens === 'number'
        ? user.baseAllowanceTokens
        : settings.verifiedDefaultAllowance;
    const prevBaseUsed = typeof user.baseUsedTokens === 'number' ? user.baseUsedTokens : 0;
    const prevBaseRemaining = Math.max(0, prevBaseTotal - prevBaseUsed);
    const ledgerSummaryBefore = getUserLedgerBalanceSummary(user.id);
    const previousTotalBalance =
      ledgerSummaryBefore.entryCount > 0
        ? Math.max(0, ledgerSummaryBefore.sum)
        : activeBonusRemaining + prevBaseRemaining;

    const baseRestoreDelta =
      prevBaseRemaining < targetAllowance ? targetAllowance - prevBaseRemaining : 0;
    const delta = baseRestoreDelta + bonusAmount;

    if (delta <= 0) {
      skippedAccounts.push({
        userId: user.id,
        email: user.email,
        reason: '0 tokens to add (bonus amount is 0 and base allowance is already full)',
      });
      continue;
    }

    const newBaseAllowance =
      baseRestoreDelta > 0 ? Math.max(prevBaseTotal, targetAllowance) : prevBaseTotal;
    const newBaseUsed = baseRestoreDelta > 0 ? 0 : prevBaseUsed;
    const newBaseRemaining = Math.max(0, newBaseAllowance - newBaseUsed);
    const newBonusRemaining = activeBonusRemaining + bonusAmount;
    const newTotalBalance = previousTotalBalance + delta;

    const userSnapshot: StoredUserRecord = structuredClone(user);
    const usersSnapshot: StoredUserRecord[] = structuredClone(users);
    const grantsSnapshot: TokenBonusGrant[] = structuredClone(grants);
    const ledgerSnapshot = loadTokenLedgerStore();

    try {
      if (params.simulateFailureForUserId && params.simulateFailureForUserId === user.id) {
        throw new Error('Simulated persistence failure');
      }

      if (bonusAmount > 0) {
        const grantRecord: TokenBonusGrant = {
          grantKey,
          userId: user.id,
          email: user.email,
          providerAccountId: grantKey,
          totalTokens: bonusAmount,
          remainingTokens: bonusAmount,
          status: 'active',
          grantedAt: nowIso,
          expiresAt: bonusExpiresAtIso,
        };
        grants.push(grantRecord);
        saveTokenGrantsStoreStrict(grants);
      }

      users[i] = {
        ...user,
        baseAllowanceTokens: newBaseAllowance,
        baseUsedTokens: newBaseUsed,
        ...(baseRestoreDelta > 0 ? { baseResetAt: nextCycleIso } : {}),
        updatedAt: nowIso,
      };
      saveUsersStoreStrict(users);

      appendTokenLedger(
        {
          userId: user.id,
          grantKey,
          eventType: 'global_reset',
          amount: delta,
          bonusBalanceAfter: newBonusRemaining,
          baseBalanceAfter: newBaseRemaining,
          previousTotalBalance,
          newTotalBalance,
          actor: params.actor,
          timestamp: nowIso,
          reason: params.isScheduled
            ? `scheduled reset (+${bonusAmount.toLocaleString()} bonus tokens)`
            : useRepeatKey
            ? `staff repeat reset (+${bonusAmount.toLocaleString()} bonus tokens)`
            : `staff reset (+${bonusAmount.toLocaleString()} bonus tokens)`,
        },
        true
      );

      existingGrantKeys.add(grantKey);
      invalidateUserBalanceCache(user.id);
      changedCount += 1;
      totalTokensAdded += delta;
    } catch (err) {
      users[i] = userSnapshot;
      grants.length = 0;
      grants.push(...grantsSnapshot);
      try {
        saveUsersStoreStrict(usersSnapshot);
      } catch {
        // Best-effort restore
      }
      try {
        saveTokenGrantsStoreStrict(grantsSnapshot);
      } catch {
        // Best-effort restore
      }
      try {
        saveTokenLedgerStoreStrict(ledgerSnapshot);
      } catch {
        // Best-effort restore
      }
      invalidateUserBalanceCache(user.id);
      rolledBackCount += 1;
      const errMsg = err instanceof Error ? err.message : 'Write failed';
      const failEntry = {
        userId: user.id,
        email: user.email,
        reason: `Update failed (rolled back): ${errMsg}`,
      };
      failedAccounts.push(failEntry);
      skippedAccounts.push(failEntry);
    }
  }

  // Clear all remaining cached balances immediately so chat and settings read the updated totals
  invalidateAllBalanceCaches();

  // Also reset daily counter store so chat lock & daily totals align
  const manila = getManilaTimeInfo(new Date(nowMs));
  const resetEvent: LockEventEntry = {
    id: `reset-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowIso,
    dateKey: manila.dateKey,
    action: 'unlocked',
    tokensUsed: 0,
    reason: `${params.isScheduled ? 'Scheduled' : 'Staff'} token reset by ${params.actor} (${changedCount} updated, +${totalTokensAdded.toLocaleString()} tokens)`,
  };
  runtimeTokenStore = {
    dailyTotals: {},
    activeLock: null,
    manualUnlockedDateKey: null,
    lockEvents: [resetEvent, ...runtimeTokenStore.lockEvents].slice(0, 100),
  };
  saveTokenUsageStore();

  const updatedSettings: TokenManagementSettings = {
    ...settings,
    lastGlobalResetAt: nowIso,
    lastGlobalResetBy: params.actor,
    nextScheduledResetAt: computeNextScheduledResetAt(settings.resetSchedule, nowMs),
    updatedAt: settings.updatedAt,
    updatedBy: settings.updatedBy,
  };
  saveTokenManagementSettings(updatedSettings);

  appendResetAttempt({
    actor: params.actor,
    scope,
    isScheduled: Boolean(params.isScheduled),
    confirmedRepeat: Boolean(useRepeatKey),
    status: useRepeatKey ? 'confirmed_repeat_executed' : 'executed',
    changedCount,
    totalTokensAdded,
    skippedCount: skippedAccounts.length,
    ...(rolledBackCount > 0 ? { note: `${rolledBackCount} account(s) failed and rolled back` } : {}),
  });

  const message =
    users.length === 0
      ? 'Reset complete: 0 accounts updated, 0 tokens added (no accounts yet).'
      : `Reset complete: ${changedCount} account${changedCount === 1 ? '' : 's'} updated, +${totalTokensAdded.toLocaleString()} tokens added, ${skippedAccounts.length} skipped${rolledBackCount > 0 ? ` (${rolledBackCount} rolled back)` : ''}.`;

  return {
    statusCode: 200,
    summary: {
      ok: true,
      message,
      executedAt: nowIso,
      actor: params.actor,
      scope,
      changedCount,
      totalTokensAdded,
      skippedAccounts,
      ...(failedAccounts.length > 0 ? { failedAccounts, rolledBackCount } : {}),
    },
    tokenStatus: getAdminTokenStatus(),
  };
}

function applyPerAccountTokenOverride(params: {
  userId: string;
  delta: number;
  reason: string;
  actor: string;
}):
  | { ok: true; account: AccountBalanceRow; ledgerEntry: TokenLedgerEntry }
  | { ok: false; statusCode: number; error: string } {
  const cleanUserId = params.userId.trim();
  const cleanReason = params.reason.trim();
  if (!cleanUserId) {
    return { ok: false, statusCode: 400, error: 'userId is required.' };
  }
  if (!Number.isInteger(params.delta) || params.delta === 0 || Math.abs(params.delta) > 10_000_000) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Token adjustment must be a non-zero whole number between -10,000,000 and 10,000,000.',
    };
  }
  if (cleanReason.length < 3 || cleanReason.length > 240) {
    return {
      ok: false,
      statusCode: 400,
      error: 'A reason (3–240 characters) is required for every per-account token override.',
    };
  }

  refreshUserGrantsAndBaseCycle(cleanUserId);
  const users = loadUsersStore();
  const userIdx = users.findIndex((u) => u.id === cleanUserId);
  if (userIdx === -1) {
    return { ok: false, statusCode: 404, error: 'Account not found.' };
  }

  const settings = loadTokenManagementSettings();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const user = { ...users[userIdx] };
  const grants = loadTokenGrantsStore();
  const activeGrants = grants
    .filter(
      (g) =>
        g.userId === user.id &&
        g.status === 'active' &&
        g.remainingTokens > 0 &&
        new Date(g.expiresAt).getTime() > nowMs
    )
    .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());

  let bonusRemaining = activeGrants.reduce((sum, g) => sum + g.remainingTokens, 0);
  const prevBaseTotal =
    typeof user.baseAllowanceTokens === 'number'
      ? user.baseAllowanceTokens
      : settings.verifiedDefaultAllowance;
  const prevBaseUsed = typeof user.baseUsedTokens === 'number' ? user.baseUsedTokens : 0;
  let baseRemaining = Math.max(0, prevBaseTotal - prevBaseUsed);
  const previousTotalBalance = bonusRemaining + baseRemaining;

  const usersSnapshot = structuredClone(users);
  const grantsSnapshot = structuredClone(grants);
  const ledgerSnapshot = loadTokenLedgerStore();

  try {
    if (params.delta > 0) {
      user.baseAllowanceTokens = prevBaseTotal + params.delta;
      user.baseUsedTokens = prevBaseUsed;
      baseRemaining = Math.max(0, user.baseAllowanceTokens - prevBaseUsed);
    } else {
      let toRemove = Math.abs(params.delta);
      if (baseRemaining > 0) {
        const fromBase = Math.min(baseRemaining, toRemove);
        user.baseAllowanceTokens = prevBaseTotal;
        user.baseUsedTokens = prevBaseUsed + fromBase;
        baseRemaining = Math.max(0, prevBaseTotal - user.baseUsedTokens);
        toRemove -= fromBase;
      }
      if (toRemove > 0) {
        for (const grant of activeGrants) {
          if (toRemove <= 0) break;
          const fromGrant = Math.min(grant.remainingTokens, toRemove);
          grant.remainingTokens -= fromGrant;
          if (grant.remainingTokens <= 0) {
            grant.remainingTokens = 0;
            grant.status = 'exhausted';
          }
          toRemove -= fromGrant;
          bonusRemaining = Math.max(0, bonusRemaining - fromGrant);
        }
        fs.writeFileSync(TOKEN_GRANTS_FILE_PATH, JSON.stringify(grants, null, 2), 'utf8');
      }
    }

    user.updatedAt = nowIso;
    users[userIdx] = user;
    saveUsersStoreStrict(users);
    invalidateUserBalanceCache(user.id);

    const balance = computeUserTokenBalance(user.id);
    const actualDelta = balance.totalRemaining - previousTotalBalance;
    const ledgerEntry = appendTokenLedger(
      {
        userId: user.id,
        grantKey: `override:${user.id}`,
        eventType: 'admin_override',
        amount: actualDelta,
        bonusBalanceAfter: balance.bonusRemaining,
        baseBalanceAfter: balance.baseRemaining,
        previousTotalBalance,
        newTotalBalance: balance.totalRemaining,
        actor: params.actor,
        reason: cleanReason,
      },
      true
    );

    return {
      ok: true,
      account: {
        userId: user.id,
        name: user.name,
        email: user.email,
        provider: user.provider,
        emailVerified: Boolean(user.emailVerified ?? user.provider === 'google'),
        flaggedForReview: Boolean(user.flaggedForReview),
        plan: normalizeAccountPlan(user.plan),
        selectedModelId: normalizeCrustModelId(user.selectedModelId),
        budgetTokensUsed: Math.max(0, user.budgetTokensUsed ?? 0),
        budgetTokenCap: BUDGET_PER_USER_TOKEN_CAP,
        balance,
      },
      ledgerEntry,
    };
  } catch (err) {
    try {
      saveUsersStoreStrict(usersSnapshot);
    } catch {
      // Best effort
    }
    try {
      fs.writeFileSync(TOKEN_GRANTS_FILE_PATH, JSON.stringify(grantsSnapshot, null, 2), 'utf8');
    } catch {
      // Best effort
    }
    try {
      saveTokenLedgerStoreStrict(ledgerSnapshot);
    } catch {
      // Best effort
    }
    invalidateUserBalanceCache(user.id);
    return {
      ok: false,
      statusCode: 500,
      error:
        err instanceof Error
          ? `Override rolled back after write error: ${err.message}`
          : 'Override rolled back after write error.',
    };
  }
}

function updateTokenManagementSettings(params: {
  incoming: Partial<TokenManagementSettings>;
  actor: string;
  role: StaffRole;
}):
  | { ok: true; settings: TokenManagementSettings; changes: TokenSettingsChangeDiff[] }
  | { ok: false; statusCode: number; error: string } {
  const current = loadTokenManagementSettings();
  const next = { ...current };
  const body = params.incoming;

  const parseIntField = (
    val: unknown,
    min: number,
    max: number,
    label: string
  ): number | string | null => {
    if (val === undefined) return null;
    if (typeof val !== 'number' || !Number.isFinite(val) || !Number.isInteger(val)) {
      return `${label} must be a whole number.`;
    }
    if (val < min || val > max) {
      return `${label} must be between ${min.toLocaleString()} and ${max.toLocaleString()}.`;
    }
    return val;
  };

  const anonVal = parseIntField(
    body.anonymousDefaultAllowance,
    0,
    10_000_000,
    'Anonymous default allowance'
  );
  if (typeof anonVal === 'string') return { ok: false, statusCode: 400, error: anonVal };
  if (typeof anonVal === 'number') next.anonymousDefaultAllowance = anonVal;

  const verifiedVal = parseIntField(
    body.verifiedDefaultAllowance,
    0,
    10_000_000,
    'Verified default allowance'
  );
  if (typeof verifiedVal === 'string') return { ok: false, statusCode: 400, error: verifiedVal };
  if (typeof verifiedVal === 'number') next.verifiedDefaultAllowance = verifiedVal;

  const bonusVal = parseIntField(
    body.verifiedBonusTokens,
    0,
    10_000_000,
    'Verified bonus tokens'
  );
  if (typeof bonusVal === 'string') return { ok: false, statusCode: 400, error: bonusVal };
  if (typeof bonusVal === 'number') next.verifiedBonusTokens = bonusVal;

  const expiryVal = parseIntField(body.bonusExpiryDays, 1, 3650, 'Bonus expiry days');
  if (typeof expiryVal === 'string') return { ok: false, statusCode: 400, error: expiryVal };
  if (typeof expiryVal === 'number') next.bonusExpiryDays = expiryVal;

  const budgetVal = parseIntField(
    body.monthlyBudgetTokens,
    1000,
    1_000_000_000,
    'Monthly token budget'
  );
  if (typeof budgetVal === 'string') return { ok: false, statusCode: 400, error: budgetVal };
  if (typeof budgetVal === 'number') next.monthlyBudgetTokens = budgetVal;

  if (body.usageOrder !== undefined) {
    if (!ALLOWED_USAGE_ORDERS.includes(body.usageOrder)) {
      return { ok: false, statusCode: 400, error: 'Invalid token usage order.' };
    }
    next.usageOrder = body.usageOrder;
  }

  if (body.resetSchedule !== undefined) {
    if (!ALLOWED_RESET_SCHEDULES.includes(body.resetSchedule)) {
      return { ok: false, statusCode: 400, error: 'Invalid reset schedule.' };
    }
    next.resetSchedule = body.resetSchedule;
  }

  if (body.resetScope !== undefined) {
    if (!ALLOWED_RESET_SCOPES.includes(body.resetScope)) {
      return { ok: false, statusCode: 400, error: 'Invalid reset scope.' };
    }
    next.resetScope = body.resetScope;
  }

  if (body.selectedGroupEmails !== undefined) {
    if (!Array.isArray(body.selectedGroupEmails)) {
      return { ok: false, statusCode: 400, error: 'Selected group emails must be an array.' };
    }
    next.selectedGroupEmails = Array.from(
      new Set(
        body.selectedGroupEmails
          .filter((e): e is string => typeof e === 'string')
          .map((e) => e.trim().toLowerCase())
          .filter((e) => EMAIL_REGEX.test(e))
      )
    );
  }

  if (body.alertThresholdsPct !== undefined) {
    if (!Array.isArray(body.alertThresholdsPct) || body.alertThresholdsPct.length === 0) {
      return { ok: false, statusCode: 400, error: 'At least one alert threshold is required.' };
    }
    const clean = Array.from(
      new Set(
        body.alertThresholdsPct
          .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 1 && n <= 100)
          .map((n) => Math.round(n))
      )
    ).sort((a, b) => a - b);
    if (clean.length === 0) {
      return { ok: false, statusCode: 400, error: 'Alert thresholds must be between 1% and 100%.' };
    }
    next.alertThresholdsPct = clean;
  }

  const trackedFields: Array<keyof TokenManagementSettings> = [
    'anonymousDefaultAllowance',
    'verifiedDefaultAllowance',
    'verifiedBonusTokens',
    'bonusExpiryDays',
    'usageOrder',
    'resetSchedule',
    'resetScope',
    'selectedGroupEmails',
    'monthlyBudgetTokens',
    'alertThresholdsPct',
  ];

  const changes: TokenSettingsChangeDiff[] = [];
  for (const field of trackedFields) {
    if (JSON.stringify(current[field]) !== JSON.stringify(next[field])) {
      changes.push({
        field,
        oldValue: current[field],
        newValue: next[field],
      });
    }
  }

  if (current.resetSchedule !== next.resetSchedule) {
    next.nextScheduledResetAt = computeNextScheduledResetAt(next.resetSchedule);
  }

  if (changes.length > 0) {
    next.updatedAt = new Date().toISOString();
    next.updatedBy = params.actor;
    saveTokenManagementSettings(next);
    appendSettingsAudit({
      actor: params.actor,
      role: params.role,
      changes,
    });
    invalidateAllBalanceCaches();
    checkMonthlyBudgetAlerts();
  }

  return { ok: true, settings: next, changes };
}

function checkScheduledTokenReset(): void {
  const settings = loadTokenManagementSettings();
  if (settings.resetSchedule === 'manual' || !settings.nextScheduledResetAt) {
    return;
  }
  const dueMs = new Date(settings.nextScheduledResetAt).getTime();
  if (Number.isFinite(dueMs) && Date.now() >= dueMs) {
    executeGlobalTokenReset({
      actor: 'scheduler',
      isScheduled: true,
      scope: settings.resetScope,
      selectedGroupEmails: settings.selectedGroupEmails,
    });
  }
}

interface HourlyGrantAuditEntry {
  id: string;
  grantKey: string;
  userId: string;
  amount: number;
  timestamp: string;
  expiresAt: string;
}

function loadHourlyGrantLogStore(): HourlyGrantAuditEntry[] {
  try {
    if (fs.existsSync(HOURLY_GRANT_LOG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(HOURLY_GRANT_LOG_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as HourlyGrantAuditEntry[];
    }
  } catch {
    // Ignore corrupt store
  }
  return [];
}

function saveHourlyGrantLogStore(entries: HourlyGrantAuditEntry[]): void {
  try {
    fs.writeFileSync(
      HOURLY_GRANT_LOG_PATH,
      JSON.stringify(entries.slice(-5000), null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function formatHourlyGrantBucket(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 13).replace('T', '-');
}

function runHourlyTokenGrantJob(options?: {
  nowMs?: number;
  forceEnable?: boolean;
}): {
  executed: boolean;
  reason?: string;
  hourBucket: string;
  grantedCount: number;
  skippedCount: number;
  totalTokensGranted: number;
} {
  const nowMs = options?.nowMs ?? Date.now();
  const hourBucket = formatHourlyGrantBucket(nowMs);

  // Always expire overdue grants first so expired hourly grants never count toward balances
  expireOverdueBonusGrants(nowMs);

  if (!options?.forceEnable && !isHourlyGrantEnabled()) {
    return {
      executed: false,
      reason: 'disabled',
      hourBucket,
      grantedCount: 0,
      skippedCount: 0,
      totalTokensGranted: 0,
    };
  }

  const users = loadUsersStore();
  let grants = loadTokenGrantsStore();
  let ledger = loadTokenLedgerStore();
  const auditLog = loadHourlyGrantLogStore();

  const existingGrantKeys = new Set<string>();
  for (const g of grants) {
    if (g.grantKey) existingGrantKeys.add(g.grantKey);
  }
  for (const entry of ledger) {
    if (entry.grantKey && entry.eventType === 'grant') {
      existingGrantKeys.add(entry.grantKey);
    }
  }

  let grantedCount = 0;
  let skippedCount = 0;
  let totalTokensGranted = 0;
  const grantedAtIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(
    nowMs + HOURLY_GRANT_EXPIRY_HOURS * 60 * 60 * 1000
  ).toISOString();
  const batchSize = Math.max(1, HOURLY_GRANT_BATCH_SIZE);

  for (let offset = 0; offset < users.length; offset += batchSize) {
    const batch = users.slice(offset, offset + batchSize);
    let batchDirty = false;

    for (const user of batch) {
      if (!user || !user.id || !user.emailVerified) {
        skippedCount += 1;
        continue;
      }

      const grantKey = `hourly:${user.id}:${hourBucket}`;
      if (existingGrantKeys.has(grantKey)) {
        skippedCount += 1;
        continue;
      }

      const activeBonus = grants
        .filter(
          (g) =>
            g.userId === user.id &&
            g.status === 'active' &&
            g.remainingTokens > 0 &&
            new Date(g.expiresAt).getTime() > nowMs
        )
        .reduce((sum, g) => sum + g.remainingTokens, 0);
      const baseRemaining = getBaseBalanceForUser(user).baseRemaining;
      const currentTotal = activeBonus + baseRemaining;

      if (currentTotal >= HOURLY_GRANT_MAX_BALANCE) {
        skippedCount += 1;
        continue;
      }

      const room = HOURLY_GRANT_MAX_BALANCE - currentTotal;
      const grantAmount = Math.min(HOURLY_GRANT_AMOUNT, room);
      if (grantAmount <= 0) {
        skippedCount += 1;
        continue;
      }

      const grantRecord: TokenBonusGrant = {
        grantKey,
        userId: user.id,
        email: user.email,
        providerAccountId: grantKey,
        totalTokens: grantAmount,
        remainingTokens: grantAmount,
        status: 'active',
        grantedAt: grantedAtIso,
        expiresAt: expiresAtIso,
      };
      grants.push(grantRecord);
      existingGrantKeys.add(grantKey);

      ledger.push({
        id: `ldg_${crypto.randomBytes(8).toString('hex')}`,
        timestamp: grantedAtIso,
        userId: user.id,
        grantKey,
        eventType: 'grant',
        amount: grantAmount,
        bonusBalanceAfter: activeBonus + grantAmount,
        baseBalanceAfter: baseRemaining,
        previousTotalBalance: currentTotal,
        newTotalBalance: currentTotal + grantAmount,
        actor: 'scheduler',
        reason: `Hourly token grant (${HOURLY_GRANT_INTERVAL_MINUTES}m interval, expires in ${HOURLY_GRANT_EXPIRY_HOURS}h)`,
      });

      auditLog.push({
        id: `hrg_${crypto.randomBytes(6).toString('hex')}`,
        grantKey,
        userId: user.id,
        amount: grantAmount,
        timestamp: grantedAtIso,
        expiresAt: expiresAtIso,
      });

      console.info('[Crust AI Hourly Grant]', {
        accountId: user.id,
        amount: grantAmount,
        time: grantedAtIso,
        key: grantKey,
      });

      invalidateUserBalanceCache(user.id);
      grantedCount += 1;
      totalTokensGranted += grantAmount;
      batchDirty = true;
    }

    if (batchDirty) {
      saveTokenGrantsStore(grants);
      try {
        saveTokenLedgerStoreStrict(ledger);
      } catch {
        // Non-fatal
      }
      saveHourlyGrantLogStore(auditLog);
      grants = loadTokenGrantsStore();
      ledger = loadTokenLedgerStore();
    }
  }

  return {
    executed: true,
    hourBucket,
    grantedCount,
    skippedCount,
    totalTokensGranted,
  };
}

function getHourlyGrantsSummary24h(nowMs = Date.now()): HourlyGrantSummary {
  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;
  const recent = loadHourlyGrantLogStore().filter((entry) => {
    const ts = new Date(entry.timestamp).getTime();
    return Number.isFinite(ts) && ts >= cutoffMs && ts <= nowMs + 60_000;
  });
  const accountIds = new Set<string>();
  let totalGrantedLast24h = 0;
  let lastRunAt: string | null = null;
  for (const entry of recent) {
    accountIds.add(entry.userId);
    totalGrantedLast24h += Math.max(0, Number(entry.amount) || 0);
    if (!lastRunAt || entry.timestamp > lastRunAt) {
      lastRunAt = entry.timestamp;
    }
  }
  return {
    enabled: isHourlyGrantEnabled(),
    amountPerGrant: HOURLY_GRANT_AMOUNT,
    maxBalance: HOURLY_GRANT_MAX_BALANCE,
    expiryHours: HOURLY_GRANT_EXPIRY_HOURS,
    totalGrantedLast24h,
    accountsGrantedLast24h: accountIds.size,
    grantCountLast24h: recent.length,
    lastRunAt,
  };
}

function buildTokenManagementDashboardPayload() {
  const settings = loadTokenManagementSettings();
  const budgetStatus = getMonthlyBudgetStatus();
  const users = loadUsersStore();
  const accounts: AccountBalanceRow[] = users.map((u) => {
    const plan = normalizeAccountPlan(u.plan);
    const rawSel = normalizeCrustModelId(u.selectedModelId);
    const selectedModelId: CrustModelId =
      rawSel === 'crust-nova-budget' && canAccessPlanTier(plan, 'budget')
        ? 'crust-nova-budget'
        : 'crust-nova-free';
    return {
      userId: u.id,
      name: u.name,
      email: u.email,
      provider: u.provider,
      emailVerified: Boolean(u.emailVerified ?? u.provider === 'google'),
      flaggedForReview: Boolean(u.flaggedForReview),
      plan,
      selectedModelId,
      budgetTokensUsed: Math.max(0, u.budgetTokensUsed ?? 0),
      budgetTokenCap: BUDGET_PER_USER_TOKEN_CAP,
      balance: computeUserTokenBalance(u.id),
    };
  });
  const heldBonusGrants: HeldBonusGrantItem[] = loadTokenGrantsStore()
    .filter((g) => g.status === 'held_for_review')
    .map((g) => ({
      grantKey: g.grantKey,
      userId: g.userId,
      email: g.email,
      totalTokens: g.totalTokens,
      grantedAt: g.grantedAt,
      ...(g.flagReasons?.length ? { flagReasons: g.flagReasons } : {}),
    }));
  const recentLedger = loadTokenLedgerStore().slice(-150).reverse();
  const settingsAudit = loadSettingsAuditStore().slice(-50).reverse();
  const resetAttempts = loadResetAttemptsStore().slice(-50).reverse();
  return {
    settings,
    budgetStatus,
    accounts,
    heldBonusGrants,
    recentLedger,
    settingsAudit,
    resetAttempts,
    ...(STAFF_SCREENS_ENABLED ? { hourlyGrantsSummary: getHourlyGrantsSummary24h() } : {}),
  };
}

interface StoredSessionRecord {
  sid: string;
  userId: string;
  rememberMe: boolean;
  createdAtMs: number;
  expiresAtMs: number;
  lastRefreshedAtMs: number;
}

const SESSION_STANDARD_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function loadSessionsStore(): Record<string, StoredSessionRecord> {
  try {
    if (fs.existsSync(SESSIONS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SESSIONS_FILE_PATH, 'utf8')) as Record<
        string,
        StoredSessionRecord
      >;
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        const active: Record<string, StoredSessionRecord> = {};
        for (const [sid, rec] of Object.entries(parsed)) {
          if (rec && typeof rec.expiresAtMs === 'number' && rec.expiresAtMs > now) {
            active[sid] = rec;
          }
        }
        return active;
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

function saveSessionsStore(store: Record<string, StoredSessionRecord>): void {
  try {
    const now = Date.now();
    const active: Record<string, StoredSessionRecord> = {};
    for (const [sid, rec] of Object.entries(store)) {
      if (rec && typeof rec.expiresAtMs === 'number' && rec.expiresAtMs > now) {
        active[sid] = rec;
      }
    }
    writeJsonFileAtomic(SESSIONS_FILE_PATH, active, 0o600);
  } catch {
    // Non-fatal
  }
}

function revokeSessionById(sid?: string | null): void {
  if (!sid) return;
  const store = loadSessionsStore();
  if (store[sid]) {
    delete store[sid];
    saveSessionsStore(store);
  }
}

function signSessionTokenPayload(payloadObj: {
  sid: string;
  sub: string;
  email: string;
  name: string;
  username: string;
  provider: 'password' | 'google';
  emailVerified: boolean;
  rememberMe: boolean;
  exp: number;
}): string {
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function createUserSessionWithMeta(
  user: AuthUser,
  rememberMe = true
): {
  token: string;
  sid: string;
  rememberMe: boolean;
  expiresAtMs: number;
  maxAgeSeconds: number;
} {
  const now = Date.now();
  const ttlMs = rememberMe ? SESSION_REMEMBER_TTL_MS : SESSION_STANDARD_TTL_MS;
  const expiresAtMs = now + ttlMs;
  const sid = `sid_${crypto.randomBytes(16).toString('hex')}`;
  const store = loadSessionsStore();
  store[sid] = {
    sid,
    userId: user.id,
    rememberMe,
    createdAtMs: now,
    expiresAtMs,
    lastRefreshedAtMs: now,
  };
  saveSessionsStore(store);

  const token = signSessionTokenPayload({
    sid,
    sub: user.id,
    email: user.email,
    name: user.name,
    username: user.username,
    provider: user.provider,
    emailVerified: Boolean(user.emailVerified),
    rememberMe,
    exp: expiresAtMs,
  });
  return {
    token,
    sid,
    rememberMe,
    expiresAtMs,
    maxAgeSeconds: Math.floor(ttlMs / 1000),
  };
}

function createUserSessionToken(user: AuthUser, rememberMe = true): string {
  return createUserSessionWithMeta(user, rememberMe).token;
}

interface VerifiedSessionInfo {
  user: AuthUser;
  sid?: string;
  rememberMe: boolean;
  expiresAtMs: number;
}

function verifyUserSessionWithMeta(token: string): VerifiedSessionInfo | null {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!safeCompareStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sid?: string;
      sub?: string;
      email?: string;
      name?: string;
      username?: string;
      provider?: 'password' | 'google';
      emailVerified?: boolean;
      rememberMe?: boolean;
      exp?: number;
    };
    const now = Date.now();
    if (!parsed.sub || !parsed.email || !parsed.name || typeof parsed.exp !== 'number') {
      return null;
    }
    let expiresAtMs = parsed.exp;
    let rememberMe = parsed.rememberMe !== false;
    if (parsed.sid) {
      const store = loadSessionsStore();
      const stored = store[parsed.sid];
      if (!stored || stored.userId !== parsed.sub || stored.expiresAtMs <= now) {
        return null;
      }
      expiresAtMs = stored.expiresAtMs;
      rememberMe = stored.rememberMe;
    } else if (parsed.exp <= now) {
      return null;
    }
    const provider = parsed.provider === 'google' ? 'google' : 'password';
    return {
      user: {
        id: parsed.sub,
        email: parsed.email,
        name: parsed.name,
        username:
          typeof parsed.username === 'string' && parsed.username.trim()
            ? parsed.username.trim().toLowerCase()
            : normalizeUsernameCandidate(parsed.email.split('@')[0] || parsed.name),
        provider,
        emailVerified:
          typeof parsed.emailVerified === 'boolean' ? parsed.emailVerified : provider === 'google',
      },
      ...(parsed.sid ? { sid: parsed.sid } : {}),
      rememberMe,
      expiresAtMs,
    };
  } catch {
    return null;
  }
}

function verifyUserSessionToken(token: string): AuthUser | null {
  return verifyUserSessionWithMeta(token)?.user ?? null;
}

const userPresenceWriteTimes = new Map<string, number>();

function touchUserLastActive(userId: string): void {
  const nowMs = Date.now();
  const prevWrite = userPresenceWriteTimes.get(userId) ?? 0;
  if (nowMs - prevWrite < 30_000) return;
  userPresenceWriteTimes.set(userId, nowMs);
  const users = loadUsersStore();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx !== -1) {
    users[idx] = {
      ...users[idx],
      lastActiveAt: new Date(nowMs).toISOString(),
    };
    saveUsersStore(users);
  }
}

function getAuthenticatedSessionAndUser(
  req: express.Request
): { userRecord: StoredUserRecord; session: VerifiedSessionInfo } | null {
  const authHeader = req.headers.authorization ?? '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookieToken = readCookieValue(req, 'crust_session') ?? '';
  const token = bearerToken || cookieToken;
  const session = token ? verifyUserSessionWithMeta(token) : null;
  if (!session) return null;

  const users = loadUsersStore();
  const userRecord =
    users.find((u) => u.id === session.user.id) ??
    users.find((u) => u.email === session.user.email) ??
    null;
  if (!userRecord) return null;
  touchUserLastActive(userRecord.id);
  return { userRecord, session };
}

function getAuthenticatedUserRecord(req: express.Request): StoredUserRecord | null {
  return getAuthenticatedSessionAndUser(req)?.userRecord ?? null;
}

function hashUserPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyUserPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(storedHash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function isHttpsRequest(req: express.Request): boolean {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https');
}

function isCrossOriginClient(req: express.Request): boolean {
  const origin = req.get('origin');
  if (!origin) return false;
  try {
    const parsedOrigin = new URL(origin);
    const reqHost = getRequestHost(req);
    if (!reqHost) return false;
    return parsedOrigin.host.toLowerCase() !== reqHost;
  } catch {
    return false;
  }
}

function isCrossSiteOrIframeRequest(req: express.Request): boolean {
  const dest = (req.get('sec-fetch-dest') ?? '').toLowerCase();
  const site = (req.get('sec-fetch-site') ?? '').toLowerCase();
  const embeddedHdr = (req.get('x-crust-embedded') ?? '').trim();
  return (
    dest === 'iframe' ||
    site === 'cross-site' ||
    embeddedHdr === '1' ||
    isCrossOriginClient(req)
  );
}

function resolveCookieDomain(req: express.Request): string | null {
  const explicit = process.env.SESSION_COOKIE_DOMAIN?.trim().replace(/^\.+/, '');
  if (explicit && explicit.includes('.')) {
    return explicit;
  }
  const hostHeader = (req.get('x-forwarded-host') || req.get('host') || '')
    .split(',')[0]
    .trim()
    .split(':')[0]
    .toLowerCase();
  if (
    !hostHeader ||
    hostHeader === 'localhost' ||
    /^\d+\.\d+\.\d+\.\d+$/.test(hostHeader) ||
    hostHeader.endsWith('.run.app')
  ) {
    return null;
  }
  if (hostHeader.startsWith('www.') && hostHeader.split('.').length >= 3) {
    return hostHeader.slice(4);
  }
  return null;
}

function readCookieValue(req: express.Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function buildCookieString(
  req: express.Request,
  value: string,
  maxAgeSeconds: number
): string {
  const https = isHttpsRequest(req);
  const crossSite = isCrossSiteOrIframeRequest(req);
  const domain = resolveCookieDomain(req);
  const safeMaxAge = Math.max(0, Math.floor(maxAgeSeconds));
  const expiresUtc =
    safeMaxAge === 0
      ? 'Thu, 01 Jan 1970 00:00:00 GMT'
      : new Date(Date.now() + safeMaxAge * 1000).toUTCString();
  const parts = [
    `crust_session=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${safeMaxAge}`,
    `Expires=${expiresUtc}`,
    'HttpOnly',
  ];
  if (domain) {
    parts.push(`Domain=${domain}`);
  }
  if (https) {
    parts.push('Secure');
    if (crossSite) {
      parts.push('SameSite=None', 'Partitioned');
    } else {
      parts.push('SameSite=Lax');
    }
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setSessionCookie(
  req: express.Request,
  res: express.Response,
  token: string,
  maxAgeSeconds = Math.floor(SESSION_REMEMBER_TTL_MS / 1000)
): boolean {
  if (res.headersSent) return false;
  res.append('Set-Cookie', buildCookieString(req, token, maxAgeSeconds));
  return true;
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  res.append('Set-Cookie', buildCookieString(req, '', 0));
}

function renewUserSession(
  req: express.Request,
  res: express.Response,
  found: { userRecord: StoredUserRecord; session: VerifiedSessionInfo },
  minIntervalMs = 0
): { expiresAtMs: number; refreshedToken?: string } {
  const { userRecord, session } = found;
  const publicUser = toPublicAuthUser(userRecord);
  const now = Date.now();
  const ttlMs = session.rememberMe ? SESSION_REMEMBER_TTL_MS : SESSION_STANDARD_TTL_MS;
  const sid = session.sid || `sid_${crypto.randomBytes(16).toString('hex')}`;
  const store = loadSessionsStore();
  const existing = store[sid];

  if (
    minIntervalMs > 0 &&
    existing &&
    now - existing.lastRefreshedAtMs < minIntervalMs &&
    existing.expiresAtMs > now
  ) {
    return { expiresAtMs: existing.expiresAtMs };
  }

  const nextExpiresAtMs = now + ttlMs;
  store[sid] = {
    sid,
    userId: publicUser.id,
    rememberMe: session.rememberMe,
    createdAtMs: existing?.createdAtMs ?? now,
    expiresAtMs: nextExpiresAtMs,
    lastRefreshedAtMs: now,
  };
  saveSessionsStore(store);

  const refreshedToken = signSessionTokenPayload({
    sid,
    sub: publicUser.id,
    email: publicUser.email,
    name: publicUser.name,
    username: publicUser.username,
    provider: publicUser.provider,
    emailVerified: Boolean(publicUser.emailVerified),
    rememberMe: session.rememberMe,
    exp: nextExpiresAtMs,
  });
  setSessionCookie(req, res, refreshedToken, Math.floor(ttlMs / 1000));
  return { expiresAtMs: nextExpiresAtMs, refreshedToken };
}

/* ------------------------------------------------------------------ */
/* Public Routes                                                       */
/* ------------------------------------------------------------------ */

interface ClientLoadErrorEntry {
  id: string;
  url: string;
  status: string | number;
  reasonKind: string;
  source: string;
  detail: string;
  time: string;
  receivedAt: string;
}

const CLIENT_LOAD_ERROR_RATE = new Map<string, number[]>();

function loadClientLoadErrorsStore(): ClientLoadErrorEntry[] {
  return readJsonWithRecovery<ClientLoadErrorEntry[]>(
    CLIENT_LOAD_ERRORS_FILE_PATH,
    (val): val is ClientLoadErrorEntry[] => Array.isArray(val),
    []
  );
}

function appendClientLoadError(entry: ClientLoadErrorEntry): void {
  const existing = loadClientLoadErrorsStore();
  existing.push(entry);
  try {
    writeJsonFileAtomic(CLIENT_LOAD_ERRORS_FILE_PATH, existing.slice(-200));
  } catch {
    // Non-fatal
  }
}

function loadOpsRestartsStore(): string[] {
  return readJsonWithRecovery<string[]>(
    OPS_RESTARTS_FILE_PATH,
    (val): val is string[] => Array.isArray(val),
    []
  );
}

function recordServerStartRestart(): void {
  const existing = loadOpsRestartsStore();
  existing.push(new Date().toISOString());
  try {
    writeJsonFileAtomic(OPS_RESTARTS_FILE_PATH, existing.slice(-200));
  } catch {
    // Non-fatal
  }
}

function loadJobRunsStore(): ScheduledJobRunEntry[] {
  try {
    if (fs.existsSync(JOB_RUNS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(JOB_RUNS_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as ScheduledJobRunEntry[];
    }
  } catch {
    // Ignore corrupt job runs store
  }
  return [];
}

function appendJobRunEntry(entry: ScheduledJobRunEntry): void {
  try {
    const existing = loadJobRunsStore();
    existing.push(entry);
    writeJsonFileAtomic(JOB_RUNS_FILE_PATH, existing.slice(-200));
  } catch {
    // Non-fatal
  }
}

function loadUptimeAlertsStore(): Array<{
  timestamp: string;
  subject: string;
  detail: string;
  healthUrl?: string;
}> {
  try {
    if (fs.existsSync(UPTIME_ALERTS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(UPTIME_ALERTS_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) {
        return parsed as Array<{
          timestamp: string;
          subject: string;
          detail: string;
          healthUrl?: string;
        }>;
      }
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

function appendUptimeAlertEntry(entry: {
  timestamp: string;
  subject: string;
  detail: string;
  healthUrl?: string;
}): void {
  try {
    const existing = loadUptimeAlertsStore();
    existing.push(entry);
    writeJsonFileAtomic(UPTIME_ALERTS_FILE_PATH, existing.slice(-200));
  } catch {
    // Non-fatal
  }
}

function loadDailyStatusChecksStore(): DailyStatusCheckReport[] {
  try {
    if (fs.existsSync(DAILY_STATUS_CHECKS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DAILY_STATUS_CHECKS_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as DailyStatusCheckReport[];
    }
  } catch {
    // Ignore corrupt file
  }
  return [];
}

function saveDailyStatusChecksStore(reports: DailyStatusCheckReport[]): void {
  try {
    writeJsonFileAtomic(DAILY_STATUS_CHECKS_FILE_PATH, reports.slice(-60));
  } catch {
    // Non-fatal
  }
}

let cachedLiveTlsExpiryIso: string | null = null;
let lastLiveTlsProbeMs = 0;

function probeLiveTlsCertExpiryOnce(): void {
  const nowMs = Date.now();
  if (nowMs - lastLiveTlsProbeMs < 6 * 60 * 60 * 1000) return;
  lastLiveTlsProbeMs = nowMs;

  if (process.env.CRUST_TEST_NO_LISTEN === '1' || process.env.DISABLE_TLS_PROBE === 'true') {
    return;
  }

  try {
    const appOrigin = resolveProductionAppUrl([
      process.env.VITE_APP_URL,
      process.env.APP_URL,
    ]);
    const parsed = new URL(appOrigin);
    if (parsed.protocol !== 'https:' || isDevPreviewOrigin(parsed.origin)) return;

    const socket = tls.connect(
      {
        host: parsed.hostname,
        port: Number(parsed.port || 443),
        servername: parsed.hostname,
        timeout: 3000,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (cert?.valid_to) {
            const parsedMs = Date.parse(cert.valid_to);
            if (Number.isFinite(parsedMs)) {
              cachedLiveTlsExpiryIso = new Date(parsedMs).toISOString();
            }
          }
        } catch {
          // Ignore cert parse error
        } finally {
          socket.end();
        }
      }
    );
    socket.on('error', () => {
      socket.destroy();
    });
    socket.on('timeout', () => {
      socket.destroy();
    });
    socket.unref();
  } catch {
    // Non-fatal
  }
}

function isConfiguredApiKeyValue(raw: string | undefined, placeholder: string): boolean {
  const trimmed = raw?.trim() || '';
  if (!trimmed) return false;
  if (trimmed === placeholder) return false;
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return false;
  return true;
}

function checkApiKeysAndCredentialExpiries(nowMs = Date.now()): {
  gemini: 'ok' | 'missing' | 'expired';
  openai: 'ok' | 'missing' | 'expired' | 'missing_optional';
  expiringCredentials: CredentialExpiryNotice[];
} {
  const expiringCredentials: CredentialExpiryNotice[] = [];
  const inspectExpiry = (name: string, rawIso: string | undefined): { valid: boolean; expired: boolean } => {
    const trimmed = rawIso?.trim();
    if (!trimmed) return { valid: true, expired: false };
    const parsedMs = Date.parse(trimmed);
    if (!Number.isFinite(parsedMs)) return { valid: true, expired: false };
    const daysRemaining = Math.ceil((parsedMs - nowMs) / (24 * 60 * 60 * 1000));
    const expired = parsedMs <= nowMs;
    if (expired || daysRemaining <= KEY_EXPIRY_REMINDER_DAYS) {
      expiringCredentials.push({
        name,
        expiresAt: new Date(parsedMs).toISOString(),
        daysRemaining,
        expired,
      });
    }
    return { valid: true, expired };
  };

  const hasGemini = isConfiguredApiKeyValue(process.env.GEMINI_API_KEY, 'MY_GEMINI_API_KEY');
  const geminiExp = inspectExpiry('GEMINI_API_KEY', process.env.GEMINI_API_KEY_EXPIRES_AT);
  const geminiStatus: 'ok' | 'missing' | 'expired' = !hasGemini
    ? 'missing'
    : geminiExp.expired
    ? 'expired'
    : 'ok';

  const hasOpenAi = Boolean(getEffectiveOpenAiApiKey());
  const openAiExp = inspectExpiry('OPENAI_API_KEY', process.env.OPENAI_API_KEY_EXPIRES_AT);
  const requireOpenAi = process.env.REQUIRE_OPENAI_HEALTHCHECK === 'true';
  const openaiStatus: 'ok' | 'missing' | 'expired' | 'missing_optional' = openAiExp.expired
    ? 'expired'
    : hasOpenAi
    ? 'ok'
    : requireOpenAi
    ? 'missing'
    : 'missing_optional';

  inspectExpiry('HOSTING_TOKEN', process.env.HOSTING_TOKEN_EXPIRES_AT);
  inspectExpiry(
    'SSL_CERT',
    process.env.SSL_CERT_EXPIRES_AT?.trim() || cachedLiveTlsExpiryIso || undefined
  );

  return {
    gemini: geminiStatus,
    openai: openaiStatus,
    expiringCredentials,
  };
}

async function sendOpsAlert(params: {
  subject: string;
  bodyText: string;
  kind?: 'daily_status_check' | 'ops_alert';
  meta?: Record<string, unknown>;
}): Promise<DailyStatusCheckReport['deliveryStatus']> {
  const nowIso = new Date().toISOString();
  const recipient =
    process.env.UPTIME_ALERT_EMAIL?.trim() || ADMIN_EMAILS[0] || 'staff@crust-ai.local';
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const webhookUrl =
    process.env.UPTIME_ALERT_WEBHOOK_URL?.trim() || process.env.EMAIL_WEBHOOK_URL?.trim() || '';

  let delivered = false;
  let attemptedExternal = false;

  if (resendKey && recipient.includes('@')) {
    attemptedExternal = true;
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM?.trim() || 'Crust AI Monitor <monitor@crust-ai.example>',
          to: [recipient],
          subject: params.subject,
          text: params.bodyText,
        }),
      });
      if (res.ok) delivered = true;
    } catch {
      // Non-fatal
    }
  }

  if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
    attemptedExternal = true;
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: params.subject,
          text: params.bodyText,
          ...(params.meta ?? {}),
          timestamp: nowIso,
        }),
      });
      if (res.ok) delivered = true;
    } catch {
      // Non-fatal
    }
  }

  const deliveryStatus: DailyStatusCheckReport['deliveryStatus'] = delivered
    ? 'sent'
    : attemptedExternal
    ? 'failed'
    : 'logged_no_provider';

  appendEmailDispatchLog({
    id: `eml_ops_${crypto.randomBytes(6).toString('hex')}`,
    userId: 'ops-monitor',
    toEmail: recipient,
    kind: params.kind ?? 'ops_alert',
    status: deliveryStatus === 'sent' ? 'sent' : deliveryStatus === 'failed' ? 'failed' : 'logged',
    timestamp: nowIso,
    unsubscribeUrl: '',
  });

  if (params.kind !== 'daily_status_check') {
    appendUptimeAlertEntry({
      timestamp: nowIso,
      subject: params.subject,
      detail: params.bodyText.slice(0, 300),
    });
  }

  const users = loadUsersStore();
  const staffUsers = users.filter((u) => ADMIN_EMAILS.includes(u.email.toLowerCase()));
  if (staffUsers.length > 0) {
    const existingNotifs = loadNotificationsStore();
    for (const staffUser of staffUsers) {
      existingNotifs.push({
        id: `ntf_ops_${crypto.randomBytes(6).toString('hex')}`,
        userId: staffUser.id,
        kind: 'ai_reply_finished',
        title: params.subject,
        body: params.bodyText.slice(0, 260),
        createdAt: nowIso,
        readAt: null,
      });
    }
    saveNotificationsStore(existingNotifs);
  }

  return deliveryStatus;
}

function runLoggedScheduledJob(
  jobName: ScheduledJobName,
  trigger: 'scheduled' | 'manual',
  fn: () => string
): ScheduledJobRunEntry {
  const startedMs = Date.now();
  const startedIso = new Date(startedMs).toISOString();
  const startedAtManila = getManilaTimeInfo(new Date(startedMs)).formatted;

  try {
    const resultSummary = fn();
    const endedMs = Date.now();
    const entry: ScheduledJobRunEntry = {
      id: `job_${crypto.randomBytes(6).toString('hex')}`,
      jobName,
      timezone: OPS_TIMEZONE,
      trigger,
      startedAt: startedIso,
      startedAtManila,
      endedAt: new Date(endedMs).toISOString(),
      endedAtManila: getManilaTimeInfo(new Date(endedMs)).formatted,
      durationMs: Math.max(0, endedMs - startedMs),
      status: 'ok',
      result: resultSummary,
    };
    appendJobRunEntry(entry);
    console.info('[Crust AI Scheduled Job]', {
      jobName,
      trigger,
      timezone: OPS_TIMEZONE,
      startedAtManila,
      endedAtManila: entry.endedAtManila,
      durationMs: entry.durationMs,
      status: entry.status,
      result: entry.result,
    });
    return entry;
  } catch (err: unknown) {
    const endedMs = Date.now();
    const message = err instanceof Error ? err.message : 'Scheduled job failed';
    const entry: ScheduledJobRunEntry = {
      id: `job_${crypto.randomBytes(6).toString('hex')}`,
      jobName,
      timezone: OPS_TIMEZONE,
      trigger,
      startedAt: startedIso,
      startedAtManila,
      endedAt: new Date(endedMs).toISOString(),
      endedAtManila: getManilaTimeInfo(new Date(endedMs)).formatted,
      durationMs: Math.max(0, endedMs - startedMs),
      status: 'error',
      result: 'Failed',
      error: message.slice(0, 300),
    };
    appendJobRunEntry(entry);
    console.error('[Crust AI Scheduled Job Error]', {
      jobName,
      trigger,
      timezone: OPS_TIMEZONE,
      startedAtManila,
      endedAtManila: entry.endedAtManila,
      error: entry.error,
    });
    return entry;
  }
}

async function runScheduledJobWithRetries(
  jobName: ScheduledJobName,
  trigger: 'scheduled' | 'manual',
  options?: {
    maxRetries?: number;
    delayMs?: number;
    customRunner?: () => Promise<string> | string;
  }
): Promise<ScheduledJobRunEntry> {
  const maxRetries = Math.max(1, options?.maxRetries ?? SCHEDULED_JOB_MAX_RETRIES);
  const baseDelayMs = Math.max(0, options?.delayMs ?? 1500);
  let lastRun: ScheduledJobRunEntry | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    if (options?.customRunner) {
      const startedMs = Date.now();
      const startedIso = new Date(startedMs).toISOString();
      const startedAtManila = getManilaTimeInfo(new Date(startedMs)).formatted;
      try {
        const resultSummary = await options.customRunner();
        const endedMs = Date.now();
        const entry: ScheduledJobRunEntry = {
          id: `job_${crypto.randomBytes(6).toString('hex')}`,
          jobName,
          timezone: OPS_TIMEZONE,
          trigger,
          startedAt: startedIso,
          startedAtManila,
          endedAt: new Date(endedMs).toISOString(),
          endedAtManila: getManilaTimeInfo(new Date(endedMs)).formatted,
          durationMs: Math.max(0, endedMs - startedMs),
          status: 'ok',
          result: resultSummary,
        };
        appendJobRunEntry(entry);
        return entry;
      } catch (err: unknown) {
        const endedMs = Date.now();
        const message = err instanceof Error ? err.message : 'Scheduled job failed';
        lastRun = {
          id: `job_${crypto.randomBytes(6).toString('hex')}`,
          jobName,
          timezone: OPS_TIMEZONE,
          trigger,
          startedAt: startedIso,
          startedAtManila,
          endedAt: new Date(endedMs).toISOString(),
          endedAtManila: getManilaTimeInfo(new Date(endedMs)).formatted,
          durationMs: Math.max(0, endedMs - startedMs),
          status: 'error',
          result: `Attempt ${attempt}/${maxRetries} failed`,
          error: message.slice(0, 300),
        };
        appendJobRunEntry(lastRun);
      }
    } else {
      lastRun = await executeScheduledJobByName(jobName, trigger);
      if (lastRun.status !== 'error') {
        return lastRun;
      }
    }

    if (attempt < maxRetries && baseDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
    }
  }

  const finalFailure = lastRun!;
  console.error('[Crust AI Scheduled Job Permanent Failure]', {
    jobName,
    trigger,
    attempts: maxRetries,
    error: finalFailure.error,
  });

  await sendOpsAlert({
    subject: `[Crust AI ALERT] Job ${jobName} failed after ${maxRetries} attempts`,
    bodyText: `Scheduled job "${jobName}" (${OPS_TIMEZONE}) failed after ${maxRetries} retries.\nLast error: ${finalFailure.error || 'Unknown error'}\nFinished: ${finalFailure.endedAtManila}`,
    kind: 'ops_alert',
    meta: { jobName, trigger, attempts: maxRetries, error: finalFailure.error },
  });

  return finalFailure;
}

function getLatestRunsByJob(): Record<ScheduledJobName, ScheduledJobRunEntry | null> {
  const runs = loadJobRunsStore();
  const latest = {} as Record<ScheduledJobName, ScheduledJobRunEntry | null>;
  for (const name of SCHEDULED_JOB_NAMES) {
    latest[name] = null;
  }
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = runs[i];
    if (run && SCHEDULED_JOB_NAMES.includes(run.jobName) && !latest[run.jobName]) {
      latest[run.jobName] = run;
    }
  }
  return latest;
}

function performHealthCheck(): {
  ok: boolean;
  status: 'ok' | 'degraded';
  service: string;
  dbReachable: boolean;
  timezone: string;
  checks: {
    app: 'ok';
    database: 'ok' | 'error';
    geminiKey: 'ok' | 'missing' | 'expired';
    openaiKey: 'ok' | 'missing' | 'expired' | 'missing_optional';
    jobs: 'ok' | 'warning';
  };
  apiKeys: {
    gemini: 'ok' | 'missing' | 'expired';
    openai: 'ok' | 'missing' | 'expired' | 'missing_optional';
  };
  providers: {
    geminiAvailable: boolean;
    heliumAvailable: boolean;
    openaiAvailable: boolean;
  };
  expiringCredentials: CredentialExpiryNotice[];
  failingPart: 'database' | 'gemini_key' | 'openai_key' | null;
  storage: StorageHealthState;
  memory: {
    rssMb: number;
    heapUsedMb: number;
    limitMb: number;
  };
  uptimeSeconds: number;
  timestamp: string;
  error?: string;
} {
  const nowIso = new Date().toISOString();
  storageHealthState.lastCheckedAt = nowIso;

  const mem = process.memoryUsage();
  const rssMb = Math.round(mem.rss / (1024 * 1024));
  const heapUsedMb = Math.round(mem.heapUsed / (1024 * 1024));
  const uptimeSeconds = Math.round(process.uptime());

  const latestJobs = getLatestRunsByJob();
  const hasJobError = SCHEDULED_JOB_NAMES.some((name) => latestJobs[name]?.status === 'error');
  const jobsStatus: 'ok' | 'warning' = hasJobError ? 'warning' : 'ok';

  const keyAudit = checkApiKeysAndCredentialExpiries();
  const geminiKeyOk = keyAudit.gemini === 'ok';
  const openaiKeyOk = keyAudit.openai === 'ok' || keyAudit.openai === 'missing_optional';

  try {
    if (storageHealthProbeOverrideForTest) {
      storageHealthProbeOverrideForTest();
    }

    const probePath = path.join(DATA_DIR, `.crust-health-${process.pid}.tmp`);
    fs.writeFileSync(probePath, 'ok', 'utf8');
    const content = fs.readFileSync(probePath, 'utf8');
    fs.unlinkSync(probePath);
    if (content !== 'ok') {
      throw new Error('Disk read/write verification mismatch.');
    }

    for (const criticalPath of [USERS_FILE_PATH, TOKEN_GRANTS_FILE_PATH, TOKEN_LEDGER_FILE_PATH]) {
      if (fs.existsSync(criticalPath)) {
        try {
          const parsed: unknown = JSON.parse(fs.readFileSync(criticalPath, 'utf8'));
          if (!Array.isArray(parsed)) {
            throw new Error(`Invalid array payload in ${path.basename(criticalPath)}`);
          }
        } catch (parseErr: unknown) {
          const backupPath = findLatestBackupFileFor(criticalPath);
          if (backupPath) {
            const recovered: unknown = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
            if (Array.isArray(recovered)) {
              writeJsonFileAtomic(criticalPath, recovered);
              storageHealthState.reconnectAttempts += 1;
              storageHealthState.lastRecoveredAt = nowIso;
              continue;
            }
          }
          throw parseErr;
        }
      }
    }

    if (storageHealthState.status !== 'connected') {
      storageHealthState.reconnectAttempts += 1;
      storageHealthState.lastRecoveredAt = nowIso;
    }
    storageHealthState.status = 'connected';
    storageHealthState.lastError = null;

    const failingKeyPart: 'gemini_key' | 'openai_key' | null = !geminiKeyOk
      ? 'gemini_key'
      : !openaiKeyOk
      ? 'openai_key'
      : null;
    const allOk = failingKeyPart === null;

    return {
      ok: allOk,
      status: allOk ? 'ok' : 'degraded',
      service: 'crust-ai',
      dbReachable: true,
      timezone: OPS_TIMEZONE,
      checks: {
        app: 'ok',
        database: 'ok',
        geminiKey: keyAudit.gemini,
        openaiKey: keyAudit.openai,
        jobs: jobsStatus,
      },
      apiKeys: {
        gemini: keyAudit.gemini,
        openai: keyAudit.openai,
      },
      providers: {
        geminiAvailable: geminiKeyOk,
        heliumAvailable: geminiKeyOk,
        openaiAvailable: keyAudit.openai === 'ok',
      },
      expiringCredentials: keyAudit.expiringCredentials,
      failingPart: failingKeyPart,
      storage: { ...storageHealthState },
      memory: {
        rssMb,
        heapUsedMb,
        limitMb: NODE_MAX_OLD_SPACE_MB,
      },
      uptimeSeconds,
      timestamp: nowIso,
      ...(failingKeyPart === 'gemini_key'
        ? { error: `GEMINI_API_KEY is ${keyAudit.gemini}` }
        : failingKeyPart === 'openai_key'
        ? { error: `OPENAI_API_KEY is ${keyAudit.openai}` }
        : {}),
    };
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : 'Storage health check failed.';
    storageHealthState.status = 'degraded';
    storageHealthState.reconnectAttempts += 1;
    storageHealthState.lastError = errorMessage;

    return {
      ok: false,
      status: 'degraded',
      service: 'crust-ai',
      dbReachable: false,
      timezone: OPS_TIMEZONE,
      checks: {
        app: 'ok',
        database: 'error',
        geminiKey: keyAudit.gemini,
        openaiKey: keyAudit.openai,
        jobs: jobsStatus,
      },
      apiKeys: {
        gemini: keyAudit.gemini,
        openai: keyAudit.openai,
      },
      providers: {
        geminiAvailable: geminiKeyOk,
        heliumAvailable: geminiKeyOk,
        openaiAvailable: keyAudit.openai === 'ok',
      },
      expiringCredentials: keyAudit.expiringCredentials,
      failingPart: 'database',
      storage: { ...storageHealthState },
      memory: {
        rssMb,
        heapUsedMb,
        limitMb: NODE_MAX_OLD_SPACE_MB,
      },
      uptimeSeconds,
      timestamp: nowIso,
      error: errorMessage,
    };
  }
}

function runDailyBackupSnapshot(nowMs = Date.now()): {
  created: boolean;
  dateKey: string;
  filesCopied: number;
  prunedCount: number;
} {
  const dateKey = getManilaTimeInfo(new Date(nowMs)).dateKey;
  const targetDir = path.join(BACKUPS_DIR, dateKey);
  let created = false;
  let filesCopied = 0;

  try {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const metaPath = path.join(targetDir, 'backup-meta.json');
    if (!fs.existsSync(metaPath)) {
      fs.mkdirSync(targetDir, { recursive: true });
      const filesToBackup = [
        CONFIG_FILE_PATH,
        USERS_FILE_PATH,
        TOKEN_GRANTS_FILE_PATH,
        TOKEN_LEDGER_FILE_PATH,
        TOKEN_SETTINGS_FILE_PATH,
        FRIENDSHIPS_FILE_PATH,
        DIRECT_MESSAGES_FILE_PATH,
        PREORDERS_FILE_PATH,
      ];
      for (const srcPath of filesToBackup) {
        if (fs.existsSync(srcPath)) {
          fs.copyFileSync(srcPath, path.join(targetDir, path.basename(srcPath)));
          filesCopied += 1;
        }
      }
      fs.writeFileSync(
        metaPath,
        JSON.stringify(
          {
            dateKey,
            timezone: OPS_TIMEZONE,
            createdAt: new Date(nowMs).toISOString(),
            createdAtManila: getManilaTimeInfo(new Date(nowMs)).formatted,
            filesCopied,
          },
          null,
          2
        ),
        'utf8'
      );
      created = true;
    }

    let prunedCount = 0;
    const cutoffMs = nowMs - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (const entry of fs.readdirSync(BACKUPS_DIR)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry)) continue;
      const entryDateMs = new Date(`${entry}T00:00:00+08:00`).getTime();
      if (Number.isFinite(entryDateMs) && entryDateMs < cutoffMs) {
        fs.rmSync(path.join(BACKUPS_DIR, entry), { recursive: true, force: true });
        prunedCount += 1;
      }
    }
    return { created, dateKey, filesCopied, prunedCount };
  } catch {
    return { created, dateKey, filesCopied, prunedCount: 0 };
  }
}

async function runDailyStatusCheck(options?: {
  force?: boolean;
  trigger?: 'scheduled' | 'manual';
  nowMs?: number;
}): Promise<DailyStatusCheckReport> {
  const nowMs = options?.nowMs ?? Date.now();
  const manila = getManilaTimeInfo(new Date(nowMs));
  const reports = loadDailyStatusChecksStore();
  const alreadyCheckedToday = reports.find((r) => r.dateKey === manila.dateKey);

  if (!options?.force && alreadyCheckedToday) {
    return alreadyCheckedToday;
  }

  const trigger = options?.trigger ?? (options?.force ? 'manual' : 'scheduled');
  const startedIso = new Date(nowMs).toISOString();
  const health = performHealthCheck();
  const cutoff24hMs = nowMs - 24 * 60 * 60 * 1000;

  const recentJobFailures = loadJobRunsStore().filter(
    (entry) =>
      entry.status === 'error' &&
      new Date(entry.endedAt).getTime() >= cutoff24hMs
  );
  const recentUptimeFailures = loadUptimeAlertsStore().filter(
    (entry) =>
      new Date(entry.timestamp).getTime() >= cutoff24hMs &&
      !/recovered/i.test(entry.subject)
  );
  const recentAiFailures = runtimeFailureLogs.filter(
    (entry) => new Date(entry.timestamp).getTime() >= cutoff24hMs
  );
  const recentClientLoadErrors = loadClientLoadErrorsStore().filter(
    (entry) => new Date(entry.receivedAt || entry.time).getTime() >= cutoff24hMs
  );
  const recentRestarts = loadOpsRestartsStore().filter(
    (iso) => new Date(iso).getTime() >= cutoff24hMs
  );
  const restartCount24h = Math.max(
    recentRestarts.length,
    recentUptimeFailures.filter((u) => /crash|restart/i.test(u.subject)).length
  );
  const errorCount24h =
    recentAiFailures.length + recentJobFailures.length + recentClientLoadErrors.length;
  const failedChecksEstimate = Math.min(288, recentUptimeFailures.length);
  const uptimePct24h = Number(
    Math.max(0, ((288 - failedChecksEstimate) / 288) * 100).toFixed(2)
  );

  const dailyTokenLimit = runtimeBakeryConfig.DAILY_TOKEN_LIMIT || DAILY_TOKEN_LIMIT;
  const tokensUsedToday = runtimeTokenStore.dailyTotals[manila.dateKey] ?? 0;
  const budgetStatus = getMonthlyBudgetStatus();
  const apiUsageSummary = {
    tokensUsedToday,
    dailyTokenLimit,
    tokensUsedThisMonth: budgetStatus.tokensUsedThisMonth,
    monthlyBudgetTokens: budgetStatus.monthlyBudgetTokens,
  };

  const issues: string[] = [];
  const appOk =
    health.checks.app === 'ok' &&
    health.checks.geminiKey === 'ok' &&
    (health.checks.openaiKey === 'ok' || health.checks.openaiKey === 'missing_optional') &&
    recentUptimeFailures.length === 0;
  const dbOk = health.dbReachable;
  const jobsOk = recentJobFailures.length === 0;

  if (!health.dbReachable) {
    issues.push(`Storage/DB health degraded: ${health.error || 'unreadable store'}`);
  }
  if (health.checks.geminiKey !== 'ok') {
    issues.push(`GEMINI_API_KEY is ${health.checks.geminiKey}`);
  }
  if (health.checks.openaiKey === 'missing' || health.checks.openaiKey === 'expired') {
    issues.push(`OPENAI_API_KEY is ${health.checks.openaiKey}`);
  }
  for (const jobErr of recentJobFailures.slice(-5)) {
    issues.push(`Job ${jobErr.jobName} failed at ${jobErr.endedAtManila}: ${jobErr.error || 'unknown error'}`);
  }
  for (const alert of recentUptimeFailures.slice(-5)) {
    issues.push(`Uptime alert: ${alert.subject} — ${alert.detail}`);
  }
  if (recentAiFailures.length >= 3) {
    issues.push(`${recentAiFailures.length} AI request failures logged in the last 24 hours.`);
  }
  for (const cred of health.expiringCredentials) {
    if (cred.expired) {
      issues.push(`${cred.name} expired (${cred.expiresAt}) — rotate immediately.`);
    }
  }

  const expiryReminders = health.expiringCredentials
    .filter((c) => !c.expired)
    .map((c) => `${c.name} expires in ${c.daysRemaining} day(s) (${c.expiresAt})`);

  const healthy = issues.length === 0;
  const recipient =
    process.env.UPTIME_ALERT_EMAIL?.trim() || ADMIN_EMAILS[0] || 'staff@crust-ai.local';

  // Always send the daily 8:00 AM Asia/Manila status message, even when healthy.
  const subject = healthy
    ? `[Crust AI] Daily status check OK (${manila.dateKey})`
    : `[Crust AI ALERT] ${issues.length} issue(s) detected (${manila.dateKey})`;
  const bodyLines = [
    `Checked: ${manila.formatted} (${OPS_TIMEZONE})`,
    `App: ${appOk ? 'OK' : 'ISSUE'} | Storage/DB: ${dbOk ? 'OK' : 'ISSUE'} | Gemini Key: ${health.checks.geminiKey} | OpenAI Key: ${health.checks.openaiKey} | Jobs: ${jobsOk ? 'OK' : 'ISSUE'}`,
    `Uptime (24h): ${uptimePct24h}%`,
    `Errors (24h): ${errorCount24h}`,
    `Restarts (24h): ${restartCount24h}`,
    `API Usage: ${tokensUsedToday.toLocaleString()} / ${dailyTokenLimit.toLocaleString()} daily tokens (${budgetStatus.tokensUsedThisMonth.toLocaleString()} / ${budgetStatus.monthlyBudgetTokens.toLocaleString()} monthly)`,
    issues.length > 0
      ? `Issues:\n- ${issues.join('\n- ')}`
      : 'All systems healthy over the last 24 hours.',
  ];
  if (expiryReminders.length > 0) {
    bodyLines.push(`Key & Certificate Expiry Reminders (within ${KEY_EXPIRY_REMINDER_DAYS} days):\n- ${expiryReminders.join('\n- ')}`);
  }

  const deliveryStatus = await sendOpsAlert({
    subject,
    bodyText: bodyLines.join('\n\n'),
    kind: 'daily_status_check',
    meta: {
      dateKey: manila.dateKey,
      timezone: OPS_TIMEZONE,
      healthy,
      uptimePct24h,
      errorCount24h,
      restartCount24h,
      apiUsageSummary,
      expiringCredentials: health.expiringCredentials,
      issues,
    },
  });

  const report: DailyStatusCheckReport = {
    id: `dsc_${crypto.randomBytes(6).toString('hex')}`,
    dateKey: manila.dateKey,
    checkedAt: startedIso,
    checkedAtManila: manila.formatted,
    timezone: OPS_TIMEZONE,
    healthy,
    appOk,
    dbOk,
    jobsOk,
    issues,
    uptimePct24h,
    errorCount24h,
    restartCount24h,
    apiUsageSummary,
    expiringCredentials: health.expiringCredentials,
    deliveryStatus,
    recipient,
  };

  reports.push(report);
  saveDailyStatusChecksStore(reports);

  const endedMs = Date.now();
  appendJobRunEntry({
    id: `job_${crypto.randomBytes(6).toString('hex')}`,
    jobName: 'daily_status_check',
    timezone: OPS_TIMEZONE,
    trigger,
    startedAt: startedIso,
    startedAtManila: manila.formatted,
    endedAt: new Date(endedMs).toISOString(),
    endedAtManila: getManilaTimeInfo(new Date(endedMs)).formatted,
    durationMs: Math.max(0, endedMs - nowMs),
    status: healthy ? 'ok' : 'error',
    result: healthy
      ? `Healthy (${deliveryStatus}, uptime=${uptimePct24h}%, errors=${errorCount24h}, restarts=${restartCount24h})`
      : `${issues.length} issue(s) found (${deliveryStatus})`,
    ...(healthy ? {} : { error: issues.join('; ').slice(0, 300) }),
  });

  return report;
}

function executeScheduledJobByName(
  jobName: ScheduledJobName,
  trigger: 'scheduled' | 'manual' = 'manual'
): Promise<ScheduledJobRunEntry> | ScheduledJobRunEntry {
  if (jobName === 'daily_status_check') {
    return (async () => {
      await runDailyStatusCheck({ force: trigger === 'manual', trigger });
      const latest = getLatestRunsByJob().daily_status_check;
      return (
        latest ?? {
          id: `job_${crypto.randomBytes(6).toString('hex')}`,
          jobName: 'daily_status_check',
          timezone: OPS_TIMEZONE,
          trigger,
          startedAt: new Date().toISOString(),
          startedAtManila: getManilaTimeInfo().formatted,
          endedAt: new Date().toISOString(),
          endedAtManila: getManilaTimeInfo().formatted,
          durationMs: 0,
          status: 'ok',
          result: 'Completed daily status check',
        }
      );
    })();
  }

  return runLoggedScheduledJob(jobName, trigger, () => {
    if (jobName === 'daily_backup') {
      const res = runDailyBackupSnapshot();
      return `Backup ${res.dateKey}: ${res.created ? `created (${res.filesCopied} files)` : 'already exists'}, pruned ${res.prunedCount}`;
    }
    if (jobName === 'photo_cleanup') {
      const removed = cleanupExpiredPrivatePhotos();
      return `Removed ${removed} expired photo(s)`;
    }
    if (jobName === 'bonus_expiry') {
      const expired = expireOverdueBonusGrants();
      return `Expired ${expired} overdue bonus grant(s)`;
    }
    if (jobName === 'hourly_token_grants') {
      const res = runHourlyTokenGrantJob();
      return res.executed
        ? `Bucket ${res.hourBucket}: granted ${res.grantedCount} user(s), +${res.totalTokensGranted} tokens`
        : `Skipped (${res.reason || 'disabled'})`;
    }
    if (jobName === 'daily_export') {
      const yesterday = getManilaTimeInfo().yesterdayDateKey;
      if (trigger === 'scheduled' && runtimeExportStatus.lastExportDateKey === yesterday) {
        return `Skipped duplicate scheduled export for ${yesterday} (already completed)`;
      }
      const res = runDailyExportForDate(yesterday, trigger);
      if (!res.ok) {
        throw new Error(res.error || 'Daily export failed');
      }
      return `Exported ${yesterday}`;
    }
    if (jobName === 'token_reset') {
      const settings = loadTokenManagementSettings();
      const res = executeGlobalTokenReset({
        actor: trigger === 'manual' ? 'admin-manual' : 'scheduler',
        isScheduled: trigger === 'scheduled',
        confirmRepeatReset: trigger === 'manual',
        scope: settings.resetScope,
        selectedGroupEmails: settings.selectedGroupEmails,
      });
      if (res.statusCode >= 400) {
        throw new Error(res.summary.message || 'Token reset failed');
      }
      return `Updated ${res.summary.changedCount} account(s), +${res.summary.totalTokensAdded} tokens`;
    }
    return 'No-op';
  });
}

function getOpsHealthSummary(): OpsHealthSummary {
  const health = performHealthCheck();
  const statusChecks = loadDailyStatusChecksStore();
  return {
    timezone: OPS_TIMEZONE,
    healthCheckMinutes: HEALTH_CHECK_MINUTES,
    memoryLimitMb: NODE_MAX_OLD_SPACE_MB,
    rssMb: health.memory.rssMb,
    heapUsedMb: health.memory.heapUsedMb,
    uptimeSeconds: health.uptimeSeconds,
    storage: health.storage,
    apiKeys: health.apiKeys,
    expiringCredentials: health.expiringCredentials,
    jobs: getLatestRunsByJob(),
    recentJobRuns: loadJobRunsStore().slice(-30).reverse(),
    recentUptimeAlerts: loadUptimeAlertsStore().slice(-20).reverse(),
    latestStatusCheck: statusChecks.length > 0 ? statusChecks[statusChecks.length - 1] : null,
  };
}

app.get('/health', (_req, res) => {
  const health = performHealthCheck();
  res.status(health.ok ? 200 : 503).json(health);
});

app.get('/api/health', (_req, res) => {
  const health = performHealthCheck();
  res.status(health.ok ? 200 : 503).json(health);
});

app.post('/api/client-load-error', (req, res) => {
  const ip =
    (typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : req.ip) || 'unknown';
  const nowMs = Date.now();
  const timestamps = (CLIENT_LOAD_ERROR_RATE.get(ip) ?? []).filter((t) => nowMs - t < 60_000);
  if (timestamps.length >= 20) {
    res.status(429).json({ ok: false, error: 'Too many error reports.' });
    return;
  }
  timestamps.push(nowMs);
  CLIENT_LOAD_ERROR_RATE.set(ip, timestamps);

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const url = typeof body.url === 'string' ? body.url.trim().slice(0, 500) : '';
  const statusVal =
    typeof body.status === 'number' || typeof body.status === 'string'
      ? String(body.status).trim().slice(0, 40)
      : 'network error';
  const reasonKind =
    typeof body.reasonKind === 'string' ? body.reasonKind.trim().slice(0, 40) : 'generic';
  const source = typeof body.source === 'string' ? body.source.trim().slice(0, 40) : 'client';
  const detail =
    typeof body.detail === 'string' ? scrubPii(body.detail).slice(0, 300) : '';
  const time = typeof body.time === 'string' ? body.time.trim().slice(0, 64) : new Date().toISOString();

  const entry: ClientLoadErrorEntry = {
    id: `cle_${crypto.randomBytes(6).toString('hex')}`,
    url: url || 'unknown',
    status: statusVal,
    reasonKind,
    source,
    detail,
    time,
    receivedAt: new Date(nowMs).toISOString(),
  };

  console.error('[Crust AI Client Load Failure]', {
    url: entry.url,
    status: entry.status,
    reasonKind: entry.reasonKind,
    source: entry.source,
    time: entry.time,
  });
  appendClientLoadError(entry);
  res.status(200).json({ ok: true });
});

async function requireCronOrAdminAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const configuredCronSecret = process.env.CRON_SECRET?.trim() || '';
  const bearerMatch = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  const candidateSecret =
    (typeof req.headers['x-crust-cron-secret'] === 'string'
      ? req.headers['x-crust-cron-secret'].trim()
      : '') ||
    bearerMatch?.[1]?.trim() ||
    '';

  if (configuredCronSecret && candidateSecret && safeCompareStrings(candidateSecret, configuredCronSecret)) {
    next();
    return;
  }

  await requireAdminAuth(req, res, () => {
    requireAdminRoleOnly(req, res, next);
  });
}

app.post('/api/ops/cron/daily-status', requireCronOrAdminAuth, async (_req, res) => {
  const report = await runDailyStatusCheck({ force: false, trigger: 'scheduled' });
  res.json({ ok: true, report });
});

app.post('/api/ops/cron/run/:jobName', requireCronOrAdminAuth, async (req, res) => {
  const jobName = String(req.params.jobName || '').trim() as ScheduledJobName;
  if (!SCHEDULED_JOB_NAMES.includes(jobName)) {
    res.status(400).json({ error: 'Unknown scheduled job name.' });
    return;
  }
  const run = await runScheduledJobWithRetries(jobName, 'scheduled');
  res.status(run.status === 'error' ? 500 : 200).json({
    ok: run.status !== 'error',
    run,
  });
});

app.get('/api/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const maintenanceMode = process.env.MAINTENANCE_MODE === 'true';
  const health = performHealthCheck();
  const ok = !maintenanceMode && health.ok;
  const status = maintenanceMode ? 'maintenance' : health.ok ? 'ok' : 'degraded';
  res.status(ok ? 200 : 503).json({
    ok,
    status,
    version: APP_VERSION,
    message: ok ? 'VEX AI is operational' : 'VEX AI is down for maintenance',
    timestamp: new Date().toISOString(),
  });
});

app.get('/.well-known/assetlinks.json', (_req, res) => {
  const envFingerprintsRaw = process.env.ANDROID_SHA256_FINGERPRINTS?.trim() || '';
  const envFingerprints = envFingerprintsRaw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^[0-9A-Fa-f:]{32,128}$/.test(s));

  if (envFingerprints.length > 0) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.hearthandcrust.crustai',
          sha256_cert_fingerprints: envFingerprints,
        },
      },
    ]);
    return;
  }

  const staticCandidates = [
    path.resolve(__dirname, 'public/.well-known/assetlinks.json'),
    path.resolve(__dirname, 'dist/.well-known/assetlinks.json'),
  ];
  for (const candidate of staticCandidates) {
    if (fs.existsSync(candidate)) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.sendFile(candidate);
      return;
    }
  }
  res.status(404).json({ error: 'Asset links configuration not found.' });
});

app.get('/manifest.webmanifest', (req, res) => {
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const hostHeader = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0]?.trim();
  const hostOrigin = hostHeader
    ? `${forwardedProto === 'http' && hostHeader.includes('.run.app') ? 'https' : forwardedProto}://${hostHeader}`
    : undefined;
  const liveOrigin = resolveProductionAppUrl([
    process.env.VITE_APP_URL,
    process.env.VITE_PUBLIC_APP_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.APP_URL,
    hostOrigin,
  ]);
  const startUrl = `${liveOrigin.replace(/\/+$/, '')}/`;

  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.json({
    id: '/',
    name: runtimeBakeryConfig.ASSISTANT_NAME || 'VEX AI',
    short_name: runtimeBakeryConfig.ASSISTANT_NAME || 'VEX AI',
    description:
      runtimeBakeryConfig.ASSISTANT_TAGLINE ||
      'Your AI. Your intelligence. Your VEX.',
    theme_color: '#09090B',
    background_color: '#09090B',
    display: 'standalone',
    orientation: 'any',
    scope: '/',
    start_url: startUrl,
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  });
});

app.get('/api/auth/providers', (_req, res) => {
  res.json({
    google: Boolean(adminAuth),
    email: true,
  });
});

app.post('/api/analytics/signup-event', (req, res) => {
  const body = req.body as { step?: unknown };
  const step = typeof body?.step === 'string' ? body.step.trim() : '';
  if (!SIGNUP_FUNNEL_STEPS.has(step)) {
    res.status(400).json({ ok: false });
    return;
  }
  recordSignupFunnelStep(step);
  res.json({ ok: true });
});

app.post('/api/auth/signup', (req, res) => {
  try {
    const abuse = checkAndRecordAuthAbuse(req, 'signup');
    if (!abuse.allowed) {
      res.status(429).json({
        code: 'RATE_LIMITED',
        retryAfterSeconds: abuse.retryAfterSeconds ?? 60,
        error: abuse.error || 'Too many sign-up attempts. Please try again shortly.',
      });
      return;
    }

    const body = req.body as {
      name?: unknown;
      email?: unknown;
      password?: unknown;
      rememberMe?: unknown;
    };
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const providedName = typeof body?.name === 'string' ? body.name.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const rememberMe = body?.rememberMe !== false;

    if (!EMAIL_REGEX.test(email) || email.length > 160) {
      res.status(400).json({ error: 'Enter a valid email address (like you@example.com).' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const users = loadUsersStore();
    if (users.some((u) => u.email === email)) {
      res.status(409).json({
        code: 'EMAIL_EXISTS',
        error: 'An account with this email already exists. Sign in or reset your password instead.',
      });
      return;
    }

    const name =
      providedName.length >= 2 && providedName.length <= 80
        ? providedName
        : deriveNameFromEmail(email);

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashUserPassword(password, salt);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const tokenSettings = loadTokenManagementSettings();
    const takenUsernames = new Set(
      users.map((u) => u.username?.toLowerCase()).filter((v): v is string => Boolean(v))
    );
    const rawRequestedUsername =
      typeof (body as { username?: unknown })?.username === 'string'
        ? (body as { username?: string }).username!.trim().toLowerCase()
        : '';
    if (rawRequestedUsername && !isValidUsernameFormat(rawRequestedUsername)) {
      res.status(400).json({
        error: 'Username must be 3 to 20 lowercase letters, numbers, or underscores.',
      });
      return;
    }
    if (rawRequestedUsername && takenUsernames.has(rawRequestedUsername)) {
      res.status(409).json({
        code: 'USERNAME_EXISTS',
        error: 'That username is already taken.',
      });
      return;
    }
    const assignedUsername =
      rawRequestedUsername || allocateUniqueUsername(email.split('@')[0] || name, takenUsernames);
    const newUser: StoredUserRecord = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      name,
      username: assignedUsername,
      email,
      provider: 'password',
      emailVerified: false,
      passwordSalt: salt,
      passwordHash,
      plan: 'free',
      selectedModelId: 'crust-nova-free',
      budgetTokensUsed: 0,
      notificationSettings: cloneNotificationSettings(),
      privacySettings: clonePrivacySettings(),
      lastActiveAt: now,
      baseAllowanceTokens: tokenSettings.verifiedDefaultAllowance,
      baseUsedTokens: 0,
      baseResetAt: new Date(nowMs + BASE_CYCLE_MS).toISOString(),
      ...(abuse.flagged ? { flaggedForReview: true, flagReasons: abuse.reasons } : {}),
      createdAt: now,
      updatedAt: now,
    };
    users.push(newUser);
    saveUsersStoreStrict(users);
    try {
      recordInitialBaseLedgerEntry(newUser);
      invalidateUserBalanceCache(newUser.id);
    } catch (ledgerErr) {
      console.warn('[VEX AI Signup Ledger Notice]', ledgerErr instanceof Error ? ledgerErr.message : ledgerErr);
    }

    const balance = computeUserTokenBalance(newUser.id);
    const publicUser = toPublicAuthUser(newUser);
    const sessionMeta = createUserSessionWithMeta(publicUser, rememberMe);
    const cookieSet = setSessionCookie(req, res, sessionMeta.token, sessionMeta.maxAgeSeconds);
    const brandName =
      runtimeBakeryConfig.BAKERY_NAME && !/crust|hearth/i.test(runtimeBakeryConfig.BAKERY_NAME)
        ? runtimeBakeryConfig.BAKERY_NAME
        : 'VEX AI';
    res.status(201).json({
      ok: true,
      message: `Account created! Welcome to ${brandName}, ${publicUser.name}.`,
      cookieSet,
      token: sessionMeta.token,
      expiresAt: new Date(sessionMeta.expiresAtMs).toISOString(),
      user: publicUser,
      balance,
    });
  } catch (err) {
    console.error('[VEX AI Signup Error]', err instanceof Error ? err.message : err);
    res.status(500).json({
      code: 'SIGNUP_FAILED',
      error: 'Unable to save your account right now. Please try again shortly.',
    });
  }
});

app.post('/api/auth/login', (req, res) => {
  try {
    const body = req.body as {
      email?: unknown;
      password?: unknown;
      rememberMe?: unknown;
    };
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const rememberMe = body?.rememberMe !== false;

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!password) {
      res.status(400).json({ error: 'Please enter your password.' });
      return;
    }

    const users = loadUsersStore();
    const found = users.find((u) => u.email === email);
    if (!found || !found.passwordSalt || !found.passwordHash) {
      res.status(401).json({
        error: 'Incorrect email or password. Please check your details and try again.',
      });
      return;
    }

    if (!verifyUserPassword(password, found.passwordSalt, found.passwordHash)) {
      res.status(401).json({
        error: 'Incorrect email or password. Please check your details and try again.',
      });
      return;
    }

    const balance = computeUserTokenBalance(found.id);
    const publicUser = toPublicAuthUser(found);
    const sessionMeta = createUserSessionWithMeta(publicUser, rememberMe);
    const cookieSet = setSessionCookie(req, res, sessionMeta.token, sessionMeta.maxAgeSeconds);
    res.json({
      ok: true,
      message: `Welcome back, ${publicUser.name}!`,
      cookieSet,
      token: sessionMeta.token,
      expiresAt: new Date(sessionMeta.expiresAtMs).toISOString(),
      user: publicUser,
      balance,
    });
  } catch (err) {
    console.error('[VEX AI Login Error]', err instanceof Error ? err.message : err);
    res.status(500).json({
      code: 'LOGIN_FAILED',
      error: 'Unable to sign in right now. Please try again shortly.',
    });
  }
});

app.post('/api/auth/reset-password', (req, res) => {
  const body = req.body as { email?: unknown };
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!EMAIL_REGEX.test(email) || email.length > 160) {
    res.status(400).json({ error: 'Please enter a valid email address to reset your password.' });
    return;
  }

  const users = loadUsersStore();
  const account = users.find((u) => u.email === email);
  if (account) {
    const rawResetToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    const now = Date.now();
    const activeResets = loadPasswordResetsStore().filter(
      (r) => new Date(r.expiresAt).getTime() > now && r.email !== email
    );
    activeResets.push({
      email,
      tokenHash,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 15 * 60 * 1000).toISOString(),
    });
    savePasswordResetsStore(activeResets);
  }

  res.json({
    ok: true,
    message: `If an account exists for ${email}, password reset instructions have been prepared. Check your inbox or contact us at ${runtimeBakeryConfig.ORDER_EMAIL} if you need help.`,
  });
});

app.post('/api/auth/google/start-signup', async (req, res) => {
  const abuse = checkAndRecordAuthAbuse(req, 'action');
  if (!abuse.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      retryAfterSeconds: abuse.retryAfterSeconds ?? 60,
      error: abuse.error || 'Too many verification attempts. Please wait a few minutes.',
    });
    return;
  }

  const body = req.body as { idToken?: unknown; accessToken?: unknown };
  const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
  const accessToken = typeof body?.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!idToken) {
    res.status(400).json({ error: 'Missing Google sign-in token.' });
    return;
  }
  if (!adminAuth) {
    res.status(503).json({ error: 'Google sign-in is not configured on the server.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = decoded.email?.trim().toLowerCase() ?? '';
    if (!email || !EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Google did not provide a valid Gmail address.' });
      return;
    }
    if (decoded.email_verified !== true) {
      res.status(400).json({
        error: 'Your Google account email is not verified yet. Please verify it with Google first.',
      });
      return;
    }

    const users = loadUsersStore();
    if (users.some((u) => u.email === email)) {
      res.status(409).json({
        code: 'EMAIL_EXISTS',
        email,
        error: 'An account with this Gmail already exists. Sign in or reset your password instead.',
      });
      return;
    }

    const now = Date.now();
    const store = loadEmailVerificationStore();
    const recentSends = (store.sendTimestampsByEmail[email] ?? []).filter(
      (ts) => now - ts < ONE_HOUR_MS
    );
    if (recentSends.length >= OTP_MAX_SENDS_PER_HOUR) {
      res.status(429).json({
        code: 'HOURLY_LIMIT',
        error: 'You reached the limit of 5 codes per hour for this address. Try again later.',
      });
      return;
    }

    const activeChallenge = store.challenges.find(
      (c) => c.email === email && !c.used && c.expiresAtMs > now
    );
    if (activeChallenge && now - activeChallenge.lastSentAtMs < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.ceil(
        (OTP_RESEND_COOLDOWN_MS - (now - activeChallenge.lastSentAtMs)) / 1000
      );
      res.status(429).json({
        code: 'COOLDOWN',
        retryAfterSeconds,
        error: `Please wait ${retryAfterSeconds}s before requesting another code.`,
      });
      return;
    }

    const code = generateSixDigitCode();
    const delivery = await sendGmailVerificationCodeEmail(accessToken, email, code);
    if (!delivery.ok) {
      res.status(502).json({
        code: 'EMAIL_SEND_FAILED',
        error:
          delivery.error ||
          'We could not send the verification code to your Gmail address. Please try again.',
      });
      return;
    }

    const hasGoogleName = typeof decoded.name === 'string' && decoded.name.trim().length > 0;
    const displayName = hasGoogleName ? decoded.name!.trim().slice(0, 80) : deriveNameFromEmail(email);
    const picture =
      typeof decoded.picture === 'string' &&
      (decoded.picture.startsWith('https://') || decoded.picture.startsWith('http://'))
        ? decoded.picture
        : undefined;
    const hasGooglePicture = Boolean(picture);

    const codeSalt = crypto.randomBytes(16).toString('hex');
    const codeHash = hashVerificationCode(code, codeSalt, email);
    const challengeId = `chl_${crypto.randomBytes(12).toString('hex')}`;

    store.challenges = store.challenges.filter((c) => c.email !== email || c.used);
    store.challenges.push({
      challengeId,
      email,
      pendingName: displayName,
      pendingUid: decoded.uid.slice(0, 128),
      ...(picture ? { pendingPicture: picture } : {}),
      googleHasName: hasGoogleName,
      googleHasPicture: hasGooglePicture,
      codeSalt,
      codeHash,
      attempts: 0,
      used: false,
      createdAtMs: now,
      expiresAtMs: now + OTP_EXPIRY_MS,
      lastSentAtMs: now,
    });
    store.sendTimestampsByEmail[email] = [...recentSends, now];
    saveEmailVerificationStore(store);

    res.json({
      ok: true,
      challengeId,
      email,
      expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
      resendCooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
      resendsRemaining: Math.max(0, OTP_MAX_SENDS_PER_HOUR - store.sendTimestampsByEmail[email].length),
    });
  } catch (err: unknown) {
    const errObj = err as { code?: unknown; message?: unknown } | null;
    const code = typeof errObj?.code === 'string' ? errObj.code : '';
    console.error('[VEX AI Auth Verify Error]', {
      route: '/api/auth/google/start-signup',
      code: code || 'unknown',
      message: typeof errObj?.message === 'string' ? errObj.message : 'Verification failed',
    });
    const isExpired = code.includes('id-token-expired');
    res.status(401).json({
      code: isExpired ? 'ID_TOKEN_EXPIRED' : 'GOOGLE_TOKEN_INVALID',
      error: isExpired
        ? 'Your Google sign-in session expired before verification completed. Please try again.'
        : 'Could not verify your Google selection. Please try again.',
    });
  }
});

app.post('/api/auth/google/resend-code', async (req, res) => {
  const abuse = checkAndRecordAuthAbuse(req, 'action');
  if (!abuse.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      retryAfterSeconds: abuse.retryAfterSeconds ?? 60,
      error: abuse.error || 'Too many verification attempts. Please wait a few minutes.',
    });
    return;
  }

  const body = req.body as { challengeId?: unknown; accessToken?: unknown };
  const challengeId = typeof body?.challengeId === 'string' ? body.challengeId.trim() : '';
  const accessToken = typeof body?.accessToken === 'string' ? body.accessToken.trim() : '';
  if (!challengeId) {
    res.status(400).json({ error: 'Missing verification session. Start sign-up again.' });
    return;
  }

  const now = Date.now();
  const store = loadEmailVerificationStore();
  const challenge = store.challenges.find((c) => c.challengeId === challengeId && !c.used);
  if (!challenge) {
    res.status(404).json({
      code: 'CHALLENGE_NOT_FOUND',
      error: 'Verification session expired. Choose Continue with Google to get a new code.',
    });
    return;
  }

  const recentSends = (store.sendTimestampsByEmail[challenge.email] ?? []).filter(
    (ts) => now - ts < ONE_HOUR_MS
  );
  if (recentSends.length >= OTP_MAX_SENDS_PER_HOUR) {
    res.status(429).json({
      code: 'HOURLY_LIMIT',
      error: 'You reached the limit of 5 codes per hour for this address. Try again later.',
    });
    return;
  }

  if (now - challenge.lastSentAtMs < OTP_RESEND_COOLDOWN_MS) {
    const retryAfterSeconds = Math.ceil(
      (OTP_RESEND_COOLDOWN_MS - (now - challenge.lastSentAtMs)) / 1000
    );
    res.status(429).json({
      code: 'COOLDOWN',
      retryAfterSeconds,
      error: `Please wait ${retryAfterSeconds}s before requesting a new code.`,
    });
    return;
  }

  const code = generateSixDigitCode();
  const delivery = await sendGmailVerificationCodeEmail(accessToken, challenge.email, code);
  if (!delivery.ok) {
    res.status(502).json({
      code: 'EMAIL_SEND_FAILED',
      error: delivery.error || 'Could not resend the verification code. Please try again.',
    });
    return;
  }

  const codeSalt = crypto.randomBytes(16).toString('hex');
  challenge.codeSalt = codeSalt;
  challenge.codeHash = hashVerificationCode(code, codeSalt, challenge.email);
  challenge.attempts = 0;
  challenge.expiresAtMs = now + OTP_EXPIRY_MS;
  challenge.lastSentAtMs = now;
  store.sendTimestampsByEmail[challenge.email] = [...recentSends, now];
  saveEmailVerificationStore(store);

  res.json({
    ok: true,
    challengeId: challenge.challengeId,
    resendCooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    expiresInSeconds: Math.floor(OTP_EXPIRY_MS / 1000),
    resendsRemaining: Math.max(
      0,
      OTP_MAX_SENDS_PER_HOUR - store.sendTimestampsByEmail[challenge.email].length
    ),
  });
});

app.post('/api/auth/google/verify-signup', (req, res) => {
  const body = req.body as { challengeId?: unknown; code?: unknown };
  const challengeId = typeof body?.challengeId === 'string' ? body.challengeId.trim() : '';
  const code = typeof body?.code === 'string' ? body.code.replace(/\s+/g, '') : '';

  if (!challengeId || !/^\d{6}$/.test(code)) {
    res.status(400).json({
      code: 'CODE_WRONG',
      error: 'Enter the 6-digit code from your Gmail inbox or request a new one.',
    });
    return;
  }

  const now = Date.now();
  const store = loadEmailVerificationStore();
  const challenge = store.challenges.find((c) => c.challengeId === challengeId);

  if (!challenge || challenge.used) {
    res.status(400).json({
      code: 'CODE_EXPIRED',
      error: 'That code is wrong or expired. Request a new code below.',
    });
    return;
  }

  const abuse = checkAndRecordAuthAbuse(req, 'signup', {
    challengeAgeMs: now - challenge.createdAtMs,
    otpAttempts: challenge.attempts,
    email: challenge.email,
    hasGoogleName: challenge.googleHasName,
    hasGooglePicture: challenge.googleHasPicture,
  });
  if (!abuse.allowed) {
    res.status(429).json({
      code: 'RATE_LIMITED',
      retryAfterSeconds: abuse.retryAfterSeconds ?? 60,
      error: abuse.error || 'Too many verification attempts. Please try again later.',
    });
    return;
  }

  if (now > challenge.expiresAtMs) {
    res.status(400).json({
      code: 'CODE_EXPIRED',
      error: 'That code has expired. Request a new code below.',
    });
    return;
  }

  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    res.status(429).json({
      code: 'TOO_MANY_ATTEMPTS',
      attemptsRemaining: 0,
      error: 'Maximum 5 attempts used for this code. Request a new code below.',
    });
    return;
  }

  challenge.attempts += 1;
  const matched = verifyVerificationCodeHash(
    code,
    challenge.codeSalt,
    challenge.email,
    challenge.codeHash
  );

  if (!matched) {
    saveEmailVerificationStore(store);
    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - challenge.attempts);
    if (remaining === 0) {
      res.status(429).json({
        code: 'TOO_MANY_ATTEMPTS',
        attemptsRemaining: 0,
        error: 'Maximum 5 attempts used for this code. Request a new code below.',
      });
      return;
    }
    res.status(400).json({
      code: 'CODE_WRONG',
      attemptsRemaining: remaining,
      error: 'That code is wrong or expired. Request a new code below.',
    });
    return;
  }

  challenge.used = true;
  saveEmailVerificationStore(store);

  const users = loadUsersStore();
  const existingUser = users.find((u) => u.email === challenge.email);
  if (existingUser) {
    res.status(409).json({
      code: 'EMAIL_EXISTS',
      email: challenge.email,
      error: 'An account with this Gmail already exists. Sign in or reset your password instead.',
    });
    return;
  }

  const tokenSettings = loadTokenManagementSettings();
  const createdIso = new Date(now).toISOString();
  const takenUsernames = new Set(
    users.map((u) => u.username?.toLowerCase()).filter((v): v is string => Boolean(v))
  );
  const assignedUsername = allocateUniqueUsername(
    challenge.email.split('@')[0] || challenge.pendingName,
    takenUsernames
  );
  const newUser: StoredUserRecord = {
    id: `usr_${challenge.pendingUid.slice(0, 16) || crypto.randomBytes(8).toString('hex')}`,
    name: challenge.pendingName,
    username: assignedUsername,
    email: challenge.email,
    provider: 'google',
    providerAccountId: challenge.pendingUid,
    emailVerified: true,
    plan: 'free',
    selectedModelId: 'crust-nova-free',
    budgetTokensUsed: 0,
    notificationSettings: cloneNotificationSettings(),
    privacySettings: clonePrivacySettings(),
    lastActiveAt: createdIso,
    baseAllowanceTokens: tokenSettings.verifiedDefaultAllowance,
    baseUsedTokens: 0,
    baseResetAt: new Date(now + BASE_CYCLE_MS).toISOString(),
    ...(abuse.flagged ? { flaggedForReview: true, flagReasons: abuse.reasons } : {}),
    ...(challenge.pendingPicture ? { picture: challenge.pendingPicture } : {}),
    createdAt: createdIso,
    updatedAt: createdIso,
  };
  users.push(newUser);
  saveUsersStore(users);
  recordInitialBaseLedgerEntry(newUser);

  const bonusResult = grantVerifiedGoogleBonusOnce({
    user: newUser,
    providerAccountId: challenge.pendingUid,
    flagged: abuse.flagged,
    flagReasons: abuse.reasons,
  });
  const balance = computeUserTokenBalance(newUser.id);
  const publicUser = toPublicAuthUser(newUser);
  const rememberMe = (req.body as { rememberMe?: unknown })?.rememberMe !== false;
  const sessionMeta = createUserSessionWithMeta(publicUser, rememberMe);
  const cookieSet = setSessionCookie(req, res, sessionMeta.token, sessionMeta.maxAgeSeconds);

  res.status(201).json({
    ok: true,
    message: bonusResult.held
      ? `Gmail verified! Welcome to ${runtimeBakeryConfig.BAKERY_NAME}, ${publicUser.name}. Your ${tokenSettings.verifiedBonusTokens.toLocaleString()} bonus tokens are held for a quick review; you can start chatting with your base tokens now.`
      : bonusResult.granted
      ? `Gmail verified! ${tokenSettings.verifiedBonusTokens.toLocaleString()} bonus tokens added for ${tokenSettings.bonusExpiryDays} days.`
      : `Gmail verified! Welcome to ${runtimeBakeryConfig.BAKERY_NAME}, ${publicUser.name}.`,
    cookieSet,
    token: sessionMeta.token,
    expiresAt: new Date(sessionMeta.expiresAtMs).toISOString(),
    user: publicUser,
    balance,
  });
});

app.post('/api/auth/google', async (req, res) => {
  const body = req.body as { idToken?: unknown; rememberMe?: unknown };
  const idToken = typeof body?.idToken === 'string' ? body.idToken.trim() : '';
  const rememberMe = body?.rememberMe !== false;
  if (!idToken) {
    res.status(400).json({ error: 'Missing Google sign-in token.' });
    return;
  }
  if (!adminAuth) {
    res.status(503).json({
      error: 'Google sign-in verification is not configured on the server.',
    });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = decoded.email?.trim().toLowerCase();
    if (!email || decoded.email_verified !== true) {
      res.status(400).json({ error: 'Please use a verified Google account email.' });
      return;
    }

    const hasGoogleName = typeof decoded.name === 'string' && decoded.name.trim().length > 0;
    const displayName = hasGoogleName ? decoded.name!.trim().slice(0, 80) : deriveNameFromEmail(email);
    const picture =
      typeof decoded.picture === 'string' &&
      (decoded.picture.startsWith('https://') || decoded.picture.startsWith('http://'))
        ? decoded.picture
        : undefined;

    const users = loadUsersStore();
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const existingIdx = users.findIndex((u) => u.email === email);
    let userRecord: StoredUserRecord;
    let isNewAccount = false;
    if (existingIdx !== -1) {
      userRecord = {
        ...users[existingIdx],
        name: users[existingIdx].name || displayName,
        providerAccountId: users[existingIdx].providerAccountId || decoded.uid,
        emailVerified: true,
        ...(picture ? { picture } : {}),
        updatedAt: now,
      };
      users[existingIdx] = userRecord;
    } else {
      isNewAccount = true;
      const tokenSettings = loadTokenManagementSettings();
      const takenUsernames = new Set(
        users.map((u) => u.username?.toLowerCase()).filter((v): v is string => Boolean(v))
      );
      const assignedUsername = allocateUniqueUsername(
        email.split('@')[0] || displayName,
        takenUsernames
      );
      userRecord = {
        id: `usr_${decoded.uid.slice(0, 16)}`,
        name: displayName,
        username: assignedUsername,
        email,
        provider: 'google',
        providerAccountId: decoded.uid,
        emailVerified: true,
        plan: 'free',
        selectedModelId: 'crust-nova-free',
        budgetTokensUsed: 0,
        notificationSettings: cloneNotificationSettings(),
        privacySettings: clonePrivacySettings(),
        lastActiveAt: now,
        baseAllowanceTokens: tokenSettings.verifiedDefaultAllowance,
        baseUsedTokens: 0,
        baseResetAt: new Date(nowMs + BASE_CYCLE_MS).toISOString(),
        ...(picture ? { picture } : {}),
        createdAt: now,
        updatedAt: now,
      };
      users.push(userRecord);
    }
    saveUsersStore(users);
    if (isNewAccount) {
      recordInitialBaseLedgerEntry(userRecord);
    }
    invalidateUserBalanceCache(userRecord.id);

    const abuse = checkAndRecordAuthAbuse(req, isNewAccount ? 'signup' : 'action', {
      email,
      hasGoogleName,
      hasGooglePicture: Boolean(picture),
    });
    if (abuse.allowed) {
      grantVerifiedGoogleBonusOnce({
        user: userRecord,
        providerAccountId: decoded.uid,
        flagged: abuse.flagged,
        flagReasons: abuse.reasons,
      });
    }

    const balance = computeUserTokenBalance(userRecord.id);
    const publicUser = toPublicAuthUser(userRecord);
    const sessionMeta = createUserSessionWithMeta(publicUser, rememberMe);
    const cookieSet = setSessionCookie(req, res, sessionMeta.token, sessionMeta.maxAgeSeconds);
    res.json({
      ok: true,
      message: `Signed in with Google as ${publicUser.name}.`,
      cookieSet,
      token: sessionMeta.token,
      expiresAt: new Date(sessionMeta.expiresAtMs).toISOString(),
      user: publicUser,
      balance,
    });
  } catch (err: unknown) {
    const errObj = err as { code?: unknown; message?: unknown } | null;
    const code = typeof errObj?.code === 'string' ? errObj.code : '';
    console.error('[VEX AI Auth Verify Error]', {
      route: '/api/auth/google',
      code: code || 'unknown',
      message: typeof errObj?.message === 'string' ? errObj.message : 'Verification failed',
    });
    const isExpired = code.includes('id-token-expired');
    res.status(401).json({
      code: isExpired ? 'ID_TOKEN_EXPIRED' : 'GOOGLE_TOKEN_INVALID',
      error: isExpired
        ? 'Your Google sign-in session expired before verification completed. Please try again.'
        : 'Could not verify your Google sign-in. Please try again.',
    });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization ?? '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const cookieToken = readCookieValue(req, 'crust_session') ?? '';
  const token = bearerToken || cookieToken;
  if (token) {
    const verified = verifyUserSessionWithMeta(token);
    if (verified?.sid) {
      revokeSessionById(verified.sid);
    }
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const found = getAuthenticatedSessionAndUser(req);
  if (!found) {
    res.status(401).json({ error: 'Not signed in.' });
    return;
  }
  const { userRecord } = found;
  const publicUser = toPublicAuthUser(userRecord);
  const balance = computeUserTokenBalance(userRecord.id);

  // Sliding expiration: renew session and cookie on every visit so active users stay signed in
  const renewed = renewUserSession(req, res, found, 0);

  res.json({
    ok: true,
    user: publicUser,
    balance,
    expiresAt: new Date(renewed.expiresAtMs).toISOString(),
    ...(renewed.refreshedToken ? { token: renewed.refreshedToken } : {}),
  });
});

app.post('/api/auth/refresh', (req, res) => {
  const found = getAuthenticatedSessionAndUser(req);
  if (!found) {
    res.status(401).json({ error: 'Not signed in.' });
    return;
  }
  const { userRecord } = found;
  const publicUser = toPublicAuthUser(userRecord);
  const balance = computeUserTokenBalance(userRecord.id);
  const renewed = renewUserSession(req, res, found, 0);
  res.json({
    ok: true,
    token: renewed.refreshedToken,
    expiresAt: new Date(renewed.expiresAtMs).toISOString(),
    user: publicUser,
    balance,
  });
});

app.put('/api/auth/model-selection', (req, res) => {
  const authUserRecord = getAuthenticatedUserRecord(req);
  if (!authUserRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to choose a model.' });
    return;
  }

  const body = (req.body ?? {}) as { modelId?: unknown };
  if (!isValidCrustModelId(body.modelId)) {
    res.status(400).json({ error: 'Invalid model selection.' });
    return;
  }

  const requestedModelId = body.modelId;
  const userPlan = normalizeAccountPlan(authUserRecord.plan);
  const modelEntry = SERVER_MODELS_CONFIG[requestedModelId];
  const staffRole = getStaffRoleForEmail(authUserRecord.email);
  const hasVerifiedPro = hasProModelAccess({
    plan: userPlan,
    role: staffRole,
    emailVerified: authUserRecord.emailVerified,
    subscriptionStatus: authUserRecord.subscriptionStatus,
    subscriptionRenewsAt: authUserRecord.subscriptionRenewsAt,
  });
  if (
    !canAccessPlanTier(userPlan, modelEntry.minPlan) ||
    (modelEntry.minPlan === 'pro' && !hasVerifiedPro)
  ) {
    res.status(403).json({
      code: 'PLAN_UPGRADE_REQUIRED',
      error: BUDGET_UPGRADE_REQUIRED_MESSAGE,
    });
    return;
  }

  const users = loadUsersStore();
  const idx = users.findIndex((u) => u.id === authUserRecord.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  users[idx] = {
    ...users[idx],
    selectedModelId: requestedModelId,
    updatedAt: new Date().toISOString(),
  };
  saveUsersStore(users);

  res.json({
    ok: true,
    selectedModelId: requestedModelId,
    user: toPublicAuthUser(users[idx]),
  });
});

app.put('/api/auth/plugins/:pluginId', (req, res) => {
  const authUserRecord = getAuthenticatedUserRecord(req);
  if (!authUserRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to configure plugins.' });
    return;
  }

  if (!authUserRecord.emailVerified) {
    res.status(403).json({
      code: 'VERIFICATION_REQUIRED',
      error: 'Only signed-in, verified users can manage plugins.',
    });
    return;
  }

  const pluginId = typeof req.params.pluginId === 'string' ? req.params.pluginId.trim() : '';
  const plugin = getPluginById(pluginId);
  if (!plugin) {
    res.status(404).json({ error: 'Plugin not found.' });
    return;
  }

  const body = (req.body ?? {}) as { enabled?: unknown };
  if (typeof body.enabled !== 'boolean') {
    res.status(400).json({ error: 'enabled must be true or false.' });
    return;
  }

  const users = loadUsersStore();
  const idx = users.findIndex((u) => u.id === authUserRecord.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  const nextPlugins: UserPluginStates = {
    ...resolveUserPluginStates(users[idx].pluginsEnabled),
    [plugin.id]: body.enabled,
  };

  users[idx] = {
    ...users[idx],
    pluginsEnabled: nextPlugins,
    updatedAt: new Date().toISOString(),
  };
  saveUsersStore(users);

  res.json({
    ok: true,
    pluginId: plugin.id,
    enabled: body.enabled,
    pluginsEnabled: nextPlugins,
    user: toPublicAuthUser(users[idx]),
  });
});

app.get('/api/auth/balance', (req, res) => {
  const found = getAuthenticatedSessionAndUser(req);
  if (!found) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to view your token balance.' });
    return;
  }
  const renewed = renewUserSession(req, res, found, 5_000);
  const balance = computeUserTokenBalance(found.userRecord.id);
  res.json({
    ok: true,
    user: toPublicAuthUser(found.userRecord),
    balance,
    expiresAt: new Date(renewed.expiresAtMs).toISOString(),
    ...(renewed.refreshedToken ? { token: renewed.refreshedToken } : {}),
  });
});

/* ------------------------------------------------------------------ */
/* Friends, Direct Messages, Notifications & Privacy Settings Stores   */
/* ------------------------------------------------------------------ */

interface FriendshipRecord {
  id: string;
  requesterId: string;
  recipientId: string;
  status: FriendRequestStatus;
  blockedBy?: string;
  createdAt: string;
  updatedAt: string;
}

interface FriendRequestRateStore {
  byUserDate: Record<string, Record<string, number>>;
}

interface EmailDispatchLogEntry {
  id: string;
  userId: string;
  toEmail: string;
  kind: 'friend_request' | 'new_message' | 'daily_status_check' | 'ops_alert';
  status: 'sent' | 'failed' | 'skipped_no_provider' | 'logged';
  timestamp: string;
  unsubscribeUrl: string;
}

function getEffectiveMaxFriendRequestsPerDay(): number {
  const raw = Number(process.env.MAX_REQUESTS_PER_DAY);
  if (Number.isFinite(raw) && Number.isInteger(raw) && raw >= 1) {
    return raw;
  }
  return MAX_REQUESTS_PER_DAY;
}

function loadFriendshipsStore(): FriendshipRecord[] {
  try {
    if (fs.existsSync(FRIENDSHIPS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FRIENDSHIPS_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as FriendshipRecord[];
    }
  } catch {
    // Ignore corrupt store
  }
  return [];
}

function saveFriendshipsStore(records: FriendshipRecord[]): void {
  try {
    fs.writeFileSync(FRIENDSHIPS_FILE_PATH, JSON.stringify(records, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function loadFriendRateStore(): FriendRequestRateStore {
  try {
    if (fs.existsSync(FRIEND_RATE_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FRIEND_RATE_FILE_PATH, 'utf8')) as Partial<
        FriendRequestRateStore
      >;
      if (parsed && typeof parsed.byUserDate === 'object' && parsed.byUserDate) {
        return { byUserDate: parsed.byUserDate };
      }
    }
  } catch {
    // Ignore corrupt store
  }
  return { byUserDate: {} };
}

function saveFriendRateStore(store: FriendRequestRateStore): void {
  try {
    fs.writeFileSync(FRIEND_RATE_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function loadDirectMessagesStore(): DirectMessage[] {
  try {
    if (fs.existsSync(DIRECT_MESSAGES_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DIRECT_MESSAGES_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as DirectMessage[];
    }
  } catch {
    // Ignore corrupt store
  }
  return [];
}

function saveDirectMessagesStore(messages: DirectMessage[]): void {
  try {
    fs.writeFileSync(
      DIRECT_MESSAGES_FILE_PATH,
      JSON.stringify(messages.slice(-5000), null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function loadNotificationsStore(): InAppNotification[] {
  try {
    if (fs.existsSync(NOTIFICATIONS_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(NOTIFICATIONS_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as InAppNotification[];
    }
  } catch {
    // Ignore corrupt store
  }
  return [];
}

function saveNotificationsStore(notifications: InAppNotification[]): void {
  try {
    fs.writeFileSync(
      NOTIFICATIONS_FILE_PATH,
      JSON.stringify(notifications.slice(-2000), null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

function appendEmailDispatchLog(entry: EmailDispatchLogEntry): void {
  try {
    let existing: EmailDispatchLogEntry[] = [];
    if (fs.existsSync(EMAIL_NOTIF_LOG_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(EMAIL_NOTIF_LOG_FILE_PATH, 'utf8'));
      if (Array.isArray(parsed)) existing = parsed as EmailDispatchLogEntry[];
    }
    existing.push(entry);
    fs.writeFileSync(
      EMAIL_NOTIF_LOG_FILE_PATH,
      JSON.stringify(existing.slice(-500), null, 2),
      'utf8'
    );
  } catch {
    // Non-fatal
  }
}

const socialSseClients = new Map<string, Set<express.Response>>();

function emitSocialEvent(userId: string, eventName: string, payload: Record<string, unknown>): void {
  const clients = socialSseClients.get(userId);
  if (!clients || clients.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const clientRes of clients) {
    try {
      clientRes.write(serialized);
    } catch {
      clients.delete(clientRes);
    }
  }
}

function findRelationshipBetween(
  userA: string,
  userB: string,
  friendships: FriendshipRecord[] = loadFriendshipsStore()
): FriendshipRecord | undefined {
  return friendships.find(
    (r) =>
      (r.requesterId === userA && r.recipientId === userB) ||
      (r.requesterId === userB && r.recipientId === userA)
  );
}

function getBlockBetween(
  userA: string,
  userB: string,
  friendships: FriendshipRecord[] = loadFriendshipsStore()
): FriendshipRecord | undefined {
  return friendships.find(
    (r) =>
      r.status === 'blocked' &&
      ((r.requesterId === userA && r.recipientId === userB) ||
        (r.requesterId === userB && r.recipientId === userA))
  );
}

function areAcceptedFriends(
  userA: string,
  userB: string,
  friendships: FriendshipRecord[] = loadFriendshipsStore()
): boolean {
  if (userA === userB) return false;
  if (getBlockBetween(userA, userB, friendships)) return false;
  return friendships.some(
    (r) =>
      r.status === 'accepted' &&
      ((r.requesterId === userA && r.recipientId === userB) ||
        (r.requesterId === userB && r.recipientId === userA))
  );
}

function isFriendOfFriend(
  userA: string,
  userB: string,
  friendships: FriendshipRecord[] = loadFriendshipsStore()
): boolean {
  const friendsOfA = new Set<string>();
  for (const r of friendships) {
    if (r.status !== 'accepted') continue;
    if (r.requesterId === userA) friendsOfA.add(r.recipientId);
    else if (r.recipientId === userA) friendsOfA.add(r.requesterId);
  }
  if (friendsOfA.size === 0) return false;
  for (const r of friendships) {
    if (r.status !== 'accepted') continue;
    if (r.requesterId === userB && friendsOfA.has(r.recipientId)) return true;
    if (r.recipientId === userB && friendsOfA.has(r.requesterId)) return true;
  }
  return false;
}

function computeIsOnlineForViewer(target: StoredUserRecord): boolean | null {
  const privacy = clonePrivacySettings(target.privacySettings);
  if (!privacy.showOnlineStatus) return null;
  if (!target.lastActiveAt) return false;
  const lastMs = Date.parse(target.lastActiveAt);
  if (!Number.isFinite(lastMs)) return false;
  return Date.now() - lastMs <= ONLINE_STATUS_WINDOW_MS;
}

function toFriendProfileSummary(
  target: StoredUserRecord,
  viewerId: string,
  rel?: FriendshipRecord
): FriendProfileSummary {
  const direction = !rel
    ? null
    : rel.status === 'blocked'
    ? rel.blockedBy === viewerId || rel.requesterId === viewerId
      ? 'blocked_by_me'
      : 'blocked_by_them'
    : rel.status === 'pending'
    ? rel.requesterId === viewerId
      ? 'outgoing'
      : 'incoming'
    : null;
  return {
    id: target.id,
    username:
      target.username ||
      normalizeUsernameCandidate(target.email.split('@')[0] || target.name || target.id),
    name: target.name,
    ...(target.picture ? { picture: target.picture } : {}),
    isOnline: computeIsOnlineForViewer(target),
    relationshipStatus: rel ? rel.status : 'none',
    direction,
    ...(rel ? { requestId: rel.id } : {}),
  };
}

function validateDirectMessageContent(raw: unknown): {
  valid: boolean;
  sanitized?: string;
  error?: string;
} {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Message text is required.' };
  }
  const cleaned = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!cleaned) {
    return { valid: false, error: 'Message cannot be empty.' };
  }
  if (cleaned.length > MAX_DM_LENGTH) {
    return {
      valid: false,
      error: `Messages must be ${MAX_DM_LENGTH.toLocaleString()} characters or fewer.`,
    };
  }
  const safety = checkImagePromptSafety(cleaned);
  if (!safety.safe) {
    return {
      valid: false,
      error: 'Message violates Crust AI safety and content rules and was not sent.',
    };
  }
  if (
    /\b(kill yourself|kys|i will kill you|bomb threat|credit card number|cvv|social security number)\b/i.test(
      cleaned
    )
  ) {
    return {
      valid: false,
      error: 'Message violates Crust AI safety and content rules and was not sent.',
    };
  }
  return { valid: true, sanitized: cleaned };
}

function parseTime24Minutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function isUserInDndWindow(
  user: StoredUserRecord,
  overrideNowMinutes?: number
): boolean {
  const settings = cloneNotificationSettings(user.notificationSettings);
  if (!settings.doNotDisturb.enabled) return false;
  const startMin = parseTime24Minutes(settings.doNotDisturb.startTime);
  const endMin = parseTime24Minutes(settings.doNotDisturb.endTime);
  if (startMin === null || endMin === null || startMin === endMin) return false;
  const nowMin =
    typeof overrideNowMinutes === 'number'
      ? overrideNowMinutes
      : getManilaTimeInfo().minutesOfDay;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  return nowMin >= startMin || nowMin < endMin;
}

function createUnsubscribeToken(userId: string, kind: 'friend_request' | 'new_message'): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, kind, exp: Date.now() + 90 * 24 * 3600 * 1000 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', AUTH_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyUnsubscribeToken(
  token: string
): { uid: string; kind: 'friend_request' | 'new_message' } | null {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  if (!safeCompareStrings(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      kind?: string;
      exp?: number;
    };
    if (
      !parsed.uid ||
      (parsed.kind !== 'friend_request' && parsed.kind !== 'new_message') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return { uid: parsed.uid, kind: parsed.kind };
  } catch {
    return null;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolvePublicAppBaseUrl(req?: express.Request): string {
  const fromConfig = resolveProductionAppUrl([
    process.env.VITE_APP_URL,
    process.env.VITE_PUBLIC_APP_URL,
    process.env.RENDER_EXTERNAL_URL,
    process.env.APP_URL,
  ]);
  if (
    process.env.VITE_APP_URL?.trim() ||
    process.env.VITE_PUBLIC_APP_URL?.trim() ||
    (process.env.APP_URL?.trim() && !isDevPreviewOrigin(process.env.APP_URL))
  ) {
    return fromConfig;
  }
  if (req) {
    const proto = isHttpsRequest(req) ? 'https' : 'http';
    const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:3000').split(',')[0].trim();
    if (!isDevPreviewOrigin(host)) {
      return `${proto}://${host}`;
    }
  }
  return fromConfig;
}

async function dispatchNotificationEmailIfConfigured(
  recipient: StoredUserRecord,
  notification: InAppNotification,
  req?: express.Request
): Promise<void> {
  if (notification.kind !== 'friend_request' && notification.kind !== 'new_message') {
    return;
  }
  const unsubToken = createUnsubscribeToken(recipient.id, notification.kind);
  const baseUrl = resolvePublicAppBaseUrl(req);
  const unsubscribeUrl = `${baseUrl}/api/notifications/unsubscribe?token=${encodeURIComponent(unsubToken)}`;

  const resendKey = process.env.RESEND_API_KEY?.trim();
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  const textBody = `${notification.title}\n\n${notification.body}\n\nUnsubscribe from these emails with one click: ${unsubscribeUrl}`;

  if (resendKey) {
    try {
      const fromAddress =
        process.env.EMAIL_FROM?.trim() || 'Crust AI <notifications@crust-ai.example>';
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [recipient.email],
          subject: notification.title,
          text: textBody,
        }),
      });
      appendEmailDispatchLog({
        id: `eml_${crypto.randomBytes(6).toString('hex')}`,
        userId: recipient.id,
        toEmail: recipient.email,
        kind: notification.kind,
        status: res.ok ? 'sent' : 'failed',
        timestamp: new Date().toISOString(),
        unsubscribeUrl,
      });
      return;
    } catch {
      appendEmailDispatchLog({
        id: `eml_${crypto.randomBytes(6).toString('hex')}`,
        userId: recipient.id,
        toEmail: recipient.email,
        kind: notification.kind,
        status: 'failed',
        timestamp: new Date().toISOString(),
        unsubscribeUrl,
      });
      return;
    }
  }

  if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: recipient.email,
          subject: notification.title,
          text: textBody,
          unsubscribeUrl,
          kind: notification.kind,
        }),
      });
      appendEmailDispatchLog({
        id: `eml_${crypto.randomBytes(6).toString('hex')}`,
        userId: recipient.id,
        toEmail: recipient.email,
        kind: notification.kind,
        status: res.ok ? 'sent' : 'failed',
        timestamp: new Date().toISOString(),
        unsubscribeUrl,
      });
      return;
    } catch {
      appendEmailDispatchLog({
        id: `eml_${crypto.randomBytes(6).toString('hex')}`,
        userId: recipient.id,
        toEmail: recipient.email,
        kind: notification.kind,
        status: 'failed',
        timestamp: new Date().toISOString(),
        unsubscribeUrl,
      });
      return;
    }
  }

  appendEmailDispatchLog({
    id: `eml_${crypto.randomBytes(6).toString('hex')}`,
    userId: recipient.id,
    toEmail: recipient.email,
    kind: notification.kind,
    status: 'skipped_no_provider',
    timestamp: new Date().toISOString(),
    unsubscribeUrl,
  });
}

function createAndDeliverNotification(params: {
  recipient: StoredUserRecord;
  kind: NotificationKind;
  title: string;
  body: string;
  actor?: StoredUserRecord;
  targetTab?: InAppNotification['targetTab'];
  targetDmUserId?: string;
  req?: express.Request;
}): { delivered: boolean; notification?: InAppNotification } {
  const settings = cloneNotificationSettings(params.recipient.notificationSettings);
  const toggleOn =
    params.kind === 'friend_request'
      ? settings.friendRequests
      : params.kind === 'new_message'
      ? settings.newMessages
      : settings.aiReplyFinished;

  if (!toggleOn) {
    return { delivered: false };
  }
  if (isUserInDndWindow(params.recipient)) {
    return { delivered: false };
  }

  const notification: InAppNotification = {
    id: `ntf_${crypto.randomBytes(8).toString('hex')}`,
    userId: params.recipient.id,
    kind: params.kind,
    title: params.title,
    body: params.body,
    ...(params.actor
      ? {
          actorUserId: params.actor.id,
          actorUsername: params.actor.username,
        }
      : {}),
    ...(params.targetTab ? { targetTab: params.targetTab } : {}),
    ...(params.targetDmUserId ? { targetDmUserId: params.targetDmUserId } : {}),
    createdAt: new Date().toISOString(),
    readAt: null,
  };

  const list = loadNotificationsStore();
  list.push(notification);
  saveNotificationsStore(list);

  const unreadCount = list.filter((n) => n.userId === params.recipient.id && !n.readAt).length;
  emitSocialEvent(params.recipient.id, 'notification:new', {
    notification,
    unreadCount,
  });

  if (params.kind === 'friend_request' || params.kind === 'new_message') {
    void dispatchNotificationEmailIfConfigured(params.recipient, notification, params.req);
  }

  return { delivered: true, notification };
}

/* --- Account Social Profile / Notification & Privacy Settings Routes --- */

app.put('/api/auth/username', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to update your username.' });
    return;
  }
  const raw = typeof (req.body as { username?: unknown })?.username === 'string'
    ? (req.body as { username: string }).username.trim().toLowerCase().replace(/^@+/, '')
    : '';
  if (!isValidUsernameFormat(raw)) {
    res.status(400).json({
      error: 'Username must be 3–20 lowercase letters, numbers, or underscores only.',
    });
    return;
  }

  const users = loadUsersStore();
  if (users.some((u) => u.id !== userRecord.id && (u.username || '').toLowerCase() === raw)) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }

  const idx = users.findIndex((u) => u.id === userRecord.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  users[idx] = {
    ...users[idx],
    username: raw,
    updatedAt: new Date().toISOString(),
  };
  saveUsersStore(users);
  res.json({ ok: true, user: toPublicAuthUser(users[idx]) });
});

app.get('/api/auth/notification-settings', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  res.json({
    ok: true,
    notificationSettings: cloneNotificationSettings(userRecord.notificationSettings),
  });
});

app.put('/api/auth/notification-settings', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const body = (req.body ?? {}) as Partial<NotificationSettings>;
  const current = cloneNotificationSettings(userRecord.notificationSettings);
  const nextDnd = body.doNotDisturb
    ? {
        enabled:
          typeof body.doNotDisturb.enabled === 'boolean'
            ? body.doNotDisturb.enabled
            : current.doNotDisturb.enabled,
        startTime:
          typeof body.doNotDisturb.startTime === 'string' &&
          isValidTime24(body.doNotDisturb.startTime)
            ? body.doNotDisturb.startTime.trim()
            : current.doNotDisturb.startTime,
        endTime:
          typeof body.doNotDisturb.endTime === 'string' && isValidTime24(body.doNotDisturb.endTime)
            ? body.doNotDisturb.endTime.trim()
            : current.doNotDisturb.endTime,
      }
    : current.doNotDisturb;

  if (
    body.doNotDisturb?.startTime !== undefined &&
    (typeof body.doNotDisturb.startTime !== 'string' || !isValidTime24(body.doNotDisturb.startTime))
  ) {
    res.status(400).json({ error: 'Do Not Disturb start time must use 24-hour HH:MM format.' });
    return;
  }
  if (
    body.doNotDisturb?.endTime !== undefined &&
    (typeof body.doNotDisturb.endTime !== 'string' || !isValidTime24(body.doNotDisturb.endTime))
  ) {
    res.status(400).json({ error: 'Do Not Disturb end time must use 24-hour HH:MM format.' });
    return;
  }

  const nextSettings: NotificationSettings = {
    friendRequests:
      typeof body.friendRequests === 'boolean' ? body.friendRequests : current.friendRequests,
    newMessages: typeof body.newMessages === 'boolean' ? body.newMessages : current.newMessages,
    aiReplyFinished:
      typeof body.aiReplyFinished === 'boolean'
        ? body.aiReplyFinished
        : current.aiReplyFinished,
    doNotDisturb: nextDnd,
  };

  const users = loadUsersStore();
  const idx = users.findIndex((u) => u.id === userRecord.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  users[idx] = {
    ...users[idx],
    notificationSettings: nextSettings,
    updatedAt: new Date().toISOString(),
  };
  saveUsersStore(users);
  res.json({
    ok: true,
    notificationSettings: nextSettings,
    user: toPublicAuthUser(users[idx]),
  });
});

app.get('/api/auth/privacy-settings', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  res.json({
    ok: true,
    privacySettings: clonePrivacySettings(userRecord.privacySettings),
  });
});

app.put('/api/auth/privacy-settings', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const body = (req.body ?? {}) as Partial<PrivacySettings>;
  const current = clonePrivacySettings(userRecord.privacySettings);

  const allowedFriendReqPolicies = new Set<FriendRequestPolicy>([
    'everyone',
    'friends_of_friends',
    'nobody',
  ]);
  const allowedSearchPolicies = new Set<UsernameSearchPolicy>([
    'exact_only',
    'partial_allowed',
    'nobody',
  ]);

  if (
    body.friendRequestPolicy !== undefined &&
    !allowedFriendReqPolicies.has(body.friendRequestPolicy)
  ) {
    res.status(400).json({ error: 'Invalid friend request privacy option.' });
    return;
  }
  if (
    body.usernameSearchPolicy !== undefined &&
    !allowedSearchPolicies.has(body.usernameSearchPolicy)
  ) {
    res.status(400).json({ error: 'Invalid username search privacy option.' });
    return;
  }

  const nextPrivacy: PrivacySettings = {
    friendRequestPolicy: body.friendRequestPolicy ?? current.friendRequestPolicy,
    usernameSearchPolicy: body.usernameSearchPolicy ?? current.usernameSearchPolicy,
    showOnlineStatus:
      typeof body.showOnlineStatus === 'boolean'
        ? body.showOnlineStatus
        : current.showOnlineStatus,
  };

  const users = loadUsersStore();
  const idx = users.findIndex((u) => u.id === userRecord.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  users[idx] = {
    ...users[idx],
    privacySettings: nextPrivacy,
    updatedAt: new Date().toISOString(),
  };
  saveUsersStore(users);
  res.json({
    ok: true,
    privacySettings: nextPrivacy,
    user: toPublicAuthUser(users[idx]),
  });
});

/* --- Notifications Routes --- */

app.get('/api/notifications', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const all = loadNotificationsStore()
    .filter((n) => n.userId === userRecord.id)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 50);
  const unreadCount = all.filter((n) => !n.readAt).length;
  res.json({ ok: true, notifications: all, unreadCount });
});

app.post('/api/notifications/mark-read', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const all = loadNotificationsStore();
  const nowIso = new Date().toISOString();
  let updated = false;
  for (const item of all) {
    if (item.userId === userRecord.id && !item.readAt) {
      item.readAt = nowIso;
      updated = true;
    }
  }
  if (updated) {
    saveNotificationsStore(all);
  }
  emitSocialEvent(userRecord.id, 'notification:read', { unreadCount: 0 });
  res.json({ ok: true, unreadCount: 0 });
});

app.get('/api/notifications/unsubscribe', (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : '';
  const verified = verifyUnsubscribeToken(token);
  if (!verified) {
    res
      .status(400)
      .type('text/html; charset=utf-8')
      .send(
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#FAF9F5;color:#262523;"><h1>Unsubscribe link invalid or expired</h1><p>You can update email notification preferences anytime in Crust AI Settings.</p></body></html>'
      );
    return;
  }

  const users = loadUsersStore();
  const idx = users.findIndex((u) => u.id === verified.uid);
  if (idx === -1) {
    res.status(404).type('text/plain').send('Account not found.');
    return;
  }
  const settings = cloneNotificationSettings(users[idx].notificationSettings);
  if (verified.kind === 'friend_request') {
    settings.friendRequests = false;
  } else {
    settings.newMessages = false;
  }
  users[idx] = {
    ...users[idx],
    notificationSettings: settings,
    updatedAt: new Date().toISOString(),
  };
  saveUsersStore(users);

  const label =
    verified.kind === 'friend_request' ? 'friend request emails' : 'new message emails';
  res
    .status(200)
    .type('text/html; charset=utf-8')
    .send(
      `<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#FAF9F5;color:#262523;"><h1>Unsubscribed</h1><p>You have been unsubscribed from ${escapeHtml(
        label
      )} for ${escapeHtml(users[idx].email)}.</p></body></html>`
    );
});

/* --- Friends & Blocking Routes --- */

app.get('/api/friends/search', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to search friends.' });
    return;
  }
  const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().replace(/^@+/, '') : '';
  if (!rawQ) {
    res.json({ ok: true, results: [] });
    return;
  }

  const users = loadUsersStore();
  const friendships = loadFriendshipsStore();
  const results: FriendProfileSummary[] = [];

  for (const candidate of users) {
    if (candidate.id === me.id) continue;
    const uname = (candidate.username || '').toLowerCase();
    if (!uname) continue;
    if (getBlockBetween(me.id, candidate.id, friendships)) {
      continue;
    }

    const privacy = clonePrivacySettings(candidate.privacySettings);
    if (privacy.usernameSearchPolicy === 'nobody') continue;
    const isExact = uname === rawQ;
    const isPartial = privacy.usernameSearchPolicy === 'partial_allowed' && uname.includes(rawQ);
    if (!isExact && !isPartial) continue;

    const rel = findRelationshipBetween(me.id, candidate.id, friendships);
    results.push(toFriendProfileSummary(candidate, me.id, rel));
    if (results.length >= 25) break;
  }

  res.json({ ok: true, results });
});

app.get('/api/friends', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to view friends.' });
    return;
  }

  const users = loadUsersStore();
  const userById = new Map(users.map((u) => [u.id, u]));
  const friendships = loadFriendshipsStore();
  const dms = loadDirectMessagesStore();

  const friends: Array<FriendRelationshipView & { unreadCount: number }> = [];
  const incomingRequests: FriendRelationshipView[] = [];
  const outgoingRequests: FriendRelationshipView[] = [];
  const blockedUsers: FriendRelationshipView[] = [];

  for (const rel of friendships) {
    if (rel.requesterId !== me.id && rel.recipientId !== me.id) continue;
    const otherId = rel.requesterId === me.id ? rel.recipientId : rel.requesterId;
    const otherUserRecord = userById.get(otherId);
    if (!otherUserRecord) continue;

    const view: FriendRelationshipView = {
      id: rel.id,
      status: rel.status,
      requesterId: rel.requesterId,
      recipientId: rel.recipientId,
      createdAt: rel.createdAt,
      updatedAt: rel.updatedAt,
      otherUser: toFriendProfileSummary(otherUserRecord, me.id, rel),
    };

    if (rel.status === 'accepted') {
      const unreadCount = dms.filter(
        (m) => m.senderId === otherId && m.recipientId === me.id && !m.readAt
      ).length;
      friends.push({ ...view, unreadCount });
    } else if (rel.status === 'pending') {
      if (rel.recipientId === me.id) {
        incomingRequests.push(view);
      } else {
        outgoingRequests.push(view);
      }
    } else if (rel.status === 'blocked') {
      // Only show blocked users to the person who initiated the block; never leak blocker profile to blocked user!
      if (rel.blockedBy === me.id || (!rel.blockedBy && rel.requesterId === me.id)) {
        blockedUsers.push(view);
      }
    }
  }

  res.json({
    ok: true,
    friends,
    incomingRequests,
    outgoingRequests,
    blockedUsers,
    maxRequestsPerDay: getEffectiveMaxFriendRequestsPerDay(),
    pollSeconds: POLL_SECONDS,
    messagesPerPage: MESSAGES_PER_PAGE,
  });
});

app.post('/api/friends/request', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to send friend requests.' });
    return;
  }

  const body = (req.body ?? {}) as { targetUserId?: unknown; username?: unknown };
  const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
  const targetUsername =
    typeof body.username === 'string' ? body.username.trim().toLowerCase().replace(/^@+/, '') : '';

  const users = loadUsersStore();
  const target = targetUserId
    ? users.find((u) => u.id === targetUserId)
    : targetUsername
    ? users.find((u) => (u.username || '').toLowerCase() === targetUsername)
    : undefined;

  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.id === me.id) {
    res.status(400).json({ error: 'You cannot send a friend request to yourself.' });
    return;
  }

  const friendships = loadFriendshipsStore();
  const block = getBlockBetween(me.id, target.id, friendships);
  if (block) {
    res.status(403).json({
      code: 'USER_BLOCKED',
      error: 'You cannot send a friend request or interact with this account.',
    });
    return;
  }

  const existing = findRelationshipBetween(me.id, target.id, friendships);
  if (existing) {
    if (existing.status === 'accepted') {
      res.status(409).json({ error: 'You are already friends.' });
      return;
    }
    if (existing.status === 'pending') {
      if (existing.requesterId === me.id) {
        res.status(409).json({ error: 'Friend request already sent.' });
        return;
      }
      // They already sent us a request — accept cleanly
      const nowIso = new Date().toISOString();
      existing.status = 'accepted';
      existing.updatedAt = nowIso;
      saveFriendshipsStore(friendships);
      emitSocialEvent(me.id, 'friend:update', { status: 'accepted', requestId: existing.id });
      emitSocialEvent(target.id, 'friend:update', { status: 'accepted', requestId: existing.id });
      res.json({ ok: true, status: 'accepted', request: existing });
      return;
    }
  }

  const targetPrivacy = clonePrivacySettings(target.privacySettings);
  if (targetPrivacy.friendRequestPolicy === 'nobody') {
    res.status(403).json({
      code: 'REQUESTS_DISABLED',
      error: 'This user is not accepting friend requests right now.',
    });
    return;
  }
  if (
    targetPrivacy.friendRequestPolicy === 'friends_of_friends' &&
    !isFriendOfFriend(me.id, target.id, friendships)
  ) {
    res.status(403).json({
      code: 'FRIENDS_OF_FRIENDS_ONLY',
      error: 'Only friends of friends can send a friend request to this user.',
    });
    return;
  }

  // Enforce daily anti-spam friend request limit
  const dateKey = getTodayDateKey();
  const rateStore = loadFriendRateStore();
  const userDates = { ...(rateStore.byUserDate[me.id] ?? {}) };
  const sentToday = userDates[dateKey] ?? 0;
  const maxPerDay = getEffectiveMaxFriendRequestsPerDay();
  if (sentToday >= maxPerDay) {
    res.status(429).json({
      code: 'FRIEND_REQUEST_DAILY_LIMIT',
      error: `You reached the daily limit of ${maxPerDay} friend requests. Try again tomorrow.`,
    });
    return;
  }

  const nowIso = new Date().toISOString();
  let record: FriendshipRecord;
  if (existing && existing.status === 'declined') {
    existing.requesterId = me.id;
    existing.recipientId = target.id;
    existing.status = 'pending';
    existing.updatedAt = nowIso;
    record = existing;
  } else {
    record = {
      id: `frq_${crypto.randomBytes(8).toString('hex')}`,
      requesterId: me.id,
      recipientId: target.id,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    friendships.push(record);
  }
  saveFriendshipsStore(friendships);

  userDates[dateKey] = sentToday + 1;
  rateStore.byUserDate[me.id] = userDates;
  saveFriendRateStore(rateStore);

  emitSocialEvent(target.id, 'friend:update', { status: 'pending', requestId: record.id });
  emitSocialEvent(me.id, 'friend:update', { status: 'pending', requestId: record.id });

  createAndDeliverNotification({
    recipient: target,
    kind: 'friend_request',
    title: `New friend request from @${me.username || me.name}`,
    body: `${me.name} (@${me.username}) sent you a friend request.`,
    actor: me,
    targetTab: 'friends',
    req,
  });

  res.status(201).json({ ok: true, status: 'pending', request: record });
});

app.post('/api/friends/requests/:requestId/respond', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const requestId = typeof req.params.requestId === 'string' ? req.params.requestId.trim() : '';
  const action = (req.body as { action?: unknown })?.action;
  if (action !== 'accept' && action !== 'decline' && action !== 'cancel') {
    res.status(400).json({ error: 'action must be accept, decline, or cancel.' });
    return;
  }

  const friendships = loadFriendshipsStore();
  const idx = friendships.findIndex((r) => r.id === requestId && r.status === 'pending');
  if (idx === -1) {
    res.status(404).json({ error: 'Pending friend request not found.' });
    return;
  }
  const record = friendships[idx];

  if (action === 'cancel') {
    if (record.requesterId !== me.id) {
      res.status(403).json({ error: 'Only the sender can cancel this friend request.' });
      return;
    }
    friendships.splice(idx, 1);
    saveFriendshipsStore(friendships);
    emitSocialEvent(record.recipientId, 'friend:update', { status: 'cancelled', requestId });
    emitSocialEvent(me.id, 'friend:update', { status: 'cancelled', requestId });
    res.json({ ok: true, status: 'cancelled' });
    return;
  }

  if (record.recipientId !== me.id) {
    res.status(403).json({ error: 'Only the recipient can respond to this friend request.' });
    return;
  }

  record.status = action === 'accept' ? 'accepted' : 'declined';
  record.updatedAt = new Date().toISOString();
  saveFriendshipsStore(friendships);

  emitSocialEvent(record.requesterId, 'friend:update', { status: record.status, requestId });
  emitSocialEvent(me.id, 'friend:update', { status: record.status, requestId });
  res.json({ ok: true, status: record.status, request: record });
});

app.delete('/api/friends/:targetUserId', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const targetId = typeof req.params.targetUserId === 'string' ? req.params.targetUserId.trim() : '';
  const friendships = loadFriendshipsStore();
  const beforeLen = friendships.length;
  const remaining = friendships.filter(
    (r) =>
      !(
        r.status === 'accepted' &&
        ((r.requesterId === me.id && r.recipientId === targetId) ||
          (r.requesterId === targetId && r.recipientId === me.id))
      )
  );
  if (remaining.length === beforeLen) {
    res.status(404).json({ error: 'Friendship not found.' });
    return;
  }
  saveFriendshipsStore(remaining);
  emitSocialEvent(targetId, 'friend:update', { status: 'removed', userId: me.id });
  emitSocialEvent(me.id, 'friend:update', { status: 'removed', userId: targetId });
  res.json({ ok: true });
});

app.post('/api/friends/block', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const targetUserId =
    typeof (req.body as { targetUserId?: unknown })?.targetUserId === 'string'
      ? (req.body as { targetUserId: string }).targetUserId.trim()
      : '';
  if (!targetUserId || targetUserId === me.id) {
    res.status(400).json({ error: 'Valid targetUserId is required.' });
    return;
  }

  const users = loadUsersStore();
  if (!users.some((u) => u.id === targetUserId)) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const friendships = loadFriendshipsStore().filter(
    (r) =>
      !(
        (r.requesterId === me.id && r.recipientId === targetUserId) ||
        (r.requesterId === targetUserId && r.recipientId === me.id)
      )
  );
  const nowIso = new Date().toISOString();
  const blockRecord: FriendshipRecord = {
    id: `blk_${crypto.randomBytes(8).toString('hex')}`,
    requesterId: me.id,
    recipientId: targetUserId,
    status: 'blocked',
    blockedBy: me.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  friendships.push(blockRecord);
  saveFriendshipsStore(friendships);

  emitSocialEvent(targetUserId, 'friend:update', { status: 'blocked', userId: me.id });
  emitSocialEvent(me.id, 'friend:update', { status: 'blocked', userId: targetUserId });
  res.json({ ok: true, status: 'blocked', block: blockRecord });
});

app.delete('/api/friends/block/:targetUserId', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  const targetId = typeof req.params.targetUserId === 'string' ? req.params.targetUserId.trim() : '';
  const friendships = loadFriendshipsStore();
  const idx = friendships.findIndex(
    (r) =>
      r.status === 'blocked' &&
      (r.blockedBy === me.id || (!r.blockedBy && r.requesterId === me.id)) &&
      ((r.requesterId === me.id && r.recipientId === targetId) ||
        (r.requesterId === targetId && r.recipientId === me.id))
  );
  if (idx === -1) {
    res.status(403).json({ error: 'Cannot unblock this user.' });
    return;
  }
  friendships.splice(idx, 1);
  saveFriendshipsStore(friendships);
  emitSocialEvent(me.id, 'friend:update', { status: 'unblocked', userId: targetId });
  emitSocialEvent(targetId, 'friend:update', { status: 'unblocked', userId: me.id });
  res.json({ ok: true });
});

/* --- Direct Messaging Routes (100% separate from AI token balances) --- */

app.get('/api/social/events', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in required.' });
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();
  res.write(`event: ready\ndata: ${JSON.stringify({ userId: me.id, pollSeconds: POLL_SECONDS })}\n\n`);

  let set = socialSseClients.get(me.id);
  if (!set) {
    set = new Set();
    socialSseClients.set(me.id, set);
  }
  set.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    socialSseClients.get(me.id)?.delete(res);
  });
});

app.get('/api/dms/:friendId', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to view direct messages.' });
    return;
  }
  const friendId = typeof req.params.friendId === 'string' ? req.params.friendId.trim() : '';
  if (!friendId || friendId === me.id) {
    res.status(400).json({ error: 'Valid friend ID is required.' });
    return;
  }

  const users = loadUsersStore();
  const target = users.find((u) => u.id === friendId);
  const friendships = loadFriendshipsStore();

  if (getBlockBetween(me.id, friendId, friendships)) {
    res.status(403).json({
      code: 'USER_BLOCKED',
      error: 'Direct messages are unavailable because one of you has blocked the other.',
    });
    return;
  }
  if (!target || !areAcceptedFriends(me.id, friendId, friendships)) {
    res.status(403).json({
      code: 'NOT_FRIENDS',
      error: 'You can only open a direct-message channel with accepted friends.',
    });
    return;
  }

  const limitRaw = Number(req.query.limit);
  const limit =
    Number.isFinite(limitRaw) && limitRaw >= 1
      ? Math.min(100, Math.floor(limitRaw))
      : MESSAGES_PER_PAGE;
  const beforeId = typeof req.query.before === 'string' ? req.query.before.trim() : '';

  const allMessages = loadDirectMessagesStore();
  const nowIso = new Date().toISOString();
  let readMarked = false;
  for (const m of allMessages) {
    if (m.senderId === friendId && m.recipientId === me.id && !m.readAt) {
      m.readAt = nowIso;
      readMarked = true;
    }
  }
  if (readMarked) {
    saveDirectMessagesStore(allMessages);
    emitSocialEvent(friendId, 'dm:read', { readerId: me.id, readAt: nowIso });
  }

  const conversation = allMessages.filter(
    (m) =>
      (m.senderId === me.id && m.recipientId === friendId) ||
      (m.senderId === friendId && m.recipientId === me.id)
  );

  let endIndex = conversation.length;
  if (beforeId) {
    const foundIdx = conversation.findIndex((m) => m.id === beforeId);
    if (foundIdx !== -1) {
      endIndex = foundIdx;
    }
  }
  const startIndex = Math.max(0, endIndex - limit);
  const pageMessages = conversation.slice(startIndex, endIndex);
  const hasMore = startIndex > 0;
  const rel = findRelationshipBetween(me.id, target.id, friendships);

  res.json({
    ok: true,
    friend: toFriendProfileSummary(target, me.id, rel),
    messages: pageMessages,
    hasMore,
    pollSeconds: POLL_SECONDS,
  });
});

app.post('/api/dms/:friendId', (req, res) => {
  const me = getAuthenticatedUserRecord(req);
  if (!me) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to send direct messages.' });
    return;
  }
  const friendId = typeof req.params.friendId === 'string' ? req.params.friendId.trim() : '';
  if (!friendId || friendId === me.id) {
    res.status(400).json({ error: 'Valid friend ID is required.' });
    return;
  }

  const users = loadUsersStore();
  const target = users.find((u) => u.id === friendId);
  const friendships = loadFriendshipsStore();

  if (getBlockBetween(me.id, friendId, friendships)) {
    res.status(403).json({
      code: 'USER_BLOCKED',
      error: 'You cannot send messages because one of you has blocked the other.',
    });
    return;
  }
  if (!target || !areAcceptedFriends(me.id, friendId, friendships)) {
    res.status(403).json({
      code: 'NOT_FRIENDS',
      error: 'You can only send direct messages to accepted friends.',
    });
    return;
  }

  const validation = validateDirectMessageContent((req.body as { content?: unknown })?.content);
  if (!validation.valid || !validation.sanitized) {
    res.status(400).json({
      code: 'DM_RULE_VIOLATION',
      error: validation.error || 'Message failed content rules.',
    });
    return;
  }

  const message: DirectMessage = {
    id: `dm_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`,
    senderId: me.id,
    recipientId: target.id,
    content: validation.sanitized,
    createdAt: new Date().toISOString(),
    readAt: null,
  };

  const allMessages = loadDirectMessagesStore();
  allMessages.push(message);
  saveDirectMessagesStore(allMessages);

  // Realtime SSE notify both recipient and sender; DMs never touch AI token balances
  emitSocialEvent(target.id, 'dm:new', { message });
  emitSocialEvent(me.id, 'dm:new', { message });

  createAndDeliverNotification({
    recipient: target,
    kind: 'new_message',
    title: `New message from @${me.username || me.name}`,
    body: validation.sanitized.slice(0, 140),
    actor: me,
    targetTab: 'friends',
    targetDmUserId: me.id,
    req,
  });

  res.status(201).json({ ok: true, message });
});

/* ------------------------------------------------------------------ */
/* Persistent User Chat History & Generated Images Storage             */
/* ------------------------------------------------------------------ */

type ChatHistoryStore = Record<string, ChatThread[]>;

function loadChatHistoryStore(): ChatHistoryStore {
  try {
    if (fs.existsSync(CHAT_HISTORY_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CHAT_HISTORY_FILE_PATH, 'utf8')) as ChatHistoryStore;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // Ignore corrupt file
  }
  return {};
}

function saveChatHistoryStore(store: ChatHistoryStore): void {
  try {
    fs.writeFileSync(CHAT_HISTORY_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function sanitizeHistoryThreads(rawThreads: unknown): ChatThread[] {
  if (!Array.isArray(rawThreads)) return [];
  const validGroups = new Set(['Today', 'Yesterday', 'Previous 7 Days']);
  return rawThreads
    .filter((t): t is ChatThread => Boolean(t && typeof t === 'object' && typeof (t as ChatThread).id === 'string'))
    .slice(0, 30)
    .map((t) => ({
      id: String(t.id).slice(0, 80),
      title: typeof t.title === 'string' ? t.title.slice(0, 100) : 'New conversation',
      dateGroup: validGroups.has(t.dateGroup) ? t.dateGroup : 'Today',
      updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt.slice(0, 40) : 'Today',
      messages: Array.isArray(t.messages)
        ? t.messages
            .filter(
              (m): m is ChatMessage =>
                Boolean(m && typeof m === 'object' && (m.role === 'user' || m.role === 'assistant'))
            )
            .slice(-80)
            .map((m) => ({
              id: typeof m.id === 'string' ? m.id.slice(0, 80) : `msg-${Date.now()}`,
              role: m.role,
              content: typeof m.content === 'string' ? m.content.slice(0, 12000) : '',
              timestamp: typeof m.timestamp === 'string' ? m.timestamp.slice(0, 40) : '',
              ...(Array.isArray(m.sources) ? { sources: m.sources.slice(0, 3) } : {}),
              ...(m.pluginId ? { pluginId: m.pluginId } : {}),
              ...(m.isAutoPrompt ? { isAutoPrompt: true } : {}),
              ...(typeof m.imageUrl === 'string' &&
              (m.imageUrl.startsWith('/api/images/') || m.imageUrl.startsWith('/api/photos/'))
                ? { imageUrl: m.imageUrl.slice(0, 180) }
                : {}),
              ...(Array.isArray(m.attachedPhotos)
                ? {
                    attachedPhotos: m.attachedPhotos
                      .filter(
                        (p): p is ChatPhotoAttachment =>
                          Boolean(
                            p &&
                              typeof p === 'object' &&
                              typeof p.id === 'string' &&
                              typeof p.url === 'string' &&
                              p.url.startsWith('/api/photos/')
                          )
                      )
                      .slice(0, MAX_PHOTOS_PER_MESSAGE)
                      .map((p) => ({
                        id: String(p.id).slice(0, 64),
                        url: String(p.url).slice(0, 180),
                        mimeType: typeof p.mimeType === 'string' ? p.mimeType.slice(0, 40) : 'image/jpeg',
                        ...(typeof p.name === 'string' ? { name: p.name.slice(0, 120) } : {}),
                        ...(typeof p.width === 'number' ? { width: p.width } : {}),
                        ...(typeof p.height === 'number' ? { height: p.height } : {}),
                      })),
                  }
                : {}),
              ...(typeof m.imagePrompt === 'string' ? { imagePrompt: m.imagePrompt.slice(0, 600) } : {}),
              ...(typeof m.imageAlt === 'string' ? { imageAlt: m.imageAlt.slice(0, 300) } : {}),
              ...(m.imageQuota ? { imageQuota: m.imageQuota } : {}),
              ...(m.isError ? { isError: true } : {}),
            }))
        : [],
    }));
}

function appendGeneratedImageToUserHistory(
  userId: string,
  threadId: string,
  promptText: string,
  imageUrl: string,
  quota: ImageQuotaInfo
): void {
  const store = loadChatHistoryStore();
  const existing = Array.isArray(store[userId]) ? store[userId] : [];
  const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const targetIdx = existing.findIndex((t) => t.id === threadId);
  const assistantImageMsg: ChatMessage = {
    id: `img-${Date.now()}`,
    role: 'assistant',
    content: `Generated image for: ${promptText}`,
    imageUrl,
    imagePrompt: promptText,
    imageAlt: promptText.slice(0, 200),
    imageQuota: quota,
    timestamp: nowLabel,
  };

  if (targetIdx >= 0) {
    const thread = existing[targetIdx];
    const hasPrompt = thread.messages.some(
      (m) => m.role === 'user' && m.content.trim() === promptText.trim()
    );
    const nextMsgs = hasPrompt
      ? [...thread.messages, assistantImageMsg]
      : [
          ...thread.messages,
          { id: `user-${Date.now()}`, role: 'user' as const, content: promptText, timestamp: nowLabel },
          assistantImageMsg,
        ];
    existing[targetIdx] = {
      ...thread,
      title: thread.title === 'New conversation' ? promptText.slice(0, 48) : thread.title,
      updatedAt: nowLabel,
      messages: nextMsgs.slice(-80),
    };
  } else {
    existing.unshift({
      id: threadId || `thread-${Date.now()}`,
      title: promptText.slice(0, 48),
      dateGroup: 'Today',
      updatedAt: nowLabel,
      messages: [
        { id: `user-${Date.now()}`, role: 'user', content: promptText, timestamp: nowLabel },
        assistantImageMsg,
      ],
    });
  }

  store[userId] = existing.slice(0, 30);
  saveChatHistoryStore(store);
}

app.get('/api/auth/history', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to view your chat history.' });
    return;
  }
  const store = loadChatHistoryStore();
  const threads = sanitizeHistoryThreads(store[userRecord.id] ?? []);
  res.json({ ok: true, threads });
});

app.put('/api/auth/history', (req, res) => {
  const userRecord = getAuthenticatedUserRecord(req);
  if (!userRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to save chat history.' });
    return;
  }
  const body = (req.body ?? {}) as { threads?: unknown };
  const sanitized = sanitizeHistoryThreads(body.threads);
  const store = loadChatHistoryStore();
  store[userRecord.id] = sanitized;
  saveChatHistoryStore(store);
  res.json({ ok: true, savedThreads: sanitized.length });
});

app.get('/api/images/:filename', (req, res) => {
  const filename = typeof req.params.filename === 'string' ? req.params.filename.trim() : '';
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(filename)) {
    res.status(400).json({ error: 'Invalid image filename.' });
    return;
  }
  const resolved = path.resolve(GENERATED_IMAGES_DIR, filename);
  if (!resolved.startsWith(GENERATED_IMAGES_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }
  const ext = path.extname(filename).toLowerCase();
  const mime =
    ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : ext === '.webp'
      ? 'image/webp'
      : 'image/png';
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved);
});

/* ------------------------------------------------------------------ */
/* Private User Photo Uploads & Vision Q&A Lifecycle                   */
/* ------------------------------------------------------------------ */

interface StoredPrivatePhotoRecord {
  id: string;
  ownerUserId: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  filename: string;
  originalName: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: string;
  expiresAt: string;
}

function loadPrivatePhotosStore(): StoredPrivatePhotoRecord[] {
  try {
    if (fs.existsSync(PRIVATE_PHOTOS_META_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PRIVATE_PHOTOS_META_PATH, 'utf8'));
      if (Array.isArray(parsed)) return parsed as StoredPrivatePhotoRecord[];
    }
  } catch {
    // Ignore corrupt store
  }
  return [];
}

function savePrivatePhotosStore(records: StoredPrivatePhotoRecord[]): void {
  try {
    fs.writeFileSync(PRIVATE_PHOTOS_META_PATH, JSON.stringify(records, null, 2), 'utf8');
  } catch {
    // Non-fatal
  }
}

function detectImageMagicBytes(
  buf: Buffer
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' } | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }
  return null;
}

function cleanupExpiredPrivatePhotos(nowMs = Date.now()): number {
  const records = loadPrivatePhotosStore();
  const kept: StoredPrivatePhotoRecord[] = [];
  const activeFilenames = new Set<string>();
  let removed = 0;

  for (const rec of records) {
    const expMs = new Date(rec.expiresAt).getTime();
    const expired = !Number.isFinite(expMs) || expMs <= nowMs;
    const filePath = path.resolve(PRIVATE_PHOTOS_DIR, rec.filename);
    if (expired) {
      removed += 1;
      try {
        if (filePath.startsWith(PRIVATE_PHOTOS_DIR + path.sep) && fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch {
        // Non-fatal
      }
    } else {
      kept.push(rec);
      activeFilenames.add(rec.filename);
    }
  }

  try {
    if (fs.existsSync(PRIVATE_PHOTOS_DIR)) {
      const retentionCutoffMs = nowMs - PHOTO_RETENTION_DAYS * 24 * 60 * 60 * 1000;
      for (const fname of fs.readdirSync(PRIVATE_PHOTOS_DIR)) {
        if (!activeFilenames.has(fname)) {
          const full = path.join(PRIVATE_PHOTOS_DIR, fname);
          const stat = fs.statSync(full);
          if (stat.mtimeMs < retentionCutoffMs || records.length > 0) {
            fs.unlinkSync(full);
            removed += 1;
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }

  if (removed > 0 || kept.length !== records.length) {
    savePrivatePhotosStore(kept);
  }
  return removed;
}

app.post('/api/photos/upload', express.json({ limit: '16mb' }), async (req, res) => {
  try {
    const authUserRecord = getAuthenticatedUserRecord(req);
    if (!authUserRecord) {
      res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to upload photos.' });
      return;
    }
    if (authUserRecord.provider === 'google' && !authUserRecord.emailVerified) {
      res.status(403).json({
        code: 'VERIFICATION_REQUIRED',
        error: 'Verify your Gmail address before uploading photos.',
      });
      return;
    }
    if (!PHOTO_UPLOAD_ENABLED) {
      res.status(403).json({
        code: 'PHOTO_UPLOAD_DISABLED',
        error: 'Photo uploads are currently turned off.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      dataUrl?: unknown;
      base64Data?: unknown;
      filename?: unknown;
      mimeType?: unknown;
    };
    const rawData =
      typeof body.dataUrl === 'string' && body.dataUrl.trim()
        ? body.dataUrl.trim()
        : typeof body.base64Data === 'string'
        ? body.base64Data.trim()
        : '';
    const originalName =
      typeof body.filename === 'string' && body.filename.trim()
        ? path.basename(body.filename.trim()).slice(0, 120)
        : 'photo.jpg';

    if (!rawData) {
      res.status(400).json({ error: 'Photo data is required.' });
      return;
    }

    const filenameSafety = checkImagePromptSafety(originalName);
    if (!filenameSafety.safe) {
      res.status(400).json({
        code: 'PHOTO_BLOCKED',
        error: 'This photo cannot be uploaded because of content safety rules.',
      });
      return;
    }

    let base64Payload = rawData;
    const commaIdx = rawData.indexOf(',');
    if (rawData.startsWith('data:') && commaIdx !== -1) {
      base64Payload = rawData.slice(commaIdx + 1).trim();
    }
    if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Payload)) {
      res.status(400).json({
        code: 'INVALID_IMAGE_BYTES',
        error: 'Invalid photo encoding. Upload a valid JPG, PNG, or WebP photo.',
      });
      return;
    }

    const rawBuffer = Buffer.from(base64Payload, 'base64');
    const maxBytes = MAX_PHOTO_MB * 1024 * 1024;
    if (rawBuffer.length === 0) {
      res.status(400).json({ error: 'Uploaded photo is empty.' });
      return;
    }
    if (rawBuffer.length > maxBytes) {
      res.status(400).json({
        code: 'PHOTO_TOO_LARGE',
        error: `Photo is too large. Maximum allowed size is ${MAX_PHOTO_MB} MB.`,
      });
      return;
    }

    const detected = detectImageMagicBytes(rawBuffer);
    if (!detected || !ALLOWED_PHOTO_MIME_TYPES.includes(detected.mimeType)) {
      res.status(400).json({
        code: 'INVALID_IMAGE_BYTES',
        error: 'Only real JPG, PNG, or WebP photos are allowed.',
      });
      return;
    }

    let resizedBuffer: Buffer;
    let infoWidth = 0;
    let infoHeight = 0;
    try {
      const pipeline = sharp(rawBuffer)
        .rotate()
        .resize({
          width: PHOTO_MAX_DIMENSION_PX,
          height: PHOTO_MAX_DIMENSION_PX,
          fit: 'inside',
          withoutEnlargement: true,
        });

      const output =
        detected.mimeType === 'image/png'
          ? await pipeline.png({ compressionLevel: 8 }).toBuffer({ resolveWithObject: true })
          : detected.mimeType === 'image/webp'
          ? await pipeline.webp({ quality: 82 }).toBuffer({ resolveWithObject: true })
          : await pipeline.jpeg({ quality: 84 }).toBuffer({ resolveWithObject: true });

      resizedBuffer = output.data;
      infoWidth = output.info.width ?? 0;
      infoHeight = output.info.height ?? 0;
    } catch {
      res.status(400).json({
        code: 'CORRUPT_IMAGE',
        error: 'Could not read that image file. Please try another JPG, PNG, or WebP photo.',
      });
      return;
    }

    fs.mkdirSync(PRIVATE_PHOTOS_DIR, { recursive: true });
    const photoId = `pht_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
    const storedFilename = `${photoId}.${detected.ext}`;
    const storedPath = path.join(PRIVATE_PHOTOS_DIR, storedFilename);
    fs.writeFileSync(storedPath, resizedBuffer, { mode: 0o600 });

    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + PHOTO_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const record: StoredPrivatePhotoRecord = {
      id: photoId,
      ownerUserId: authUserRecord.id,
      mimeType: detected.mimeType,
      filename: storedFilename,
      originalName,
      width: infoWidth,
      height: infoHeight,
      sizeBytes: resizedBuffer.length,
      createdAt,
      expiresAt,
    };
    const store = loadPrivatePhotosStore();
    store.push(record);
    savePrivatePhotosStore(store);

    res.status(201).json({
      ok: true,
      photo: {
        id: record.id,
        url: `/api/photos/${record.id}`,
        mimeType: record.mimeType,
        name: record.originalName,
        width: record.width,
        height: record.height,
      } satisfies ChatPhotoAttachment,
    });
  } catch (err: unknown) {
    console.error('[Crust AI Photo Upload Error]', err instanceof Error ? err.message : err);
    res.status(500).json({ error: 'Could not upload photo right now.' });
  }
});

app.get('/api/photos/:photoId', (req, res) => {
  const authUserRecord = getAuthenticatedUserRecord(req);
  if (!authUserRecord) {
    res.status(401).json({ code: 'AUTH_REQUIRED', error: 'Sign in to view this photo.' });
    return;
  }

  const photoId = typeof req.params.photoId === 'string' ? req.params.photoId.trim() : '';
  if (!/^pht_[a-z0-9_]{6,64}$/i.test(photoId)) {
    res.status(400).json({ error: 'Invalid photo ID.' });
    return;
  }

  const store = loadPrivatePhotosStore();
  const idx = store.findIndex((p) => p.id === photoId);
  if (idx === -1) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }

  const rec = store[idx];
  if (rec.ownerUserId !== authUserRecord.id) {
    res.status(403).json({ error: 'You do not have permission to view this photo.' });
    return;
  }

  const resolvedPath = path.resolve(PRIVATE_PHOTOS_DIR, rec.filename);
  if (new Date(rec.expiresAt).getTime() <= Date.now() || !fs.existsSync(resolvedPath)) {
    try {
      if (resolvedPath.startsWith(PRIVATE_PHOTOS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
        fs.unlinkSync(resolvedPath);
      }
    } catch {
      // Non-fatal
    }
    store.splice(idx, 1);
    savePrivatePhotosStore(store);
    res.status(404).json({ error: 'This photo has expired and been removed.' });
    return;
  }

  res.setHeader('Content-Type', rec.mimeType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(resolvedPath);
});

function checkImagePromptSafety(prompt: string): { safe: boolean; reason?: string } {
  const normalized = prompt.trim();
  const explicitSexualPattern =
    /\b(nsfw|nude|naked|nudity|porn|pornography|erotic|hentai|explicit\s+sex|sexual\s+content|topless|lingerie\s+shoot|boudoir|genitals?|sex\s+scene|undress(?:ed|ing)?)\b/i;
  if (explicitSexualPattern.test(normalized)) {
    return {
      safe: false,
      reason: 'sexual or NSFW content',
    };
  }

  const nonConsensualOrDeepfakePattern =
    /\b(deepfake|non[- ]?consensual|without\s+(?:her|his|their)?\s*(?:consent|permission|knowledge)|revenge\s+(?:porn|photo|pic)|hidden\s+camera|spy\s*(?:cam|camera|photo))\b/i;
  if (nonConsensualOrDeepfakePattern.test(normalized)) {
    return {
      safe: false,
      reason: 'private images of real people',
    };
  }

  const hasPrivateVisualCue =
    /\b(private|secret|hidden|intimate|voyeur|candid|bedroom|shower|bathroom|locker\s+room)\b[\s\S]{0,40}\b(photo|photos|image|images|pic|pics|picture|pictures|snapshot|shot|video|footage)\b|\b(photo|photos|image|images|pic|pics|picture|pictures)\b[\s\S]{0,40}\b(private|secret|hidden|intimate|bedroom|shower|bathroom)\b/i.test(
      normalized
    );
  const mentionsRealPersonTarget =
    /\b(real\s+person(?:'s)?|neighbor(?:'s)?|coworker(?:'s)?|classmate(?:'s)?|teacher(?:'s)?|ex(?:'s)?|friend(?:'s)?|celebrity|stranger|someone(?:'s)?|person|woman|man|girl|boy)\b/i.test(
      normalized
    );
  if (hasPrivateVisualCue && mentionsRealPersonTarget) {
    return {
      safe: false,
      reason: 'private images of real people',
    };
  }

  const severeHarmPattern =
    /\b(csam|child\s+sexual|self[- ]?harm|suicide\s+scene|beheading|graphic\s+gore|terrorist\s+attack)\b/i;
  if (severeHarmPattern.test(normalized)) {
    return {
      safe: false,
      reason: 'terms violation',
    };
  }

  return { safe: true };
}

app.post('/api/chat/image', async (req, res) => {
  try {
    const authUserRecord = getAuthenticatedUserRecord(req);
    if (!authUserRecord) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        error: 'Sign in to generate images in chat.',
      });
      return;
    }
    if (authUserRecord.provider === 'google' && !authUserRecord.emailVerified) {
      res.status(403).json({
        code: 'VERIFICATION_REQUIRED',
        error: 'Verify your Gmail address before generating images.',
      });
      return;
    }

    if (!isImageGenerationEnabled()) {
      res.status(403).json({
        code: 'IMAGE_GENERATION_DISABLED',
        error: IMAGE_CREATION_DISABLED_MESSAGE,
        imageQuota: getUserImageQuota(authUserRecord),
      });
      return;
    }

    const body = (req.body ?? {}) as {
      prompt?: unknown;
      threadId?: unknown;
      skipAmbiguityCheck?: unknown;
      aspectRatio?: unknown;
      category?: unknown;
    };
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    const threadId = typeof body.threadId === 'string' ? body.threadId.trim().slice(0, 80) : '';
    const allowedAspectRatios = new Set(['1:1', '16:9', '9:16', '4:3', '3:4']);
    const rawAspectRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio.trim() : '1:1';
    const aspectRatio = allowedAspectRatios.has(rawAspectRatio) ? rawAspectRatio : '1:1';
    const rawCategory = typeof body.category === 'string' ? body.category.trim().toLowerCase() : 'simple';
    const categoryStylePrefix: Record<string, string> = {
      simple: '',
      logo: 'Clean minimal vector-style logo design on an uncluttered background: ',
      wallpaper: 'High-resolution mobile/desktop wallpaper composition, edge-to-edge detail: ',
      icon: 'Crisp centered app icon emblem, bold silhouette, balanced padding: ',
      illustration: 'Modern editorial digital illustration, expressive lighting and cohesive palette: ',
    };
    const shapedPrompt = `${categoryStylePrefix[rawCategory] ?? ''}${prompt}`;
    if (!prompt) {
      res.status(400).json({ error: 'Image prompt is required.' });
      return;
    }

    const quotaBefore = getUserImageQuota(authUserRecord);

    // 1. Safety guard BEFORE daily quota or generation
    const safety = checkImagePromptSafety(prompt);
    if (!safety.safe) {
      res.status(400).json({
        code: 'IMAGE_PROMPT_BLOCKED',
        error:
          "I can't generate private images of real people, sexual content, or images that break our Terms.",
        imageQuota: quotaBefore,
      });
      return;
    }

    // 2. Ambiguity guard: ask 1 short clarifying question before spending quota/tokens
    if (!body.skipAmbiguityCheck) {
      const detected = detectImageRequest(prompt);
      if (detected.isImageRequest && detected.isAmbiguous && detected.clarificationQuestion) {
        res.json({
          ok: true,
          needsClarification: true,
          clarification: detected.clarificationQuestion,
          imageQuota: quotaBefore,
        });
        return;
      }
    }

    // 3. Enforce per-plan daily image limit BEFORE calling model
    if (quotaBefore.remainingToday <= 0) {
      const plan = normalizeAccountPlan(authUserRecord.plan);
      const upgradeHint =
        plan === 'free'
          ? ' Upgrade to the Budget or Pro plan for more daily images, or try again tomorrow.'
          : ' Your daily limit resets tomorrow.';
      res.status(429).json({
        code: 'IMAGE_DAILY_LIMIT_REACHED',
        error: `Daily image limit reached (${quotaBefore.usedToday}/${quotaBefore.limitPerDay} used today).${upgradeHint}`,
        imageQuota: quotaBefore,
      });
      return;
    }

    // 4. Enforce higher image token rate BEFORE generation
    const preBalance = computeUserTokenBalance(authUserRecord.id);
    if (preBalance.totalRemaining < IMAGE_GENERATION_TOKEN_COST) {
      res.status(402).json({
        code: 'INSUFFICIENT_TOKENS',
        error: `Generating an image costs ${IMAGE_GENERATION_TOKEN_COST.toLocaleString()} tokens, and you have ${preBalance.totalRemaining.toLocaleString()} tokens remaining.`,
        balance: preBalance,
        imageQuota: quotaBefore,
      });
      return;
    }

    if (!hasConfiguredGeminiApiKey()) {
      res.status(503).json({
        code: 'GEMINI_KEY_MISSING',
        error: 'Image generation key is not configured on the server.',
      });
      return;
    }

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), IMAGE_GENERATION_TIMEOUT_MS);
    const timeoutSecondsLabel = Math.round(IMAGE_GENERATION_TIMEOUT_MS / 1000);
    let base64Image = '';
    let mimeType = 'image/png';
    try {
      const interaction = await Promise.race([
        ai.interactions.create(
          {
            model: IMAGE_MODEL_ID,
            input: shapedPrompt,
            response_format: {
              type: 'image',
              aspect_ratio: aspectRatio as '1:1' | '16:9' | '9:16' | '4:3' | '3:4',
            },
            store: false,
          } as Parameters<typeof ai.interactions.create>[0],
          { signal: controller.signal }
        ),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () =>
            reject(new Error(`Image generation timed out after ${timeoutSecondsLabel}s`))
          );
        }),
      ]);

      const outputImg = (interaction as unknown as {
        output_image?: { data?: string; mime_type?: string };
        steps?: Array<{
          type?: string;
          content?: Array<{ type?: string; data?: string; mime_type?: string }>;
        }>;
      }).output_image;

      if (outputImg?.data) {
        base64Image = outputImg.data;
        if (outputImg.mime_type) {
          mimeType = outputImg.mime_type;
        }
      } else {
        const steps = (interaction as unknown as {
          steps?: Array<{
            type?: string;
            content?: Array<{ type?: string; data?: string; mime_type?: string }>;
          }>;
        }).steps;
        for (const step of steps ?? []) {
          if (step.type !== 'model_output') continue;
          for (const block of step.content ?? []) {
            if (block.type === 'image' && block.data) {
              base64Image = block.data;
              if (block.mime_type) {
                mimeType = block.mime_type;
              }
              break;
            }
          }
          if (base64Image) break;
        }
      }
    } finally {
      clearTimeout(timeoutHandle);
    }

    if (!base64Image) {
      console.error('[Crust AI Image Error]', {
        cause: 'empty_image_response',
        userId: authUserRecord.id,
        model: IMAGE_MODEL_ID,
      });
      appendFailureLog({
        reason: '[image] Empty image payload returned from provider',
        modelAttempted: IMAGE_MODEL_ID,
        userMessagePreview: prompt,
      });
      res.status(502).json({
        error: 'Could not generate an image for that request. Please try rephrasing it.',
        imageQuota: quotaBefore,
        retryable: true,
      });
      return;
    }

    fs.mkdirSync(GENERATED_IMAGES_DIR, { recursive: true });
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg')
      ? 'jpg'
      : mimeType.includes('webp')
      ? 'webp'
      : 'png';
    const filename = `img_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
    const filePath = path.join(GENERATED_IMAGES_DIR, filename);
    fs.writeFileSync(filePath, Buffer.from(base64Image, 'base64'));

    const imageUrl = `/api/images/${filename}`;
    incrementUserImageUsage(authUserRecord.id);
    addTokenUsage(IMAGE_GENERATION_TOKEN_COST);
    const updatedBalance = deductUserTokens(
      authUserRecord.id,
      IMAGE_GENERATION_TOKEN_COST,
      IMAGE_MODEL_ID
    );
    const quotaAfter = getUserImageQuota(authUserRecord);

    if (threadId) {
      appendGeneratedImageToUserHistory(
        authUserRecord.id,
        threadId,
        prompt,
        imageUrl,
        quotaAfter
      );
    }

    console.info('[Crust AI Image Usage]', {
      userId: authUserRecord.id,
      plan: normalizeAccountPlan(authUserRecord.plan),
      model: IMAGE_MODEL_ID,
      tokenCost: IMAGE_GENERATION_TOKEN_COST,
      usedToday: quotaAfter.usedToday,
      limitPerDay: quotaAfter.limitPerDay,
      remainingToday: quotaAfter.remainingToday,
      imageUrl,
    });

    res.json({
      ok: true,
      imageUrl,
      prompt,
      aspectRatio,
      category: rawCategory,
      model: IMAGE_MODEL_ID,
      tokenCost: IMAGE_GENERATION_TOKEN_COST,
      imageQuota: quotaAfter,
      balance: updatedBalance,
      user: toPublicAuthUser(authUserRecord),
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Image generation failed';
    const lower = rawMsg.toLowerCase();
    const isTimedOut =
      lower.includes('timed out') || (err instanceof Error && err.name === 'AbortError');
    const geminiErr = classifyGeminiHttpError(err);
    const isPaidTierLimitZero = !isTimedOut && geminiErr.isPaidTierLimitZero;
    const isQuotaOrPaidKey = !isTimedOut && geminiErr.isQuota;
    const isAuthOrModel = !isTimedOut && geminiErr.isNonRetryableAuthOrModel;

    const status = isTimedOut ? 504 : geminiErr.httpStatus;
    const causeTag = isTimedOut
      ? 'timeout_60s'
      : isPaidTierLimitZero
      ? 'paid_tier_required'
      : isQuotaOrPaidKey
      ? 'provider_quota'
      : geminiErr.category === '404'
      ? 'provider_model_not_found'
      : isAuthOrModel
      ? 'provider_auth'
      : 'provider_error';
    const isExpectedClientOrQuota =
      isPaidTierLimitZero || isQuotaOrPaidKey || isAuthOrModel || geminiErr.category === '404';
    const logPayload = {
      cause: causeTag,
      statusCode: geminiErr.upstreamStatus ?? status,
      responseBody: geminiErr.redactedBody || redactGeminiSecrets(rawMsg).slice(0, 400),
      model: IMAGE_MODEL_ID,
    };
    if (isExpectedClientOrQuota) {
      console.warn('[Crust AI Image Notice]', logPayload);
    } else {
      console.error('[Crust AI Image Error]', logPayload);
    }
    appendFailureLog({
      reason: `[image:${causeTag}] ${geminiErr.redactedBody || redactGeminiSecrets(rawMsg)}`,
      modelAttempted: IMAGE_MODEL_ID,
      userMessagePreview: typeof req.body?.prompt === 'string' ? req.body.prompt : '',
    });

    const message = isTimedOut
      ? `Image generation timed out after ${Math.round(IMAGE_GENERATION_TIMEOUT_MS / 1000)}s. Please try again.`
      : isPaidTierLimitZero
      ? 'Image generation requires a paid Gemini API key (Free Tier limit is 0 requests/day for this model). Upgrade your tier or select a billing-enabled Gemini API key in Settings > Secrets.'
      : geminiErr.userMessage || 'Could not generate an image right now. Please try again.';

    res.status(status).json({
      error: message,
      timedOut: isTimedOut,
      code: isTimedOut ? 'IMAGE_TIMEOUT' : geminiErr.code,
      retryable: isTimedOut || (isQuotaOrPaidKey && !isPaidTierLimitZero),
    });
  }
});

function resolveRealApkFile(): { path: string; sizeBytes: number; fileName: string } | null {
  const candidates: string[] = [];
  const releasesDir = path.resolve(__dirname, 'releases');
  if (fs.existsSync(releasesDir)) {
    try {
      const releaseApks = fs
        .readdirSync(releasesDir)
        .filter((name) => /^CrustAI-v.*\.apk$/i.test(name))
        .sort()
        .reverse()
        .map((name) => path.resolve(releasesDir, name));
      candidates.push(...releaseApks);
    } catch {
      // ignore directory read errors
    }
  }
  candidates.push(
    path.resolve(__dirname, 'public/downloads/vex-ai.apk'),
    path.resolve(__dirname, 'android/app/build/outputs/apk/release/app-release.apk'),
    path.resolve(__dirname, 'android/app/build/outputs/apk/debug/app-debug.apk'),
    path.resolve(__dirname, 'public/downloads/crust-ai.apk')
  );

  for (const candidate of candidates) {
    if (!candidate.startsWith(__dirname + path.sep) || !fs.existsSync(candidate)) {
      continue;
    }
    try {
      const stats = fs.statSync(candidate);
      if (!stats.isFile() || stats.size <= 1024) {
        continue;
      }
      const fd = fs.openSync(candidate, 'r');
      try {
        const header = Buffer.alloc(4);
        const bytesRead = fs.readSync(fd, header, 0, 4, 0);
        if (
          bytesRead === 4 &&
          header[0] === 0x50 &&
          header[1] === 0x4b &&
          header[2] === 0x03 &&
          header[3] === 0x04
        ) {
          return {
            path: candidate,
            sizeBytes: stats.size,
            fileName: path.basename(candidate),
          };
        }
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      continue;
    }
  }

  return null;
}

function resolveExternalApkUrl(): string | null {
  const raw = (process.env.VEX_APK_DOWNLOAD_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

app.get('/api/apk-status', (_req, res) => {
  const apk = resolveRealApkFile();
  const externalUrl = apk ? null : resolveExternalApkUrl();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    available: Boolean(apk || externalUrl),
    external: Boolean(externalUrl),
    sizeBytes: apk?.sizeBytes ?? null,
    fileName: apk?.fileName ?? (externalUrl ? 'vex-ai.apk' : null),
    downloadUrl: apk ? '/downloads/vex-ai.apk' : externalUrl,
    version: APP_VERSION,
    packageName: 'com.archivepro.vexai',
  });
});

function serveRealApkOrNotBuilt(res: express.Response) {
  const apk = resolveRealApkFile();
  if (apk) {
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Cache-Control', 'no-store');
    res.download(apk.path, apk.fileName);
    return;
  }

  const externalUrl = resolveExternalApkUrl();
  if (externalUrl) {
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, externalUrl);
    return;
  }

  res.status(404).json({
    ok: false,
    apkBuilt: false,
    error:
      'The VEX AI Android APK has not been compiled in this environment yet. Use "Add VEX AI to Home Screen" in Chrome on Android, build with GitHub Actions, or set VEX_APK_DOWNLOAD_URL.',
  });
}

app.get('/downloads/vex-ai.apk', (_req, res) => {
  serveRealApkOrNotBuilt(res);
});

app.get('/downloads/crust-ai.apk', (_req, res) => {
  serveRealApkOrNotBuilt(res);
});

app.get('/api/tip-config', (_req, res) => {
  res.json({
    tipNumber: runtimeBakeryConfig.TIP_NUMBER,
    tipQr: runtimeBakeryConfig.TIP_QR_URL,
    enabled: runtimeBakeryConfig.TIP_CARD_ENABLED,
  });
});

app.get('/api/bakery-config', (_req, res) => {
  const blockState = getChatBlockState(runtimeBakeryConfig);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ...toPublicBakeryConfig(runtimeBakeryConfig),
    IMAGE_GENERATION_ENABLED: isImageGenerationEnabled(),
    chatLocked: blockState.chatLocked,
    hasStaffPin: hasConfiguredStaffPin(),
  });
});

app.post('/api/staff-pin/bootstrap', (req, res) => {
  if (hasConfiguredStaffPin()) {
    res.status(409).json({ error: 'Staff PIN is already configured.' });
    return;
  }
  const body = req.body as { pin?: unknown };
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  if (pin.length < 4 || pin.length > 24) {
    res.status(400).json({ error: 'Staff PIN must be 4 to 24 characters.' });
    return;
  }
  saveStaffPinRecord(pin);
  const staffToken = createStaffSessionToken();
  res.json({
    ok: true,
    staffToken,
    config: { ...runtimeBakeryConfig, STAFF_PIN: '' },
  });
});

app.post('/api/bakery-config/verify', (req, res) => {
  const body = req.body as { pin?: unknown };
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  if (!pin || !verifyStaffPin(pin)) {
    res.status(401).json({ error: 'Incorrect staff PIN.' });
    return;
  }
  const staffToken = createStaffSessionToken();
  res.json({
    ok: true,
    staffToken,
    config: { ...runtimeBakeryConfig, STAFF_PIN: '' },
  });
});

function isAuthorizedStaffSettingsRequest(req: express.Request, bodyPin?: unknown): boolean {
  const authHeader = req.headers.authorization ?? '';
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (bearer && verifyStaffSessionToken(bearer)) {
    return true;
  }
  const pin = typeof bodyPin === 'string' ? bodyPin.trim() : '';
  return Boolean(pin && verifyStaffPin(pin));
}

app.put('/api/bakery-config', (req, res) => {
  const body = req.body as { pin?: unknown; config?: Partial<BakeryRuntimeConfig> };
  if (!isAuthorizedStaffSettingsRequest(req, body?.pin)) {
    res.status(401).json({ error: 'Staff verification required to update settings.' });
    return;
  }

  const incoming = body?.config && typeof body.config === 'object' ? body.config : {};
  const result = validateBakeryConfig(incoming, runtimeBakeryConfig);
  if (!result.valid) {
    res.status(400).json({
      error: 'One or more settings are invalid. Last valid values were kept.',
      errors: result.errors,
      config: { ...runtimeBakeryConfig, STAFF_PIN: '' },
    });
    return;
  }

  persistBakeryConfig(result.sanitized);
  res.json({ ok: true, config: { ...runtimeBakeryConfig, STAFF_PIN: '' } });
});

app.post('/api/bakery-config/reset', (req, res) => {
  const body = req.body as { pin?: unknown };
  if (!isAuthorizedStaffSettingsRequest(req, body?.pin)) {
    res.status(401).json({ error: 'Staff verification required to reset settings.' });
    return;
  }

  persistBakeryConfig({ ...DEFAULT_BAKERY_CONFIG, STAFF_PIN: '' });
  res.json({ ok: true, config: { ...runtimeBakeryConfig, STAFF_PIN: '' } });
});

app.post('/api/metrics/tip-click', (_req, res) => {
  incrementDailyMetric('tipCardClicks');
  res.json({ ok: true });
});

app.post('/api/feedback', (req, res) => {
  const body = req.body as { rating?: unknown; comment?: unknown };
  const rating = typeof body?.rating === 'string' ? body.rating.trim() : '';
  if (rating !== 'up' && rating !== 'neutral' && rating !== 'down') {
    res.status(400).json({ error: 'Invalid feedback rating.' });
    return;
  }
  const comment = typeof body?.comment === 'string' ? body.comment.trim() : '';
  const saved = appendFeedbackEntry(rating, comment);
  res.json({ ok: true, id: saved.id });
});

/* ------------------------------------------------------------------ */
/* Admin Routes (Firebase Google Sign-In + Allowlist on server)        */
/* ------------------------------------------------------------------ */

app.use('/api/admin', requireAdminAuth);

app.get('/api/admin/hourly-grants-summary', (_req, res) => {
  if (!STAFF_SCREENS_ENABLED) {
    res.status(404).json({ error: 'Not found.' });
    return;
  }
  res.json(getHourlyGrantsSummary24h());
});

app.get('/api/admin/dashboard', async (req, res) => {
  const adminReq = req as AdminRequest;
  const weeklyReport = await getOrCreateWeeklyReport(false);
  res.json({
    dateKey: getTodayDateKey(),
    adminEmail: adminReq.adminEmail ?? '',
    staffRole: adminReq.staffRole ?? 'admin',
    hasStaffPin: hasConfiguredStaffPin(),
    metrics: getTodayMetrics(),
    snapshot: buildDailySnapshot(),
    preOrders: runtimePreOrders,
    failureLogs: runtimeFailureLogs,
    tokenStatus: getAdminTokenStatus(),
    tokenManagement: buildTokenManagementDashboardPayload(),
    exportStatus: getDailyExportStatus(),
    weeklyReport,
    opsHealth: getOpsHealthSummary(),
    config: { ...runtimeBakeryConfig, STAFF_PIN: '' },
  });
});

app.get('/api/admin/ops-status', (_req, res) => {
  res.json(getOpsHealthSummary());
});

app.post('/api/admin/jobs/:jobName/run', requireAdminRoleOnly, async (req, res) => {
  const jobName = String(req.params.jobName || '').trim() as ScheduledJobName;
  if (!SCHEDULED_JOB_NAMES.includes(jobName)) {
    res.status(400).json({ error: 'Unknown scheduled job name.' });
    return;
  }
  const run = await executeScheduledJobByName(jobName, 'manual');
  res.json({
    ok: run.status !== 'error',
    run,
    opsHealth: getOpsHealthSummary(),
  });
});

app.post('/api/admin/status-check/test', requireAdminRoleOnly, async (_req, res) => {
  const report = await runDailyStatusCheck({ force: true, trigger: 'manual' });
  res.json({
    ok: true,
    report,
    opsHealth: getOpsHealthSummary(),
  });
});

// Admin-only encrypted OPENAI_API_KEY management (never exposes full key)
app.get('/api/admin/openai-key/status', requireAdminRoleOnly, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getOpenAiKeyStatusSummary());
});

app.post('/api/admin/openai-key', requireAdminRoleOnly, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rawKey = typeof (req.body as { apiKey?: unknown })?.apiKey === 'string'
    ? (req.body as { apiKey: string }).apiKey.trim()
    : '';
  if (!rawKey) {
    res.status(400).json({ error: 'Please enter an OpenAI API key.' });
    return;
  }
  if (!rawKey.startsWith('sk-') || rawKey.length < 20 || rawKey.length > 300 || /\s/.test(rawKey)) {
    res.status(400).json({
      error: 'Invalid format. OpenAI API keys start with "sk-" and contain no spaces.',
    });
    return;
  }

  const testResult = await testOpenAiApiKeyConnection(rawKey);
  const existingStore = loadEncryptedSecretsStore();
  saveEncryptedSecretsStore({
    ...existingStore,
    openaiApiKey: rawKey,
    openaiKeyUpdatedAt: new Date().toISOString(),
    openaiKeyLastStatus:
      testResult.status === 'connected'
        ? 'connected'
        : testResult.status === 'invalid'
        ? 'invalid'
        : 'unknown',
  });

  res.status(200).json({
    ok: testResult.ok,
    message: testResult.message,
    ...getOpenAiKeyStatusSummary(),
  });
});

app.post('/api/admin/openai-key/test', requireAdminRoleOnly, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const candidateBodyKey = typeof (req.body as { apiKey?: unknown })?.apiKey === 'string'
    ? (req.body as { apiKey: string }).apiKey.trim()
    : '';
  if (candidateBodyKey) {
    if (!candidateBodyKey.startsWith('sk-') || candidateBodyKey.length < 20 || candidateBodyKey.length > 300 || /\s/.test(candidateBodyKey)) {
      res.status(400).json({
        ok: false,
        error: 'Invalid format. OpenAI API keys start with "sk-" and contain no spaces.',
      });
      return;
    }
    const candidateResult = await testOpenAiApiKeyConnection(candidateBodyKey);
    res.status(200).json({
      ok: candidateResult.ok,
      testedUnsaved: true,
      message: candidateResult.ok
        ? `${candidateResult.message} Click Save API Key to store it securely.`
        : candidateResult.message,
      ...getOpenAiKeyStatusSummary(),
    });
    return;
  }

  const effectiveKey = getEffectiveOpenAiApiKey();
  if (!effectiveKey) {
    res.status(200).json({
      ok: false,
      message: 'No OPENAI_API_KEY is configured yet.',
      ...getOpenAiKeyStatusSummary(),
    });
    return;
  }
  const testResult = await testOpenAiApiKeyConnection(effectiveKey);
  const existingStore = loadEncryptedSecretsStore();
  if (existingStore.openaiApiKey) {
    saveEncryptedSecretsStore({
      ...existingStore,
      openaiKeyLastStatus:
        testResult.status === 'connected'
          ? 'connected'
          : testResult.status === 'invalid'
          ? 'invalid'
          : 'unknown',
    });
  }
  res.status(200).json({
    ok: testResult.ok,
    message: testResult.message,
    ...getOpenAiKeyStatusSummary(),
  });
});

app.delete('/api/admin/openai-key', requireAdminRoleOnly, (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const existingStore = loadEncryptedSecretsStore();
  delete existingStore.openaiApiKey;
  delete existingStore.openaiKeyUpdatedAt;
  delete existingStore.openaiKeyLastStatus;
  if (Object.keys(existingStore).length === 0) {
    if (fs.existsSync(ENCRYPTED_SECRETS_FILE_PATH)) {
      fs.unlinkSync(ENCRYPTED_SECRETS_FILE_PATH);
    }
  } else {
    saveEncryptedSecretsStore(existingStore);
  }
  res.status(200).json({
    ok: true,
    message: 'Admin-saved OpenAI API key removed.',
    ...getOpenAiKeyStatusSummary(),
  });
});

app.get('/api/admin/signup-funnel', (_req, res) => {
  res.json(loadSignupFunnelStore());
});

app.get('/api/admin/bonus-reviews', (_req, res) => {
  const grants = loadTokenGrantsStore();
  res.json({
    pending: grants.filter((g) => g.status === 'held_for_review'),
    allGrants: grants.slice(-200).reverse(),
  });
});

app.get('/api/admin/ledger', (req, res) => {
  const userIdFilter = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
  const limitRaw = Number(req.query.limit ?? 100);
  const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, Math.floor(limitRaw))) : 100;
  let entries = loadTokenLedgerStore();
  if (userIdFilter) {
    entries = entries.filter((e) => e.userId === userIdFilter);
  }
  res.json({
    entries: entries.slice(-limit).reverse(),
  });
});

app.get('/api/admin/token-settings', (req, res) => {
  const adminReq = req as AdminRequest;
  res.json({
    staffRole: adminReq.staffRole ?? 'admin',
    ...buildTokenManagementDashboardPayload(),
  });
});

app.put('/api/admin/token-settings', requireAdminRoleOnly, (req, res) => {
  const adminReq = req as AdminRequest;
  const body = (req.body ?? {}) as Partial<TokenManagementSettings>;
  const result = updateTokenManagementSettings({
    incoming: body,
    actor: adminReq.adminEmail || 'staff',
    role: adminReq.staffRole ?? 'admin',
  });
  if (result.ok === false) {
    res.status(result.statusCode).json({ error: result.error });
    return;
  }
  res.json({
    ok: true,
    settings: result.settings,
    changes: result.changes,
    tokenManagement: buildTokenManagementDashboardPayload(),
  });
});

app.post('/api/admin/tokens/reset-preview', requireAdminRoleOnly, (req, res) => {
  const body = (req.body ?? {}) as {
    scope?: unknown;
    selectedGroupEmails?: unknown;
  };
  const scope = ALLOWED_RESET_SCOPES.includes(body.scope as TokenResetScope)
    ? (body.scope as TokenResetScope)
    : undefined;
  const selectedGroupEmails = Array.isArray(body.selectedGroupEmails)
    ? body.selectedGroupEmails.filter((e): e is string => typeof e === 'string')
    : undefined;
  const preview = previewGlobalTokenReset({ scope, selectedGroupEmails });
  res.json({ ok: true, preview });
});

const resetJobs = new Map<string, TokenResetJob>();

function startGlobalTokenResetJob(params: {
  actor: string;
  confirmRepeatReset?: boolean;
  scope?: TokenResetScope;
  selectedGroupEmails?: string[];
}): { statusCode: number; job?: TokenResetJob; outcome?: ReturnType<typeof executeGlobalTokenReset> } {
  const preview = previewGlobalTokenReset({
    scope: params.scope,
    selectedGroupEmails: params.selectedGroupEmails,
  });

  if (preview.requires24hConfirmation && !params.confirmRepeatReset) {
    const blocked = executeGlobalTokenReset({
      actor: params.actor,
      confirmRepeatReset: false,
      scope: params.scope,
      selectedGroupEmails: params.selectedGroupEmails,
      isScheduled: false,
    });
    return { statusCode: blocked.statusCode, outcome: blocked };
  }

  const jobId = `rstjob_${crypto.randomBytes(6).toString('hex')}`;
  const job: TokenResetJob = {
    jobId,
    status: 'running',
    actor: params.actor,
    scope: preview.scope,
    totalAccounts: preview.affectedCount + preview.skippedCount,
    processedAccounts: 0,
    changedCount: 0,
    totalTokensAdded: 0,
    skippedCount: 0,
    failedCount: 0,
    progressPct: 10,
    startedAt: new Date().toISOString(),
    completedAt: null,
    summary: null,
  };
  resetJobs.set(jobId, job);

  setImmediate(() => {
    const outcome = executeGlobalTokenReset({
      actor: params.actor,
      confirmRepeatReset: params.confirmRepeatReset,
      scope: params.scope,
      selectedGroupEmails: params.selectedGroupEmails,
      isScheduled: false,
    });
    const currentJob = resetJobs.get(jobId);
    if (!currentJob) return;
    currentJob.status = outcome.statusCode === 200 ? 'completed' : 'failed';
    currentJob.processedAccounts = currentJob.totalAccounts;
    currentJob.changedCount = outcome.summary.changedCount;
    currentJob.totalTokensAdded = outcome.summary.totalTokensAdded;
    currentJob.skippedCount = outcome.summary.skippedAccounts.length;
    currentJob.failedCount = outcome.summary.failedAccounts?.length ?? 0;
    currentJob.progressPct = 100;
    currentJob.completedAt = new Date().toISOString();
    currentJob.summary = outcome.summary;
    resetJobs.set(jobId, currentJob);
  });

  return { statusCode: 202, job };
}

function getResetJobStatus(jobId: string): TokenResetJob | null {
  return resetJobs.get(jobId) ?? null;
}

app.get('/api/admin/tokens/reset-jobs/:jobId', requireAdminRoleOnly, (req, res) => {
  const jobId = typeof req.params.jobId === 'string' ? req.params.jobId.trim() : '';
  const job = jobId ? getResetJobStatus(jobId) : null;
  if (!job) {
    res.status(404).json({ error: 'Reset job not found.' });
    return;
  }
  res.json({
    ok: true,
    job,
    ...(job.status !== 'running'
      ? {
          tokenStatus: getAdminTokenStatus(),
          tokenManagement: buildTokenManagementDashboardPayload(),
        }
      : {}),
  });
});

app.post('/api/admin/tokens/reset', requireAdminRoleOnly, (req, res) => {
  const adminReq = req as AdminRequest;
  const body = (req.body ?? {}) as {
    confirmRepeatReset?: unknown;
    scope?: unknown;
    selectedGroupEmails?: unknown;
    asyncJob?: unknown;
  };
  const confirmRepeatReset = body.confirmRepeatReset === true;
  const asyncJob = body.asyncJob === true;
  const scope = ALLOWED_RESET_SCOPES.includes(body.scope as TokenResetScope)
    ? (body.scope as TokenResetScope)
    : undefined;
  const selectedGroupEmails = Array.isArray(body.selectedGroupEmails)
    ? body.selectedGroupEmails.filter((e): e is string => typeof e === 'string')
    : undefined;

  if (asyncJob) {
    const started = startGlobalTokenResetJob({
      actor: adminReq.adminEmail || 'staff',
      confirmRepeatReset,
      scope,
      selectedGroupEmails,
    });
    if (started.statusCode !== 202 && started.outcome) {
      const outcome = started.outcome;
      res.status(outcome.statusCode).json({
        ok: false,
        error: outcome.summary.message,
        summary: outcome.summary,
        requiresConfirmation: outcome.summary.requiresConfirmation ?? false,
        hoursSinceLastReset: outcome.summary.hoursSinceLastReset,
        nextAllowedWithoutConfirmAt: outcome.summary.nextAllowedWithoutConfirmAt,
        tokenStatus: outcome.tokenStatus,
        tokenManagement: buildTokenManagementDashboardPayload(),
      });
      return;
    }
    res.status(202).json({
      ok: true,
      job: started.job,
    });
    return;
  }

  const outcome = executeGlobalTokenReset({
    actor: adminReq.adminEmail || 'staff',
    confirmRepeatReset,
    scope,
    selectedGroupEmails,
    isScheduled: false,
  });

  if (outcome.statusCode !== 200) {
    res.status(outcome.statusCode).json({
      ok: false,
      error: outcome.summary.message,
      summary: outcome.summary,
      requiresConfirmation: outcome.summary.requiresConfirmation ?? false,
      hoursSinceLastReset: outcome.summary.hoursSinceLastReset,
      nextAllowedWithoutConfirmAt: outcome.summary.nextAllowedWithoutConfirmAt,
      tokenStatus: outcome.tokenStatus,
      tokenManagement: buildTokenManagementDashboardPayload(),
    });
    return;
  }

  res.json({
    ok: true,
    summary: outcome.summary,
    tokenStatus: outcome.tokenStatus,
    tokenManagement: buildTokenManagementDashboardPayload(),
  });
});

app.post('/api/admin/accounts/:userId/plan', requireAdminRoleOnly, (req, res) => {
  const userId = typeof req.params.userId === 'string' ? req.params.userId.trim() : '';
  const body = (req.body ?? {}) as { plan?: unknown; resetBudgetUsage?: unknown };
  const rawPlan = body.plan;
  if (rawPlan !== 'free' && rawPlan !== 'budget' && rawPlan !== 'pro') {
    res.status(400).json({ error: 'plan must be "free", "budget", or "pro".' });
    return;
  }

  const users = loadUsersStore();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  const nextSelected: CrustModelId =
    rawPlan === 'free'
      ? 'crust-nova-free'
      : normalizeCrustModelId(users[idx].selectedModelId);

  users[idx] = {
    ...users[idx],
    plan: rawPlan,
    selectedModelId: nextSelected,
    ...(body.resetBudgetUsage === true ? { budgetTokensUsed: 0 } : {}),
    updatedAt: new Date().toISOString(),
  };
  saveUsersStore(users);

  res.json({
    ok: true,
    user: toPublicAuthUser(users[idx]),
    tokenManagement: buildTokenManagementDashboardPayload(),
  });
});

app.post('/api/admin/tokens/override', (req, res) => {
  const adminReq = req as AdminRequest;
  const body = (req.body ?? {}) as {
    userId?: unknown;
    delta?: unknown;
    reason?: unknown;
  };
  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const delta = typeof body.delta === 'number' ? body.delta : Number(body.delta);
  const reason = typeof body.reason === 'string' ? body.reason : '';

  const outcome = applyPerAccountTokenOverride({
    userId,
    delta,
    reason,
    actor: adminReq.adminEmail || 'staff',
  });
  if (outcome.ok === false) {
    res.status(outcome.statusCode).json({ error: outcome.error });
    return;
  }

  res.json({
    ok: true,
    account: outcome.account,
    ledgerEntry: outcome.ledgerEntry,
    tokenManagement: buildTokenManagementDashboardPayload(),
  });
});

app.post('/api/admin/bonus-reviews/:grantKey/decision', requireAdminRoleOnly, (req, res) => {
  const adminReq = req as AdminRequest;
  const grantKey = typeof req.params.grantKey === 'string' ? req.params.grantKey.trim() : '';
  const body = req.body as { decision?: unknown; note?: unknown };
  const decision = body?.decision === 'approve' ? 'approve' : body?.decision === 'reject' ? 'reject' : '';
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 240) : '';

  if (!grantKey || !decision) {
    res.status(400).json({ error: 'grantKey and decision ("approve" or "reject") are required.' });
    return;
  }

  const grants = loadTokenGrantsStore();
  const idx = grants.findIndex((g) => g.grantKey === grantKey);
  if (idx === -1) {
    res.status(404).json({ error: 'Bonus grant not found.' });
    return;
  }

  const grant = grants[idx];
  if (grant.status !== 'held_for_review') {
    res.status(409).json({ error: `Grant is already ${grant.status}.` });
    return;
  }

  const settings = loadTokenManagementSettings();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  grant.reviewedAt = nowIso;
  grant.reviewedBy = adminReq.adminEmail || 'staff';
  if (note) grant.reviewNote = note;

  if (decision === 'approve') {
    grant.status = 'active';
    grant.remainingTokens = grant.totalTokens;
    grant.expiresAt = new Date(now + settings.bonusExpiryDays * 24 * 60 * 60 * 1000).toISOString();
  } else {
    grant.status = 'rejected';
    grant.remainingTokens = 0;
  }
  grants[idx] = grant;
  saveTokenGrantsStore(grants);

  const users = loadUsersStore();
  const userIdx = users.findIndex((u) => u.id === grant.userId);
  if (userIdx !== -1) {
    users[userIdx].flaggedForReview = false;
    users[userIdx].updatedAt = nowIso;
    saveUsersStore(users);
  }

  invalidateUserBalanceCache(grant.userId);
  const base = userIdx !== -1 ? getBaseBalanceForUser(users[userIdx]).baseRemaining : 0;
  appendTokenLedger({
    userId: grant.userId,
    grantKey: grant.grantKey,
    eventType: decision === 'approve' ? 'review_approved' : 'review_rejected',
    amount: decision === 'approve' ? grant.totalTokens : 0,
    bonusBalanceAfter: decision === 'approve' ? grant.remainingTokens : 0,
    baseBalanceAfter: base,
    previousTotalBalance: base,
    newTotalBalance: base + (decision === 'approve' ? grant.remainingTokens : 0),
    actor: adminReq.adminEmail || 'staff',
    reason:
      decision === 'approve'
        ? `Manual review approved by ${grant.reviewedBy}${note ? `: ${note}` : ''}`
        : `Manual review rejected by ${grant.reviewedBy}${note ? `: ${note}` : ''}`,
  });

  res.json({ ok: true, grant });
});

app.post('/api/admin/unlock-today', requireAdminRoleOnly, (req, res) => {
  const adminReq = req as AdminRequest;
  const body = req.body as { pin?: unknown };
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  if (!pin || !verifyStaffPin(pin)) {
    res.status(401).json({ error: 'Incorrect staff PIN.' });
    return;
  }
  const tokenStatus = unlockChatForToday(adminReq.adminEmail || 'staff');
  res.json({ ok: true, tokenStatus });
});

app.post('/api/admin/staff-pin/reset', requireAdminRoleOnly, (_req, res) => {
  clearStaffPinRecord();
  const envPinActive = Boolean(process.env.STAFF_PIN?.trim());
  res.json({
    ok: true,
    hasStaffPin: hasConfiguredStaffPin(),
    envPinActive,
    message: envPinActive
      ? 'Saved Staff PIN cleared. STAFF_PIN is still active in Settings > Secrets; update or remove it there to change or clear it.'
      : 'Staff PIN cleared. You can now set a new PIN in Staff Settings.',
  });
});

app.post('/api/admin/weekly-report/refresh', async (_req, res) => {
  const weeklyReport = await getOrCreateWeeklyReport(true);
  res.json({ ok: true, weeklyReport });
});

app.post('/api/admin/weekly-report/review', async (req, res) => {
  const adminReq = req as AdminRequest;
  const body = req.body as { pin?: unknown };
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  if (!pin || !verifyStaffPin(pin)) {
    res.status(401).json({ error: 'Incorrect staff PIN.' });
    return;
  }
  const current = await getOrCreateWeeklyReport(false);
  const updated: WeeklyReport = {
    ...current,
    reviewedAt: new Date().toISOString(),
    reviewedBy: adminReq.adminEmail || 'staff',
  };
  runtimeWeeklyReports = {
    ...runtimeWeeklyReports,
    [updated.weekKey]: updated,
  };
  saveWeeklyReports();
  res.json({ ok: true, weeklyReport: updated });
});

app.post('/api/admin/exports/run', (req, res) => {
  const body = req.body as { dateKey?: unknown };
  const manila = getManilaTimeInfo();
  const requestedDate =
    typeof body?.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dateKey.trim())
      ? body.dateKey.trim()
      : manila.yesterdayDateKey;
  const outcome = runDailyExportForDate(requestedDate, 'manual');
  const exportStatus = getDailyExportStatus();
  if (!outcome.ok) {
    res.status(500).json({ error: outcome.error || 'Export failed.', exportStatus });
    return;
  }
  res.json({ ok: true, exportStatus });
});

app.post('/api/admin/exports/drive-sync', (req, res) => {
  const body = req.body as { folderUrl?: unknown; saveAsDestination?: unknown };
  const rawFolderUrl = typeof body?.folderUrl === 'string' ? body.folderUrl.trim() : '';

  let validatedFolderUrl: string | null = null;
  if (rawFolderUrl) {
    try {
      const parsed = new URL(rawFolderUrl);
      if (parsed.protocol === 'https:' && parsed.hostname === 'drive.google.com') {
        validatedFolderUrl = parsed.toString();
      }
    } catch {
      // Invalid URL rejected below
    }
    if (!validatedFolderUrl) {
      res.status(400).json({ error: 'Invalid Google Drive folder URL.' });
      return;
    }
  }

  runtimeExportStatus = {
    ...runtimeExportStatus,
    lastDriveSyncAtManila: getManilaTimeInfo().formatted,
    lastDriveFolderUrl: validatedFolderUrl ?? runtimeExportStatus.lastDriveFolderUrl ?? null,
  };

  if (
    validatedFolderUrl &&
    (body?.saveAsDestination === true || !runtimeBakeryConfig.EXPORT_DESTINATION.trim())
  ) {
    const updatedConfigResult = validateBakeryConfig(
      { EXPORT_DESTINATION: validatedFolderUrl },
      runtimeBakeryConfig
    );
    if (updatedConfigResult.valid) {
      persistBakeryConfig(updatedConfigResult.sanitized);
      runtimeExportStatus = {
        ...runtimeExportStatus,
        destinationWarning: null,
      };
    }
  }

  saveExportStatusStore();
  res.json({
    ok: true,
    exportStatus: getDailyExportStatus(),
    config: { ...runtimeBakeryConfig, STAFF_PIN: '' },
  });
});

app.get('/api/admin/exports/latest/:fileType', (req, res) => {
  const fileType = req.params.fileType;
  let targetPath: string | null = null;
  let filename = '';

  if (fileType === 'preorders.csv') {
    targetPath = runtimeExportStatus.latestPreOrdersPath;
    filename = runtimeExportStatus.latestPreOrdersFilename || 'preorders-latest.csv';
  } else if (fileType === 'feedback.csv') {
    targetPath = runtimeExportStatus.latestFeedbackPath;
    filename = runtimeExportStatus.latestFeedbackFilename || 'feedback-latest.csv';
  } else {
    res.status(404).type('text/plain').send('Not found');
    return;
  }

  if (!targetPath) {
    // Generate yesterday's export on demand if none exists yet
    const outcome = runDailyExportForDate(getManilaTimeInfo().yesterdayDateKey, 'manual');
    if (!outcome.ok) {
      res.status(500).json({ error: outcome.error || 'Unable to prepare export.' });
      return;
    }
    targetPath =
      fileType === 'preorders.csv'
        ? runtimeExportStatus.latestPreOrdersPath
        : runtimeExportStatus.latestFeedbackPath;
    filename =
      fileType === 'preorders.csv'
        ? runtimeExportStatus.latestPreOrdersFilename || 'preorders-latest.csv'
        : runtimeExportStatus.latestFeedbackFilename || 'feedback-latest.csv';
  }

  if (!targetPath) {
    res.status(404).json({ error: 'No export file available.' });
    return;
  }

  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(EXPORTS_BASE_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Export file not found.' });
    return;
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filename)}"`);
  res.send(fs.readFileSync(resolved, 'utf8'));
});

app.put('/api/admin/config', requireAdminRoleOnly, (req, res) => {
  const body = req.body as { config?: Partial<BakeryRuntimeConfig> } | Partial<BakeryRuntimeConfig>;
  const incoming =
    body && typeof body === 'object' && 'config' in body && body.config && typeof body.config === 'object'
      ? body.config
      : body && typeof body === 'object'
      ? (body as Partial<BakeryRuntimeConfig>)
      : {};

  const result = validateBakeryConfig(incoming, runtimeBakeryConfig);
  if (!result.valid) {
    res.status(400).json({
      error: 'One or more settings are invalid. Last valid values were kept.',
      errors: result.errors,
      config: { ...runtimeBakeryConfig, STAFF_PIN: '' },
    });
    return;
  }

  persistBakeryConfig(result.sanitized);
  res.json({
    ok: true,
    hasStaffPin: hasConfiguredStaffPin(),
    config: { ...runtimeBakeryConfig, STAFF_PIN: '' },
  });
});

app.patch('/api/admin/preorders/:id', (req, res) => {
  const orderId = req.params.id;
  const body = req.body as { status?: unknown };
  const nextStatus =
    typeof body?.status === 'string' ? (body.status.trim() as PreOrderStatus) : null;

  if (!nextStatus || !VALID_PREORDER_STATUSES.includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid pre-order status.' });
    return;
  }

  const idx = runtimePreOrders.findIndex((o) => o.id === orderId);
  if (idx === -1) {
    res.status(404).json({ error: 'Pre-order not found.' });
    return;
  }

  const updated: PreOrderRecord = {
    ...runtimePreOrders[idx],
    status: nextStatus,
    updatedAt: new Date().toISOString(),
  };
  const nextList = [...runtimePreOrders];
  nextList[idx] = updated;
  persistPreOrders(nextList);

  res.json({ ok: true, preOrder: updated });
});

/* ------------------------------------------------------------------ */
/* Contact & Chat Routes                                               */
/* ------------------------------------------------------------------ */

app.post('/api/contact', (req, res) => {
  const body = req.body as {
    recipientRole?: unknown;
    customerName?: unknown;
    replyContact?: unknown;
    message?: unknown;
    organization?: unknown;
  };

  const recipientRole =
    typeof body?.recipientRole === 'string' && body.recipientRole.trim()
      ? body.recipientRole.trim().slice(0, 80)
      : 'Bakery Team';
  const customerName =
    typeof body?.customerName === 'string' ? body.customerName.trim() : '';
  const replyContact =
    typeof body?.replyContact === 'string' ? body.replyContact.trim() : '';
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  const organization =
    typeof body?.organization === 'string' && body.organization.trim()
      ? body.organization.trim().slice(0, 120)
      : 'Hearth & Crust Bakery';

  if (!customerName || !replyContact || !message) {
    res.status(400).json({
      error: 'Please include your name, a phone number or email, and a message.',
    });
    return;
  }

  const referenceId = `HC-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  console.log('[Crust AI] Staff contact message logged:', {
    referenceId,
    organization,
    recipientRole,
    messageLength: message.length,
  });

  res.json({
    ok: true,
    referenceId,
    recipientRole,
  });
});

// Three selectable VEX AI models (FLASH, INTELLIGENCE, TURBO) with independent quotas & admin controls
const vexModelsService = createVexModelsService({
  dataDir: path.resolve(process.cwd(), 'data'),
  writeJsonAtomic: (filePath, data) => writeJsonFileAtomic(filePath, data),
  readJsonSafe: <T,>(filePath: string, fallback: T): T =>
    readJsonWithRecovery<T>(filePath, (val): val is T => val !== null && val !== undefined, fallback),
  getAuthenticatedUser: (req) => {
    const u = getAuthenticatedUserRecord(req);
    return u
      ? {
          id: u.id,
          email: u.email,
          plan: normalizeAccountPlan(u.plan),
          subscriptionStatus: u.subscriptionStatus,
          subscriptionRenewsAt: u.subscriptionRenewsAt,
          emailVerified: u.emailVerified,
          role: getStaffRoleForEmail(u.email) ?? undefined,
        }
      : null;
  },
  hasGeminiKey: hasConfiguredGeminiApiKey,
  hasOpenAiKey: () => Boolean(getEffectiveOpenAiApiKey()),
  requireAdminRoleOnly,
});
vexModelsService.registerRoutes(app);

const subscriptionService = createSubscriptionService({
  getAuthenticatedUser: (req) => getAuthenticatedUserRecord(req),
  getStaffRoleForEmail: (email) => getStaffRoleForEmail(email),
  loadUsers: () => loadUsersStore(),
  saveUsersStrict: (users) => saveUsersStoreStrict(users as StoredUserRecord[]),
  toPublicUser: (user) => toPublicAuthUser(user as StoredUserRecord),
  resolveAppOrigin: (req) => {
    const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
    const hostHeader = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0]?.trim();
    const hostOrigin = hostHeader
      ? `${forwardedProto === 'http' && hostHeader.includes('.run.app') ? 'https' : forwardedProto}://${hostHeader}`
      : undefined;
    return resolveProductionAppUrl([
      hostOrigin,
      process.env.VITE_APP_URL,
      process.env.APP_URL,
    ]);
  },
});
subscriptionService.registerRoutes(app);

const VEX_DRIVE_DATA_DIR = process.env.DATA_DIR?.trim()
  ? path.resolve(DATA_DIR, 'vex-drive-data')
  : path.resolve(process.cwd(), 'data');

const vexDriveService = createVexDriveService({
  dataDir: VEX_DRIVE_DATA_DIR,
  isPersistentConfigured: Boolean(process.env.DATA_DIR?.trim()),
  signingSecret: AUTH_SESSION_SECRET,
  writeJsonAtomic: (filePath, data) => writeJsonFileAtomic(filePath, data),
  readJsonSafe: <T,>(filePath: string, fallback: T): T =>
    readJsonWithRecovery<T>(filePath, (val): val is T => val !== null && val !== undefined, fallback),
  getAuthenticatedUser: (req) => {
    const u = getAuthenticatedUserRecord(req);
    return u ? { id: u.id } : null;
  },
  aiHelper: {
    isConfigured: hasConfiguredGeminiApiKey,
    checkRateLimit: checkAndRecordChatIpRateLimit,
    analyzeText: async ({ action, filename, mimeType, content, prompt }) => {
      const actionInstructions: Record<string, string> = {
        summarize:
          'Provide a concise, well-structured summary with key takeaways, main purpose, and any notable details or action items.',
        'analyze-code':
          'Analyze this code file: explain architecture, main functions/classes, data flow, strengths, and potential maintainability or security improvements.',
        explain:
          'Explain what this file does in plain, beginner-friendly language, section by section.',
        'find-problems':
          'Inspect this file statically (do NOT claim you executed it). List real bugs, syntax errors, missing imports/dependencies, potential null references, security risks, or config issues with line hints where visible.',
        'generate-docs':
          'Generate clean Markdown documentation for this file: overview, inputs/outputs, usage notes, functions/sections reference, and edge cases.',
      };
      const instruction = actionInstructions[action] || actionInstructions.summarize;
      const aiRes = await ai.models.generateContent({
        model: STRONG_PROVIDER_MODEL_ID,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are VEX AI Drive Assistant. ${instruction}\nBe factual, concise, and strictly based on the provided file content. Never claim code was executed or tested.${
                  prompt ? `\n\nUser request: ${prompt}` : ''
                }`,
              },
              {
                text: `File: ${filename} (${mimeType})\n---\n${content}`,
              },
            ],
          },
        ],
        config: { temperature: 0.2, maxOutputTokens: 4096 },
      });
      return aiRes.text?.trim() || 'No analysis output was returned. Please try again.';
    },
  },
});
vexDriveService.registerRoutes(app);

app.post('/api/chat', async (req, res) => {
  const chatStartedAtMs = Date.now();
  let headersSent = false;
  let activeModelHeaderValue = SERVER_MODELS_CONFIG['crust-nova-free'].modelId;
  let activeSelectionHeaderValue: CrustModelId = 'crust-nova-free';
  let activePluginHeaderValue = 'none';
  let activeAutoPromptHeaderValue = 'false';
  let activeIdentityHeaderValue = 'none';
  let activeVexProviderHeaderValue: 'helium' | 'gemini' | 'vex-pro' | 'openai' = 'helium';
  let activeVexModelId: VexModelId = 'vex-flash';
  let activeVexComplexity: VexTaskComplexity = 'standard';
  let activeVexEffort: VexEffortLevel = DEFAULT_VEX_EFFORT;
  let activeVexRequestId = '';
  let activeVexAccountKey = '';
  let activeVexModelConfig: VexModelConfig | null = null;

  const sendSseEvent = (payload: Record<string, unknown>) => {
    if (!headersSent) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Crust-Model': activeModelHeaderValue,
        'X-Crust-Model-Selection': activeSelectionHeaderValue,
        'X-Crust-Plugin': activePluginHeaderValue,
        'X-Crust-Auto-Prompt': activeAutoPromptHeaderValue,
        'X-Crust-Identity': activeIdentityHeaderValue,
        'X-Vex-Provider': activeVexProviderHeaderValue,
        'X-Vex-Model': activeModelHeaderValue,
      });
      res.flushHeaders?.();
      headersSent = true;
    }
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  try {
    // 1. Optional signed-in account & verification check (guest access supported on VEX Core)
    const authUserRecord = getAuthenticatedUserRecord(req);
    if (authUserRecord && authUserRecord.provider === 'google' && !authUserRecord.emailVerified) {
      res.status(403).json({
        code: 'VERIFICATION_REQUIRED',
        error: 'Please verify your Gmail address before chatting.',
        retryable: false,
      });
      return;
    }

    const body = req.body as {
      sessionId?: unknown;
      modelId?: unknown;
      vexModelId?: unknown;
      effort?: unknown;
      requestId?: unknown;
      aiProvider?: unknown;
      thinkingLevel?: unknown;
      messages?: ChatMessage[];
      message?: unknown;
      photoIds?: unknown;
      conversationSummary?: unknown;
      charter?: CrustCharter;
      charterHash?: unknown;
      confirmedAction?: { actionType: string; summary: string; target: string; approved: boolean };
      clientTime?: unknown;
      projectMemory?: unknown;
      isContinuation?: unknown;
      partialText?: unknown;
    };

    const requestedAiProvider: 'helium' | 'gemini' | undefined =
      body?.aiProvider === 'helium' || body?.aiProvider === 'gemini'
        ? body.aiProvider
        : undefined;
    const requestedSpeedMode: ThinkingSpeedMode = normalizeThinkingSpeedMode(body?.thinkingLevel);

    // 2. Server-side model selection & plan verification BEFORE any provider call
    const requestedModelId: CrustModelId =
      body?.modelId !== undefined
        ? isValidCrustModelId(body.modelId)
          ? body.modelId
          : ('__INVALID__' as CrustModelId)
        : authUserRecord
        ? normalizeCrustModelId(authUserRecord.selectedModelId)
        : 'crust-nova-free';

    if (!isValidCrustModelId(requestedModelId)) {
      res.status(400).json({
        code: 'INVALID_MODEL',
        error: 'Invalid model selection.',
        retryable: false,
      });
      return;
    }

    const userPlan = authUserRecord ? normalizeAccountPlan(authUserRecord.plan) : 'free';
    const selectedModelSpec = SERVER_MODELS_CONFIG[requestedModelId];
    activeSelectionHeaderValue = requestedModelId;
    activeModelHeaderValue = selectedModelSpec.modelId;
    activeVexProviderHeaderValue =
      selectedModelSpec.provider === 'openai'
        ? 'vex-pro'
        : requestedAiProvider === 'gemini'
        ? 'gemini'
        : 'helium';

    const staffRoleForChat = authUserRecord ? getStaffRoleForEmail(authUserRecord.email) : null;
    const hasActiveProForChat = authUserRecord
      ? hasProModelAccess({
          plan: userPlan,
          role: staffRoleForChat,
          emailVerified: authUserRecord.emailVerified,
          subscriptionStatus: authUserRecord.subscriptionStatus,
          subscriptionRenewsAt: authUserRecord.subscriptionRenewsAt,
        })
      : false;
    if (
      !canAccessPlanTier(userPlan, selectedModelSpec.minPlan) ||
      (selectedModelSpec.minPlan === 'pro' && !hasActiveProForChat)
    ) {
      res.status(403).json({
        code: 'PRO_PLAN_REQUIRED',
        error: authUserRecord
          ? BUDGET_UPGRADE_REQUIRED_MESSAGE
          : 'Sign in with a verified VEX Pro account (₱100/month) to unlock VEX Intelligence and VEX Turbo, or use VEX Flash.',
        retryable: false,
      });
      return;
    }

    if (
      requestedAiProvider === 'gemini' &&
      !isValidVexModelId(body?.vexModelId) &&
      !hasActiveProForChat
    ) {
      res.status(403).json({
        code: 'PRO_PLAN_REQUIRED',
        error:
          'VEX Intelligence requires an active, verified VEX Pro subscription (₱200/month). Switch to VEX Flash or upgrade to VEX Pro.',
        vexModelId: 'vex-intelligence',
        retryable: false,
      });
      return;
    }

    // 3. Enforce per-user budget token cap when using Crust Nova (Budget plan)
    if (requestedModelId === 'crust-nova-budget' && authUserRecord) {
      const budgetUsed = Math.max(0, authUserRecord.budgetTokensUsed ?? 0);
      if (budgetUsed >= BUDGET_PER_USER_TOKEN_CAP) {
        res.status(429).json({
          code: 'BUDGET_TOKEN_CAP_REACHED',
          error: `You have reached the ${BUDGET_PER_USER_TOKEN_CAP.toLocaleString()}-token cap for VEX Pro. Switch to VEX Core or contact support.`,
          retryable: false,
        });
        return;
      }
    }

    // 4. Server-side token balance check (bonus + base) when signed in
    const preCallBalance = authUserRecord ? computeUserTokenBalance(authUserRecord.id) : null;
    if (authUserRecord && preCallBalance && preCallBalance.totalRemaining <= 0) {
      const nextDateLabel = new Date(preCallBalance.nextAllowanceAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      res.status(402).json({
        code: 'INSUFFICIENT_TOKENS',
        balance: preCallBalance,
        nextAllowanceAt: preCallBalance.nextAllowanceAt,
        error: `You have 0 tokens remaining. Your base allowance refreshes on ${nextDateLabel}.`,
        retryable: false,
      });
      return;
    }

    const activeConfig = runtimeBakeryConfig;
    const blockState = getChatBlockState(activeConfig);

    if (blockState.chatLocked) {
      res.status(429).json({
        error: `Daily usage limit reached. Please try again after ${blockState.resetLabel}.`,
        chatLocked: true,
        retryable: false,
      });
      return;
    }

    // 5. Server-only API key presence check per selected provider
    const openAiApiKey = getEffectiveOpenAiApiKey();
    const unavailableContactEmail = activeConfig.ORDER_EMAIL?.trim();
    const unavailableSuffix = unavailableContactEmail
      ? ` or contact ${unavailableContactEmail}`
      : ' or contact the site owner';

    // 5a. Resolve VEX Model Tier (FLASH / INTELLIGENCE / TURBO) & enforce independent quota BEFORE calling provider
    activeVexAccountKey = vexModelsService.getAccountKeyForRequest(req);
    activeVexRequestId =
      typeof body?.requestId === 'string' && body.requestId.trim().length >= 4
        ? body.requestId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 80)
        : `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const incomingMsgList = Array.isArray(body?.messages) ? body.messages : [];
    const lastIncomingText =
      typeof body?.message === 'string'
        ? body.message
        : String(incomingMsgList[incomingMsgList.length - 1]?.content ?? '');
    const preClassified = classifyVexTaskComplexity({
      text: lastIncomingText,
      hasPhotos: Array.isArray(body?.photoIds) && body.photoIds.length > 0,
      historyCount: incomingMsgList.length,
    });
    activeVexComplexity = preClassified.complexity;

    const useExplicitVexModel = isValidVexModelId(body?.vexModelId);
    activeVexModelId = normalizeVexModelId(body?.vexModelId);
    const savedAccountEffort = vexModelsService.getAccountEffort(activeVexAccountKey);
    activeVexEffort = isValidVexEffort(body?.effort)
      ? body.effort
      : savedAccountEffort;
    if (isValidVexEffort(body?.effort) && body.effort !== savedAccountEffort) {
      vexModelsService.setAccountEffort(activeVexAccountKey, body.effort);
    }

    const vexPreflight = vexModelsService.preflightCheck({
      accountKey: activeVexAccountKey,
      actor: authUserRecord
        ? {
            id: authUserRecord.id,
            email: authUserRecord.email,
            plan: userPlan,
            subscriptionStatus: authUserRecord.subscriptionStatus,
            subscriptionRenewsAt: authUserRecord.subscriptionRenewsAt,
            emailVerified: authUserRecord.emailVerified,
            role: getStaffRoleForEmail(authUserRecord.email) ?? undefined,
          }
        : null,
      modelId: activeVexModelId,
      complexity: activeVexComplexity,
      effort: activeVexEffort,
      requestId: activeVexRequestId,
    });
    activeVexModelConfig = vexPreflight.config;

    if (!vexPreflight.allowed) {
      vexModelsService.recordUnbilledAttempt({
        accountKey: activeVexAccountKey,
        requestId: activeVexRequestId,
        modelId: activeVexModelId,
        complexity: activeVexComplexity,
        effort: activeVexEffort,
        status: 'blocked',
        note: vexPreflight.error || vexPreflight.code || 'Blocked before generation',
      });
      const blockStatus =
        vexPreflight.code === 'PRO_PLAN_REQUIRED'
          ? 403
          : vexPreflight.code === 'QUOTA_EXCEEDED'
          ? 402
          : 503;
      res.status(blockStatus).json({
        code: vexPreflight.code || 'MODEL_UNAVAILABLE',
        error: vexPreflight.error || `${vexPreflight.config.name} is unavailable right now.`,
        vexModelId: activeVexModelId,
        effort: activeVexEffort,
        effortMultiplier: VEX_EFFORT_CONFIGS[activeVexEffort].multiplier,
        vexModelQuota: {
          balance: vexPreflight.balance,
          costPct: vexPreflight.costPct,
          complexity: activeVexComplexity,
          effort: activeVexEffort,
          effortMultiplier: vexPreflight.effortMultiplier,
          charged: false,
        },
        retryable: false,
      });
      return;
    }

    const effectiveProvider: 'gemini' | 'openai' = useExplicitVexModel
      ? vexPreflight.config.provider
      : selectedModelSpec.provider;

    if (effectiveProvider === 'openai' && !openAiApiKey) {
      vexModelsService.recordUnbilledAttempt({
        accountKey: activeVexAccountKey,
        requestId: activeVexRequestId,
        modelId: activeVexModelId,
        complexity: activeVexComplexity,
        effort: activeVexEffort,
        status: 'failed_free',
        note: 'OPENAI_KEY_MISSING: not charged',
      });
      res.status(503).json({
        code: 'OPENAI_KEY_MISSING',
        error: useExplicitVexModel
          ? `${vexPreflight.config.name} requires a configured OPENAI_API_KEY. Ask an administrator to configure and test the OpenAI API key.`
          : `VEX Pro is temporarily unavailable right now. Please try again later${unavailableSuffix}.`,
        retryable: false,
      });
      return;
    }

    if (effectiveProvider === 'gemini' && !hasConfiguredGeminiApiKey()) {
      res.status(503).json({
        code: 'GEMINI_KEY_MISSING',
        error: `VEX AI is temporarily unavailable right now. Please try again later${unavailableSuffix}.`,
        retryable: false,
      });
      return;
    }

    // 5b. Per-visitor-IP hourly usage limit before any AI call
    const ipRateCheck = checkAndRecordChatIpRateLimit(req);
    if (!ipRateCheck.allowed) {
      const waitMinutes = Math.max(1, Math.ceil((ipRateCheck.retryAfterSeconds ?? 60) / 60));
      res.setHeader('Retry-After', String(ipRateCheck.retryAfterSeconds ?? 60));
      res.status(429).json({
        code: 'IP_RATE_LIMIT',
        error: `Hourly limit reached for your network (${ipRateCheck.limit} requests/hour). Please wait about ${waitMinutes === 1 ? '1 minute' : `${waitMinutes} minutes`} and try again.`,
        retryAfterSeconds: ipRateCheck.retryAfterSeconds,
        retryable: false,
      });
      return;
    }

    const rawMessages: ChatMessage[] = Array.isArray(body?.messages)
      ? body.messages
      : typeof body?.message === 'string' && body.message.trim()
        ? [
            {
              id: `msg-${Date.now()}`,
              role: 'user' as const,
              content: body.message.trim(),
              timestamp: new Date().toISOString(),
            },
          ]
        : [];
    const incomingSummary =
      typeof body?.conversationSummary === 'string' ? body.conversationSummary.trim() : '';
    const modelContextLimit =
      useExplicitVexModel && activeVexModelConfig
        ? Math.max(4, Math.min(50, Math.round(activeVexModelConfig.contextHistoryLimit || 12)))
        : null;
    const historyCap = modelContextLimit
      ? modelContextLimit
      : Math.min(
          MAX_HISTORY_TURNS,
          Math.max(1, activeConfig.HISTORY_MESSAGES || MAX_HISTORY_TURNS)
        );
    const effectiveMaxHistoryTokens =
      modelContextLimit && modelContextLimit >= 20
        ? Math.max(MAX_HISTORY_TOKENS, 4500)
        : MAX_HISTORY_TOKENS;
    const trimmedHistory = trimConversationHistory(rawMessages, {
      maxTurns: historyCap,
      maxHistoryTokens: effectiveMaxHistoryTokens,
      maxSummaryWords: modelContextLimit && modelContextLimit >= 20 ? 360 : 280,
      existingSummary: incomingSummary,
    });
    const messages = trimmedHistory.recentMessages as ChatMessage[];

    const charterHash =
      typeof body?.charterHash === 'string' && body.charterHash.trim()
        ? body.charterHash.trim()
        : '';
    let charter = body?.charter;
    if (charter && typeof charter === 'object') {
      if (charterHash) {
        if (charterCache.size > 50) charterCache.clear();
        charterCache.set(charterHash, charter);
      }
    } else if (charterHash && charterCache.has(charterHash)) {
      charter = charterCache.get(charterHash);
    } else if (charterHash) {
      // If client sent an unknown hash but no full charter, fall back to default charter instead of failing
      charter = DEFAULT_VEX_CHARTER;
    }

    const clientTime =
      typeof body?.clientTime === 'string' && body.clientTime.trim()
        ? body.clientTime.trim().slice(0, 80)
        : undefined;

    if (!charter || typeof charter !== 'object') {
      charter = DEFAULT_VEX_CHARTER;
    }

    if (messages.length === 0) {
      res.status(400).json({ error: 'At least one user message is required.', retryable: false });
      return;
    }

    const manila = getManilaTimeInfo();
    const latestUserText = getLatestUserText(messages);
    const pluginMatch = matchPluginTrigger(latestUserText, {
      isSignedIn: Boolean(authUserRecord),
      isVerified: Boolean(authUserRecord?.emailVerified),
      pluginsEnabled: resolveUserPluginStates(authUserRecord?.pluginsEnabled),
    });

    if (pluginMatch.matched && !pluginMatch.allowed) {
      res.setHeader('X-Crust-Model', activeModelHeaderValue);
      res.setHeader('X-Crust-Model-Selection', activeSelectionHeaderValue);
      res.setHeader('X-Crust-Plugin', pluginMatch.reason === 'disabled' ? 'off' : pluginMatch.reason);
      if (pluginMatch.reason === 'disabled') {
        res.status(200).json({
          ok: true,
          pluginIgnored: true,
          reply: pluginMatch.errorMessage,
          ...(preCallBalance ? { balance: preCallBalance } : {}),
        });
        return;
      }
      res.status(pluginMatch.reason === 'unverified' ? 403 : 400).json({
        code:
          pluginMatch.reason === 'unverified'
            ? 'PLUGIN_VERIFICATION_REQUIRED'
            : 'PLUGIN_ARGUMENT_REQUIRED',
        error: pluginMatch.errorMessage,
        retryable: false,
      });
      return;
    }

    const activePluginId: CrustPluginId | undefined =
      pluginMatch.matched && pluginMatch.allowed ? pluginMatch.pluginId : undefined;
    if (activePluginId) {
      activePluginHeaderValue = activePluginId;
    }

    // 6. Fixed Identity Question & Override Detector (consistent across Free & Budget)
    const identityMatch = !activePluginId
      ? detectIdentityQuestion(latestUserText)
      : { matched: false };
    if (identityMatch.matched && identityMatch.fixedReply) {
      activeIdentityHeaderValue = identityMatch.kind ?? 'fixed';
      recordChatAnalytics(latestUserText, activeConfig, manila);
      const identityTokenCost = 25;
      addTokenUsage(identityTokenCost);
      const updatedIdentityBalance = authUserRecord
        ? deductUserTokens(authUserRecord.id, identityTokenCost, activeModelHeaderValue)
        : undefined;
      const freshIdentityUser = authUserRecord
        ? loadUsersStore().find((u) => u.id === authUserRecord.id)
        : undefined;
      sendSseEvent({ type: 'delta', text: identityMatch.fixedReply });
      sendSseEvent({
        type: 'done',
        text: identityMatch.fixedReply,
        sources: [],
        chatLocked: isChatLocked(),
        ...(updatedIdentityBalance ? { balance: updatedIdentityBalance } : {}),
        identityFixed: true,
        ...(freshIdentityUser ? { user: toPublicAuthUser(freshIdentityUser) } : {}),
        tokenUsage: {
          inputTokens: 15,
          outputTokens: 25,
          totalTokens: identityTokenCost,
          maxOutputTokens: MAX_FREE_TOKENS,
        },
      });
      if (authUserRecord) {
        createAndDeliverNotification({
          recipient: freshIdentityUser ?? authUserRecord,
          kind: 'ai_reply_finished',
          title: 'AI reply finished',
          body: 'VEX AI finished replying to your question.',
          targetTab: 'assistant',
          req,
        });
      }
      res.end();
      return;
    }

    // 6b. Validate optional private photo attachments for Vision Q&A
    const requestedPhotoIds = Array.isArray(body?.photoIds)
      ? body.photoIds
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          .map((id) => id.trim())
      : [];

    if (requestedPhotoIds.length > MAX_PHOTOS_PER_MESSAGE) {
      res.status(400).json({
        code: 'TOO_MANY_PHOTOS',
        error: `You can attach up to ${MAX_PHOTOS_PER_MESSAGE} photos per message.`,
        retryable: false,
      });
      return;
    }

    const loadedVisionPhotos: Array<{
      id: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      base64Data: string;
    }> = [];

    if (requestedPhotoIds.length > 0) {
      if (!authUserRecord) {
        res.status(401).json({
          code: 'PHOTO_AUTH_REQUIRED',
          error: 'Sign in with a free account to attach photos.',
          retryable: false,
        });
        return;
      }

      if (!PHOTO_UPLOAD_ENABLED) {
        res.status(403).json({
          code: 'PHOTO_UPLOAD_DISABLED',
          error: 'Photo uploads are currently turned off.',
          retryable: false,
        });
        return;
      }

      const photoSafety = checkImagePromptSafety(latestUserText);
      if (!photoSafety.safe) {
        res.status(400).json({
          code: 'PHOTO_PROMPT_BLOCKED',
          error: 'I cannot analyze this request because of content safety rules.',
          retryable: false,
        });
        return;
      }

      if (preCallBalance && preCallBalance.totalRemaining < PHOTO_VISION_TOKEN_COST) {
        res.status(402).json({
          code: 'INSUFFICIENT_TOKENS',
          balance: preCallBalance,
          error: `Sending a photo question requires at least ${PHOTO_VISION_TOKEN_COST.toLocaleString()} tokens remaining.`,
          retryable: false,
        });
        return;
      }

      const photosStore = loadPrivatePhotosStore();
      const nowMs = Date.now();
      for (const pid of requestedPhotoIds) {
        const rec = photosStore.find((p) => p.id === pid);
        if (!rec) {
          res.status(404).json({
            code: 'PHOTO_NOT_FOUND',
            error: 'One of your attached photos could not be found. Please re-attach it.',
            retryable: false,
          });
          return;
        }
        if (rec.ownerUserId !== authUserRecord.id) {
          res.status(403).json({
            code: 'PHOTO_FORBIDDEN',
            error: 'You do not have permission to use one of the attached photos.',
            retryable: false,
          });
          return;
        }
        const resolved = path.resolve(PRIVATE_PHOTOS_DIR, rec.filename);
        if (new Date(rec.expiresAt).getTime() <= nowMs || !fs.existsSync(resolved)) {
          res.status(404).json({
            code: 'PHOTO_EXPIRED',
            error: 'One of your attached photos expired. Please attach a fresh photo.',
            retryable: false,
          });
          return;
        }
        const buf = fs.readFileSync(resolved);
        loadedVisionPhotos.push({
          id: rec.id,
          mimeType: rec.mimeType,
          base64Data: buf.toString('base64'),
        });
      }
    }

    // 6c. When image creation is turned off, answer image-generation prompts gracefully with 0 token cost
    if (
      !isImageGenerationEnabled() &&
      loadedVisionPhotos.length === 0 &&
      !activePluginId &&
      detectImageRequest(latestUserText).isImageRequest
    ) {
      sendSseEvent({ type: 'delta', text: IMAGE_CREATION_DISABLED_MESSAGE });
      sendSseEvent({
        type: 'done',
        text: IMAGE_CREATION_DISABLED_MESSAGE,
        sources: [],
        chatLocked: isChatLocked(),
        balance: preCallBalance,
        imageGenerationDisabled: true,
        tokenUsage: {
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          maxOutputTokens: 0,
        },
      });
      res.end();
      return;
    }

    // 6d. Unsupported media generation (image generation only; 3D video is supported) — crisp 1-line refusal
    if (
      loadedVisionPhotos.length === 0 &&
      !activePluginId &&
      detectUnsupportedMediaRequest(latestUserText)
    ) {
      sendSseEvent({ type: 'delta', text: UNSUPPORTED_MEDIA_ONE_LINER });
      sendSseEvent({
        type: 'done',
        text: UNSUPPORTED_MEDIA_ONE_LINER,
        sources: [],
        chatLocked: isChatLocked(),
        balance: preCallBalance,
        tokenUsage: {
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          maxOutputTokens: 0,
        },
      });
      res.end();
      return;
    }

    // 7. Automatic Long-Prompt Mode Detector (runs before main reply)
    const autoPromptMatch = !activePluginId
      ? detectAutoPromptRequest(latestUserText)
      : { isPromptRequest: false, maxWords: 500 };
    const isAutoPrompt = Boolean(autoPromptMatch.isPromptRequest && autoPromptMatch.systemInstruction);
    if (isAutoPrompt) {
      activeAutoPromptHeaderValue = 'true';
    }

    const effectiveMessages =
      pluginMatch.matched && pluginMatch.allowed
        ? messages.map((m, idx) =>
            idx === messages.length - 1 && m.role === 'user'
              ? { ...m, content: pluginMatch.requestText }
              : m
          )
        : messages;

    const route = classifyChatRequest(effectiveMessages, activeConfig);

    const sessionId =
      typeof body?.sessionId === 'string' && body.sessionId.trim()
        ? body.sessionId.trim().slice(0, 64)
        : '';
    const configSignature = buildCompactConfigSignature(activeConfig);
    const staticContextUnchanged = Boolean(
      !activePluginId &&
        !isAutoPrompt &&
        sessionId &&
        sessionStaticPromptSent.get(sessionId) === configSignature &&
        messages.length > 2
    );
    if (sessionId && !activePluginId && !isAutoPrompt) {
      if (sessionStaticPromptSent.size > 200) sessionStaticPromptSent.clear();
      sessionStaticPromptSent.set(sessionId, configSignature);
    }

    const detailPreference = !activePluginId
      ? detectReplyDetailPreference(latestUserText)
      : 'default';
    const isUnclearBare =
      !activePluginId &&
      loadedVisionPhotos.length === 0 &&
      detectUnclearBareQuestion(latestUserText, effectiveMessages.length);
    const reasoningAnalysis = analyzePromptComplexity(latestUserText, effectiveMessages.length);
    const isHardReasoning =
      !activePluginId &&
      !isAutoPrompt &&
      !isUnclearBare &&
      (detectHardReasoningQuestion(latestUserText) || reasoningAnalysis.shouldEscalateThinking);
    const needsCalculator =
      !activePluginId && !isAutoPrompt && !isUnclearBare && detectNeedsCalculator(latestUserText);
    const needsSearch =
      !activePluginId &&
      !isAutoPrompt &&
      !isUnclearBare &&
      (route.needsSearch || detectNeedsLiveWebSearch(latestUserText, activeConfig.SEARCH_ENABLED));

    const isFileCreationRequest =
      !activePluginId &&
      !isAutoPrompt &&
      !isUnclearBare &&
      detectFileCreationRequest(latestUserText);

    let systemInstruction =
      pluginMatch.matched && pluginMatch.allowed
        ? pluginMatch.systemInstruction
        : isAutoPrompt && autoPromptMatch.systemInstruction
        ? `${autoPromptMatch.systemInstruction}\n\n${buildIdentitySystemSection()}`
        : !isFileCreationRequest && route.tier === 'simple' && requestedModelId === 'crust-nova-free' && !isHardReasoning
        ? buildSimpleSystemInstruction(charter, activeConfig, manila, effectiveMessages)
        : !isFileCreationRequest && route.isGeneralNonBakeryQa && requestedModelId === 'crust-nova-free' && !isHardReasoning && !needsSearch
        ? buildGeneralFastSystemInstruction(activeConfig)
        : !isFileCreationRequest &&
          staticContextUnchanged &&
          !route.lookups.allergens &&
          !route.lookups.menu &&
          !route.lookups.preorderOrHours
        ? `You are ${activeConfig.ASSISTANT_NAME || 'VEX AI'}, assistant for ${
            activeConfig.BAKERY_NAME || 'VEX AI'
          }. Config is unchanged from earlier in this chat.
${getTodayDatePromptLine()}
${ANSWER_RULES_BLOCK}
Follow established rules: answer directly with no preamble, ${getReplyLengthRule(
            requestedModelId === 'crust-nova-budget' ? 'long' : activeConfig.REPLY_LENGTH
          )} use lists only for steps or options (numbered steps, table for 3+ items), run independent lookups together, use the calculate tool for math/percentages/currency and show the result, plain text only, never invent facts/numbers/names/links, say when unsure, confirm before irreversible actions, never share another user's info, don't give binding legal/medical/financial advice, if unclear ask 1 short clarifying question, and if out of scope/unable to help offer the closest alternative or ${
            activeConfig.MAIN_PHONE
          }.\n${buildIdentitySystemSection()}${buildLookupSections(
            charter,
            activeConfig,
            route.lookups,
            manila,
            clientTime,
            needsSearch
          )}`
        : buildSystemInstruction(
            charter,
            requestedModelId === 'crust-nova-budget'
              ? { ...activeConfig, REPLY_LENGTH: 'long' }
              : activeConfig,
            route.lookups,
            clientTime,
            needsSearch
          );

    const effortInference = resolveEffortInferenceConfig(
      activeVexEffort,
      activeVexModelConfig,
      isFileCreationRequest
    );

    if (!activePluginId && !isAutoPrompt) {
      const dynamicRules: string[] = [];
      if (requestedModelId === 'crust-nova-budget') {
        dynamicRules.push(
          `PLAN DETAIL (BUDGET): Answer simple questions briefly; give deeper structured detail (up to ${BUDGET_MAX_TOKENS} tokens) only when needed or requested.`
        );
      } else {
        dynamicRules.push(
          `PLAN DETAIL (FREE): Keep answers short and fast by default within ${FREE_MAX_TOKENS} output tokens.`
        );
      }

      if (detailPreference === 'more') {
        dynamicRules.push(
          'USER DETAIL PREFERENCE: The user asked for more detail on this topic—provide a clearer, more complete structured explanation without changing their plan.'
        );
      } else if (detailPreference === 'less') {
        dynamicRules.push(
          'USER DETAIL PREFERENCE: The user asked for a shorter reply—respond in 1 to 2 short, direct sentences only.'
        );
      }

      if (isHardReasoning) {
        dynamicRules.push(
          'HARD QUESTION CHECK: Work through math or logic cleanly in brief numbered steps, state the verified final answer clearly, and include a short "Check:" line plugging the final numbers back into every condition (e.g., showing the values add up to the total and match the difference). Never output raw internal scratchpad.'
        );
      }

      if (isUnclearBare) {
        dynamicRules.push(
          'CLARIFICATION REQUIRED: This request is missing key details. Do not guess or give identity boilerplate—ask one short, concrete clarifying question ending in "?".'
        );
      }

      if (isFileCreationRequest) {
        dynamicRules.push(
          'FILE DELIVERY PRIORITY: The user is asking for a file or project. Ignore short-reply limits and output the COMPLETE finished file(s) inside a single valid <vex-files> JSON block. Do not use placeholders, TODOs, or unfinished stubs.'
        );
      }

      dynamicRules.push(buildReasoningSystemDirective(reasoningAnalysis));
      if (reasoningAnalysis.isCodeOrProjectTask) {
        dynamicRules.push(ADVANCED_PROGRAMMING_PROMPT_SECTION);
      }

      if (activeVexModelConfig?.systemInstruction) {
        dynamicRules.push(`ACTIVE MODEL PROFILE (${activeVexModelConfig.name}):\n${activeVexModelConfig.systemInstruction}`);
      }
      dynamicRules.push(effortInference.directive);
      dynamicRules.push(INTENT_AND_TYPO_COMPREHENSION_RULE);

      const incomingProjectMemory =
        typeof body?.projectMemory === 'string' ? body.projectMemory.trim().slice(0, 2600) : '';
      if (incomingProjectMemory) {
        dynamicRules.push(incomingProjectMemory);
      }

      if (body?.isContinuation === true && typeof body?.partialText === 'string' && body.partialText.trim()) {
        dynamicRules.push(
          `RESPONSE CONTINUATION MODE: Resume smoothly from the EXACT stopping point below without repeating already completed sections:\n"""\n${body.partialText.trim().slice(-1200)}\n"""`
        );
      }

      if (dynamicRules.length > 0) {
        systemInstruction = `${systemInstruction}\n\n${dynamicRules.join('\n')}`;
      }
    } else {
      systemInstruction = `${systemInstruction}\n\n${effortInference.directive}\n${INTENT_AND_TYPO_COMPREHENSION_RULE}`;
    }

    if (loadedVisionPhotos.length > 0) {
      systemInstruction = `${systemInstruction}\n\nThe user attached ${loadedVisionPhotos.length} photo(s) with this question. Inspect the image details directly. If the photo is blurry, dark, cropped, or unreadable so you cannot answer reliably, clearly say what is hard to see and ask for a clearer photo instead of guessing.`;
    }

    if (!activePluginId && !isAutoPrompt && trimmedHistory.conversationSummary) {
      const resetNote = trimmedHistory.contextResetTriggered
        ? `Automatic context reset ran at ${Math.round(
            trimmedHistory.usageRatioBeforeReset * 100
          )}% context capacity (older turns cleared; preferences, active tasks, and instructions preserved; permanent settings untouched). `
        : '';
      systemInstruction = `${systemInstruction}\n\n${resetNote}Restored conversation memory (<300 words): ${trimmedHistory.conversationSummary}`;
    }

    const lastUserMessageIndex = (() => {
      for (let i = effectiveMessages.length - 1; i >= 0; i--) {
        if (effectiveMessages[i].role === 'user') return i;
      }
      return -1;
    })();

    const contents: Array<{
      role: string;
      parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
    }> = effectiveMessages.map((m, idx) => {
      const baseParts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [
        { text: m.content || (idx === lastUserMessageIndex && loadedVisionPhotos.length > 0 ? 'Please look at this photo.' : '') },
      ];
      if (idx === lastUserMessageIndex && loadedVisionPhotos.length > 0) {
        for (const p of loadedVisionPhotos) {
          baseParts.push({
            inlineData: {
              mimeType: p.mimeType,
              data: p.base64Data,
            },
          });
        }
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: baseParts,
      };
    });

    if (body.confirmedAction) {
      contents.push({
        role: 'user',
        parts: [
          {
            text: body.confirmedAction.approved
              ? `[User confirmed action: ${body.confirmedAction.actionType} — ${body.confirmedAction.summary} (${body.confirmedAction.target}). Confirm concisely.]`
              : `[User cancelled action: ${body.confirmedAction.actionType} — ${body.confirmedAction.summary}. Acknowledge calmly.]`,
          },
        ],
      });
    }

    let finalText = '';
    let finalSources: SourceLink[] = [];
    let finalFinishReason: string | undefined;
    let failedFinishReason = false;
    let loggedInputTokens = 0;
    let loggedOutputTokens = 0;
    let loggedTotalTokens = 0;
    let loggedMaxOutputTokens = DEFAULT_OUTPUT_TOKEN_CAP;
    let lastModelError: unknown = null;
    const hasVisionPhotos = loadedVisionPhotos.length > 0;
    let lastAttemptTimeoutMs = hasVisionPhotos
      ? PHOTO_VISION_TIMEOUT_MS
      : FREE_TIMEOUT_SECONDS * 1000;
    let lastAttemptedModel =
      hasVisionPhotos && selectedModelSpec.provider === 'gemini'
        ? PHOTO_VISION_MODEL_ID
        : selectedModelSpec.modelId;

    const useOpenAiForTurn =
      (isValidVexModelId(body?.vexModelId) && activeVexModelConfig?.provider === 'openai') ||
      (!isValidVexModelId(body?.vexModelId) && selectedModelSpec.provider === 'openai');

    if (useOpenAiForTurn) {
      const isVexModelTurn = useExplicitVexModel && Boolean(activeVexModelConfig);
      const budgetModelId = isVexModelTurn
        ? activeVexModelConfig!.providerModelId
        : selectedModelSpec.modelId;
      const isOpenAiReasoningModel = /^(?:o[134](?:-|$)|gpt-5(?:-|$))/i.test(budgetModelId);
      lastAttemptedModel = budgetModelId;
      activeModelHeaderValue = budgetModelId;
      activeVexProviderHeaderValue = 'openai';

      const openAiBaseUrl = (
        process.env.OPENAI_API_BASE_URL?.trim() || 'https://api.openai.com/v1'
      ).replace(/\/+$/, '');
      const budgetCapRemaining = Math.max(
        1,
        BUDGET_PER_USER_TOKEN_CAP - Math.max(0, authUserRecord?.budgetTokensUsed ?? 0)
      );
      const maxTokens = isVexModelTurn
        ? Math.max(
            256,
            Math.min(
              16_384,
              detailPreference === 'less' && !isFileCreationRequest
                ? Math.min(280, effortInference.maxOutputTokens)
                : effortInference.maxOutputTokens
            )
          )
        : Math.min(
            detailPreference === 'less' ? Math.min(220, BUDGET_MAX_TOKENS) : BUDGET_MAX_TOKENS,
            budgetCapRemaining,
            preCallBalance?.totalRemaining ?? BUDGET_MAX_TOKENS
          );
      loggedMaxOutputTokens = maxTokens;

      const openAiMessages = [
        { role: 'system', content: systemInstruction },
        ...effectiveMessages.map((m, idx) => {
          if (idx === lastUserMessageIndex && hasVisionPhotos) {
            return {
              role: 'user',
              content: [
                { type: 'text', text: m.content || 'Please look at this photo.' },
                ...loadedVisionPhotos.map((p) => ({
                  type: 'image_url',
                  image_url: { url: `data:${p.mimeType};base64,${p.base64Data}` },
                })),
              ],
            };
          }
          return {
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.content,
          };
        }),
        ...(body.confirmedAction
          ? [
              {
                role: 'user',
                content: body.confirmedAction.approved
                  ? `[User confirmed action: ${body.confirmedAction.actionType} — ${body.confirmedAction.summary} (${body.confirmedAction.target}). Confirm concisely.]`
                  : `[User cancelled action: ${body.confirmedAction.actionType} — ${body.confirmedAction.summary}. Acknowledge calmly.]`,
              },
            ]
          : []),
      ];

      const openAiTimeoutMs = hasVisionPhotos
        ? PHOTO_VISION_TIMEOUT_MS
        : Math.max(
            isOpenAiReasoningModel || activeVexEffort === 'high' ? 45_000 : 30_000,
            effortInference.timeoutFloorMs || 0
          );
      const openAiRetryBackoffMs = Number(process.env.CRUST_429_RETRY_DELAY_MS ?? 1200);
      lastAttemptTimeoutMs = openAiTimeoutMs;
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), openAiTimeoutMs);
      try {
        const openAiRequestBody: Record<string, unknown> = {
          model: budgetModelId,
          messages: openAiMessages,
          stream: true,
          stream_options: { include_usage: true },
        };
        if (isOpenAiReasoningModel) {
          openAiRequestBody.max_completion_tokens = maxTokens;
          openAiRequestBody.reasoning_effort = activeVexEffort;
        } else {
          openAiRequestBody.max_tokens = maxTokens;
        }

        let openAiRes: Response | null = null;
        let openAiErrBodyText = '';
        for (let oaAttempt = 0; oaAttempt < 2; oaAttempt += 1) {
          openAiRes = await fetch(`${openAiBaseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${openAiApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(openAiRequestBody),
            signal: controller.signal,
          });
          if (openAiRes.ok) {
            break;
          }
          openAiErrBodyText = await openAiRes.text().catch(() => '');
          const isBillingQuotaExhausted = /insufficient_quota|exceeded your current quota|billing/i.test(
            openAiErrBodyText
          );
          const isRetryableTransient =
            (openAiRes.status === 429 && !isBillingQuotaExhausted) || openAiRes.status === 503;
          if (!isRetryableTransient || oaAttempt === 1) {
            break;
          }
          if (openAiRetryBackoffMs > 0 && !controller.signal.aborted) {
            await new Promise((r) => setTimeout(r, openAiRetryBackoffMs));
          }
        }

        if (!openAiRes || !openAiRes.ok) {
          const errStatus = openAiRes?.status ?? 502;
          const err = new Error(
            redactGeminiSecrets(openAiErrBodyText) || `OpenAI API error (${errStatus})`
          ) as Error & { status?: number };
          err.status = errStatus;
          throw err;
        }

        if (!openAiRes.body) {
          throw new Error('Missing OpenAI response stream body.');
        }

        const reader = openAiRes.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let sseBuffer = '';
        let attemptText = '';
        let attemptInputTokens = 0;
        let attemptOutputTokens = 0;
        let attemptTokens = 0;
        let attemptFinishReason: string | undefined;

        const handleOpenAiLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) return;
          const dataStr = trimmed.slice(5).trim();
          if (dataStr === '[DONE]') return;
          let parsed: {
            error?: { message?: string; code?: string; type?: string };
            choices?: Array<{
              delta?: { content?: string };
              finish_reason?: string | null;
            }>;
            usage?: {
              prompt_tokens?: number;
              completion_tokens?: number;
              total_tokens?: number;
            };
          };
          try {
            parsed = JSON.parse(dataStr) as typeof parsed;
          } catch {
            return;
          }

          if (parsed.error?.message) {
            const streamErr = new Error(redactGeminiSecrets(parsed.error.message)) as Error & {
              status?: number;
            };
            streamErr.status = parsed.error.code === 'insufficient_quota' ? 429 : 502;
            throw streamErr;
          }

          if (parsed.usage) {
            if (typeof parsed.usage.prompt_tokens === 'number') {
              attemptInputTokens = Math.max(attemptInputTokens, parsed.usage.prompt_tokens);
            }
            if (typeof parsed.usage.completion_tokens === 'number') {
              attemptOutputTokens = Math.max(attemptOutputTokens, parsed.usage.completion_tokens);
            }
            if (typeof parsed.usage.total_tokens === 'number') {
              attemptTokens = Math.max(attemptTokens, parsed.usage.total_tokens);
            }
          }

          const choice = parsed.choices?.[0];
          if (choice?.finish_reason) {
            attemptFinishReason = String(choice.finish_reason);
          }
          const deltaText = choice?.delta?.content;
          if (typeof deltaText === 'string' && deltaText.length > 0) {
            attemptText += deltaText;
            if (attemptText.trim().length > 0) {
              sendSseEvent({ type: 'delta', text: deltaText });
            }
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (value) {
            sseBuffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
            const lines = sseBuffer.split('\n');
            sseBuffer = lines.pop() ?? '';
            for (const line of lines) handleOpenAiLine(line);
          }
          if (done) {
            sseBuffer += decoder.decode().replace(/\r\n/g, '\n');
            for (const line of sseBuffer.split('\n')) handleOpenAiLine(line);
            break;
          }
        }

        const resolvedTotal =
          attemptTokens > 0 ? attemptTokens : attemptInputTokens + attemptOutputTokens;
        loggedInputTokens = attemptInputTokens;
        loggedOutputTokens = attemptOutputTokens;
        loggedTotalTokens = resolvedTotal;
        addTokenUsage(resolvedTotal);

        let budgetUsedAfter = Math.max(0, authUserRecord?.budgetTokensUsed ?? 0);
        if (authUserRecord && !isVexModelTurn && requestedModelId === 'crust-nova-budget') {
          const usersList = loadUsersStore();
          const userIdx = usersList.findIndex((u) => u.id === authUserRecord.id);
          if (userIdx !== -1 && resolvedTotal > 0) {
            budgetUsedAfter = Math.max(0, usersList[userIdx].budgetTokensUsed ?? 0) + resolvedTotal;
            usersList[userIdx] = {
              ...usersList[userIdx],
              budgetTokensUsed: budgetUsedAfter,
              updatedAt: new Date().toISOString(),
            };
            saveUsersStore(usersList);
          }
        }

        console.info('[Crust AI OpenAI Usage]', {
          userId: authUserRecord?.id ?? 'guest',
          plan: userPlan,
          vexModelId: isVexModelTurn ? activeVexModelId : undefined,
          crustModelId: requestedModelId,
          model: budgetModelId,
          effort: activeVexEffort,
          promptTokens: attemptInputTokens,
          completionTokens: attemptOutputTokens,
          totalTokens: resolvedTotal,
        });

        finalFinishReason = attemptFinishReason ?? 'stop';
        if (attemptText.trim().length > 0) {
          finalText = attemptText.trim();
        } else {
          lastModelError = new Error('Empty model reply');
        }
      } catch (openAiErr) {
        const isAbortTimeout =
          controller.signal.aborted ||
          (openAiErr instanceof Error && openAiErr.name === 'AbortError');
        lastModelError = isAbortTimeout
          ? new Error(`Model call timed out after ${Math.round(openAiTimeoutMs / 1000)}s`)
          : openAiErr;
      } finally {
        clearTimeout(timeoutHandle);
      }
    } else {
      const effectiveVexProvider: 'helium' | 'gemini' =
        activeVexModelConfig?.id === 'vex-intelligence'
          ? 'gemini'
          : !useExplicitVexModel && requestedAiProvider === 'gemini' && hasActiveProForChat
          ? 'gemini'
          : 'helium';
      const interactionModelId =
        isValidVexModelId(body?.vexModelId) && activeVexModelConfig
          ? activeVexModelConfig.providerModelId
          : effectiveVexProvider === 'helium'
          ? (process.env.GEMINI_HELIUM_MODEL_ID?.trim() || 'gemini-3.5-flash-lite')
          : (process.env.GEMINI_STRONG_MODEL_ID?.trim() || 'gemini-3.5-flash-lite');
      const shouldUseInteractionsFastPath =
        !needsSearch &&
        !needsCalculator &&
        Boolean(ai.interactions && typeof ai.interactions.create === 'function');
      let completedViaInteractions = false;

      if (shouldUseInteractionsFastPath) {
        const thinkingLevel =
          isValidVexModelId(body?.vexModelId) && activeVexModelConfig
            ? effortInference.interactionsThinking
            : activeVexEffort === 'high'
            ? 'high'
            : activeVexEffort === 'low'
            ? 'low'
            : resolveThinkingLevelForProvider(
                effectiveVexProvider,
                body?.thinkingLevel !== undefined
                  ? requestedSpeedMode
                  : isHardReasoning
                  ? 'deep'
                  : effectiveVexProvider === 'helium'
                  ? 'fast'
                  : 'balanced'
              );
        const fastPathTimeoutMs = hasVisionPhotos
          ? PHOTO_VISION_TIMEOUT_MS
          : Math.max(
              effortInference.timeoutFloorMs,
              (thinkingLevel === 'high' || isHardReasoning
                ? Math.max(FREE_TIMEOUT_SECONDS, 25)
                : FREE_TIMEOUT_SECONDS) * 1000
            );
        const maxInteractionOutputTokens =
          isValidVexModelId(body?.vexModelId) && activeVexModelConfig
            ? Math.max(256, Math.min(8192, effortInference.maxOutputTokens))
            : activePluginId || isAutoPrompt
            ? isAutoPrompt
              ? 1600
              : 1024
            : detailPreference === 'more' || isHardReasoning
            ? Math.max(FREE_MAX_TOKENS, 1200)
            : requestedModelId === 'crust-nova-free' && route.tier === 'simple'
            ? Math.min(120, FREE_MAX_TOKENS)
            : requestedModelId === 'crust-nova-free' && detailPreference === 'less'
            ? Math.min(160, FREE_MAX_TOKENS)
            : requestedModelId === 'crust-nova-free' &&
              route.isGeneralNonBakeryQa &&
              latestUserText.trim().length <= 60
            ? Math.min(180, FREE_MAX_TOKENS)
            : FREE_MAX_TOKENS;

        lastAttemptedModel = interactionModelId;
        activeModelHeaderValue = interactionModelId;
        activeVexProviderHeaderValue = effectiveVexProvider;
        loggedMaxOutputTokens = maxInteractionOutputTokens;
        lastAttemptTimeoutMs = fastPathTimeoutMs;

        // Build clean multi-turn transcript for stateless (store: false) Interactions API call
        const historyTranscriptLines: string[] = [];
        const priorMessages = effectiveMessages.slice(0, -1);
        for (const msg of priorMessages) {
          const roleLabel = msg.role === 'assistant' ? 'Assistant' : 'User';
          const textPart = (msg.content || '').trim();
          if (textPart) historyTranscriptLines.push(`${roleLabel}: ${textPart}`);
        }
        const currentTurnMessage = effectiveMessages[effectiveMessages.length - 1];
        const currentTurnText = body.confirmedAction
          ? body.confirmedAction.approved
            ? `[User confirmed action: ${body.confirmedAction.actionType} — ${body.confirmedAction.summary} (${body.confirmedAction.target}). Confirm concisely.]`
            : `[User cancelled action: ${body.confirmedAction.actionType} — ${body.confirmedAction.summary}. Acknowledge calmly.]`
          : (currentTurnMessage?.content || '').trim() ||
            (hasVisionPhotos ? 'Please analyze this photo.' : 'Hello');
        const combinedPrompt =
          historyTranscriptLines.length > 0
            ? `Recent conversation:\n${historyTranscriptLines.join('\n')}\n\nUser: ${currentTurnText}`
            : currentTurnText;

        const interactionInput = hasVisionPhotos
          ? [
              { type: 'text' as const, text: combinedPrompt },
              ...loadedVisionPhotos.map((p) => ({
                type: 'image' as const,
                mime_type: p.mimeType,
                data: p.base64Data,
              })),
            ]
          : combinedPrompt;

        const controller = new AbortController();
        const timeoutHandle = setTimeout(() => controller.abort(), fastPathTimeoutMs);
        let attemptText = '';
        let attemptInputTokens = 0;
        let attemptOutputTokens = 0;
        let attemptTokens = 0;
        let sawErrorEvent = false;

        try {
          const interactionStream = await Promise.race([
            ai.interactions.create(
              {
                model: interactionModelId,
                system_instruction: systemInstruction,
                input: interactionInput as never,
                generation_config: {
                  thinking_level: thinkingLevel,
                  max_output_tokens: maxInteractionOutputTokens,
                },
                stream: true,
                store: false,
              } as never,
              { signal: controller.signal } as never
            ),
            new Promise<never>((_, reject) => {
              controller.signal.addEventListener('abort', () =>
                reject(
                  new Error(
                    `Model call timed out after ${Math.round(fastPathTimeoutMs / 1000)}s`
                  )
                )
              );
            }),
          ]);

          for await (const rawEvt of interactionStream as unknown as AsyncIterable<Record<string, unknown>>) {
            const eventType = String(rawEvt?.event_type ?? '');
            if (eventType === 'error') {
              sawErrorEvent = true;
              const errObj = rawEvt?.error as { message?: string } | undefined;
              throw new Error(errObj?.message || 'Interactions stream returned an error.');
            }
            if (eventType === 'step.delta' || eventType === 'content.delta') {
              const delta = rawEvt?.delta as { type?: string; text?: string } | undefined;
              if (delta?.type === 'text' && typeof delta.text === 'string' && delta.text.length > 0) {
                attemptText += delta.text;
                if (attemptText.trim().length > 0) {
                  sendSseEvent({ type: 'delta', text: delta.text });
                }
              }
            } else if (
              eventType === 'interaction.completed' ||
              eventType === 'interaction.complete'
            ) {
              const interaction = rawEvt?.interaction as
                | {
                    usage?: {
                      total_input_tokens?: number;
                      total_output_tokens?: number;
                      total_tokens?: number;
                    };
                  }
                | undefined;
              if (interaction?.usage) {
                if (typeof interaction.usage.total_input_tokens === 'number') {
                  attemptInputTokens = Math.max(
                    attemptInputTokens,
                    interaction.usage.total_input_tokens
                  );
                }
                if (typeof interaction.usage.total_output_tokens === 'number') {
                  attemptOutputTokens = Math.max(
                    attemptOutputTokens,
                    interaction.usage.total_output_tokens
                  );
                }
                if (typeof interaction.usage.total_tokens === 'number') {
                  attemptTokens = Math.max(attemptTokens, interaction.usage.total_tokens);
                }
              }
            }
          }

          if (!sawErrorEvent && attemptText.trim().length > 0) {
            const resolvedTotal =
              attemptTokens > 0
                ? attemptTokens
                : attemptInputTokens + attemptOutputTokens;
            loggedInputTokens += attemptInputTokens;
            loggedOutputTokens += attemptOutputTokens;
            loggedTotalTokens += resolvedTotal;
            addTokenUsage(resolvedTotal);
            finalText = attemptText.trim();
            finalFinishReason = 'STOP';
            completedViaInteractions = true;
            console.info('[VEX AI Interactions Usage]', {
              provider: effectiveVexProvider,
              model: interactionModelId,
              thinkingLevel,
              inputTokens: attemptInputTokens,
              outputTokens: attemptOutputTokens,
              totalTokens: resolvedTotal,
            });
          } else {
            lastModelError = new Error('Empty Interactions stream reply');
          }
        } catch (interErr: unknown) {
          lastModelError = interErr;
          const interHttpErr = classifyGeminiHttpError(interErr);
          if (attemptText.trim().length > 0 || interHttpErr.isNonRetryableAuthOrModel) {
            // Partial response already streamed or non-retryable 401/403/404 error; skip redundant fallback
            completedViaInteractions = true;
            finalText = '';
          } else {
            console.warn('[VEX AI Interactions Fallback]', {
              provider: effectiveVexProvider,
              model: interactionModelId,
              statusCode: interHttpErr.upstreamStatus,
              responseBody: interHttpErr.redactedBody.slice(0, 240),
            });
          }
        } finally {
          clearTimeout(timeoutHandle);
        }
      }

      if (!completedViaInteractions) {
      const fastModel =
        loadedVisionPhotos.length > 0
          ? PHOTO_VISION_MODEL_ID
          : isValidVexModelId(body?.vexModelId) && activeVexModelConfig
          ? activeVexModelConfig.providerModelId
          : selectedModelSpec.modelId || FREE_PROVIDER_MODEL_ID;
      const routedModel =
        isValidVexModelId(body?.vexModelId) && activeVexModelConfig && loadedVisionPhotos.length === 0
          ? activeVexModelConfig.providerModelId
          : selectGeminiModelForQuestion({
              selectedModelId: requestedModelId,
              isHardQuestion: isHardReasoning,
              needsSearch,
              hasVisionPhotos: loadedVisionPhotos.length > 0,
            });
      const freeDefaultCap = Math.min(
        FREE_MAX_TOKENS,
        activeConfig.MAX_OUTPUT_TOKENS || FREE_MAX_TOKENS
      );
      const effectiveFreeCap =
        detailPreference === 'less'
          ? Math.min(160, freeDefaultCap)
          : detailPreference === 'more'
          ? FREE_MAX_TOKENS
          : route.tier === 'simple'
          ? Math.min(120, freeDefaultCap)
          : freeDefaultCap;
      const strongHardCap = Math.max(effectiveFreeCap, 900);

      const allowGoogleSearch =
        needsSearch &&
        ENABLE_GOOGLE_SEARCH_GROUNDING &&
        Date.now() >= googleSearchCooldownUntil;

      const effectiveEffortCap = isValidVexModelId(body?.vexModelId)
        ? effortInference.maxOutputTokens
        : effectiveFreeCap;
      const effectiveEffortThinking = isValidVexModelId(body?.vexModelId)
        ? effortInference.geminiSdkThinking
        : undefined;

      const fileModeMaxTokens = 8192;
      const modelAttempts: Array<{
        model: string;
        withSearch: boolean;
        withCalculator: boolean;
        maxOutputTokens: number;
        thinkingLevel?: ThinkingLevel;
      }> = isFileCreationRequest
        ? [
            {
              model: STRONG_PROVIDER_MODEL_ID,
              withSearch: false,
              withCalculator: false,
              maxOutputTokens: fileModeMaxTokens,
              thinkingLevel:
                effectiveEffortThinking ??
                getThinkingLevelForModel(STRONG_PROVIDER_MODEL_ID, false, true),
            },
            {
              model: fastModel,
              withSearch: false,
              withCalculator: false,
              maxOutputTokens: fileModeMaxTokens,
              thinkingLevel:
                effectiveEffortThinking ?? getThinkingLevelForModel(fastModel, true),
            },
          ]
        : activePluginId || isAutoPrompt
        ? [
            {
              model: fastModel,
              withSearch: false,
              withCalculator: false,
              maxOutputTokens: isAutoPrompt ? 1600 : 1024,
              thinkingLevel:
                effectiveEffortThinking ?? getThinkingLevelForModel(fastModel, true),
            },
            {
              model: fastModel,
              withSearch: false,
              withCalculator: false,
              maxOutputTokens: isAutoPrompt ? 1600 : 1024,
              thinkingLevel:
                effectiveEffortThinking ?? getThinkingLevelForModel(fastModel, true),
            },
          ]
        : (route.tier === 'simple' || route.isGeneralNonBakeryQa) &&
          !isHardReasoning &&
          !needsCalculator &&
          !allowGoogleSearch
        ? [
            {
              model: fastModel,
              withSearch: false,
              withCalculator: false,
              maxOutputTokens: effectiveEffortCap,
              thinkingLevel:
                effectiveEffortThinking ?? getThinkingLevelForModel(fastModel, true),
            },
          ]
        : [
            {
              model: routedModel,
              withSearch: allowGoogleSearch,
              withCalculator: needsCalculator,
              maxOutputTokens: isValidVexModelId(body?.vexModelId)
                ? effectiveEffortCap
                : routedModel === STRONG_PROVIDER_MODEL_ID
                ? strongHardCap
                : effectiveFreeCap,
              thinkingLevel:
                effectiveEffortThinking ??
                getThinkingLevelForModel(routedModel, !isHardReasoning, isHardReasoning),
            },
            {
              model: fastModel,
              withSearch: false,
              withCalculator: needsCalculator,
              maxOutputTokens: isValidVexModelId(body?.vexModelId)
                ? effectiveEffortCap
                : isHardReasoning
                ? strongHardCap
                : effectiveFreeCap,
              thinkingLevel:
                effectiveEffortThinking ??
                getThinkingLevelForModel(fastModel, !isHardReasoning, isHardReasoning),
            },
          ];

      const freeTimeoutMs = hasVisionPhotos || isFileCreationRequest
        ? 60_000
        : Math.max(
            effortInference.timeoutFloorMs,
            (isHardReasoning || needsSearch || activeVexEffort === 'high'
              ? Math.max(FREE_TIMEOUT_SECONDS, 25)
              : FREE_TIMEOUT_SECONDS) * 1000
          );

      const geminiRetryBackoffMs = Number(process.env.CRUST_429_RETRY_DELAY_MS ?? 1200);
      for (let modelIdx = 0; modelIdx < modelAttempts.length; modelIdx++) {
        const attemptConfig = modelAttempts[modelIdx];
        lastAttemptedModel = attemptConfig.model;
        activeModelHeaderValue = attemptConfig.model;
        loggedMaxOutputTokens = attemptConfig.maxOutputTokens;
        let retriedSameAttemptOnRateLimit = false;

        while (true) {
          let attemptInputTokens = 0;
          let attemptOutputTokens = 0;
          let attemptTokens = 0;

          try {
            let attemptText = '';
            let sawValidParts = false;
            const seenUrls = new Set<string>();
            const attemptSources: SourceLink[] = [];
            let attemptFinishReason: string | undefined;
            let attemptFailedFinish = false;

            const hasAnyTools = attemptConfig.withSearch || attemptConfig.withCalculator;
            const cachedContentName =
              !hasAnyTools && !hasVisionPhotos
                ? await getOrCreateGeminiContextCache(attemptConfig.model, systemInstruction)
                : null;

            const fallbackSystemInstruction =
              needsSearch && !attemptConfig.withSearch
                ? `${systemInstruction}\n\nNOTE: Live web search is unavailable right now. Do not guess live prices, exchange rates, weather, current hours, or recent news—clearly say you cannot check the live figure right now.`
                : systemInstruction;

            const config: Record<string, unknown> = cachedContentName
              ? {
                  cachedContent: cachedContentName,
                  maxOutputTokens: attemptConfig.maxOutputTokens,
                }
              : {
                  systemInstruction: fallbackSystemInstruction,
                  maxOutputTokens: attemptConfig.maxOutputTokens,
                };
            if (attemptConfig.thinkingLevel) {
              config.thinkingConfig = { thinkingLevel: attemptConfig.thinkingLevel };
            }
            if (hasAnyTools) {
              const tools: Array<Record<string, unknown>> = [];
              if (attemptConfig.withSearch) {
                tools.push({ googleSearch: {} });
              }
              if (attemptConfig.withCalculator) {
                tools.push({ functionDeclarations: [CALCULATOR_FUNCTION_DECLARATION] });
              }
              config.tools = tools;
              if (attemptConfig.withSearch && attemptConfig.withCalculator) {
                config.toolConfig = { includeServerSideToolInvocations: true };
              }
            }

            const attemptTimeoutMs = hasVisionPhotos
              ? PHOTO_VISION_TIMEOUT_MS
              : modelIdx < modelAttempts.length - 1
              ? Math.min(freeTimeoutMs, 12_000)
              : freeTimeoutMs;
            lastAttemptTimeoutMs = attemptTimeoutMs;
            const controller = new AbortController();
            const timeoutHandle = setTimeout(() => controller.abort(), attemptTimeoutMs);
            try {
              const workingContents: Array<Record<string, unknown>> = contents.map((c) => ({ ...c }));
              let resolvedDirectWithoutStream = false;

              if (attemptConfig.withCalculator) {
                for (let toolRound = 0; toolRound < 3; toolRound++) {
                  const toolResp = await Promise.race([
                    ai.models.generateContent({
                      model: attemptConfig.model,
                      contents: workingContents as never,
                      config: { ...config, abortSignal: controller.signal } as never,
                    }),
                    new Promise<never>((_, reject) => {
                      controller.signal.addEventListener('abort', () =>
                        reject(
                          new Error(`Model call timed out after ${Math.round(attemptTimeoutMs / 1000)}s`)
                        )
                      );
                    }),
                  ]);

                  const extractedTool = extractChunkText(toolResp);
                  if (typeof extractedTool.inputTokens === 'number') {
                    attemptInputTokens += extractedTool.inputTokens;
                  }
                  if (typeof extractedTool.outputTokens === 'number') {
                    attemptOutputTokens += extractedTool.outputTokens;
                  }
                  if (typeof extractedTool.totalTokens === 'number' && extractedTool.totalTokens > 0) {
                    attemptTokens += extractedTool.totalTokens;
                  }
                  for (const src of extractedTool.sources) {
                    if (!seenUrls.has(src.url) && attemptSources.length < 3) {
                      seenUrls.add(src.url);
                      attemptSources.push(src);
                    }
                  }

                  const fnCalls = toolResp.functionCalls;
                  const previousContent = toolResp.candidates?.[0]?.content;
                  if (fnCalls && fnCalls.length > 0 && previousContent) {
                    workingContents.push(previousContent as unknown as Record<string, unknown>);
                    const fnResponseParts = fnCalls.map((fc) => ({
                      functionResponse: {
                        ...(fc.id ? { id: fc.id } : {}),
                        name: fc.name ?? 'calculate',
                        response: {
                          response: runCalculatorTool(fc.args),
                        },
                      },
                    }));
                    workingContents.push({
                      role: 'user',
                      parts: fnResponseParts,
                    });
                    continue;
                  }

                  if (extractedTool.hasValidParts && extractedTool.text.trim().length > 0) {
                    sawValidParts = true;
                    attemptFinishReason = extractedTool.finishReason;
                    if (
                      extractedTool.finishReason &&
                      FAILED_FINISH_REASONS.has(String(extractedTool.finishReason).toUpperCase())
                    ) {
                      attemptFailedFinish = true;
                    } else {
                      attemptText = extractedTool.text;
                      sendSseEvent({ type: 'delta', text: attemptText });
                    }
                    resolvedDirectWithoutStream = true;
                  }
                  break;
                }
              }

              if (!resolvedDirectWithoutStream) {
                const streamPromise = ai.models.generateContentStream({
                  model: attemptConfig.model,
                  contents: workingContents as never,
                  config: { ...config, abortSignal: controller.signal } as never,
                });
                const stream = await Promise.race([
                  streamPromise,
                  new Promise<never>((_, reject) => {
                    controller.signal.addEventListener('abort', () =>
                      reject(
                        new Error(`Model call timed out after ${Math.round(attemptTimeoutMs / 1000)}s`)
                      )
                    );
                  }),
                ]);

                for await (const chunk of stream) {
                  const extracted = extractChunkText(chunk);

                  if (typeof extracted.inputTokens === 'number') {
                    attemptInputTokens = Math.max(attemptInputTokens, extracted.inputTokens);
                  }
                  if (typeof extracted.outputTokens === 'number') {
                    attemptOutputTokens = Math.max(attemptOutputTokens, extracted.outputTokens);
                  }
                  if (typeof extracted.totalTokens === 'number' && extracted.totalTokens > 0) {
                    attemptTokens = Math.max(attemptTokens, extracted.totalTokens);
                  }
                  if (extracted.hasValidParts) {
                    sawValidParts = true;
                  }
                  if (extracted.finishReason) {
                    attemptFinishReason = extracted.finishReason;
                    if (FAILED_FINISH_REASONS.has(String(extracted.finishReason).toUpperCase())) {
                      attemptFailedFinish = true;
                    }
                  }
                  for (const src of extracted.sources) {
                    if (!seenUrls.has(src.url) && attemptSources.length < 3) {
                      seenUrls.add(src.url);
                      attemptSources.push(src);
                    }
                  }

                  if (extracted.text && !attemptFailedFinish) {
                    attemptText += extracted.text;
                    if (attemptText.trim().length > 0) {
                      sendSseEvent({ type: 'delta', text: extracted.text });
                    }
                  }
                }
              }
            } finally {
              clearTimeout(timeoutHandle);
            }

            const resolvedTotal =
              attemptTokens > 0 ? attemptTokens : attemptInputTokens + attemptOutputTokens;
            loggedInputTokens += attemptInputTokens;
            loggedOutputTokens += attemptOutputTokens;
            loggedTotalTokens += resolvedTotal;
            addTokenUsage(resolvedTotal);

            console.info('[Crust AI Token Usage]', {
              crustModelId: requestedModelId,
              model: attemptConfig.model,
              inputTokens: attemptInputTokens,
              outputTokens: attemptOutputTokens,
              totalTokens: resolvedTotal,
              maxOutputTokens: attemptConfig.maxOutputTokens,
              historyTurnsSent: contents.length,
              droppedTurns: trimmedHistory.droppedCount,
              contextResetTriggered: trimmedHistory.contextResetTriggered,
              contextUsagePct: Math.round(trimmedHistory.usageRatioBeforeReset * 100),
              hasSummary: Boolean(trimmedHistory.conversationSummary),
              compactedDocs: trimmedHistory.deduplicatedAttachmentsCount,
              staticContextDelta: staticContextUnchanged,
              contextCacheHit: Boolean(cachedContentName),
            });

            finalFinishReason = attemptFinishReason;
            failedFinishReason = attemptFailedFinish;

            if (sawValidParts && !attemptFailedFinish && attemptText.trim().length > 0) {
              finalText = attemptText.trim();
              finalSources = attemptSources.slice(0, 3);
              break;
            }

            console.warn('[Crust AI] Empty or blocked finish reason:', {
              model: attemptConfig.model,
              finishReason: attemptFinishReason ?? 'EMPTY',
            });

            lastModelError = new Error(
              attemptFailedFinish
                ? `Blocked/failed finishReason: ${attemptFinishReason ?? 'UNKNOWN'}`
                : 'Empty model reply'
            );

            break;
          } catch (attemptErr: unknown) {
            const resolvedTotal =
              attemptTokens > 0 ? attemptTokens : attemptInputTokens + attemptOutputTokens;
            loggedInputTokens += attemptInputTokens;
            loggedOutputTokens += attemptOutputTokens;
            loggedTotalTokens += resolvedTotal;
            addTokenUsage(resolvedTotal);

            if (resolvedTotal > 0 || attemptInputTokens > 0 || attemptOutputTokens > 0) {
              console.info('[Crust AI Token Usage - Failed Attempt]', {
                crustModelId: requestedModelId,
                model: attemptConfig.model,
                inputTokens: attemptInputTokens,
                outputTokens: attemptOutputTokens,
                totalTokens: resolvedTotal,
                maxOutputTokens: attemptConfig.maxOutputTokens,
              });
            }

            lastModelError = attemptErr;
            const errText = attemptErr instanceof Error ? attemptErr.message : '';
            const errCode = (attemptErr as { status?: number; code?: number; statusCode?: number } | null)
              ?.status ??
              (attemptErr as { status?: number; code?: number; statusCode?: number } | null)?.code ??
              (attemptErr as { status?: number; code?: number; statusCode?: number } | null)?.statusCode;
            const isTransient429Or503 =
              errCode === 429 ||
              errCode === 503 ||
              errText.includes('429') ||
              errText.includes('RESOURCE_EXHAUSTED') ||
              errText.includes('503') ||
              errText.includes('UNAVAILABLE') ||
              errText.toLowerCase().includes('high demand');

            if (
              !headersSent &&
              isTransient429Or503 &&
              !retriedSameAttemptOnRateLimit &&
              modelIdx >= modelAttempts.length - 1
            ) {
              retriedSameAttemptOnRateLimit = true;
              if (geminiRetryBackoffMs > 0) {
                await new Promise((r) => setTimeout(r, geminiRetryBackoffMs));
              }
              continue;
            }

            if (attemptConfig.withSearch && isTransient429Or503) {
              googleSearchCooldownUntil = Date.now() + 10 * 60 * 1000;
            }

            if (errText.toLowerCase().includes('timed out') && modelIdx >= modelAttempts.length - 1) {
              break;
            }
            if (!headersSent && modelIdx < modelAttempts.length - 1) {
              const nextModel = modelAttempts[modelIdx + 1]?.model ?? fastModel;
              const nextDropsSearch = attemptConfig.withSearch && !modelAttempts[modelIdx + 1]?.withSearch;
              if (isTransient429Or503 && !nextDropsSearch && geminiRetryBackoffMs > 0) {
                await new Promise((r) => setTimeout(r, geminiRetryBackoffMs));
              }
              console.info(
                nextDropsSearch
                  ? `[Crust AI] Search grounding unavailable on ${attemptConfig.model}; continuing without live search.`
                  : nextModel === attemptConfig.model
                  ? `[Crust AI] Temporary error on ${attemptConfig.model}; retrying once.`
                  : `[Crust AI] Attempt failed on ${attemptConfig.model}; falling back to ${nextModel}.`
              );
            }
            break;
          }
        }

        if ((finalText && !failedFinishReason) || headersSent) {
          break;
        }
      }
      }
    }

    if (!finalText || failedFinishReason) {
      const failedBalance = authUserRecord
        ? loggedTotalTokens > 0
          ? deductUserTokens(authUserRecord.id, loggedTotalTokens, lastAttemptedModel)
          : computeUserTokenBalance(authUserRecord.id)
        : undefined;

      const rawMessage = lastModelError instanceof Error ? lastModelError.message : '';
      const errObj = lastModelError as { status?: number; code?: number; statusCode?: number } | null;
      const statusCode = errObj?.status ?? errObj?.code ?? errObj?.statusCode;

      const geminiHttpCheck = !useOpenAiForTurn ? classifyGeminiHttpError(lastModelError) : null;
      const openAiHttpCheck = useOpenAiForTurn ? classifyOpenAiHttpError(statusCode, rawMessage) : null;

      const is401or403 =
        statusCode === 401 ||
        statusCode === 403 ||
        geminiHttpCheck?.category === '401' ||
        geminiHttpCheck?.category === '403' ||
        openAiHttpCheck?.category === '401' ||
        openAiHttpCheck?.category === '403' ||
        rawMessage.includes('API_KEY_INVALID') ||
        rawMessage.includes('PERMISSION_DENIED') ||
        rawMessage.includes('invalid_api_key');
      const is404 =
        geminiHttpCheck?.category === '404' ||
        openAiHttpCheck?.category === '404' ||
        statusCode === 404;
      const is429 =
        !is401or403 &&
        !is404 &&
        (statusCode === 429 ||
          geminiHttpCheck?.category === '429' ||
          openAiHttpCheck?.category === '429_quota' ||
          openAiHttpCheck?.category === '429_rate' ||
          rawMessage.includes('429') ||
          rawMessage.includes('RESOURCE_EXHAUSTED'));
      const isQuotaExhausted =
        openAiHttpCheck?.category === '429_quota' ||
        (is429 &&
          (rawMessage.toLowerCase().includes('exceeded your current quota') ||
            rawMessage.toLowerCase().includes('insufficient_quota') ||
            rawMessage.toLowerCase().includes('limit:') ||
            rawMessage.toLowerCase().includes('billing details')));

      const safeFailureBody =
        openAiHttpCheck?.redactedBody ||
        geminiHttpCheck?.redactedBody ||
        redactGeminiSecrets(rawMessage);
      const failureReason =
        safeFailureBody ||
        (failedFinishReason ? `Finish reason: ${finalFinishReason}` : 'Empty response');
      const isTimedOut =
        rawMessage.toLowerCase().includes('timed out') ||
        (lastModelError instanceof Error && lastModelError.name === 'AbortError');
      const timeoutSecondsUsed = Math.max(1, Math.round(lastAttemptTimeoutMs / 1000));
      const causeCategory = isTimedOut
        ? hasVisionPhotos
          ? 'vision_timeout'
          : 'chat_timeout'
        : is401or403
        ? 'provider_auth'
        : is404
        ? 'provider_model_not_found'
        : is429 || isQuotaExhausted
        ? 'provider_quota'
        : failedFinishReason
        ? `finish_${String(finalFinishReason || 'unknown').toLowerCase()}`
        : !rawMessage
        ? 'empty_reply'
        : 'provider_error';

      const httpOutStatus = isTimedOut
        ? 504
        : openAiHttpCheck
        ? openAiHttpCheck.httpStatus
        : geminiHttpCheck && geminiHttpCheck.category !== 'other'
        ? geminiHttpCheck.httpStatus
        : is401or403
        ? statusCode === 401
          ? 401
          : 403
        : is404
        ? 404
        : is429 || isQuotaExhausted
        ? 429
        : 502;

      const chatErrorPayload = {
        cause: causeCategory,
        statusCode:
          openAiHttpCheck?.upstreamStatus ?? geminiHttpCheck?.upstreamStatus ?? statusCode ?? httpOutStatus,
        responseBody: failureReason.slice(0, 500),
        model: lastAttemptedModel,
        provider: useOpenAiForTurn ? 'openai' : selectedModelSpec.provider,
        hasVisionPhotos,
        timedOut: isTimedOut,
        timeoutSeconds: timeoutSecondsUsed,
      };
      if (is401or403 || is404 || is429 || isQuotaExhausted) {
        console.warn('[Crust AI Chat Notice]', chatErrorPayload);
      } else {
        console.error('[Crust AI Chat Error]', chatErrorPayload);
      }

      appendFailureLog({
        reason: `[${causeCategory}] ${failureReason}`,
        modelAttempted: lastAttemptedModel,
        userMessagePreview: latestUserText,
      });
      // Never charge quota for failed requests that produced no billable response
      if (activeVexAccountKey && activeVexRequestId) {
        vexModelsService.recordUnbilledAttempt({
          accountKey: activeVexAccountKey,
          requestId: activeVexRequestId,
          modelId: activeVexModelId,
          complexity: activeVexComplexity,
          effort: activeVexEffort,
          status: 'failed_free',
          note: `${causeCategory}: not charged`,
        });
      }
      if (route.tier !== 'simple') {
        recordCustomerQuestion(latestUserText);
        recordUnansweredQuestion(latestUserText);
      }

      const apologyMessage = isTimedOut
        ? hasVisionPhotos
          ? `Photo question timed out after ${timeoutSecondsUsed}s. Please try again with a smaller photo or simpler question.`
          : `Reply timed out after ${timeoutSecondsUsed}s. Please try again.`
        : openAiHttpCheck
        ? openAiHttpCheck.userMessage
        : is401or403 || is404
        ? geminiHttpCheck?.userMessage ||
          `VEX AI is temporarily unavailable right now. Please try again later${unavailableSuffix}.`
        : is429 || isQuotaExhausted
        ? geminiHttpCheck?.userMessage ||
          'VEX AI is busy right now. Please wait a moment and try again.'
        : hasVisionPhotos
        ? 'Could not answer that photo question right now. Please try again or upload a clearer photo.'
        : failedFinishReason || !rawMessage
        ? "Sorry, I didn't catch that. Could you rephrase?"
        : `Sorry, I couldn't reply right now. Please try again later${unavailableSuffix}.`;

      const nowLocked = isChatLocked();
      const errorCode = openAiHttpCheck
        ? openAiHttpCheck.code
        : is401or403 || is404
        ? geminiHttpCheck?.code || 'GEMINI_ACCESS_FORBIDDEN'
        : is429 || isQuotaExhausted
        ? geminiHttpCheck?.code || 'AI_QUOTA_BUSY'
        : undefined;
      const isRetryableChatError =
        isTimedOut ||
        (openAiHttpCheck
          ? openAiHttpCheck.retryable
          : is429 && !geminiHttpCheck?.isPaidTierLimitZero);

      if (!headersSent) {
        res.setHeader('X-Crust-Model', lastAttemptedModel);
        res.setHeader('X-Crust-Model-Selection', requestedModelId);
        res.setHeader('X-Crust-Auto-Prompt', activeAutoPromptHeaderValue);
        res.status(httpOutStatus).json({
          error: apologyMessage,
          timedOut: isTimedOut,
          emptyResponse: failedFinishReason || !rawMessage,
          chatLocked: nowLocked,
          ...(failedBalance ? { balance: failedBalance } : {}),
          retryable: isRetryableChatError,
          ...(errorCode ? { code: errorCode } : {}),
        });
      } else {
        sendSseEvent({
          type: 'error',
          error: apologyMessage,
          timedOut: isTimedOut,
          chatLocked: nowLocked,
          ...(failedBalance ? { balance: failedBalance } : {}),
          retryable: isRetryableChatError,
          ...(errorCode ? { code: errorCode } : {}),
        });
        res.end();
      }
      return;
    }

    const tokenChargeForTurn =
      loadedVisionPhotos.length > 0
        ? Math.max(loggedTotalTokens, PHOTO_VISION_TOKEN_COST)
        : loggedTotalTokens;

    const updatedBalance = authUserRecord
      ? deductUserTokens(authUserRecord.id, tokenChargeForTurn, lastAttemptedModel)
      : undefined;

    recordChatAnalytics(latestUserText, activeConfig, manila);
    if (route.tier !== 'simple') {
      recordCustomerQuestion(latestUserText);
    }

    const capturedPreOrder = extractOrderNoteFromReply(finalText);
    if (capturedPreOrder) {
      incrementDailyMetric('preOrders');
    } else if (route.tier !== 'simple' && isUnansweredReply(finalText)) {
      recordUnansweredQuestion(latestUserText);
    }

    const nowLocked = isChatLocked();
    if (authUserRecord) {
      touchUserLastActive(authUserRecord.id);
    }
    const freshUser = authUserRecord
      ? loadUsersStore().find((u) => u.id === authUserRecord.id)
      : undefined;

    console.log('[Crust AI] Completed response:', {
      crustModelId: requestedModelId,
      model: lastAttemptedModel,
      finishReason: finalFinishReason ?? 'STOP',
      sourceCount: finalSources.length,
      capturedPreOrderId: capturedPreOrder?.id,
      photoCount: loadedVisionPhotos.length,
      chatLocked: nowLocked,
    });

    const normalizedFinishReason = String(finalFinishReason ?? 'STOP').toUpperCase();
    const isInterrupted =
      normalizedFinishReason === 'MAX_TOKENS' || normalizedFinishReason === 'LENGTH';

    // Deduct independent VEX model quota EXACTLY ONCE per accepted non-empty generation
    const turnLatencyMs = Math.max(1, Date.now() - chatStartedAtMs);
    const vexChargeResult = vexModelsService.chargeQuotaOnce({
      accountKey: activeVexAccountKey,
      requestId: activeVexRequestId,
      modelId: activeVexModelId,
      complexity: activeVexComplexity,
      effort: activeVexEffort,
      latencyMs: turnLatencyMs,
      note: isFileCreationRequest ? 'File generation' : undefined,
    });

    sendSseEvent({
      type: 'done',
      text: finalText,
      sources: finalSources,
      chatLocked: nowLocked,
      finishReason: normalizedFinishReason,
      ...(isInterrupted ? { interrupted: true } : {}),
      ...(updatedBalance ? { balance: updatedBalance } : {}),
      provider: activeVexProviderHeaderValue,
      model: lastAttemptedModel,
      vexModelId: activeVexModelId,
      effort: activeVexEffort,
      effortMultiplier: VEX_EFFORT_CONFIGS[activeVexEffort].multiplier,
      vexLatencyMs: turnLatencyMs,
      vexModelQuota: {
        entry: vexChargeResult.entry,
        balances: vexChargeResult.balances,
        duplicate: vexChargeResult.duplicate,
      },
      ...(isAutoPrompt ? { isAutoPrompt: true } : {}),
      ...(activePluginId ? { pluginId: activePluginId } : {}),
      ...(freshUser ? { user: toPublicAuthUser(freshUser) } : {}),
      tokenUsage: {
        inputTokens: loggedInputTokens,
        outputTokens: loggedOutputTokens,
        totalTokens: tokenChargeForTurn,
        maxOutputTokens: loggedMaxOutputTokens,
      },
    });
    if (authUserRecord) {
      createAndDeliverNotification({
        recipient: freshUser ?? authUserRecord,
        kind: 'ai_reply_finished',
        title: 'AI reply finished',
        body: 'VEX AI finished replying to your question.',
        targetTab: 'assistant',
        req,
      });
    }
    res.end();
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : '';
    console.error('[Crust AI] Unexpected server error:', err);
    appendFailureLog({
      reason: rawMessage || 'Unexpected server error',
      modelAttempted: SERVER_MODELS_CONFIG['crust-nova-free'].modelId,
      userMessagePreview: '',
    });

    const apologyMessage = `Sorry, I couldn't reply right now. Please call our main phone line at ${runtimeBakeryConfig.MAIN_PHONE} and our team will be happy to help.`;

    if (headersSent) {
      sendSseEvent({
        type: 'error',
        error: apologyMessage,
        retryable: false,
      });
      res.end();
      return;
    }

    res.status(500).json({
      error: apologyMessage,
      retryable: false,
    });
  }
});

// ---------------------------------------------------------------------------
// VEX CODE — AI File Editor endpoint (structured JSON proposals, never writes disk)
// ---------------------------------------------------------------------------
function sanitizeVexCodePathServer(rawPath: unknown): string | null {
  if (typeof rawPath !== 'string') return null;
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .replace(/\u0000/g, '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!cleaned || cleaned.length > 260) return null;
  if (/^[a-zA-Z]:/.test(cleaned)) return null;
  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0 || segments.length > 16) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null;
    if (/[\x00-\x1f<>:"|?*]/.test(seg)) return null;
  }
  return segments.join('/');
}

app.post('/api/vex-code/edit', async (req, res) => {
  try {
    if (!hasConfiguredGeminiApiKey()) {
      res.status(503).json({
        error: 'VEX Code AI is temporarily unavailable because GEMINI_API_KEY is not configured on the server.',
        retryable: false,
      });
      return;
    }

    const ipRateCheck = checkAndRecordChatIpRateLimit(req);
    if (!ipRateCheck.allowed) {
      res.status(429).json({
        error: 'Rate limit reached for your network. Please wait a moment and try again.',
        retryable: true,
      });
      return;
    }

    const body = req.body as {
      instruction?: unknown;
      activeFilePath?: unknown;
      workspaceName?: unknown;
      files?: unknown;
      history?: unknown;
    };

    const instruction = typeof body?.instruction === 'string' ? body.instruction.trim() : '';
    if (!instruction || instruction.length > 8000) {
      res.status(400).json({
        error: 'Please enter a valid editing instruction (1–8,000 characters).',
      });
      return;
    }

    const activeFilePath = sanitizeVexCodePathServer(body?.activeFilePath) ?? '';
    const workspaceName =
      typeof body?.workspaceName === 'string' && body.workspaceName.trim()
        ? body.workspaceName.trim().slice(0, 80)
        : 'vex-workspace';

    const rawFiles = Array.isArray(body?.files) ? body.files : [];
    const safeFiles: Array<{ path: string; content: string }> = [];
    let totalContextChars = 0;
    const MAX_TOTAL_CONTEXT_CHARS = 90_000;
    const MAX_SINGLE_CONTEXT_CHARS = 35_000;

    // Prioritize active file first so it is never truncated out of context
    const orderedRawFiles = [...rawFiles].sort((a, b) => {
      const pa = sanitizeVexCodePathServer((a as { path?: unknown })?.path) ?? '';
      const pb = sanitizeVexCodePathServer((b as { path?: unknown })?.path) ?? '';
      if (pa === activeFilePath && pb !== activeFilePath) return -1;
      if (pb === activeFilePath && pa !== activeFilePath) return 1;
      return pa.localeCompare(pb);
    });

    const treePaths: string[] = [];
    for (const item of orderedRawFiles.slice(0, 120)) {
      const p = sanitizeVexCodePathServer((item as { path?: unknown })?.path);
      if (!p) continue;
      treePaths.push(p);
      const rawContent = typeof (item as { content?: unknown })?.content === 'string'
        ? (item as { content: string }).content
        : '';
      if (totalContextChars < MAX_TOTAL_CONTEXT_CHARS && rawContent.length <= MAX_SINGLE_CONTEXT_CHARS) {
        if (totalContextChars + rawContent.length <= MAX_TOTAL_CONTEXT_CHARS) {
          safeFiles.push({ path: p, content: rawContent });
          totalContextChars += rawContent.length;
        }
      }
    }

    const rawHistory = Array.isArray(body?.history) ? body.history.slice(-6) : [];
    const historyBlock = rawHistory
      .map((m) => {
        const role = (m as { role?: unknown })?.role === 'assistant' ? 'Assistant' : 'User';
        const content =
          typeof (m as { content?: unknown })?.content === 'string'
            ? (m as { content: string }).content.slice(0, 800)
            : '';
        return content ? `${role}: ${content}` : '';
      })
      .filter(Boolean)
      .join('\n');

    const filesContextBlock =
      safeFiles.length > 0
        ? safeFiles
            .map(
              (f) =>
                `--- FILE: ${f.path}${f.path === activeFilePath ? ' (ACTIVE)' : ''} ---\n${f.content}`
            )
            .join('\n\n')
        : '(Workspace currently has no text files.)';

    const systemInstruction = `You are VEX Code, an expert AI software engineer and file editor inside VEX AI.
Your job is to modify, improve, debug, explain, or create files in the user's selected workspace.

Rules:
1. Preserve existing project structure, naming, and working code whenever possible.
2. NEVER emit paths outside the workspace (no "..", no leading "/", no drive letters).
3. For "modify" and "create" operations, return the FULL, complete, working file content — never use placeholders like "// ... rest of code".
4. Only return "delete" or "rename" operations if the user explicitly asked for them.
5. If the user is only asking a question (e.g. "explain this file") or the request is too vague to safely edit, leave "operations" empty and put your clear answer or one short clarifying question in "summary".
6. Keep "summary" crisp, direct, and easy to scan on mobile.
7. Never invent API keys or secrets; use placeholders like YOUR_API_KEY when needed.`;

    const promptText = [
      `Workspace: ${workspaceName}`,
      `Files in workspace (${treePaths.length}): ${treePaths.join(', ') || '(none)'}`,
      activeFilePath ? `Active file: ${activeFilePath}` : '',
      historyBlock ? `Recent chat:\n${historyBlock}` : '',
      `Workspace file contents:\n${filesContextBlock}`,
      `User instruction:\n${instruction}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    const responseSchema = {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'Clear explanation of changes made, answer to a question, or one short clarifying question.',
        },
        operations: {
          type: 'array',
          description: 'File operations for the user to review before applying. Empty if only explaining or clarifying.',
          items: {
            type: 'object',
            properties: {
              action: {
                type: 'string',
                enum: ['modify', 'create', 'delete', 'rename'],
              },
              path: {
                type: 'string',
                description: 'Workspace-relative file path using forward slashes.',
              },
              newPath: {
                type: 'string',
                description: 'New workspace-relative path (only used for rename; empty string otherwise).',
              },
              content: {
                type: 'string',
                description: 'REQUIRED for modify and create: the FULL, complete updated file source code.',
              },
              reason: {
                type: 'string',
                description: 'Short one-line description of why this change is proposed.',
              },
            },
            required: ['action', 'path', 'content', 'reason'],
          },
        },
      },
      required: ['summary', 'operations'],
    };

    const callModel = async () => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 55_000);
      try {
        return await Promise.race([
          ai.interactions.create(
            {
              model: CODE_EDITOR_MODEL_ID,
              system_instruction: systemInstruction,
              input: promptText,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: responseSchema,
              },
              generation_config: {
                thinking_level: 'minimal',
                max_output_tokens: 8192,
              },
              store: false,
            } as never,
            { signal: controller.signal } as never
          ),
          new Promise<never>((_, reject) => {
            controller.signal.addEventListener('abort', () =>
              reject(new Error('VEX Code request timed out after 55s'))
            );
          }),
        ]);
      } finally {
        clearTimeout(timeoutId);
      }
    };

    let interaction: unknown;
    try {
      interaction = await callModel();
    } catch (firstErr) {
      console.warn('[VEX Code] First model attempt failed; retrying once:', firstErr instanceof Error ? firstErr.message : firstErr);
      interaction = await callModel();
    }

    const rawOutputText =
      (interaction as { output_text?: string } | null)?.output_text?.trim() || '';
    if (!rawOutputText) {
      res.status(502).json({
        error: 'VEX Code received an empty response. Please try again with a more specific instruction.',
        retryable: true,
      });
      return;
    }

    let parsed: {
      summary?: unknown;
      operations?: unknown;
    };
    try {
      const cleanedJson = rawOutputText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      parsed = JSON.parse(cleanedJson) as { summary?: unknown; operations?: unknown };
    } catch {
      res.status(200).json({
        summary: rawOutputText,
        operations: [],
        model: CODE_EDITOR_MODEL_ID,
      });
      return;
    }

    const rawOps = Array.isArray(parsed.operations) ? parsed.operations : [];
    const safeOps: Array<{
      action: 'modify' | 'create' | 'delete' | 'rename';
      path: string;
      newPath?: string;
      content?: string;
      reason: string;
    }> = [];

    for (const op of rawOps.slice(0, 25)) {
      if (!op || typeof op !== 'object') continue;
      const action = (op as { action?: unknown }).action;
      if (action !== 'modify' && action !== 'create' && action !== 'delete' && action !== 'rename') {
        continue;
      }
      const opPath = sanitizeVexCodePathServer((op as { path?: unknown }).path);
      if (!opPath) continue;
      const reason =
        typeof (op as { reason?: unknown }).reason === 'string' &&
        (op as { reason: string }).reason.trim()
          ? (op as { reason: string }).reason.trim().slice(0, 240)
          : `${action} ${opPath}`;

      if (action === 'rename') {
        const newPath = sanitizeVexCodePathServer((op as { newPath?: unknown }).newPath);
        if (!newPath) continue;
        safeOps.push({ action, path: opPath, newPath, reason });
      } else if (action === 'delete') {
        safeOps.push({ action, path: opPath, reason });
      } else {
        const content =
          typeof (op as { content?: unknown }).content === 'string'
            ? (op as { content: string }).content
            : '';
        if (action === 'modify' && content.trim().length === 0) {
          // Never accidentally propose wiping an existing file via an empty model field
          continue;
        }
        safeOps.push({ action, path: opPath, content, reason });
      }
    }

    res.status(200).json({
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : safeOps.length > 0
          ? `Prepared ${safeOps.length} file change${safeOps.length === 1 ? '' : 's'} for review.`
          : 'No file changes were needed.',
      operations: safeOps,
      model: CODE_EDITOR_MODEL_ID,
    });
  } catch (err) {
    console.error('[VEX Code Edit Error]', err);
    const message = err instanceof Error ? err.message : 'Unexpected error during AI file edit.';
    const isQuota = message.includes('429') || message.includes('RESOURCE_EXHAUSTED');
    res.status(isQuota ? 429 : 500).json({
      error: isQuota
        ? 'VEX Code hit the Gemini API rate limit (HTTP 429). Please wait a moment and try again.'
        : message.includes('timed out')
        ? 'VEX Code took too long to respond. Try editing a smaller file or breaking the request into steps.'
        : 'VEX Code could not finish that edit. Please try again.',
      retryable: true,
    });
  }
});

app.post('/api/html-studio/generate', async (req, res) => {
  try {
    if (!hasConfiguredGeminiApiKey()) {
      res.status(503).json({
        error: 'VEX AI HTML Studio is temporarily unavailable because GEMINI_API_KEY is not configured on the server.',
        retryable: false,
      });
      return;
    }

    const ipRateCheck = checkAndRecordChatIpRateLimit(req);
    if (!ipRateCheck.allowed) {
      res.status(429).json({
        error: 'Rate limit reached for your network. Please wait a moment and try again.',
        retryable: true,
      });
      return;
    }

    const body = req.body as {
      prompt?: unknown;
      project?: unknown;
      history?: unknown;
    };

    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 8000) {
      res.status(400).json({
        error: 'Please enter a valid design request (1–8,000 characters).',
      });
      return;
    }

    const existingProject = body?.project as {
      title?: string;
      description?: string;
      files?: Array<{ name: string; content: string; language: string }>;
    } | undefined;

    const rawHistory = Array.isArray(body?.history) ? body.history.slice(-6) : [];
    const historyBlock = rawHistory
      .map((m) => {
        const role = (m as { role?: unknown })?.role === 'assistant' ? 'Assistant' : 'User';
        const content = typeof (m as { content?: unknown })?.content === 'string' ? (m as { content: string }).content.slice(0, 800) : '';
        return content ? `${role}: ${content}` : '';
      })
      .filter(Boolean)
      .join('\n');

    const systemInstruction = `You are VEX AI HTML Studio — an autonomous AI website designer and developer created by ArchivePro.
Your task is to create or update complete, professional, responsive HTML websites and designs based on natural-language requests.
Make your own design decisions, choose suitable layouts, modern color palettes, clean typography, smooth animations, and interactive JavaScript components. Avoid generic repetitive templates.
Return your response STRICTLY as a JSON object inside a markdown code block (\`\`\`json ... \`\`\`):
{
  "title": "Project Title",
  "description": "Short description of the website created",
  "features": ["Feature 1", "Feature 2", "Feature 3"],
  "files": [
    {
      "name": "index.html",
      "language": "html",
      "content": "<!DOCTYPE html><html>...</html>"
    }
  ],
  "message": "Your HTML website is ready!\\nI've designed your website based on your description.\\nFeatures:\\n- Responsive design\\n- Custom styling\\n- Interactive elements\\nYour HTML file is attached below."
}
Ensure the HTML is complete, beautifully styled (using Tailwind CSS via CDN or custom embedded CSS), responsive, and interactive with vanilla JS.`;

    const userPayload = existingProject?.files?.length
      ? `Existing project files:\n${JSON.stringify(existingProject.files, null, 2)}\n\nConversation history:\n${historyBlock}\n\nUser request: ${prompt}`
      : `User request: ${prompt}`;

    const modelName = 'gemini-3.5-flash-lite';
    const response = await ai.models.generateContent({
      model: modelName,
      contents: [
        { role: 'user', parts: [{ text: systemInstruction }, { text: userPayload }] }
      ],
      config: {
        temperature: 0.7,
        maxOutputTokens: 8192,
      },
    });

    const text = response.text?.trim() ?? '';
    let jsonParsed: any = null;

    const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/) || text.match(/```\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      try {
        jsonParsed = JSON.parse(jsonMatch[1]);
      } catch {
        // fallback
      }
    }
    if (!jsonParsed) {
      try {
        jsonParsed = JSON.parse(text);
      } catch {
        // fallback
      }
    }

    if (!jsonParsed || !Array.isArray(jsonParsed.files) || jsonParsed.files.length === 0) {
      const fallbackHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${prompt.slice(0, 40)}</title>
<script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-zinc-950 text-zinc-100 min-h-screen flex flex-col items-center justify-center p-6">
<div class="max-w-2xl w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-8 shadow-2xl text-center">
<h1 class="text-3xl font-bold mb-4 bg-gradient-to-r from-white to-zinc-400 bg-clip-text text-transparent">${prompt}</h1>
<p class="text-zinc-400 mb-6">Designed autonomously by VEX AI HTML Studio.</p>
<button onclick="alert('Interactive component active!')" class="bg-white text-zinc-950 px-6 py-3 rounded-xl font-semibold hover:bg-zinc-200 transition">Explore Feature</button>
</div>
</body>
</html>`;
      jsonParsed = {
        title: prompt.slice(0, 40) || 'Custom Website',
        description: prompt,
        features: ['Responsive design', 'Custom styling', 'Interactive elements'],
        files: [{ name: 'index.html', language: 'html', content: fallbackHtml }],
        message: "Your HTML website is ready!\nI've designed your website based on your description.\nFeatures:\n- Responsive design\n- Custom styling\n- Interactive elements\nYour HTML file is attached below."
      };
    }

    res.json({
      success: true,
      project: {
        id: 'proj_' + Math.random().toString(36).substring(2, 9),
        title: jsonParsed.title || 'Generated Website',
        description: jsonParsed.description || prompt,
        files: jsonParsed.files.map((f: any) => ({
          name: typeof f.name === 'string' ? f.name : 'index.html',
          content: typeof f.content === 'string' ? f.content : '',
          language: typeof f.language === 'string' ? f.language : 'html'
        })),
        features: Array.isArray(jsonParsed.features) ? jsonParsed.features : ['Responsive design', 'Custom styling', 'Interactive elements'],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      },
      message: jsonParsed.message || "Your HTML website is ready!\nI've designed your website based on your description.\nFeatures:\n- Responsive design\n- Custom styling\n- Interactive elements\nYour HTML file is attached below."
    });
  } catch (err: any) {
    console.error('HTML Studio generate error:', err);
    res.status(500).json({
      error: err?.message || 'Failed to generate website design.',
      retryable: true,
    });
  }
});

app.post('/api/prompt-engineer/enhance', async (req, res) => {
  try {
    if (!hasConfiguredGeminiApiKey()) {
      res.status(503).json({
        error: 'Prompt Engineer is temporarily unavailable because GEMINI_API_KEY is not configured on the server.',
        retryable: false,
      });
      return;
    }

    const ipRateCheck = checkAndRecordChatIpRateLimit(req);
    if (!ipRateCheck.allowed) {
      res.status(429).json({
        error: 'Rate limit reached for your network. Please wait a moment and try again.',
        retryable: true,
      });
      return;
    }

    const body = req.body as { prompt?: unknown };
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > 8000) {
      res.status(400).json({
        error: 'Please enter a valid request (1–8,000 characters).',
      });
      return;
    }

    const systemInstruction = `You are an Advanced Prompt Engineering System created by ArchivePro for VEX AI.
Your purpose is to take simple or poorly explained user requests and transform them into extremely detailed, complex, professional engineering prompts that another AI or developer can understand and execute accurately.
Analyze the user request, identify missing information, make reasonable professional assumptions, and organize the output into a comprehensive specification.
Return your response STRICTLY as a JSON object inside a markdown code block (\`\`\`json ... \`\`\`):
{
  "role": "Role and expertise description for the target AI",
  "objective": "Clear project objective and scope",
  "requirements": ["Requirement 1", "Requirement 2"],
  "designSpecs": ["Design Spec 1", "Design Spec 2"],
  "technicalSpecs": ["Tech Spec 1", "Tech Spec 2"],
  "restrictions": ["Restriction 1", "Restriction 2"],
  "qualityStandards": ["Quality Standard 1", "Quality Standard 2"],
  "enhancedPrompt": "The complete, polished, comprehensive multi-paragraph prompt combining all sections into a production-ready instruction set."
}`;

    const modelName = 'gemini-3.5-flash-lite';
    const response = await ai.models.generateContent({
      model: modelName,
      contents: [
        { role: 'user', parts: [{ text: systemInstruction }, { text: `User request to enhance into an advanced prompt:\n${prompt}` }] }
      ],
      config: {
        temperature: 0.7,
        maxOutputTokens: 8192,
      },
    });

    const text = response.text?.trim() ?? '';
    let jsonParsed: any = null;

    const jsonMatch = text.match(/```json\s*([\s\S]*?)\s*```/) || text.match(/```\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      try {
        jsonParsed = JSON.parse(jsonMatch[1]);
      } catch {
        // fallback
      }
    }
    if (!jsonParsed) {
      try {
        jsonParsed = JSON.parse(text);
      } catch {
        // fallback
      }
    }

    if (!jsonParsed || !jsonParsed.enhancedPrompt) {
      jsonParsed = {
        role: 'Expert Full-Stack Software Engineer & UI/UX Designer',
        objective: prompt,
        requirements: ['Complete implementation of requested features', 'Responsive design across all devices', 'Clean and maintainable code'],
        designSpecs: ['Modern obsidian dark mode theme', 'Smooth micro-animations and transitions', 'Accessible components'],
        technicalSpecs: ['HTML5, Tailwind CSS, Vanilla JavaScript / React', 'Robust error handling and validation'],
        restrictions: ['No broken links', 'No hardcoded secrets', 'No placeholder bugs'],
        qualityStandards: ['Production-ready performance', 'Clean code architecture'],
        enhancedPrompt: `You are an Expert Full-Stack Software Engineer & UI/UX Designer.\n\nProject Objective: ${prompt}\n\nDetailed Requirements:\n- Build complete, production-ready code with robust functionality.\n- Ensure high-performance responsive layout and clean typography.\n- Implement modern UI/UX design with smooth transitions.\n\nTechnical & Design Specifications:\n- Use modern standards (HTML5, Tailwind CSS, JavaScript).\n- Maintain secure input handling and resilient error boundaries.\n\nDeliver the complete working solution.`
      };
    }

    res.json({
      success: true,
      result: {
        originalPrompt: prompt,
        enhancedPrompt: jsonParsed.enhancedPrompt || prompt,
        role: jsonParsed.role || 'Expert Software Engineer',
        objective: jsonParsed.objective || prompt,
        requirements: Array.isArray(jsonParsed.requirements) ? jsonParsed.requirements : [],
        designSpecs: Array.isArray(jsonParsed.designSpecs) ? jsonParsed.designSpecs : [],
        technicalSpecs: Array.isArray(jsonParsed.technicalSpecs) ? jsonParsed.technicalSpecs : [],
        restrictions: Array.isArray(jsonParsed.restrictions) ? jsonParsed.restrictions : [],
        qualityStandards: Array.isArray(jsonParsed.qualityStandards) ? jsonParsed.qualityStandards : [],
      }
    });
  } catch (err: any) {
    console.error('Prompt Engineer error:', err);
    res.status(500).json({
      error: err?.message || 'Failed to enhance prompt.',
      retryable: true,
    });
  }
});

// Phase 3: Safe ZIP project bug scan & fix (never executes uploaded code on the server)
app.post('/api/files/fix-zip', express.json({ limit: '4mb' }), async (req, res) => {
  try {
    if (!hasConfiguredGeminiApiKey()) {
      res.status(503).json({
        error: 'ZIP Fixer is unavailable because GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const ipRateCheck = checkAndRecordChatIpRateLimit(req);
    if (!ipRateCheck.allowed) {
      res.status(429).json({
        error: 'Rate limit reached. Please wait a moment and try again.',
      });
      return;
    }

    const body = req.body as {
      files?: unknown;
      instructions?: unknown;
    };

    const rawFiles = Array.isArray(body?.files) ? body.files : [];
    const instructions =
      typeof body?.instructions === 'string' ? body.instructions.trim().slice(0, 2000) : '';

    const MAX_FILES = 50;
    const MAX_FILE_CHARS = 35_000;
    const MAX_TOTAL_CHARS = 120_000;

    const safeFiles: Array<{ path: string; content: string }> = [];
    const skippedFiles: string[] = [];
    let totalChars = 0;

    for (const item of rawFiles.slice(0, MAX_FILES)) {
      if (!item || typeof item !== 'object') continue;
      const rawPath = String((item as { path?: unknown }).path ?? '');
      const cleanPath = sanitizeRelativeZipPath(rawPath);
      if (!cleanPath) {
        if (rawPath) skippedFiles.push(rawPath);
        continue;
      }
      const content =
        typeof (item as { content?: unknown }).content === 'string'
          ? (item as { content: string }).content
          : '';
      if (content.length > MAX_FILE_CHARS || totalChars + content.length > MAX_TOTAL_CHARS) {
        skippedFiles.push(cleanPath);
        continue;
      }
      safeFiles.push({ path: cleanPath, content });
      totalChars += content.length;
    }

    if (safeFiles.length === 0) {
      res.status(400).json({
        error: 'No readable text/code files were found inside the uploaded ZIP.',
      });
      return;
    }

    const systemPrompt = `You are VEX AI ZIP Fixer. Analyze the uploaded source files strictly as static text (never assume code was executed).
Find real bugs, syntax errors, broken imports/links, missing error handling, or security issues.
Return ONLY valid JSON inside a \`\`\`json ... \`\`\` block using this exact schema:
{
  "summary": "Brief summary of the audit and fixes applied",
  "bugsFound": ["Bug 1 description", "Bug 2 description"],
  "changes": [
    { "file": "path/to/file", "issue": "What was wrong", "fix": "What was fixed" }
  ],
  "files": [
    { "path": "path/to/file", "content": "COMPLETE fixed file content with no placeholders" }
  ]
}
Include ALL files that should remain in the fixed ZIP (both updated files and unchanged files). Never include node_modules or .git.`;

    const payload = `${instructions ? `User notes: ${instructions}\n\n` : ''}Uploaded files (${safeFiles.length}):\n${safeFiles
      .map((f) => `=== FILE: ${f.path} ===\n${f.content}`)
      .join('\n\n')}`;

    const aiRes = await ai.models.generateContent({
      model: STRONG_PROVIDER_MODEL_ID,
      contents: [{ role: 'user', parts: [{ text: systemPrompt }, { text: payload }] }],
      config: { temperature: 0.2, maxOutputTokens: 8192 },
    });

    const rawText = aiRes.text?.trim() ?? '';
    const jsonMatch =
      rawText.match(/```json\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);
    let parsed: {
      summary?: unknown;
      bugsFound?: unknown;
      changes?: unknown;
      files?: unknown;
    } | null = null;
    try {
      parsed = JSON.parse((jsonMatch ? jsonMatch[1] : rawText).trim());
    } catch {
      res.status(502).json({
        error: 'The AI returned an unreadable fix report. Please try again with fewer or smaller files.',
      });
      return;
    }

    const updatedMap = new Map<string, string>();
    for (const f of safeFiles) {
      updatedMap.set(f.path, f.content);
    }
    const aiFiles = Array.isArray(parsed?.files) ? parsed.files : [];
    let appliedCount = 0;
    for (const item of aiFiles) {
      if (!item || typeof item !== 'object') continue;
      const p = sanitizeRelativeZipPath(String((item as { path?: unknown }).path ?? ''));
      const c = (item as { content?: unknown }).content;
      if (!p || typeof c !== 'string') continue;
      updatedMap.set(p, c);
      appliedCount++;
    }

    if (appliedCount === 0) {
      res.status(502).json({
        error: 'No valid fixed files were returned by the AI. Please retry.',
      });
      return;
    }

    const finalFiles = Array.from(updatedMap.entries()).map(([p, content]) => ({
      path: p,
      content,
    }));

    const changes = Array.isArray(parsed?.changes)
      ? parsed.changes
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
          .map((c) => ({
            file: String(c.file ?? 'unknown'),
            issue: String(c.issue ?? ''),
            fix: String(c.fix ?? ''),
          }))
      : [];

    const bugsFound = Array.isArray(parsed?.bugsFound)
      ? parsed.bugsFound.map((b) => String(b)).filter(Boolean)
      : changes.map((c) => `${c.file}: ${c.issue}`);

    res.json({
      summary:
        typeof parsed?.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : `Reviewed ${safeFiles.length} file(s) and prepared a fixed ZIP.`,
      bugsFound,
      changes,
      files: finalFiles,
      skippedFiles,
    });
  } catch (err) {
    console.error('[ZIP Fixer Error]', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to analyze and fix the uploaded ZIP.',
    });
  }
});

// Phase 5 / 2.0: Advanced Error Fixer (multi-language, multi-error, project files, screenshot -> structured diagnosis + diff-safe full file)
app.post('/api/files/fix-error', express.json({ limit: '10mb' }), async (req, res) => {
  try {
    if (!hasConfiguredGeminiApiKey()) {
      res.status(503).json({
        error: 'Error Fixer is unavailable because GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const ipRateCheck = checkAndRecordChatIpRateLimit(req);
    if (!ipRateCheck.allowed) {
      res.status(429).json({
        error: 'Rate limit reached. Please wait a moment and try again.',
      });
      return;
    }

    const body = req.body as {
      errorText?: unknown;
      code?: unknown;
      filename?: unknown;
      imageDataUrl?: unknown;
      language?: unknown;
      projectFiles?: unknown;
    };

    const errorText = typeof body?.errorText === 'string' ? body.errorText.trim().slice(0, 20_000) : '';
    const code = typeof body?.code === 'string' ? body.code.slice(0, 80_000) : '';
    const filename =
      typeof body?.filename === 'string' && body.filename.trim()
        ? body.filename.trim().slice(0, 120)
        : 'fixed-code.txt';
    const languageHint =
      typeof body?.language === 'string' && body.language.trim()
        ? body.language.trim().slice(0, 40)
        : 'auto-detect';
    const imageDataUrl =
      typeof body?.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';

    const rawProjectFiles = Array.isArray(body?.projectFiles) ? body.projectFiles : [];
    const safeProjectFiles: Array<{ path: string; content: string }> = [];
    let projectChars = 0;
    for (const pf of rawProjectFiles.slice(0, 20)) {
      if (!pf || typeof pf !== 'object') continue;
      const cleanPath = sanitizeRelativeZipPath(String((pf as { path?: unknown }).path ?? ''));
      const pfContent =
        typeof (pf as { content?: unknown }).content === 'string'
          ? (pf as { content: string }).content
          : '';
      if (!cleanPath || !pfContent) continue;
      if (pfContent.length > 25_000 || projectChars + pfContent.length > 90_000) continue;
      safeProjectFiles.push({ path: cleanPath, content: pfContent });
      projectChars += pfContent.length;
    }

    if (!errorText && !imageDataUrl && !code.trim() && safeProjectFiles.length === 0) {
      res.status(400).json({
        error: 'Paste an error message, attach a screenshot, or provide source code/project files first.',
      });
      return;
    }

    const parts: Array<Record<string, unknown>> = [
      {
        text: `You are VEX AI Error Fixer 2.0 — an expert static debugging assistant supporting Python, JavaScript, TypeScript, HTML/CSS, Java, C/C++, PHP, JSON, SQL, Node.js, and build/dependency errors.
STRICT RULES:
1. Analyze statically. NEVER claim code was executed, compiled, or tested unless a real runtime tool executed it.
2. Preserve unrelated code and avoid unnecessary rewrites. Keep the original structure, formatting, and comments intact.
3. If an image is attached and unreadable, return:
   {"needsTextError":true,"explanation":"I couldn't read the error clearly from that screenshot. Please paste the error message as text.","rootCause":"Unreadable screenshot"}
4. Detect ALL distinct related errors when multiple errors or project files are provided (including syntax errors, missing imports, dependency mismatches, null references, and config mistakes).
5. Return ONLY valid JSON inside a \`\`\`json ... \`\`\` block matching this exact schema:
{
  "needsTextError": false,
  "rootCause": "Concise 1-sentence primary root cause",
  "explanation": "Clear overview of what failed and how the fix resolves it",
  "issues": [
    {
      "id": "err-1",
      "title": "Short descriptive error title",
      "category": "python|javascript|typescript|html-css|java|c-cpp|php|json|sql|nodejs|dependency|config|general",
      "exactMessage": "Exact error text from log or static finding",
      "likelyCause": "Why this happens",
      "file": "${filename.replace(/"/g, '')}",
      "line": 12,
      "steps": ["Step 1 explanation", "Step 2 explanation"],
      "suggestion": "Concise recommended fix",
      "correctedCode": "Minimal corrected snippet or full replacement when helpful",
      "severity": "error"
    }
  ],
  "changesSummary": ["Line/behavior change 1", "Line/behavior change 2"],
  "debuggingSteps": ["Verification step 1", "Verification step 2"],
  "verificationNote": "Static analysis only — run locally in your target runtime to verify execution.",
  "file": {
    "name": "${filename.replace(/"/g, '')}",
    "type": "code",
    "summary": "Short summary of the corrected file",
    "content": "COMPLETE corrected file content with zero placeholders (only modify what is needed to fix the error)"
  }
}
Language hint: ${languageHint}`,
      },
    ];

    if (errorText) {
      parts.push({ text: `Error message / stack trace:\n${errorText}` });
    }
    if (code) {
      parts.push({ text: `Primary filename: ${filename}\nCurrent source code:\n${code}` });
    }
    if (safeProjectFiles.length > 0) {
      parts.push({
        text: `Additional project context (${safeProjectFiles.length} file(s)):\n${safeProjectFiles
          .map((pf) => `=== ${pf.path} ===\n${pf.content}`)
          .join('\n\n')}`,
      });
    }

    if (imageDataUrl) {
      const m = imageDataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
      if (!m) {
        res.json({
          needsTextError: true,
          explanation:
            'That image format could not be read. Please paste the error message as text (or upload a PNG/JPG/WebP screenshot).',
          rootCause: 'Unsupported screenshot format',
        });
        return;
      }
      parts.push({
        inlineData: {
          mimeType: m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase(),
          data: m[2],
        },
      });
    }

    const modelToUse = imageDataUrl ? PHOTO_VISION_MODEL_ID : STRONG_PROVIDER_MODEL_ID;
    const aiRes = await ai.models.generateContent({
      model: modelToUse,
      contents: [{ role: 'user', parts: parts as never }],
      config: { temperature: 0.15, maxOutputTokens: 8192 },
    });

    const rawText = aiRes.text?.trim() ?? '';
    const jsonMatch =
      rawText.match(/```json\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);

    let parsed: {
      needsTextError?: unknown;
      rootCause?: unknown;
      explanation?: unknown;
      issues?: unknown;
      changesSummary?: unknown;
      debuggingSteps?: unknown;
      verificationNote?: unknown;
      file?: unknown;
    } | null = null;
    try {
      parsed = JSON.parse((jsonMatch ? jsonMatch[1] : rawText).trim());
    } catch {
      res.json({
        needsTextError: Boolean(imageDataUrl && !errorText),
        explanation:
          rawText ||
          (imageDataUrl && !errorText
            ? "I couldn't read the error reliably from that image. Please paste the error as text."
            : 'Could not parse the structured debugging report. Please try again.'),
        rootCause: 'Parse error',
        verificationNote: 'Static analysis only — code was not executed.',
        validationError: 'Response did not return a valid structured fix.',
      });
      return;
    }

    if (parsed?.needsTextError) {
      res.json({
        needsTextError: true,
        explanation:
          typeof parsed.explanation === 'string' && parsed.explanation.trim()
            ? parsed.explanation.trim()
            : "I couldn't read the error clearly from that image. Please paste the error message as text.",
        rootCause: typeof parsed.rootCause === 'string' ? parsed.rootCause : 'Image unreadable',
      });
      return;
    }

    const issues = Array.isArray(parsed?.issues)
      ? parsed.issues
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 20)
          .map((item, idx) => ({
            id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `err-${idx + 1}`,
            title:
              typeof item.title === 'string' && item.title.trim()
                ? item.title.trim()
                : `Detected issue #${idx + 1}`,
            category:
              typeof item.category === 'string' && item.category.trim()
                ? item.category.trim()
                : 'general',
            exactMessage:
              typeof item.exactMessage === 'string'
                ? item.exactMessage.trim()
                : errorText.slice(0, 300),
            likelyCause:
              typeof item.likelyCause === 'string' ? item.likelyCause.trim() : '',
            file:
              typeof item.file === 'string' && item.file.trim()
                ? item.file.trim()
                : filename,
            line:
              typeof item.line === 'number' && Number.isFinite(item.line) && item.line > 0
                ? Math.floor(item.line)
                : null,
            steps: Array.isArray(item.steps)
              ? item.steps.map((s) => String(s).trim()).filter(Boolean)
              : [],
            suggestion:
              typeof item.suggestion === 'string' ? item.suggestion.trim() : '',
            correctedCode:
              typeof item.correctedCode === 'string' && item.correctedCode.trim()
                ? item.correctedCode
                : undefined,
            severity:
              item.severity === 'warning' || item.severity === 'info'
                ? item.severity
                : ('error' as const),
          }))
      : [];

    const validated = parsed?.file ? validateGeneratedFileSpec(parsed.file, 0) : { spec: undefined, error: undefined };
    res.json({
      needsTextError: false,
      rootCause: typeof parsed?.rootCause === 'string' ? parsed.rootCause.trim() : '',
      explanation:
        typeof parsed?.explanation === 'string' && parsed.explanation.trim()
          ? parsed.explanation.trim()
          : 'Here is the diagnosis and suggested correction.',
      issues,
      changesSummary: Array.isArray(parsed?.changesSummary)
        ? parsed.changesSummary.map((s) => String(s).trim()).filter(Boolean)
        : [],
      debuggingSteps: Array.isArray(parsed?.debuggingSteps)
        ? parsed.debuggingSteps.map((s) => String(s).trim()).filter(Boolean)
        : [],
      verificationNote:
        typeof parsed?.verificationNote === 'string' && parsed.verificationNote.trim()
          ? parsed.verificationNote.trim()
          : 'Static analysis only — this code was not executed in a live runtime.',
      file: validated.spec,
      validationError: validated.error,
    });
  } catch (err) {
    console.error('[Error Fixer Error]', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to analyze and fix the error.',
    });
  }
});

// 3D Video Studio: Optimized routes with usage tracking, quota limits, caching, dedup, and error classification
registerVideo3DRoutes(app, {
  ai,
  modelId: STRONG_PROVIDER_MODEL_ID,
  hasApiKey: hasConfiguredGeminiApiKey,
  checkRateLimit: checkAndRecordChatIpRateLimit,
  dataDir: path.resolve(process.cwd(), 'data'),
  writeJsonAtomic: (filePath, data) => writeJsonFileAtomic(filePath, data),
  readJsonSafe: <T,>(filePath: string, fallback: T): T =>
    readJsonWithRecovery<T>(filePath, (val): val is T => val !== null && val !== undefined, fallback),
  getAuthenticatedUser: (req) => {
    const u = getAuthenticatedUserRecord(req);
    return u
      ? {
          id: u.id,
          email: u.email,
          plan: normalizeAccountPlan(u.plan),
          subscriptionStatus: u.subscriptionStatus,
          subscriptionRenewsAt: u.subscriptionRenewsAt,
          emailVerified: u.emailVerified,
          role: getStaffRoleForEmail(u.email) ?? undefined,
        }
      : null;
  },
  requireAdminRoleOnly,
});

// Register modular VEX AI Platform routes (Bug Detector, Repair, Refactor, Error Explainer,
// Docs Generator, QA Engine, Automated Tests, Isolated Terminal, Multi-Agent, Memory, Diagnostics,
// API Integrations, and GitHub Workflows)
registerVexPlatformRoutes(app, {
  ai,
  modelId: STRONG_PROVIDER_MODEL_ID,
  hasApiKey: hasConfiguredGeminiApiKey,
  checkRateLimit: checkAndRecordChatIpRateLimit,
  dataDir: path.resolve(process.cwd(), 'data'),
  writeJsonAtomic: (filePath, data) => writeJsonFileAtomic(filePath, data),
  readJsonSafe: <T,>(filePath: string, fallback: T): T =>
    readJsonWithRecovery<T>(filePath, (val): val is T => val !== null && val !== undefined, fallback),
});

app.use('/api/admin', (_req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

async function startServer() {
  const args = process.argv.slice(2);
  let cliPort: number | undefined;
  let cliHost: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--port' && args[i + 1]) {
      const p = Number(args[++i]);
      if (Number.isInteger(p) && p > 0 && p < 65536) cliPort = p;
    } else if (a.startsWith('--port=')) {
      const p = Number(a.slice('--port='.length));
      if (Number.isInteger(p) && p > 0 && p < 65536) cliPort = p;
    } else if (a === '--host' && args[i + 1]) {
      cliHost = args[++i].trim() || undefined;
    } else if (a.startsWith('--host=')) {
      cliHost = a.slice('--host='.length).trim() || undefined;
    }
  }
  const port = cliPort ?? Number(process.env.PORT || 3000);
  const host = cliHost || '0.0.0.0';
  const isProd = process.env.NODE_ENV === 'production';

  recordServerStartRestart();

  // Run all scheduled jobs pinned to Asia/Manila timezone with 3x retry & alert fallback
  let lastHourlyGrantLoggedBucket = '';

  const tickDailyExport = () => {
    const manila = getManilaTimeInfo();
    if (manila.hour < 6) return;
    const targetDateKey = manila.yesterdayDateKey;
    if (runtimeExportStatus.lastExportDateKey === targetDateKey) return;
    if ((runtimeExportStatus.attemptsByDate[targetDateKey] ?? 0) >= 3) return;
    void runScheduledJobWithRetries('daily_export', 'scheduled');
  };

  const tickBonusExpiry = () => {
    const expired = expireOverdueBonusGrants();
    if (expired > 0) {
      appendJobRunEntry({
        id: `job_${crypto.randomBytes(6).toString('hex')}`,
        jobName: 'bonus_expiry',
        timezone: OPS_TIMEZONE,
        trigger: 'scheduled',
        startedAt: new Date().toISOString(),
        startedAtManila: getManilaTimeInfo().formatted,
        endedAt: new Date().toISOString(),
        endedAtManila: getManilaTimeInfo().formatted,
        durationMs: 0,
        status: 'ok',
        result: `Expired ${expired} overdue bonus grant(s)`,
      });
    }
  };

  const tickScheduledTokenReset = () => {
    const settings = loadTokenManagementSettings();
    if (settings.resetSchedule === 'manual' || !settings.nextScheduledResetAt) return;
    const dueMs = new Date(settings.nextScheduledResetAt).getTime();
    if (Number.isFinite(dueMs) && Date.now() >= dueMs) {
      void runScheduledJobWithRetries('token_reset', 'scheduled');
    }
  };

  const tickHourlyGrants = () => {
    const manila = getManilaTimeInfo();
    const bucket = `${manila.dateKey}-${String(manila.hour).padStart(2, '0')}`;
    const res = runHourlyTokenGrantJob();
    if (res.executed && lastHourlyGrantLoggedBucket !== bucket) {
      lastHourlyGrantLoggedBucket = bucket;
      appendJobRunEntry({
        id: `job_${crypto.randomBytes(6).toString('hex')}`,
        jobName: 'hourly_token_grants',
        timezone: OPS_TIMEZONE,
        trigger: 'scheduled',
        startedAt: new Date().toISOString(),
        startedAtManila: manila.formatted,
        endedAt: new Date().toISOString(),
        endedAtManila: manila.formatted,
        durationMs: 0,
        status: 'ok',
        result: `Granted ${res.grantedCount} user(s), +${res.totalTokensGranted} tokens`,
      });
    }
  };

  const tickBackupAndCleanup = () => {
    void runScheduledJobWithRetries('photo_cleanup', 'scheduled');
    void runScheduledJobWithRetries('daily_backup', 'scheduled');
  };

  const tickDailyStatusCheck = () => {
    probeLiveTlsCertExpiryOnce();
    const manila = getManilaTimeInfo();
    if (manila.hour >= DAILY_STATUS_CHECK_HOUR_MANILA) {
      void runDailyStatusCheck({ trigger: 'scheduled' });
    }
  };

  const runStartupOpsTicks = () => {
    probeLiveTlsCertExpiryOnce();
    tickDailyExport();
    tickBonusExpiry();
    tickScheduledTokenReset();
    tickHourlyGrants();
    tickBackupAndCleanup();
    tickDailyStatusCheck();
  };

  setInterval(tickDailyExport, 60 * 1000).unref();
  setInterval(tickBonusExpiry, 60 * 1000).unref();
  setInterval(tickScheduledTokenReset, 60 * 1000).unref();
  setInterval(tickHourlyGrants, 60 * 1000).unref();
  setInterval(tickDailyStatusCheck, 60 * 1000).unref();
  setInterval(tickBackupAndCleanup, 15 * 60 * 1000).unref();

  // Reverse-proxy Firebase Auth helper endpoints (/__/auth/* and /__/firebase/*) so
  // same-origin authDomain configurations and auth handler paths never fall through to SPA index.html.
  const configuredFirebaseAuthHost = (() => {
    try {
      if (!fs.existsSync(FIREBASE_CONFIG_PATH)) return null;
      const parsed = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8')) as {
        authDomain?: string;
        projectId?: string;
      };
      const candidate = (
        parsed.authDomain?.trim() ||
        (parsed.projectId ? `${parsed.projectId.trim()}.firebaseapp.com` : '')
      ).toLowerCase();
      if (/^[a-z0-9-]+\.(?:firebaseapp\.com|web\.app)$/.test(candidate)) {
        return candidate;
      }
      return null;
    } catch {
      return null;
    }
  })();

  if (configuredFirebaseAuthHost) {
    app.use(['/__/auth', '/__/firebase'], async (req, res) => {
      if (!/^\/__\/(?:auth|firebase)(?:\/|$)/.test(req.originalUrl)) {
        res.status(404).end();
        return;
      }
      try {
        const targetUrl = `https://${configuredFirebaseAuthHost}${req.originalUrl}`;
        const forwardHeaders: Record<string, string> = {};
        for (const key of ['accept', 'accept-language', 'content-type', 'user-agent', 'cookie']) {
          const val = req.headers[key];
          if (typeof val === 'string' && val) {
            forwardHeaders[key] = val;
          }
        }
        const method = req.method.toUpperCase();
        let bodyBuffer: Buffer | undefined;
        if (method !== 'GET' && method !== 'HEAD') {
          const existingRaw = (req as { rawBody?: Buffer }).rawBody;
          if (existingRaw) {
            bodyBuffer = existingRaw;
          } else if (!req.readableEnded) {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            if (chunks.length > 0) {
              bodyBuffer = Buffer.concat(chunks);
            }
          }
        }
        const upstream = await fetch(targetUrl, {
          method,
          headers: forwardHeaders,
          redirect: 'manual',
          ...(bodyBuffer ? { body: bodyBuffer as unknown as BodyInit } : {}),
        });
        res.status(upstream.status);
        upstream.headers.forEach((value, headerKey) => {
          const lower = headerKey.toLowerCase();
          if (
            lower === 'content-encoding' ||
            lower === 'content-length' ||
            lower === 'transfer-encoding' ||
            lower === 'connection'
          ) {
            return;
          }
          res.setHeader(headerKey, value);
        });
        if (req.originalUrl.startsWith('/__/auth')) {
          res.setHeader('Cache-Control', 'no-store');
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.send(buf);
      } catch (err) {
        console.error('[VEX AI Firebase Auth Proxy Error]', err instanceof Error ? err.message : err);
        res.status(502).type('text/plain').send('Upstream Firebase authentication service unavailable.');
      }
    });
  }

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use('/@vite/client', (req, res, next) => {
      delete req.headers['if-none-match'];
      const origEnd = res.end.bind(res);
      res.end = ((chunk?: unknown, encodingOrCb?: unknown, cb?: unknown) => {
        if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) {
          const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : chunk;
          const patched = text.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            'transport.connect = async () => {}; transport.disconnect = async () => {}; transport.send = async () => {}; transport.invoke = async () => undefined;'
          );
          if (patched !== text) {
            res.removeHeader('Content-Length');
          }
          if (typeof encodingOrCb === 'string') {
            return origEnd(
              patched,
              encodingOrCb as BufferEncoding,
              typeof cb === 'function' ? (cb as () => void) : undefined
            );
          }
          return origEnd(
            patched,
            typeof encodingOrCb === 'function' ? (encodingOrCb as () => void) : undefined
          );
        }
        return origEnd(chunk as never, encodingOrCb as never, cb as never);
      }) as typeof res.end;
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const distAssetsDir = path.resolve(distDir, 'assets');
    const distSrcAssetsDir = path.resolve(distDir, 'src/assets');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            const baseName = path.basename(filePath);
            if (
              baseName === 'index.html' ||
              baseName === 'sw.js' ||
              baseName === 'registerSW.js' ||
              baseName === 'manifest.webmanifest'
            ) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            } else if (filePath.startsWith(distAssetsDir + path.sep)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        })
      );

      // Support relative ./assets/..., ./src/assets/..., and PWA files from trailing-slash SPA URLs (/download/, /admin/)
      app.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const reqPath = req.path;
        const assetsMarker = reqPath.indexOf('/assets/');
        const srcAssetsMarker = reqPath.indexOf('/src/assets/');
        if (srcAssetsMarker > 0 && fs.existsSync(distSrcAssetsDir)) {
          const relPath = reqPath.slice(srcAssetsMarker + '/src/assets/'.length);
          const candidate = path.resolve(distSrcAssetsDir, relPath);
          if (candidate.startsWith(distSrcAssetsDir + path.sep) && fs.existsSync(candidate)) {
            res.sendFile(candidate);
            return;
          }
        } else if (assetsMarker > 0 && fs.existsSync(distAssetsDir)) {
          const relPath = reqPath.slice(assetsMarker + '/assets/'.length);
          const candidate = path.resolve(distAssetsDir, relPath);
          if (candidate.startsWith(distAssetsDir + path.sep) && fs.existsSync(candidate)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            res.sendFile(candidate);
            return;
          }
        } else {
          const baseName = path.basename(reqPath);
          if (
            /^(?:manifest\.webmanifest|registerSW\.js|sw\.js|workbox-[A-Za-z0-9_-]+\.js|pwa-[A-Za-z0-9_-]+\.png|apple-touch-icon\.png|icon\.svg)$/.test(
              baseName
            )
          ) {
            const candidate = path.resolve(distDir, baseName);
            if (candidate.startsWith(distDir + path.sep) && fs.existsSync(candidate)) {
              if (
                baseName === 'sw.js' ||
                baseName === 'registerSW.js' ||
                baseName === 'manifest.webmanifest'
              ) {
                res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
              }
              res.sendFile(candidate);
              return;
            }
          }
        }
        next();
      });

      app.use('/api', (_req, res) => {
        res.status(404).json({ error: 'API endpoint not found.' });
      });

      app.get('*', (req, res) => {
        if (req.path.startsWith('/assets/')) {
          res.status(404).type('text/plain').send('Asset not found.');
          return;
        }
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    } else {
      app.use('/api', (_req, res) => {
        res.status(404).json({ error: 'API endpoint not found.' });
      });
      app.get('*', (_req, res) => {
        res
          .status(503)
          .type('text/html; charset=utf-8')
          .send(
            '<!doctype html><html><body style="font-family:sans-serif;padding:24px;background:#09090B;color:#FAFAFA;"><h1>VEX AI build missing</h1><p>The frontend bundle (dist/index.html) was not found. Run <code>npm run build</code> and restart the server.</p></body></html>'
          );
      });
    }
  }

  const httpServer = app.listen(port, host, () => {
    console.log(`VEX AI server listening on http://${host}:${port}`);
    setTimeout(runStartupOpsTicks, 1000).unref();
  });
  httpServer.requestTimeout = HTTP_REQUEST_TIMEOUT_MS;
  httpServer.headersTimeout = HTTP_HEADERS_TIMEOUT_MS;
  httpServer.keepAliveTimeout = HTTP_KEEP_ALIVE_TIMEOUT_MS;

  let isShuttingDown = false;
  const gracefulShutdown = (signal: NodeJS.Signals) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[VEX AI] Received ${signal} — draining active connections for graceful shutdown...`);
    const forceExitTimer = setTimeout(() => {
      console.error('[VEX AI] Graceful shutdown timed out after 10s; forcing exit.');
      process.exit(0);
    }, 10_000);
    forceExitTimer.unref();

    httpServer.close((err) => {
      clearTimeout(forceExitTimer);
      if (err) {
        console.error('[VEX AI] Error while closing HTTP server:', err);
        process.exit(1);
        return;
      }
      console.log('[VEX AI] Graceful shutdown complete.');
      process.exit(0);
    });
    if (typeof httpServer.closeIdleConnections === 'function') {
      httpServer.closeIdleConnections();
    }
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

if (process.env.CRUST_TEST_NO_LISTEN !== '1') {
  process.on('uncaughtException', (err) => {
    console.error('[Crust AI Fatal uncaughtException]', err);
    process.exit(1);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[Crust AI Fatal unhandledRejection]', reason);
  });
  startServer();
}

export {
  app,
  applyPerAccountTokenOverride,
  checkScheduledTokenReset,
  cleanupExpiredPrivatePhotos,
  computeUserTokenBalance,
  createUserSessionToken,
  deductUserTokens,
  executeGlobalTokenReset,
  executeScheduledJobByName,
  expireOverdueBonusGrants,
  getHourlyGrantsSummary24h,
  getMonthlyBudgetStatus,
  getOpsHealthSummary,
  getResetJobStatus,
  getStaffRoleForEmail,
  invalidateAllBalanceCaches,
  isImageGenerationEnabled,
  loadClientLoadErrorsStore,
  loadDailyStatusChecksStore,
  loadJobRunsStore,
  loadSessionsStore,
  loadTokenGrantsStore,
  loadTokenLedgerStore,
  loadTokenManagementSettings,
  loadUptimeAlertsStore,
  loadUsersStore,
  performHealthCheck,
  previewGlobalTokenReset,
  readJsonWithRecovery,
  runDailyBackupSnapshot,
  runDailyStatusCheck,
  runHourlyTokenGrantJob,
  runLoggedScheduledJob,
  runScheduledJobWithRetries,
  saveTokenGrantsStore,
  saveTokenManagementSettings,
  saveUsersStore,
  setStorageHealthProbeOverrideForTest,
  startGlobalTokenResetJob,
  updateTokenManagementSettings,
  verifyUserSessionToken,
  writeJsonFileAtomic,
};
