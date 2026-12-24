import crypto from 'node:crypto';
import path from 'node:path';
import type { Express, Request, RequestHandler, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import express from 'express';
import { validateSceneCodeSafety } from '../src/lib/video3dBuilder.ts';
import {
  extractVideo3DScenePlan,
  formatScenePlanForPrompt,
  VIDEO3D_MAX_PROMPT_CHARS,
} from '../src/lib/video3dScenePlanner.ts';
import { hasProModelAccess } from '../src/lib/vexModels.ts';
import type {
  Video3DDuration,
  Video3DErrorCode,
  Video3DQuality,
  Video3DQuotaInfo,
  Video3DSceneSpec,
  Video3DTokenUsage,
  Video3DUsageStats,
} from '../src/types/video3d.ts';

export interface Video3DAuthenticatedActor {
  id: string;
  email: string;
  plan?: 'free' | 'budget' | 'pro';
  subscriptionStatus?: string | null;
  subscriptionRenewsAt?: string | null;
  emailVerified?: boolean;
  role?: string;
}

interface StoredVideo3DAccountUsage {
  totalRequests: number;
  successfulGenerations: number;
  failedGenerations: number;
  cacheHits: number;
  quotaBlocked: number;
  estimatedTokensUsed: number;
  tokensUsedToday: number;
  dailyRequests: number;
  dailyResetDate: string;
  lastErrorCode: Video3DErrorCode | null;
  lastGenerationMs: number | null;
  lastTokenSource: 'provider' | 'estimated' | null;
  updatedAt: string;
}

interface StoredVideo3DStore {
  version: 2;
  /** Configurable higher daily generation quota for active VEX Pro subscribers. */
  proDailyQuota: number;
  /** Account-scoped quota records keyed by verified account id or hashed IP for guests. */
  accounts: Record<string, StoredVideo3DAccountUsage>;
}

interface ServerCacheRecord {
  scene: Video3DSceneSpec;
  tokens: Video3DTokenUsage;
  storedAt: number;
}

export interface RegisterVideo3DRoutesDeps {
  ai: GoogleGenAI;
  modelId: string;
  hasApiKey: () => boolean;
  checkRateLimit: (req: Request) => { allowed: boolean };
  dataDir: string;
  writeJsonAtomic: (filePath: string, data: unknown) => void;
  readJsonSafe: <T>(filePath: string, fallback: T) => T;
  getAuthenticatedUser?: (req: Request) => Video3DAuthenticatedActor | null;
  requireAdminRoleOnly?: RequestHandler;
}

export const VIDEO3D_FREE_DAILY_QUOTA = 100_000;
export const VIDEO3D_PRO_MONTHLY_PRICE_PHP = 200;
const UTC_PLUS_8_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const REQUEST_TIMEOUT_MS = 75_000;
const MAX_SERVER_CACHE = 30;
const SERVER_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_DOWNLOAD_TICKETS = 5;
const DOWNLOAD_TICKET_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_DOWNLOAD_BYTES = 60 * 1024 * 1024; // 60 MB safety cap
const MAX_STORED_ACCOUNTS = 2000;

interface VideoDownloadTicket {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  expiresAt: number;
}

function getDefaultProDailyQuota(): number {
  const raw = Number(process.env.VIDEO3D_PRO_DAILY_QUOTA || 1_000_000);
  if (!Number.isFinite(raw) || raw < VIDEO3D_FREE_DAILY_QUOTA) {
    return 1_000_000;
  }
  return Math.min(100_000_000, Math.round(raw));
}

function getUtc8DateKey(nowMs = Date.now()): string {
  return new Date(nowMs + UTC_PLUS_8_OFFSET_MS).toISOString().slice(0, 10);
}

function getNextUtc8ResetInfo(nowMs = Date.now()): {
  nextResetAtIso: string;
  nextResetDisplay: string;
} {
  const shiftedMs = nowMs + UTC_PLUS_8_OFFSET_MS;
  const shiftedDayStartMs = Math.floor(shiftedMs / DAY_MS) * DAY_MS;
  const nextShiftedMidnightMs = shiftedDayStartMs + DAY_MS;
  const nextResetUtcMs = nextShiftedMidnightMs - UTC_PLUS_8_OFFSET_MS;
  const nextResetDate = new Date(nextResetUtcMs);

  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const shiftedNext = new Date(nextShiftedMidnightMs);
  const label = `${monthNames[shiftedNext.getUTCMonth()]} ${shiftedNext.getUTCDate()}, ${shiftedNext.getUTCFullYear()} at 12:00 AM UTC+8`;

  return {
    nextResetAtIso: nextResetDate.toISOString(),
    nextResetDisplay: label,
  };
}

function sha256Short(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 20);
}

