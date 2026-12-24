import path from 'node:path';
import type { Express, Request, RequestHandler, Response } from 'express';
import {
  bpsToPct,
  classifyVexTaskComplexity,
  DEFAULT_VEX_EFFORT,
  DEFAULT_VEX_MODEL_CONFIGS,
  estimateVexQuotaCost,
  hasProModelAccess,
  isValidVexEffort,
  isValidVexModelId,
  normalizeVexEffort,
  normalizeVexModelId,
  pctToBps,
  VEX_EFFORT_CONFIGS,
  VEX_MODEL_IDS,
  VEX_MODELS_SCHEMA_VERSION,
  type VexEffortLevel,
  type VexModelBalance,
  type VexModelConfig,
  type VexModelId,
  type VexModelLatencyStats,
  type VexModelPlanRequirement,
  type VexModelProvider,
  type VexModelsPublicState,
  type VexQuotaLedgerEntry,
  type VexTaskComplexity,
  type VexThinkingTier,
} from '../src/lib/vexModels.ts';

interface AccountQuotaRecord {
  balancesBps: Record<VexModelId, number>;
  effort?: VexEffortLevel;
  history: VexQuotaLedgerEntry[];
  /** requestId -> ledger entry (idempotency guard against duplicate deductions) */
  chargedByRequestId: Record<string, VexQuotaLedgerEntry>;
  updatedAt: string;
}

interface StoredLatencyBucket {
  totalMs: number;
  samples: number;
}

interface VexModelsStore {
  schemaVersion: number;
  configs: Record<VexModelId, VexModelConfig>;
  latency: Record<VexModelId, StoredLatencyBucket>;
  accounts: Record<string, AccountQuotaRecord>;
  updatedAt: string;
}

export interface VexAuthenticatedActor {
  id: string;
  email: string;
  plan?: 'free' | 'budget' | 'pro';
  subscriptionStatus?: string | null;
  subscriptionRenewsAt?: string | null;
  emailVerified?: boolean;
  role?: string;
}

export interface VexModelsServiceDeps {
  dataDir: string;
  writeJsonAtomic: (filePath: string, data: unknown) => void;
  readJsonSafe: <T>(filePath: string, fallback: T) => T;
  getAuthenticatedUser: (req: Request) => VexAuthenticatedActor | null;
  hasGeminiKey: () => boolean;
  hasOpenAiKey: () => boolean;
  requireAdminRoleOnly: RequestHandler;
}

