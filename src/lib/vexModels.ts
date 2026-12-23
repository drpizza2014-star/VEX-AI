export type VexModelId = 'vex-flash' | 'vex-intelligence' | 'vex-turbo';
export type VexModelProvider = 'gemini' | 'openai';
export type VexModelPlanRequirement = 'free' | 'pro';
export type VexTaskComplexity = 'standard' | 'complex';
export type VexThinkingTier = 'minimal' | 'low' | 'medium' | 'high';

export interface VexModelConfig {
  id: VexModelId;
  name: string;
  shortName: string;
  badge: string;
  description: string;
  enabled: boolean;
  statusMessage: string;
  /** Plan tier enforced on the backend before calling any provider */
  requiredPlan: VexModelPlanRequirement;
  /** True when this model uses a dedicated separate Pro quota allocation */
  separateProQuota: boolean;
  provider: VexModelProvider;
  providerModelId: string;
  thinkingLevel: VexThinkingTier;
  maxOutputTokens: number;
  /** Number of recent messages retained in context for this model */
  contextHistoryLimit: number;
  systemInstruction: string;
  /** Starting/maximum quota in basis points (10000 = 100%) */
  defaultQuotaBps: number;
  /** Standard request cost in basis points (100 = 1%, 150 = 1.5%) */
  standardCostBps: number;
  /** Total complex request cost in basis points (standard + complex extra) */
  complexCostBps: number;
}

export interface VexModelLatencyStats {
  avgLatencyMs: number | null;
  samples: number;
}

export interface VexModelBalance {
  modelId: VexModelId;
  remainingBps: number;
  maxBps: number;
  remainingPct: number;
  maxPct: number;
  usedPct: number;
  isProAllocation: boolean;
}

export interface VexQuotaEstimate {
  complexity: VexTaskComplexity;
  baseCostBps: number;
  baseCostPct: number;
  extraComplexBps: number;
  extraComplexPct: number;
  costBps: number;
  costPct: number;
}

export interface VexQuotaLedgerEntry {
  id: string;
  requestId: string;
  modelId: VexModelId;
  complexity: VexTaskComplexity;
  costBps: number;
  costPct: number;
  balanceAfterBps: number;
  balanceAfterPct: number;
  status: 'charged' | 'refunded' | 'blocked' | 'failed_free';
  timestamp: string;
  latencyMs?: number;
  note?: string;
}

export interface VexModelsPublicState {
  models: VexModelConfig[];
  balances: Record<VexModelId, VexModelBalance>;
  latencyStats: Record<VexModelId, VexModelLatencyStats>;
  providerAvailability: Record<VexModelProvider, boolean>;
  userPlan: 'free' | 'budget' | 'pro';
  hasProAccess: boolean;
  history: VexQuotaLedgerEntry[];
  isAdmin?: boolean;
  updatedAt: string;
}

export const VEX_MODEL_IDS: VexModelId[] = ['vex-flash', 'vex-intelligence', 'vex-turbo'];
export const VEX_MODELS_SCHEMA_VERSION = 2;

export const BPS_PER_PERCENT = 100;
export const DEFAULT_STARTING_QUOTA_BPS = 10_000; // 100%

export function pctToBps(pct: number): number {
  if (!Number.isFinite(pct) || pct < 0) return 0;
  return Math.round(pct * BPS_PER_PERCENT);
}

export function bpsToPct(bps: number): number {
  if (!Number.isFinite(bps)) return 0;
  return Math.round(bps) / BPS_PER_PERCENT;
}