function normalizePrompt(prompt: string): string {
  return prompt.trim().toLowerCase().replace(/\s+/g, ' ');
}

function resolveAccountIdentity(
  req: Request,
  user: Video3DAuthenticatedActor | null
): { key: string; scope: 'account' | 'guest' } {
  if (user?.id) {
    const safeId = user.id.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80);
    return { key: `user:${safeId}`, scope: 'account' };
  }
  // Never trust client-supplied guest IDs/headers — bind guests to hashed IP so clearing storage/reinstalling cannot bypass Free quota.
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim();
  const rawIp = forwarded || req.ip || req.socket?.remoteAddress || 'local';
  return { key: `guest-ip:${sha256Short(rawIp)}`, scope: 'guest' };
}

function isUserProActive(user: Video3DAuthenticatedActor | null): boolean {
  if (!user) return false;
  return hasProModelAccess({
    plan: user.plan,
    role: user.role ?? null,
    emailVerified: user.emailVerified,
    subscriptionStatus: user.subscriptionStatus ?? null,
    subscriptionRenewsAt: user.subscriptionRenewsAt ?? null,
  });
}

function createEmptyAccountUsage(todayUtc8: string): StoredVideo3DAccountUsage {
  return {
    totalRequests: 0,
    successfulGenerations: 0,
    failedGenerations: 0,
    cacheHits: 0,
    quotaBlocked: 0,
    estimatedTokensUsed: 0,
    tokensUsedToday: 0,
    dailyRequests: 0,
    dailyResetDate: todayUtc8,
    lastErrorCode: null,
    lastGenerationMs: null,
    lastTokenSource: null,
    updatedAt: new Date().toISOString(),
  };
}

function classifyProviderError(err: unknown): {
  status: number;
  code: Video3DErrorCode;
  message: string;
  retryable: boolean;
} {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Failed to generate 3D scene.');
  const lower = rawMsg.toLowerCase();

  if (lower.includes('video3d_timeout') || lower.includes('timed out') || lower.includes('timeout')) {
    return {
      status: 504,
      code: 'TIMEOUT',
      message: 'Cloud 3D scene generation timed out. No quota was deducted.',
      retryable: true,
    };
  }
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('insufficient')
  ) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message: 'Upstream provider capacity is temporarily busy. No quota was deducted from your account.',
      retryable: false,
    };
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message: 'Provider rate limit reached. Wait briefly before trying again; no quota was deducted.',
      retryable: true,
    };
  }
  if (lower.includes('api key') || lower.includes('unauthorized') || lower.includes('401') || lower.includes('403')) {
    return {
      status: 503,
      code: 'API_UNAVAILABLE',
      message: 'Cloud 3D generation credentials are unavailable or rejected. No quota was deducted.',
      retryable: false,
    };
  }
  return {
    status: 500,
    code: 'UNKNOWN',
    message: rawMsg.slice(0, 320),
    retryable: true,
  };
}

function buildPublicUsage(account: StoredVideo3DAccountUsage): Video3DUsageStats {
  return {
    totalRequests: account.totalRequests,
    successfulGenerations: account.successfulGenerations,
    failedGenerations: account.failedGenerations,
    cacheHits: account.cacheHits,
    quotaBlocked: account.quotaBlocked,
    estimatedTokensUsed: account.estimatedTokensUsed,
    dailyRequests: account.dailyRequests,
    dailyResetDate: account.dailyResetDate,
    lastErrorCode: account.lastErrorCode,
    lastGenerationMs: account.lastGenerationMs,
    lastTokenSource: account.lastTokenSource,
  };
}

function buildPublicQuota(params: {
  account: StoredVideo3DAccountUsage;
  store: StoredVideo3DStore;
  user: Video3DAuthenticatedActor | null;
  accountScope: 'account' | 'guest';
  apiConfigured: boolean;
}): Video3DQuotaInfo {
  const proActive = isUserProActive(params.user);
  const proDailyQuotaLimit = Math.max(
    VIDEO3D_FREE_DAILY_QUOTA,
    Math.min(100_000_000, Math.round(params.store.proDailyQuota || getDefaultProDailyQuota()))
  );
  const dailyLimitTokens = proActive ? proDailyQuotaLimit : VIDEO3D_FREE_DAILY_QUOTA;
  const tokensUsedToday = Math.max(0, Math.round(params.account.tokensUsedToday || 0));
  const tokensRemaining = Math.max(0, dailyLimitTokens - tokensUsedToday);
  const { nextResetAtIso, nextResetDisplay } = getNextUtc8ResetInfo();

  return {
    dailyQuota: dailyLimitTokens,
    hardDailyCap: dailyLimitTokens,
    dailyUsed: tokensUsedToday,
    remaining: tokensRemaining,
    apiConfigured: params.apiConfigured,
    resetDate: params.account.dailyResetDate,
    plan: proActive ? 'pro' : 'free',
    isProActive: proActive,
    authenticated: Boolean(params.user),
    accountScope: params.accountScope,
    dailyLimitTokens,
    tokensUsedToday,
    tokensRemaining,
    isExhausted: tokensRemaining <= 0,
    resetTimezone: 'UTC+8',
    nextResetAtIso,
    nextResetDisplay,
    proMonthlyPricePhp: VIDEO3D_PRO_MONTHLY_PRICE_PHP,
    proDailyQuotaLimit,
    subscriptionStatus: params.user?.subscriptionStatus ?? null,
    subscriptionRenewsAt: params.user?.subscriptionRenewsAt ?? null,
  };
}