const MAX_HISTORY_PER_ACCOUNT = 100;
const MAX_IDEMPOTENCY_KEYS = 200;
const SAFE_MODEL_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,80}$/;
export const OPENAI_INTELLIGENCE_MODEL_PRESETS = [
  { id: 'gpt-4o', label: 'GPT-4o (Recommended)' },
  { id: 'gpt-4o-mini', label: 'GPT-4o mini (Fast & efficient)' },
  { id: 'gpt-4.1', label: 'GPT-4.1 (Coding & precision)' },
  { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini (Balanced)' },
  { id: 'gpt-4.1-nano', label: 'GPT-4.1 nano (Ultra fast)' },
  { id: 'o3-mini', label: 'o3-mini (Reasoning)' },
  { id: 'o4-mini', label: 'o4-mini (Reasoning)' },
] as const;

function sanitizeClientAccountKey(req: Request, user: { id: string } | null): string {
  if (user?.id) {
    return `user:${user.id.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80)}`;
  }
  const headerKey = typeof req.headers['x-vex-client-id'] === 'string' ? req.headers['x-vex-client-id'] : '';
  const bodyKey =
    req.body && typeof (req.body as { clientId?: unknown }).clientId === 'string'
      ? (req.body as { clientId: string }).clientId
      : '';
  const raw = (headerKey || bodyKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (raw.length >= 6) return `guest:${raw}`;
  const ip = (req.ip || req.socket?.remoteAddress || 'local').replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 48);
  return `guest-ip:${ip}`;
}

function buildDefaultStore(): VexModelsStore {
  return {
    schemaVersion: VEX_MODELS_SCHEMA_VERSION,
    configs: {
      'vex-flash': { ...DEFAULT_VEX_MODEL_CONFIGS['vex-flash'] },
      'vex-intelligence': { ...DEFAULT_VEX_MODEL_CONFIGS['vex-intelligence'] },
      'vex-turbo': { ...DEFAULT_VEX_MODEL_CONFIGS['vex-turbo'] },
    },
    latency: {
      'vex-flash': { totalMs: 0, samples: 0 },
      'vex-intelligence': { totalMs: 0, samples: 0 },
      'vex-turbo': { totalMs: 0, samples: 0 },
    },
    accounts: {},
    updatedAt: new Date().toISOString(),
  };
}

function normalizeThinkingTier(value: unknown, fallback: VexThinkingTier): VexThinkingTier {
  if (value === 'minimal' || value === 'low' || value === 'medium' || value === 'high') {
    return value;
  }
  return fallback;
}

function normalizePlan(plan: unknown): 'free' | 'budget' | 'pro' {
  if (plan === 'pro' || plan === 'budget') return plan;
  return 'free';
}

export function createVexModelsService(deps: VexModelsServiceDeps) {
  const storePath = path.join(deps.dataDir, 'vex-models-store.json');

  const loadStore = (): VexModelsStore => {
    const fallback = buildDefaultStore();
    const raw = deps.readJsonSafe<Partial<VexModelsStore>>(storePath, fallback);
    const storedVersion = typeof raw?.schemaVersion === 'number' ? raw.schemaVersion : 1;
    const configs: Record<VexModelId, VexModelConfig> = { ...fallback.configs };

    for (const id of VEX_MODEL_IDS) {
      const incoming = raw?.configs?.[id];
      if (incoming && typeof incoming === 'object' && storedVersion >= VEX_MODELS_SCHEMA_VERSION) {
        configs[id] = {
          ...DEFAULT_VEX_MODEL_CONFIGS[id],
          ...incoming,
          id,
        };
      } else if (incoming && typeof incoming === 'object' && storedVersion === 2) {
        // Migrate v2 -> v3: switch vex-intelligence to OpenAI provider while keeping
        // existing model tuning, vex-flash, vex-turbo, and all account quotas intact.
        const shouldMigrateIntelligenceToOpenAi = id === 'vex-intelligence';
        const incomingModelId =
          typeof incoming.providerModelId === 'string' &&
          SAFE_MODEL_ID_REGEX.test(incoming.providerModelId.trim())
            ? incoming.providerModelId.trim()
            : DEFAULT_VEX_MODEL_CONFIGS[id].providerModelId;
        const nextProvider: VexModelProvider = shouldMigrateIntelligenceToOpenAi
          ? 'openai'
          : incoming.provider === 'openai' || incoming.provider === 'gemini'
          ? incoming.provider
          : DEFAULT_VEX_MODEL_CONFIGS[id].provider;
        const nextProviderModelId =
          shouldMigrateIntelligenceToOpenAi && incomingModelId.toLowerCase().startsWith('gemini')
            ? DEFAULT_VEX_MODEL_CONFIGS['vex-intelligence'].providerModelId
            : incomingModelId;
        configs[id] = {
          ...DEFAULT_VEX_MODEL_CONFIGS[id],
          ...incoming,
          provider: nextProvider,
          providerModelId: nextProviderModelId,
          id,
        };
      } else if (incoming && typeof incoming === 'object') {
        // Migrate v1 -> v3 balancing + OpenAI intelligence update
        const shouldMigrateIntelligenceToOpenAi = id === 'vex-intelligence';
        const incomingModelId =
          typeof incoming.providerModelId === 'string' &&
          SAFE_MODEL_ID_REGEX.test(incoming.providerModelId.trim())
            ? incoming.providerModelId.trim()
            : DEFAULT_VEX_MODEL_CONFIGS[id].providerModelId;
        const nextProvider: VexModelProvider = shouldMigrateIntelligenceToOpenAi
          ? 'openai'
          : incoming.provider === 'openai' || incoming.provider === 'gemini'
          ? incoming.provider
          : DEFAULT_VEX_MODEL_CONFIGS[id].provider;
        const nextProviderModelId =
          shouldMigrateIntelligenceToOpenAi && incomingModelId.toLowerCase().startsWith('gemini')
            ? DEFAULT_VEX_MODEL_CONFIGS['vex-intelligence'].providerModelId
            : incomingModelId;
        configs[id] = {
          ...DEFAULT_VEX_MODEL_CONFIGS[id],
          enabled: typeof incoming.enabled === 'boolean' ? incoming.enabled : DEFAULT_VEX_MODEL_CONFIGS[id].enabled,
          statusMessage: typeof incoming.statusMessage === 'string' ? incoming.statusMessage : '',
          provider: nextProvider,
          providerModelId: nextProviderModelId,
          id,
        };
      }
    }

    const latency: Record<VexModelId, StoredLatencyBucket> = {
      'vex-flash': raw?.latency?.['vex-flash'] ?? { totalMs: 0, samples: 0 },
      'vex-intelligence': raw?.latency?.['vex-intelligence'] ?? { totalMs: 0, samples: 0 },
      'vex-turbo': raw?.latency?.['vex-turbo'] ?? { totalMs: 0, samples: 0 },
    };
    const accounts = raw?.accounts && typeof raw.accounts === 'object' ? raw.accounts : {};
    return {
      schemaVersion: VEX_MODELS_SCHEMA_VERSION,
      configs,
      latency,
      accounts,
      updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
    };
  };

  const saveStore = (store: VexModelsStore): void => {
    store.schemaVersion = VEX_MODELS_SCHEMA_VERSION;
    store.updatedAt = new Date().toISOString();
    try {
      deps.writeJsonAtomic(storePath, store);
    } catch (err) {
      console.error('[VEX Models Store Persist Error]', err);
    }
  };

  const ensureAccount = (store: VexModelsStore, accountKey: string): AccountQuotaRecord => {
    let acc = store.accounts[accountKey];
    if (!acc) {
      acc = {
        balancesBps: {
          'vex-flash': store.configs['vex-flash'].defaultQuotaBps,
          'vex-intelligence': store.configs['vex-intelligence'].defaultQuotaBps,
          'vex-turbo': store.configs['vex-turbo'].defaultQuotaBps,
        },
        effort: DEFAULT_VEX_EFFORT,
        history: [],
        chargedByRequestId: {},
        updatedAt: new Date().toISOString(),
      };
      store.accounts[accountKey] = acc;
    } else {
      for (const id of VEX_MODEL_IDS) {
        if (typeof acc.balancesBps[id] !== 'number' || !Number.isFinite(acc.balancesBps[id])) {
          acc.balancesBps[id] = store.configs[id].defaultQuotaBps;
        }
        acc.balancesBps[id] = Math.max(0, Math.round(acc.balancesBps[id]));
      }
      acc.effort = normalizeVexEffort(acc.effort);
      if (!Array.isArray(acc.history)) acc.history = [];
      if (!acc.chargedByRequestId || typeof acc.chargedByRequestId !== 'object') {
        acc.chargedByRequestId = {};
      }
    }
    return acc;
  };

  const buildBalances = (store: VexModelsStore, accountKey: string): Record<VexModelId, VexModelBalance> => {
    const acc = ensureAccount(store, accountKey);
    const out = {} as Record<VexModelId, VexModelBalance>;
    for (const id of VEX_MODEL_IDS) {
      const cfg = store.configs[id];
      const maxBps = Math.max(100, cfg.defaultQuotaBps);
      const remainingBps = Math.max(0, Math.min(maxBps, acc.balancesBps[id]));
      out[id] = {
        modelId: id,
        remainingBps,
        maxBps,
        remainingPct: bpsToPct(remainingBps),
        maxPct: bpsToPct(maxBps),
        usedPct: bpsToPct(Math.max(0, maxBps - remainingBps)),
        isProAllocation: cfg.separateProQuota,
      };
    }
    return out;
  };

  const buildLatencyStats = (store: VexModelsStore): Record<VexModelId, VexModelLatencyStats> => {
    const out = {} as Record<VexModelId, VexModelLatencyStats>;
    for (const id of VEX_MODEL_IDS) {
      const bucket = store.latency[id];
      const samples = bucket?.samples ?? 0;
      out[id] = {
        samples,
        avgLatencyMs: samples > 0 ? Math.round(bucket.totalMs / samples) : null,
      };
    }
    return out;
  };

  const getProviderAvailability = (): Record<VexModelProvider, boolean> => ({
    gemini: deps.hasGeminiKey(),
    openai: deps.hasOpenAiKey(),
  });

  const getPublicState = (
    accountKey: string,
    actor: VexAuthenticatedActor | null = null
  ): VexModelsPublicState => {
    const store = loadStore();
    const acc = ensureAccount(store, accountKey);
    const userPlan = normalizePlan(actor?.plan);
    const isAdmin = actor?.role === 'admin';
    return {
      models: VEX_MODEL_IDS.map((id) => ({ ...store.configs[id] })),
      balances: buildBalances(store, accountKey),
      latencyStats: buildLatencyStats(store),
      providerAvailability: getProviderAvailability(),
      userPlan,
      hasProAccess: hasProModelAccess({
        plan: userPlan,
        role: actor?.role,
        emailVerified: actor?.emailVerified,
        subscriptionStatus: actor?.subscriptionStatus,
        subscriptionRenewsAt: actor?.subscriptionRenewsAt,
      }),
      selectedEffort: normalizeVexEffort(acc.effort),
      history: acc.history.slice(0, 30),
      isAdmin,
      updatedAt: store.updatedAt,
    };
  };

  const getAccountEffort = (accountKey: string): VexEffortLevel => {
    const store = loadStore();
    const acc = ensureAccount(store, accountKey);
    return normalizeVexEffort(acc.effort);
  };

  const setAccountEffort = (accountKey: string, effort: VexEffortLevel): VexEffortLevel => {
    const store = loadStore();
    const acc = ensureAccount(store, accountKey);
    const normalized = normalizeVexEffort(effort);
    acc.effort = normalized;
    acc.updatedAt = new Date().toISOString();
    saveStore(store);
    return normalized;
  };

  const getModelConfig = (modelId: VexModelId): VexModelConfig => {
    const store = loadStore();
    return { ...store.configs[modelId] };
  };

  const getAccountKeyForRequest = (req: Request): string => {
    const user = deps.getAuthenticatedUser(req);
    return sanitizeClientAccountKey(req, user);
  };

  const preflightCheck = (params: {
    accountKey: string;
    actor?: VexAuthenticatedActor | null;
    modelId: VexModelId;
    complexity: VexTaskComplexity;
    effort?: VexEffortLevel;
    requestId?: string;
  }): {
    allowed: boolean;
    config: VexModelConfig;
    effort: VexEffortLevel;
    effortMultiplier: number;
    costBps: number;
    costPct: number;
    extraComplexPct: number;
    balance: VexModelBalance;
    code?:
      | 'MODEL_DISABLED'
      | 'PRO_PLAN_REQUIRED'
      | 'PROVIDER_UNAVAILABLE'
      | 'QUOTA_EXCEEDED';
    error?: string;
    existingEntry?: VexQuotaLedgerEntry;
  } => {
    const store = loadStore();
    const config = store.configs[params.modelId];
    const acc = ensureAccount(store, params.accountKey);
    const effort = normalizeVexEffort(params.effort ?? acc.effort);
    const balances = buildBalances(store, params.accountKey);
    const balance = balances[params.modelId];
    const cost = estimateVexQuotaCost(config, params.complexity, effort);

    if (!config.enabled) {
      return {
        allowed: false,
        config,
        effort,
        effortMultiplier: cost.effortMultiplier,
        costBps: cost.costBps,
        costPct: cost.costPct,
        extraComplexPct: cost.extraComplexPct,
        balance,
        code: 'MODEL_DISABLED',
        error: config.statusMessage || `${config.name} is temporarily disabled by an administrator.`,
      };
    }

    // Strict backend Pro subscription enforcement BEFORE idempotency shortcuts (never rely on frontend gating alone)
    if (
      config.requiredPlan === 'pro' &&
      !hasProModelAccess({
        plan: params.actor?.plan,
        role: params.actor?.role,
        emailVerified: params.actor?.emailVerified,
        subscriptionStatus: params.actor?.subscriptionStatus,
        subscriptionRenewsAt: params.actor?.subscriptionRenewsAt,
      })
    ) {
      return {
        allowed: false,
        config,
        effort,
        effortMultiplier: cost.effortMultiplier,
        costBps: cost.costBps,
        costPct: cost.costPct,
        extraComplexPct: cost.extraComplexPct,
        balance,
        code: 'PRO_PLAN_REQUIRED',
        error: `${config.name} requires an active, verified Pro subscription. Switch to Vex Flash or Vex Intelligence, or upgrade to Pro.`,
      };
    }

    if (params.requestId && acc.chargedByRequestId[params.requestId]) {
      return {
        allowed: true,
        config,
        effort,
        effortMultiplier: cost.effortMultiplier,
        costBps: 0,
        costPct: 0,
        extraComplexPct: 0,
        balance,
        existingEntry: acc.chargedByRequestId[params.requestId],
      };
    }

    const avail = getProviderAvailability();
    if (!avail[config.provider]) {
      return {
        allowed: false,
        config,
        effort,
        effortMultiplier: cost.effortMultiplier,
        costBps: cost.costBps,
        costPct: cost.costPct,
        extraComplexPct: cost.extraComplexPct,
        balance,
        code: 'PROVIDER_UNAVAILABLE',
        error: `${config.name} is temporarily unavailable because its backend provider (${config.provider.toUpperCase()}) is not configured.`,
      };
    }

    if (acc.balancesBps[params.modelId] < cost.costBps) {
      const effortMeta = VEX_EFFORT_CONFIGS[effort];
      const lowerSuggestion =
        effort === 'high'
          ? 'Lower your Effort to Medium (4x) or Low (2x), or switch models.'
          : effort === 'medium'
          ? 'Switch Effort to Low (2x) or choose another model.'
          : 'Switch to another model or ask an admin to reset quota.';
      return {
        allowed: false,
        config,
        effort,
        effortMultiplier: cost.effortMultiplier,
        costBps: cost.costBps,
        costPct: cost.costPct,
        extraComplexPct: cost.extraComplexPct,
        balance,
        code: 'QUOTA_EXCEEDED',
        error: `You don't have enough quota left for ${config.name} at ${effortMeta.label} effort (${effortMeta.multiplierLabel}) — ${balance.remainingPct}% left, needs ${cost.costPct}%. ${lowerSuggestion}`,
      };
    }

    return {
      allowed: true,
      config,
      effort,
      effortMultiplier: cost.effortMultiplier,
      costBps: cost.costBps,
      costPct: cost.costPct,
      extraComplexPct: cost.extraComplexPct,
      balance,
    };
  };

  const trimIdempotencyMap = (acc: AccountQuotaRecord): void => {
    const keys = Object.keys(acc.chargedByRequestId);
    if (keys.length <= MAX_IDEMPOTENCY_KEYS) return;
    const toRemove = keys.slice(0, keys.length - MAX_IDEMPOTENCY_KEYS);
    for (const k of toRemove) delete acc.chargedByRequestId[k];
  };

  const chargeQuotaOnce = (params: {
    accountKey: string;
    requestId: string;
    modelId: VexModelId;
    complexity: VexTaskComplexity;
    effort?: VexEffortLevel;
    latencyMs?: number;
    note?: string;
  }): { entry: VexQuotaLedgerEntry; balances: Record<VexModelId, VexModelBalance>; duplicate: boolean } => {
    const store = loadStore();
    const acc = ensureAccount(store, params.accountKey);
    const config = store.configs[params.modelId];

    if (params.requestId && acc.chargedByRequestId[params.requestId]) {
      return {
        entry: acc.chargedByRequestId[params.requestId],
        balances: buildBalances(store, params.accountKey),
        duplicate: true,
      };
    }

    const effort = normalizeVexEffort(params.effort ?? acc.effort);
    const cost = estimateVexQuotaCost(config, params.complexity, effort);
    const beforeBps = Math.max(0, acc.balancesBps[params.modelId]);
    const nextBps = Math.max(0, beforeBps - cost.costBps);
    const actualDeductedBps = beforeBps - nextBps;
    acc.balancesBps[params.modelId] = nextBps;
    acc.updatedAt = new Date().toISOString();

    const effortLabel = VEX_EFFORT_CONFIGS[effort].label;
    const detailNote =
      params.note ||
      (cost.extraComplexPct > 0
        ? `${effortLabel} (${cost.effortMultiplier}x) · Base ${cost.baseCostPct}% + ${cost.extraComplexPct}% complex`
        : `${effortLabel} (${cost.effortMultiplier}x)`);

    const entry: VexQuotaLedgerEntry = {
      id: `vql-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      requestId: params.requestId || `auto-${Date.now()}`,
      modelId: params.modelId,
      complexity: params.complexity,
      effort,
      effortMultiplier: cost.effortMultiplier,
      costBps: actualDeductedBps,
      costPct: bpsToPct(actualDeductedBps),
      balanceAfterBps: nextBps,
      balanceAfterPct: bpsToPct(nextBps),
      status: 'charged',
      timestamp: new Date().toISOString(),
      latencyMs: typeof params.latencyMs === 'number' && params.latencyMs > 0 ? Math.round(params.latencyMs) : undefined,
      note: detailNote,
    };

    acc.chargedByRequestId[entry.requestId] = entry;
    trimIdempotencyMap(acc);
    acc.history.unshift(entry);
    if (acc.history.length > MAX_HISTORY_PER_ACCOUNT) {
      acc.history = acc.history.slice(0, MAX_HISTORY_PER_ACCOUNT);
    }

    if (typeof params.latencyMs === 'number' && params.latencyMs > 0 && params.latencyMs < 180_000) {
      store.latency[params.modelId].totalMs += Math.round(params.latencyMs);
      store.latency[params.modelId].samples += 1;
    }

    saveStore(store);
    return {
      entry,
      balances: buildBalances(store, params.accountKey),
      duplicate: false,
    };
  };

  const recordUnbilledAttempt = (params: {
    accountKey: string;
    requestId: string;
    modelId: VexModelId;
    complexity: VexTaskComplexity;
    effort?: VexEffortLevel;
    status: 'blocked' | 'failed_free';
    note: string;
  }): void => {
    const store = loadStore();
    const acc = ensureAccount(store, params.accountKey);
    const balBps = Math.max(0, acc.balancesBps[params.modelId]);
    const effort = normalizeVexEffort(params.effort ?? acc.effort);
    acc.history.unshift({
      id: `vql-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      requestId: params.requestId || `unbilled-${Date.now()}`,
      modelId: params.modelId,
      complexity: params.complexity,
      effort,
      effortMultiplier: VEX_EFFORT_CONFIGS[effort].multiplier,
      costBps: 0,
      costPct: 0,
      balanceAfterBps: balBps,
      balanceAfterPct: bpsToPct(balBps),
      status: params.status,
      timestamp: new Date().toISOString(),
      note: params.note.slice(0, 180),
    });
    if (acc.history.length > MAX_HISTORY_PER_ACCOUNT) {
      acc.history = acc.history.slice(0, MAX_HISTORY_PER_ACCOUNT);
    }
    saveStore(store);
  };

  const registerRoutes = (app: Express): void => {
    app.get('/api/vex-models/state', (req: Request, res: Response) => {
      const actor = deps.getAuthenticatedUser(req);
      const accountKey = sanitizeClientAccountKey(req, actor);
      res.json(getPublicState(accountKey, actor));
    });

    app.put('/api/vex-models/effort', (req: Request, res: Response) => {
      const body = (req.body || {}) as { effort?: unknown };
      if (!isValidVexEffort(body.effort)) {
        res.status(400).json({ error: 'Invalid effort level. Choose low, medium, or high.' });
        return;
      }
      const actor = deps.getAuthenticatedUser(req);
      const accountKey = sanitizeClientAccountKey(req, actor);
      const saved = setAccountEffort(accountKey, body.effort);
      res.json({
        ok: true,
        selectedEffort: saved,
        multiplier: VEX_EFFORT_CONFIGS[saved].multiplier,
        state: getPublicState(accountKey, actor),
      });
    });

    app.post('/api/vex-models/estimate', (req: Request, res: Response) => {
      const body = (req.body || {}) as {
        modelId?: unknown;
        effort?: unknown;
        text?: unknown;
        hasPhotos?: unknown;
        isFileCreation?: unknown;
        historyCount?: unknown;
      };
      const modelId = normalizeVexModelId(body.modelId);
      const store = loadStore();
      const config = store.configs[modelId];
      const actor = deps.getAuthenticatedUser(req);
      const accountKey = sanitizeClientAccountKey(req, actor);
      const acc = ensureAccount(store, accountKey);
      const effort = isValidVexEffort(body.effort) ? body.effort : normalizeVexEffort(acc.effort);
      const balances = buildBalances(store, accountKey);
      const classified = classifyVexTaskComplexity({
        text: typeof body.text === 'string' ? body.text : '',
        hasPhotos: Boolean(body.hasPhotos),
        isFileCreation: Boolean(body.isFileCreation),
        historyCount: Number(body.historyCount) || 0,
      });
      const cost = estimateVexQuotaCost(config, classified.complexity, effort);
      res.json({
        modelId,
        ...classified,
        ...cost,
        hasAccess:
          config.requiredPlan !== 'pro' ||
          hasProModelAccess({
            plan: actor?.plan,
            role: actor?.role,
            emailVerified: actor?.emailVerified,
            subscriptionStatus: actor?.subscriptionStatus,
            subscriptionRenewsAt: actor?.subscriptionRenewsAt,
          }),
        balance: balances[modelId],
      });
    });

    app.get('/api/admin/vex-models', deps.requireAdminRoleOnly, (_req: Request, res: Response) => {
      const store = loadStore();
      res.json({
        models: VEX_MODEL_IDS.map((id) => ({ ...store.configs[id] })),
        latencyStats: buildLatencyStats(store),
        providerAvailability: getProviderAvailability(),
        openAiModelPresets: OPENAI_INTELLIGENCE_MODEL_PRESETS,
        accountCount: Object.keys(store.accounts).length,
        updatedAt: store.updatedAt,
      });
    });

    app.put('/api/admin/vex-models', deps.requireAdminRoleOnly, (req: Request, res: Response) => {
      const body = (req.body || {}) as { models?: unknown };
      if (!Array.isArray(body.models) || body.models.length === 0) {
        res.status(400).json({ error: 'Provide a non-empty models array.' });
        return;
      }

      const store = loadStore();
      for (const raw of body.models) {
        if (!raw || typeof raw !== 'object') continue;
        const item = raw as Record<string, unknown>;
        if (!isValidVexModelId(item.id)) continue;
        const current = store.configs[item.id];

        const requiredPlan: VexModelPlanRequirement =
          item.requiredPlan === 'pro' || item.requiredPlan === 'free'
            ? item.requiredPlan
            : current.requiredPlan;
        const provider: VexModelProvider =
          item.provider === 'openai' || item.provider === 'gemini' ? item.provider : current.provider;
        const providerModelId =
          typeof item.providerModelId === 'string' && SAFE_MODEL_ID_REGEX.test(item.providerModelId.trim())
            ? item.providerModelId.trim()
            : current.providerModelId;
        const thinkingLevel = normalizeThinkingTier(item.thinkingLevel, current.thinkingLevel);
        const maxOutputTokens = Number.isFinite(Number(item.maxOutputTokens))
          ? Math.max(128, Math.min(8192, Math.round(Number(item.maxOutputTokens))))
          : current.maxOutputTokens;
        const contextHistoryLimit = Number.isFinite(Number(item.contextHistoryLimit))
          ? Math.max(4, Math.min(50, Math.round(Number(item.contextHistoryLimit))))
          : current.contextHistoryLimit;
        const standardCostBps = Number.isFinite(Number(item.standardCostPct))
          ? Math.max(10, Math.min(5000, pctToBps(Number(item.standardCostPct))))
          : Number.isFinite(Number(item.standardCostBps))
          ? Math.max(10, Math.min(5000, Math.round(Number(item.standardCostBps))))
          : current.standardCostBps;
        const rawComplexCostBps = Number.isFinite(Number(item.complexCostPct))
          ? Math.max(10, Math.min(5000, pctToBps(Number(item.complexCostPct))))
          : Number.isFinite(Number(item.complexCostBps))
          ? Math.max(10, Math.min(5000, Math.round(Number(item.complexCostBps))))
          : current.complexCostBps;
        const complexCostBps = Math.max(standardCostBps, rawComplexCostBps);
        const defaultQuotaBps = Number.isFinite(Number(item.defaultQuotaPct))
          ? Math.max(100, Math.min(100_000, pctToBps(Number(item.defaultQuotaPct))))
          : Number.isFinite(Number(item.defaultQuotaBps))
          ? Math.max(100, Math.min(100_000, Math.round(Number(item.defaultQuotaBps))))
          : current.defaultQuotaBps;

        const resolvedProviderModelId =
          provider === 'openai' && providerModelId.toLowerCase().startsWith('gemini')
            ? DEFAULT_VEX_MODEL_CONFIGS['vex-intelligence'].providerModelId
            : providerModelId;

        store.configs[item.id] = {
          ...current,
          enabled: typeof item.enabled === 'boolean' ? item.enabled : current.enabled,
          statusMessage:
            typeof item.statusMessage === 'string'
              ? item.statusMessage.trim().slice(0, 180)
              : current.statusMessage,
          requiredPlan,
          separateProQuota: requiredPlan === 'pro',
          badge: requiredPlan === 'pro' ? 'Pro' : current.id === 'vex-intelligence' ? 'Reasoning' : 'Free',
          description:
            typeof item.description === 'string' && item.description.trim()
              ? item.description.trim().slice(0, 240)
              : current.description,
          provider,
          providerModelId: resolvedProviderModelId,
          thinkingLevel,
          maxOutputTokens,
          contextHistoryLimit,
          systemInstruction:
            typeof item.systemInstruction === 'string' && item.systemInstruction.trim()
              ? item.systemInstruction.trim().slice(0, 2000)
              : current.systemInstruction,
          standardCostBps,
          complexCostBps,
          defaultQuotaBps,
        };
      }

      saveStore(store);
      res.json({
        ok: true,
        models: VEX_MODEL_IDS.map((id) => ({ ...store.configs[id] })),
        providerAvailability: getProviderAvailability(),
        openAiModelPresets: OPENAI_INTELLIGENCE_MODEL_PRESETS,
        updatedAt: store.updatedAt,
      });
    });

    app.post('/api/admin/vex-models/reset-quota', deps.requireAdminRoleOnly, (req: Request, res: Response) => {
      const body = (req.body || {}) as { modelId?: unknown; scope?: unknown };
      const targetModel: VexModelId | 'all' = isValidVexModelId(body.modelId) ? body.modelId : 'all';
      const scope = body.scope === 'all' ? 'all' : 'self';
      const store = loadStore();
      const actor = deps.getAuthenticatedUser(req);

      const targetKeys =
        scope === 'all' ? Object.keys(store.accounts) : [sanitizeClientAccountKey(req, actor)];
      for (const key of targetKeys) {
        const acc = ensureAccount(store, key);
        const ids = targetModel === 'all' ? VEX_MODEL_IDS : [targetModel];
        for (const id of ids) {
          acc.balancesBps[id] = store.configs[id].defaultQuotaBps;
        }
        acc.updatedAt = new Date().toISOString();
      }

      saveStore(store);
      const selfKey = sanitizeClientAccountKey(req, actor);
      res.json({
        ok: true,
        resetAccounts: targetKeys.length,
        state: getPublicState(selfKey, actor),
      });
    });
  };

  return {
    getAccountKeyForRequest,
    getAccountEffort,
    setAccountEffort,
    getModelConfig,
    getPublicState,
    preflightCheck,
    chargeQuotaOnce,
    recordUnbilledAttempt,
    registerRoutes,
  };
}