export function formatQuotaPct(bps: number): string {
  const pct = bpsToPct(Math.max(0, bps));
  if (Number.isInteger(pct)) return `${pct}%`;
  return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

export function isValidVexModelId(value: unknown): value is VexModelId {
  return value === 'vex-flash' || value === 'vex-intelligence' || value === 'vex-turbo';
}

export function normalizeVexModelId(value: unknown): VexModelId {
  if (isValidVexModelId(value)) return value;
  return 'vex-flash';
}

export function hasProModelAccess(params: {
  plan?: string | null;
  role?: string | null;
  emailVerified?: boolean | null;
  subscriptionStatus?: string | null;
  subscriptionRenewsAt?: string | null;
}): boolean {
  if (params.role === 'admin') return true;
  if (params.plan !== 'pro') return false;
  if (params.emailVerified === false) return false;
  if (
    params.subscriptionStatus &&
    params.subscriptionStatus !== 'active' &&
    params.subscriptionStatus !== 'trialing'
  ) {
    return false;
  }
  if (params.subscriptionRenewsAt) {
    const expiresMs = Date.parse(params.subscriptionRenewsAt);
    if (Number.isFinite(expiresMs) && expiresMs < Date.now()) {
      return false;
    }
  }
  return true;
}

export const DEFAULT_VEX_MODEL_CONFIGS: Record<VexModelId, VexModelConfig> = {
  'vex-flash': {
    id: 'vex-flash',
    name: 'VEX Flash',
    shortName: 'FLASH',
    badge: 'FAST',
    description:
      'Ultra-fast responses optimized for speed, everyday answers, and rapid coding.',
    enabled: true,
    statusMessage: '',
    requiredPlan: 'free',
    separateProQuota: false,
    provider: 'gemini',
    providerModelId: 'gemini-3.5-flash-lite',
    thinkingLevel: 'low',
    maxOutputTokens: 2048,
    contextHistoryLimit: 10,
    systemInstruction:
      'You are VEX Flash. Give clear, accurate, well-structured answers suited for everyday questions and practical coding tasks. Stay direct without unnecessary filler, and never omit important working details.',
    defaultQuotaBps: 10_000, // 100%
    standardCostBps: 100, // 1%
    complexCostBps: 150, // 1.5% (+0.5% complex)
  },
  'vex-intelligence': {
    id: 'vex-intelligence',
    name: 'VEX Intelligence',
    shortName: 'INTELLIGENCE',
    badge: 'REASONING',
    description:
      'Deep structured reasoning and extended context retention for complex projects and analysis.',
    enabled: true,
    statusMessage: '',
    requiredPlan: 'free',
    separateProQuota: false,
    provider: 'gemini',
    providerModelId: 'gemini-helium',
    thinkingLevel: 'high',
    maxOutputTokens: 4096,
    contextHistoryLimit: 24,
    systemInstruction:
      'You are VEX Intelligence. Apply thorough multi-step reasoning: inspect constraints and earlier conversation context carefully, check edge cases and failure modes, explain trade-offs concisely, verify logic before presenting solutions, and deliver complete, production-ready code for complex projects.',
    defaultQuotaBps: 10_000, // 100%
    standardCostBps: 150, // 1.5%
    complexCostBps: 300, // 3% (+1.5% complex)
  },
  'vex-turbo': {
    id: 'vex-turbo',
    name: 'VEX Turbo',
    shortName: 'TURBO',
    badge: 'PRO',
    description:
      'Pro exclusive model with a dedicated Pro quota pool tuned for peak throughput and project scaffolding.',
    enabled: true,
    statusMessage: '',
    requiredPlan: 'pro',
    separateProQuota: true,
    provider: 'gemini',
    providerModelId: 'gemini-3.5-flash-lite',
    thinkingLevel: 'minimal',
    maxOutputTokens: 3072,
    contextHistoryLimit: 12,
    systemInstruction:
      'You are VEX Turbo (Pro). Deliver immediate, direct, scaffold-first responses and runnable project generation with minimal preamble while keeping code complete and clean.',
    defaultQuotaBps: 10_000, // 100% separate Pro quota pool
    standardCostBps: 100, // 1%
    complexCostBps: 200, // 2% (+1% complex)
  },
};

const COMPLEX_TASK_PATTERNS = [
  /\b(architecture|architect|refactor|debug|root cause|security audit|full[- ]stack|microservice|database schema|state machine|algorithm|complexity|optimize|benchmark|migration|integration test|end[- ]to[- ]end|compiler|interpreter|shader|three\.?js|webgl)\b/i,
  /\b(build|create|generate|implement|design|write)\s+(a\s+|an\s+|the\s+)?(complete|full|entire|multi[- ]file|production|enterprise|dashboard|workspace|platform|app|application|api|backend|server|system|bot|engine|game)\b/i,
  /```[\s\S]{120,}```/,
];

/**
 * Deterministic task-complexity classifier shared across client and server
 * so pre-generation quota estimates match server deductions identically.
 */
export function classifyVexTaskComplexity(params: {
  text: string;
  hasPhotos?: boolean;
  isFileCreation?: boolean;
  historyCount?: number;
}): { complexity: VexTaskComplexity; reason: string } {
  const clean = (params.text || '').trim();
  const wordCount = clean ? clean.split(/\s+/).length : 0;

  if (params.isFileCreation) {
    return { complexity: 'complex', reason: 'Project / file generation task' };
  }
  if (params.hasPhotos) {
    return { complexity: 'complex', reason: 'Image analysis included' };
  }
  if (clean.length >= 420 || wordCount >= 65) {
    return { complexity: 'complex', reason: 'Long detailed prompt' };
  }
  for (const rx of COMPLEX_TASK_PATTERNS) {
    if (rx.test(clean)) {
      return { complexity: 'complex', reason: 'Multi-step development or complex project' };
    }
  }
  if ((params.historyCount ?? 0) >= 12 && wordCount >= 28) {
    return { complexity: 'complex', reason: 'Extended multi-turn context' };
  }
  return { complexity: 'standard', reason: 'Standard request' };
}

export function estimateVexQuotaCost(
  config: Pick<VexModelConfig, 'standardCostBps' | 'complexCostBps'>,
  complexity: VexTaskComplexity
): VexQuotaEstimate {
  const baseCostBps = Math.max(0, Math.round(config.standardCostBps));
  const complexTotalBps = Math.max(baseCostBps, Math.round(config.complexCostBps));
  const extraComplexBps = complexity === 'complex' ? complexTotalBps - baseCostBps : 0;
  const costBps = baseCostBps + extraComplexBps;
  return {
    complexity,
    baseCostBps,
    baseCostPct: bpsToPct(baseCostBps),
    extraComplexBps,
    extraComplexPct: bpsToPct(extraComplexBps),
    costBps,
    costPct: bpsToPct(costBps),
  };
}

export function createDefaultVexBalance(config: VexModelConfig): VexModelBalance {
  const maxBps = Math.max(100, Math.round(config.defaultQuotaBps || DEFAULT_STARTING_QUOTA_BPS));
  return {
    modelId: config.id,
    remainingBps: maxBps,
    maxBps,
    remainingPct: bpsToPct(maxBps),
    maxPct: bpsToPct(maxBps),
    usedPct: 0,
    isProAllocation: config.separateProQuota,
  };
}