export function registerVideo3DRoutes(app: Express, deps: RegisterVideo3DRoutesDeps): void {
  const usageFile = path.join(deps.dataDir, 'video3d-usage.json');
  const serverCache = new Map<string, ServerCacheRecord>();
  const inFlightKeys = new Map<string, number>();
  const accountInFlightCount = new Map<string, number>();
  const downloadTickets = new Map<string, VideoDownloadTicket>();

  const pruneDownloadTickets = () => {
    const now = Date.now();
    for (const [token, item] of downloadTickets.entries()) {
      if (item.expiresAt <= now) {
        downloadTickets.delete(token);
      }
    }
    while (downloadTickets.size > MAX_DOWNLOAD_TICKETS) {
      const oldest = downloadTickets.keys().next().value;
      if (oldest) downloadTickets.delete(oldest);
      else break;
    }
  };

  // Backend-assisted attachment download for Android WebView / browsers that block blob: downloads
  app.post(
    '/api/video3d/download-ticket',
    express.raw({ type: ['video/mp4', 'video/webm', 'application/octet-stream'], limit: '60mb' }),
    (req: Request, res: Response) => {
      try {
        pruneDownloadTickets();
        const bodyBuf = Buffer.isBuffer(req.body) ? req.body : null;
        if (!bodyBuf || bodyBuf.length === 0) {
          res.status(400).json({ error: 'Video file payload is empty.' });
          return;
        }
        if (bodyBuf.length > MAX_DOWNLOAD_BYTES) {
          res.status(413).json({ error: 'Video file exceeds the 60 MB download relay limit.' });
          return;
        }
        const rawMime = String(req.headers['x-video-mime'] || req.headers['content-type'] || 'video/webm')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const mimeType = rawMime === 'video/mp4' ? 'video/mp4' : 'video/webm';
        const ext = mimeType === 'video/mp4' ? 'mp4' : 'webm';
        const rawName = String(req.headers['x-video-filename'] || `vex-3d-video.${ext}`);
        const baseName = rawName
          .replace(/[^a-zA-Z0-9._-]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 80);
        const filename = baseName.endsWith(`.${ext}`) ? baseName : `${baseName || 'vex-3d-video'}.${ext}`;

        const token = crypto.randomBytes(18).toString('base64url');
        downloadTickets.set(token, {
          buffer: bodyBuf,
          mimeType,
          filename,
          expiresAt: Date.now() + DOWNLOAD_TICKET_TTL_MS,
        });
        pruneDownloadTickets();

        res.json({
          ok: true,
          downloadUrl: `/api/video3d/download/${token}`,
          filename,
          mimeType,
          sizeBytes: bodyBuf.length,
          expiresInSec: Math.floor(DOWNLOAD_TICKET_TTL_MS / 1000),
        });
      } catch (err) {
        console.error('[3D Video Download Ticket Error]', err);
        res.status(500).json({ error: 'Could not prepare video download.' });
      }
    }
  );

  app.get('/api/video3d/download/:token', (req: Request, res: Response) => {
    pruneDownloadTickets();
    const token = String(req.params.token || '').trim();
    const ticket = downloadTickets.get(token);
    if (!ticket) {
      res.status(404).type('text/plain').send('Download link expired or not found. Please click Download again.');
      return;
    }
    res.setHeader('Content-Type', ticket.mimeType);
    res.setHeader('Content-Length', String(ticket.buffer.length));
    res.setHeader('Content-Disposition', `attachment; filename="${ticket.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.end(ticket.buffer);
  });

  const loadStore = (): StoredVideo3DStore => {
    const defaultPro = getDefaultProDailyQuota();
    const fallback: StoredVideo3DStore = {
      version: 2,
      proDailyQuota: defaultPro,
      accounts: {},
    };
    const loaded = deps.readJsonSafe<Partial<StoredVideo3DStore>>(usageFile, fallback);
    if (loaded && loaded.version === 2 && loaded.accounts && typeof loaded.accounts === 'object') {
      const proQuota = Number(loaded.proDailyQuota);
      return {
        version: 2,
        proDailyQuota:
          Number.isFinite(proQuota) && proQuota >= VIDEO3D_FREE_DAILY_QUOTA
            ? Math.min(100_000_000, Math.round(proQuota))
            : defaultPro,
        accounts: loaded.accounts,
      };
    }
    return fallback;
  };

  const getOrCreateAccount = (
    store: StoredVideo3DStore,
    accountKey: string
  ): { account: StoredVideo3DAccountUsage; didReset: boolean } => {
    const todayUtc8 = getUtc8DateKey();
    const existing = store.accounts[accountKey];
    if (!existing) {
      const created = createEmptyAccountUsage(todayUtc8);
      store.accounts[accountKey] = created;
      return { account: created, didReset: false };
    }
    if (existing.dailyResetDate !== todayUtc8) {
      existing.tokensUsedToday = 0;
      existing.dailyRequests = 0;
      existing.dailyResetDate = todayUtc8;
      existing.updatedAt = new Date().toISOString();
      return { account: existing, didReset: true };
    }
    return { account: existing, didReset: false };
  };

  const persistStore = (store: StoredVideo3DStore): void => {
    try {
      const keys = Object.keys(store.accounts);
      if (keys.length > MAX_STORED_ACCOUNTS) {
        keys.sort((a, b) =>
          (store.accounts[a]?.updatedAt || '').localeCompare(store.accounts[b]?.updatedAt || '')
        );
        const dropCount = keys.length - MAX_STORED_ACCOUNTS;
        for (let i = 0; i < dropCount; i++) {
          delete store.accounts[keys[i]];
        }
      }
      deps.writeJsonAtomic(usageFile, store);
    } catch (err) {
      console.error('[3D Video Usage Persist Error]', err);
    }
  };

  const getCached = (key: string): ServerCacheRecord | null => {
    const hit = serverCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.storedAt > SERVER_CACHE_TTL_MS) {
      serverCache.delete(key);
      return null;
    }
    return hit;
  };

  const setCached = (key: string, record: ServerCacheRecord): void => {
    if (serverCache.size >= MAX_SERVER_CACHE) {
      const oldestKey = serverCache.keys().next().value;
      if (oldestKey) serverCache.delete(oldestKey);
    }
    serverCache.set(key, record);
  };

  // Current account-scoped usage stats and quota info (auto-resets at 00:00 UTC+8)
  app.get('/api/video3d/usage', (req: Request, res: Response) => {
    const user = deps.getAuthenticatedUser ? deps.getAuthenticatedUser(req) : null;
    const identity = resolveAccountIdentity(req, user);
    const store = loadStore();
    const { account, didReset } = getOrCreateAccount(store, identity.key);
    if (didReset) {
      persistStore(store);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      usage: buildPublicUsage(account),
      quota: buildPublicQuota({
        account,
        store,
        user,
        accountScope: identity.scope,
        apiConfigured: deps.hasApiKey(),
      }),
      cacheSize: serverCache.size,
      activeJobs: inFlightKeys.size,
    });
  });

  // Admin-only endpoint to configure the higher VEX Pro 3D video daily quota.
  // Regular users cannot modify their own quota.
  const quotaUpdateHandlers: RequestHandler[] = [];
  if (deps.requireAdminRoleOnly) {
    quotaUpdateHandlers.push(deps.requireAdminRoleOnly);
  }
  quotaUpdateHandlers.push((req: Request, res: Response) => {
    if (!deps.requireAdminRoleOnly) {
      res.status(403).json({
        error: '3D Video Maker quota is managed server-side and cannot be changed from the client.',
      });
      return;
    }
    const rawLimit = Number(
      (req.body as { proDailyQuota?: unknown; dailyQuota?: unknown })?.proDailyQuota ??
        (req.body as { dailyQuota?: unknown })?.dailyQuota
    );
    if (!Number.isFinite(rawLimit) || rawLimit < VIDEO3D_FREE_DAILY_QUOTA) {
      res.status(400).json({
        error: `proDailyQuota must be at least ${VIDEO3D_FREE_DAILY_QUOTA.toLocaleString()}.`,
      });
      return;
    }
    const clamped = Math.min(100_000_000, Math.round(rawLimit));
    const store = loadStore();
    store.proDailyQuota = clamped;
    persistStore(store);

    const user = deps.getAuthenticatedUser ? deps.getAuthenticatedUser(req) : null;
    const identity = resolveAccountIdentity(req, user);
    const { account } = getOrCreateAccount(store, identity.key);
    res.json({
      ok: true,
      proDailyQuota: clamped,
      usage: buildPublicUsage(account),
      quota: buildPublicQuota({
        account,
        store,
        user,
        accountScope: identity.scope,
        apiConfigured: deps.hasApiKey(),
      }),
    });
  });
  app.post('/api/video3d/quota', ...quotaUpdateHandlers);

  // Generate, edit, or auto-fix a Three.js r170 scene with server-side account quota & Pro checks.
  // Failed generations NEVER deduct quota.
  app.post('/api/video3d/generate', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const user = deps.getAuthenticatedUser ? deps.getAuthenticatedUser(req) : null;
    const identity = resolveAccountIdentity(req, user);
    const store = loadStore();
    const { account, didReset } = getOrCreateAccount(store, identity.key);
    if (didReset) {
      persistStore(store);
    }

    const body = (req.body || {}) as {
      prompt?: unknown;
      currentCode?: unknown;
      lastError?: unknown;
      hasUploadedModel?: unknown;
      history?: unknown;
      forceRegenerate?: unknown;
      quality?: unknown;
      duration?: unknown;
    };

    const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (rawPrompt.length > VIDEO3D_MAX_PROMPT_CHARS) {
      res.status(400).json({
        error: `Prompt exceeds the ${VIDEO3D_MAX_PROMPT_CHARS.toLocaleString()} character limit (${rawPrompt.length.toLocaleString()} entered). Please shorten it slightly without cutting key details.`,
      });
      return;
    }
    const prompt = rawPrompt;
    const currentCode = typeof body.currentCode === 'string' ? body.currentCode.slice(0, 40_000) : '';
    const lastError = typeof body.lastError === 'string' ? body.lastError.trim().slice(0, 1200) : '';
    const hasUploadedModel = Boolean(body.hasUploadedModel);
    const forceRegenerate = Boolean(body.forceRegenerate);
    const durationSec: Video3DDuration =
      body.duration === 10 || body.duration === 15 ? body.duration : 5;
    const qualityTier: Video3DQuality =
      body.quality === 'draft' || body.quality === '1080p' ? body.quality : '720p';

    if (!prompt && !lastError) {
      res.status(400).json({ error: 'Enter a 3D video prompt first.' });
      return;
    }

    const scenePlan = extractVideo3DScenePlan({
      prompt: prompt || 'Repair active 3D scene',
      durationSec,
      quality: qualityTier,
    });

    // Build deterministic dedup/cache key
    const normPrompt = normalizePrompt(prompt);
    const baseHash = currentCode ? sha256Short(currentCode.trim()) : 'new';
    const cacheKey = `v3d_${sha256Short(`${normPrompt}|${hasUploadedModel ? '1' : '0'}|${baseHash}`)}`;

    // Enforce account quota BEFORE any new generation
    const currentQuota = buildPublicQuota({
      account,
      store,
      user,
      accountScope: identity.scope,
      apiConfigured: deps.hasApiKey(),
    });
    if (currentQuota.isExhausted || currentQuota.tokensRemaining <= 0) {
      account.quotaBlocked += 1;
      account.lastErrorCode = 'QUOTA_EXHAUSTED';
      account.updatedAt = new Date().toISOString();
      persistStore(store);
      res.status(429).json({
        code: 'QUOTA_EXHAUSTED',
        retryable: false,
        error: currentQuota.isProActive
          ? `Pro 3D video generation quota exhausted (${currentQuota.tokensUsedToday.toLocaleString()} / ${currentQuota.dailyLimitTokens.toLocaleString()}). Resets ${currentQuota.nextResetDisplay}.`
          : `You've used all your free 3D video generation quota. Your quota resets tomorrow (${currentQuota.nextResetDisplay}).`,
        usage: buildPublicUsage(account),
        quota: currentQuota,
      });
      return;
    }

    // Serve server-side cache hit with 0 quota charge (unless forceRegenerate or fixing error)
    if (!forceRegenerate && !lastError) {
      const cached = getCached(cacheKey);
      if (cached) {
        account.cacheHits += 1;
        account.lastErrorCode = null;
        account.updatedAt = new Date().toISOString();
        persistStore(store);
        res.json({
          scene: {
            ...cached.scene,
            id: `v3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            source: 'cache',
            cacheKey,
            updatedAt: new Date().toISOString(),
          },
          cached: true,
          tokenUsage: { promptTokens: 0, outputTokens: 0, totalTokens: 0, source: 'provider' },
          usage: buildPublicUsage(account),
          quota: buildPublicQuota({
            account,
            store,
            user,
            accountScope: identity.scope,
            apiConfigured: deps.hasApiKey(),
          }),
        });
        return;
      }
    }

    // Prevent concurrent multi-tab race past quota limit
    if ((accountInFlightCount.get(identity.key) || 0) >= 1) {
      res.status(409).json({
        code: 'DUPLICATE_IN_FLIGHT',
        retryable: false,
        error: 'A 3D video generation is already running on your account. Please wait for it to finish.',
        usage: buildPublicUsage(account),
        quota: currentQuota,
      });
      return;
    }

    // Prevent duplicate concurrent identical API requests
    if (inFlightKeys.has(cacheKey)) {
      const startedMs = inFlightKeys.get(cacheKey)!;
      if (Date.now() - startedMs < REQUEST_TIMEOUT_MS + 5000) {
        res.status(409).json({
          code: 'DUPLICATE_IN_FLIGHT',
          retryable: false,
          error: 'An identical 3D scene generation is already running. Please wait or cancel it first.',
          usage: buildPublicUsage(account),
          quota: currentQuota,
        });
        return;
      }
      inFlightKeys.delete(cacheKey);
    }

    if (!deps.hasApiKey()) {
      account.failedGenerations += 1;
      account.lastErrorCode = 'API_UNAVAILABLE';
      account.updatedAt = new Date().toISOString();
      persistStore(store);
      res.status(503).json({
        code: 'API_UNAVAILABLE',
        retryable: false,
        error: 'Cloud 3D generation is unavailable because GEMINI_API_KEY is not configured. No quota was deducted.',
        usage: buildPublicUsage(account),
        quota: buildPublicQuota({
          account,
          store,
          user,
          accountScope: identity.scope,
          apiConfigured: false,
        }),
      });
      return;
    }

    // IP rate limit guard
    const ipRateCheck = deps.checkRateLimit(req);
    if (!ipRateCheck.allowed) {
      account.failedGenerations += 1;
      account.lastErrorCode = 'RATE_LIMIT';
      account.updatedAt = new Date().toISOString();
      persistStore(store);
      res.status(429).json({
        code: 'RATE_LIMIT',
        retryable: true,
        error: 'Rate limit reached. Please wait a moment before sending another request. No quota was deducted.',
        usage: buildPublicUsage(account),
        quota: currentQuota,
      });
      return;
    }

    // Reserve in-flight lock ONLY — DO NOT deduct quota until generation succeeds!
    inFlightKeys.set(cacheKey, Date.now());
    accountInFlightCount.set(identity.key, (accountInFlightCount.get(identity.key) || 0) + 1);
    account.totalRequests += 1;
    account.updatedAt = new Date().toISOString();
    persistStore(store);

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const historyBlock = rawHistory
      .map((item) => {
        const role = (item as { role?: unknown })?.role === 'assistant' ? 'Assistant' : 'User';
        const content =
          typeof (item as { content?: unknown })?.content === 'string'
            ? (item as { content: string }).content.slice(0, 300)
            : '';
        return content ? `${role}: ${content}` : '';
      })
      .filter(Boolean)
      .join('\n');

    const systemInstruction = `You are VEX AI 3D Video Studio — an expert Three.js r170 technical artist.
Generate pure JavaScript implementing a single function:
function buildScene({ THREE, scene, camera, renderer, RoomEnvironment, uploadedModel, isSoftwareGl }) {
  // Build scene using ONLY built-in Three.js geometries, procedural CanvasTexture, and uploadedModel (if non-null).
  return {
    update(elapsedSec, deltaSec) {
      // Animate STRICTLY by elapsedSec so speed is identical on every device.
    },
    dispose() {
      // Optional cleanup
    }
  };
}

QUALITY & CINEMATICS:
- Fill in missing creative details from short prompts: cinematic 3-point lighting (warm DirectionalLight key + cool HemisphereLight fill + colored rim PointLight/DirectionalLight), matching scene.background + scene.fog (FogExp2), subtle procedural glow rings / starfield / stage grounding.
- Build composite 3–12 part procedural models inside THREE.Group (with varied roughness/metalness, ExtrudeGeometry bevels, LatheGeometry, TubeGeometry, TorusGeometry, CanvasTexture for text/logos like "VEX"). Never make just a single bare cube or sphere.
- Add smooth, cinematic camera orbit/dolly movement driven by elapsedSec (keeping the hero subject framed in the center).
- If uploadedModel is non-null, add it to the scene, keep it centered on stage, light it cinematically, and animate it/the camera around it.
- Note: scene.environment is ALREADY populated with RoomEnvironment by the host runner. Do NOT call fetch(), XMLHttpRequest, WebSocket, localStorage, document.cookie, or load any external URL/image/font/model!
- Do NOT create WebGLRenderer, do NOT call requestAnimationFrame, and do NOT call renderer.render(). The host handles the loop and MediaRecorder export.

MOBILE SAFETY LIMITS & PERFORMANCE:
- Keep total meshes <= 160 and particle count <= 2000 (use THREE.Points or THREE.InstancedMesh with low segment counts).
- Never create invisible/unused helper meshes; mark static objects with frustumCulled = true.
- Never use while(true) or for(;;) loops.
- When creating text/logo textures, draw cleanly on an offscreen document.createElement('canvas') and set tex.colorSpace = THREE.SRGBColorSpace.
- Always use standard Three.js r170 APIs (no deprecated Geometry class, no EffectComposer imports).
- Use ONLY standard ES JS (no TypeScript annotations, no import/export statements).

EDITING & FIXING:
- If existing scene code is provided, MODIFY that same scene according to the follow-up instruction (e.g. "make it red", "zoom closer", "slower spin") instead of throwing it away.
- If a runtime error is provided, fix the exact error and return the complete corrected buildScene code.

OUTPUT STRICTLY valid JSON inside a \`\`\`json ... \`\`\` block:
{
  "title": "Short title (3-6 words)",
  "summary": "1 sentence describing the scene, lighting, and camera motion",
  "code": "function buildScene({ THREE, scene, camera, renderer, RoomEnvironment, uploadedModel, isSoftwareGl }) { ... }"
}`;

    const userSections: string[] = [];
    if (historyBlock) userSections.push(`Recent edits:\n${historyBlock}`);
    if (hasUploadedModel) {
      userSections.push('A user .glb model is uploaded and available as ctx.uploadedModel (already normalized and centered).');
    }
    if (currentCode) {
      userSections.push(`EXISTING SCENE CODE (edit this scene, preserve what already works):\n${currentCode}`);
    }
    if (lastError) {
      userSections.push(`FIX THIS RUNTIME ERROR:\n${lastError}\nOriginal user goal: ${prompt}`);
    } else {
      userSections.push(formatScenePlanForPrompt(scenePlan));
      userSections.push(`FULL USER PROMPT (preserve details from beginning to end):\n${prompt}`);
    }

    let timeoutTimer: NodeJS.Timeout | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutTimer = setTimeout(() => {
          reject(new Error('video3d_timeout'));
        }, REQUEST_TIMEOUT_MS);
      });

      const aiPromise = deps.ai.models.generateContent({
        model: deps.modelId,
        contents: [
          { role: 'user', parts: [{ text: systemInstruction }, { text: userSections.join('\n\n') }] },
        ],
        config: { temperature: lastError ? 0.2 : 0.65, maxOutputTokens: 6144 },
      });

      const aiRes = await Promise.race([aiPromise, timeoutPromise]);
      if (timeoutTimer) clearTimeout(timeoutTimer);

      const rawText = aiRes.text?.trim() ?? '';
      const meta = (aiRes as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } }).usageMetadata;
      const hasProviderTokens = typeof meta?.totalTokenCount === 'number' && meta.totalTokenCount > 0;
      const tokenUsage: Video3DTokenUsage = hasProviderTokens
        ? {
            promptTokens: Number(meta?.promptTokenCount) || 0,
            outputTokens: Number(meta?.candidatesTokenCount) || 0,
            totalTokens: Number(meta?.totalTokenCount) || 0,
            source: 'provider',
          }
        : {
            promptTokens: Math.ceil((systemInstruction.length + userSections.join('\n').length) / 4),
            outputTokens: Math.ceil(rawText.length / 4),
            totalTokens: Math.ceil((systemInstruction.length + userSections.join('\n').length + rawText.length) / 4),
            source: 'estimated',
          };

      const jsonMatch =
        rawText.match(/```json\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);

      let parsed: { title?: unknown; summary?: unknown; code?: unknown } | null = null;
      try {
        parsed = JSON.parse((jsonMatch ? jsonMatch[1] : rawText).trim());
      } catch {
        // Failed generation: DO NOT charge account quota!
        const freshStore = loadStore();
        const { account: freshAcct } = getOrCreateAccount(freshStore, identity.key);
        freshAcct.failedGenerations += 1;
        freshAcct.lastErrorCode = 'INVALID_RESPONSE';
        freshAcct.updatedAt = new Date().toISOString();
        persistStore(freshStore);
        res.status(502).json({
          code: 'INVALID_RESPONSE',
          retryable: true,
          error: 'The AI returned an unreadable 3D scene format. No quota was deducted — please retry.',
          tokenUsage: { promptTokens: 0, outputTokens: 0, totalTokens: 0, source: tokenUsage.source },
          usage: buildPublicUsage(freshAcct),
          quota: buildPublicQuota({
            account: freshAcct,
            store: freshStore,
            user,
            accountScope: identity.scope,
            apiConfigured: true,
          }),
        });
        return;
      }

      const code = typeof parsed?.code === 'string' ? parsed.code.trim() : '';
      const safety = validateSceneCodeSafety(code);
      if (!safety.ok) {
        // Failed validation: DO NOT charge account quota!
        const freshStore = loadStore();
        const { account: freshAcct } = getOrCreateAccount(freshStore, identity.key);
        freshAcct.failedGenerations += 1;
        freshAcct.lastErrorCode = 'SAFETY_BLOCKED';
        freshAcct.updatedAt = new Date().toISOString();
        persistStore(freshStore);
        res.status(422).json({
          code: 'SAFETY_BLOCKED',
          retryable: false,
          error: `${safety.error || 'Generated 3D scene failed safety validation.'} No quota was deducted.`,
          tokenUsage: { promptTokens: 0, outputTokens: 0, totalTokens: 0, source: tokenUsage.source },
          usage: buildPublicUsage(freshAcct),
          quota: buildPublicQuota({
            account: freshAcct,
            store: freshStore,
            user,
            accountScope: identity.scope,
            apiConfigured: true,
          }),
        });
        return;
      }

      const sceneSpec: Video3DSceneSpec = {
        id: `v3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title:
          typeof parsed?.title === 'string' && parsed.title.trim()
            ? parsed.title.trim().slice(0, 60)
            : prompt.slice(0, 40) || '3D Scene',
        summary:
          typeof parsed?.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 220)
            : 'Procedural Three.js scene with cinematic lighting and elapsed-time animation.',
        code,
        prompt,
        updatedAt: new Date().toISOString(),
        source: 'cloud',
        cacheKey,
        scenePlan,
      };

      // Reload latest store state right before atomic deduction to prevent lost updates
      const freshStore = loadStore();
      const { account: freshAcct } = getOrCreateAccount(freshStore, identity.key);
      const elapsedMs = Date.now() - startedAt;
      const chargeAmount = Math.max(0, Math.round(tokenUsage.totalTokens));
      const postQuotaBeforeClamp = buildPublicQuota({
        account: freshAcct,
        store: freshStore,
        user,
        accountScope: identity.scope,
        apiConfigured: true,
      });

      freshAcct.successfulGenerations += 1;
      freshAcct.dailyRequests += 1;
      freshAcct.estimatedTokensUsed += chargeAmount;
      freshAcct.tokensUsedToday = Math.min(
        postQuotaBeforeClamp.dailyLimitTokens,
        freshAcct.tokensUsedToday + chargeAmount
      );
      freshAcct.lastErrorCode = null;
      freshAcct.lastGenerationMs = elapsedMs;
      freshAcct.lastTokenSource = tokenUsage.source;
      freshAcct.updatedAt = new Date().toISOString();
      persistStore(freshStore);

      if (!lastError) {
        setCached(cacheKey, { scene: sceneSpec, tokens: tokenUsage, storedAt: Date.now() });
      }

      res.json({
        scene: sceneSpec,
        cached: false,
        tokenUsage,
        usage: buildPublicUsage(freshAcct),
        quota: buildPublicQuota({
          account: freshAcct,
          store: freshStore,
          user,
          accountScope: identity.scope,
          apiConfigured: true,
        }),
      });
    } catch (err) {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      const classified = classifyProviderError(err);
      // Failed generation: DO NOT deduct quota!
      const freshStore = loadStore();
      const { account: freshAcct } = getOrCreateAccount(freshStore, identity.key);
      freshAcct.failedGenerations += 1;
      freshAcct.lastErrorCode = classified.code;
      freshAcct.updatedAt = new Date().toISOString();
      persistStore(freshStore);
      console.error('[3D Video Generate Error]', classified.code, err);
      res.status(classified.status).json({
        code: classified.code,
        retryable: classified.retryable,
        error: classified.message,
        usage: buildPublicUsage(freshAcct),
        quota: buildPublicQuota({
          account: freshAcct,
          store: freshStore,
          user,
          accountScope: identity.scope,
          apiConfigured: deps.hasApiKey(),
        }),
      });
    } finally {
      inFlightKeys.delete(cacheKey);
      const nextCount = Math.max(0, (accountInFlightCount.get(identity.key) || 1) - 1);
      if (nextCount === 0) accountInFlightCount.delete(identity.key);
      else accountInFlightCount.set(identity.key, nextCount);
    }
  });
}
