import path from 'node:path';

export type AgentThinkingLevel = 'low' | 'medium' | 'high' | 'xhigh';

export const DISCORD_THEME = {
  BLACK: 0x09090b,
  DARK_GRAY: 0x18181b,
  CHARCOAL: 0x27272a,
  WHITE: 0xf4f4f5,
} as const;

export const ALLOWED_THINKING_LEVELS: readonly AgentThinkingLevel[] = [
  'low',
  'medium',
  'high',
  'xhigh',
];

const REPO_SLUG_RX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const DISCORD_SNOWFLAKE_RX = /^\d{15,22}$/;

export type DiscordBotMode = 'test' | 'live';

export interface DiscordAgentConfig {
  botMode: DiscordBotMode;
  discordBotToken: string;
  discordClientId: string;
  discordGuildId: string;
  ownerUserIds: string[];
  allowedUserIds: string[];
  githubToken: string;
  allowedRepos: string[];
  geminiApiKey: string;
  model: string;
  thinkingLevel: AgentThinkingLevel;
  maxSteps: number;
  maxOutputTokens: number;
  cooldownSeconds: number;
  dailyRunCap: number;
  dailyCharCap: number;
  runTimeoutMs: number;
  phase2Enabled: boolean;
  dataDir: string;
}

function parseCsvList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function normalizeThinkingLevel(raw: string | undefined): AgentThinkingLevel {
  const cleaned = (raw || '').trim().toLowerCase();
  if (cleaned === 'low' || cleaned === 'medium' || cleaned === 'high' || cleaned === 'xhigh') {
    return cleaned;
  }
  // gemini-4-hydrogen rejects 'minimal' (400); map it safely to 'low'.
  if (cleaned === 'minimal') {
    return 'low';
  }
  return 'high';
}

export function normalizeRepoSlug(raw: string): string | null {
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  if (!REPO_SLUG_RX.test(trimmed)) return null;
  if (trimmed.includes('..')) return null;
  return trimmed;
}

export function loadDiscordAgentConfig(
  env: NodeJS.ProcessEnv = process.env
): DiscordAgentConfig {
  const ownerUserIds = parseCsvList(env.DISCORD_OWNER_USER_ID).filter((id) =>
    DISCORD_SNOWFLAKE_RX.test(id)
  );
  const allowedUserIds = parseCsvList(env.DISCORD_ALLOWED_USER_IDS).filter((id) =>
    DISCORD_SNOWFLAKE_RX.test(id)
  );

  const allowedRepos: string[] = [];
  const seenRepos = new Set<string>();
  for (const entry of parseCsvList(env.ALLOWED_GITHUB_REPOS)) {
    const slug = normalizeRepoSlug(entry);
    if (!slug) continue;
    const key = slug.toLowerCase();
    if (seenRepos.has(key)) continue;
    seenRepos.add(key);
    allowedRepos.push(slug);
  }

  const rawDataDir = (env.DATA_DIR || '').trim();
  const dataDir = rawDataDir
    ? path.resolve(rawDataDir)
    : path.resolve(process.cwd(), 'data');

  const rawMode = (env.DISCORD_BOT_MODE || '').trim().toLowerCase();
  const botMode: DiscordBotMode = rawMode === 'live' ? 'live' : 'test';

  // In safe default 'test' mode, never fall back to the live bot token so live commands are never touched.
  const discordBotToken =
    botMode === 'test'
      ? (env.DISCORD_TEST_BOT_TOKEN || '').trim()
      : (env.DISCORD_BOT_TOKEN || '').trim();
  const discordClientId =
    botMode === 'test'
      ? (env.DISCORD_TEST_CLIENT_ID || '').trim()
      : (env.DISCORD_CLIENT_ID || '').trim();
  const discordGuildId =
    botMode === 'test'
      ? (env.DISCORD_TEST_GUILD_ID || env.DISCORD_GUILD_ID || '').trim()
      : (env.DISCORD_GUILD_ID || '').trim();

  return {
    botMode,
    discordBotToken,
    discordClientId,
    discordGuildId,
    ownerUserIds,
    allowedUserIds,
    githubToken: (env.GITHUB_TOKEN || '').trim(),
    allowedRepos,
    geminiApiKey: (env.GEMINI_API_KEY || '').trim(),
    model: (env.DISCORD_CODING_AGENT_MODEL || '').trim() || 'gemini-4-hydrogen',
    thinkingLevel: normalizeThinkingLevel(env.DISCORD_CODING_AGENT_THINKING_LEVEL),
    maxSteps: clampInt(env.DISCORD_AGENT_MAX_STEPS, 8, 1, 20),
    maxOutputTokens: clampInt(env.DISCORD_AGENT_MAX_OUTPUT_TOKENS, 4096, 512, 16384),
    cooldownSeconds: clampInt(env.DISCORD_AGENT_COOLDOWN_SECONDS, 15, 0, 3600),
    dailyRunCap: clampInt(env.DISCORD_AGENT_DAILY_RUN_CAP, 25, 1, 500),
    dailyCharCap: clampInt(env.DISCORD_AGENT_DAILY_CHAR_CAP, 180_000, 5_000, 2_000_000),
    runTimeoutMs: clampInt(env.DISCORD_AGENT_RUN_TIMEOUT_MS, 90_000, 15_000, 300_000),
    phase2Enabled: (env.DISCORD_AGENT_PHASE2_ENABLED || '').trim().toLowerCase() === 'true',
    dataDir,
  };
}

export function validateDiscordWorkerStartup(cfg: DiscordAgentConfig): {
  ok: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (cfg.botMode === 'test') {
    if (!cfg.discordBotToken) {
      errors.push(
        "DISCORD_TEST_BOT_TOKEN is missing (safe 'test' mode never touches your live DISCORD_BOT_TOKEN)."
      );
    }
    if (!cfg.discordClientId) {
      errors.push('DISCORD_TEST_CLIENT_ID is missing.');
    }
  } else {
    if (!cfg.discordBotToken) errors.push('DISCORD_BOT_TOKEN is missing.');
    if (!cfg.discordClientId) errors.push('DISCORD_CLIENT_ID is missing.');
  }

  if (cfg.ownerUserIds.length === 0) {
    errors.push('DISCORD_OWNER_USER_ID must contain at least one valid Discord user ID.');
  }
  if (!cfg.geminiApiKey) errors.push('GEMINI_API_KEY is missing.');
  if (!cfg.githubToken) {
    warnings.push('GITHUB_TOKEN is empty; only public allowlisted repos can be read and rate limits are strict.');
  }
  if (cfg.allowedRepos.length === 0) {
    warnings.push('ALLOWED_GITHUB_REPOS is empty; all /code requests will be blocked until repos are allowlisted.');
  }

  return { ok: errors.length === 0, errors, warnings };
}
