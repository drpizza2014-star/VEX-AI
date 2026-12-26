import fs from 'node:fs';
import path from 'node:path';
import { redactSecrets, sanitizeJsonValue } from '../../src/lib/securityUtils.ts';
import type { DiscordAgentConfig } from './config.ts';

export interface ThreadTurnRecord {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface DiscordThreadSession {
  threadId: string;
  guildId: string;
  channelId: string;
  ownerId: string;
  repo: string;
  previousInteractionId?: string;
  turns: ThreadTurnRecord[];
  lastToolSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserQuotaRecord {
  userId: string;
  utcDay: string;
  runsToday: number;
  charsToday: number;
  lastRunAtMs: number;
  activeRunId: string | null;
}

export interface PersistedAgentState {
  version: 1;
  users: Record<string, UserQuotaRecord>;
  threads: Record<string, DiscordThreadSession>;
}

export interface CodingAgentAuditEvent {
  timestamp: string;
  action:
    | 'worker_start'
    | 'worker_stop'
    | 'command_denied'
    | 'run_started'
    | 'tool_call'
    | 'run_completed'
    | 'run_cancelled'
    | 'run_failed'
    | 'phase2_blocked';
  userId?: string;
  threadId?: string;
  runId?: string;
  repo?: string;
  toolName?: string;
  details: string;
}

export interface AuthorizationCheckResult {
  allowed: boolean;
  role: 'owner' | 'allowed_user' | 'denied';
  reason?: string;
}

export interface BudgetReservationResult {
  allowed: boolean;
  reason?: string;
  remainingRunsToday: number;
  remainingCharsToday: number;
  settle?: (outcome: { charsUsed: number; refundRun: boolean; nowMs?: number }) => void;
}

const MAX_STORED_THREADS = 100;
const MAX_TURNS_PER_THREAD = 12;

function currentUtcDayKey(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return sanitizeJsonValue(JSON.parse(raw)) as T;
  } catch {
    return fallback;
  }
}

export function authorizeDiscordUser(
  userId: string,
  cfg: DiscordAgentConfig
): AuthorizationCheckResult {
  if (!userId || !/^\d{15,22}$/.test(userId)) {
    return { allowed: false, role: 'denied', reason: 'Invalid Discord user identity.' };
  }
  if (cfg.ownerUserIds.length === 0) {
    return {
      allowed: false,
      role: 'denied',
      reason: 'Bot owner access is not configured on the server yet.',
    };
  }
  if (cfg.ownerUserIds.includes(userId)) {
    return { allowed: true, role: 'owner' };
  }
  if (!cfg.phase2Enabled) {
    return {
      allowed: false,
      role: 'denied',
      reason: 'Phase 1 is owner-only. Only the VEX AI owner can run `/code`.',
    };
  }
  if (cfg.allowedUserIds.includes(userId)) {
    return { allowed: true, role: 'allowed_user' };
  }
  return {
    allowed: false,
    role: 'denied',
    reason: 'You do not have permission to use `/code` on this bot.',
  };
}

export function createDiscordAgentStore(dataDir: string) {
  const statePath = path.join(dataDir, '.vex-discord-agent-state.json');
  const auditLogPath = path.join(dataDir, 'discord-coding-audit.ndjson');

  try {
    fs.mkdirSync(dataDir, { recursive: true });
  } catch {
    // Handled lazily on write
  }

  const loadState = (): PersistedAgentState => {
    const parsed = readJsonSafe<Partial<PersistedAgentState>>(statePath, {});
    return {
      version: 1,
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      threads: parsed.threads && typeof parsed.threads === 'object' ? parsed.threads : {},
    };
  };

  let state = loadState();

  // Clear stale activeRunId locks after a worker restart
  let hadStaleLocks = false;
  for (const user of Object.values(state.users)) {
    if (user && user.activeRunId) {
      user.activeRunId = null;
      hadStaleLocks = true;
    }
  }
  if (hadStaleLocks) {
    try {
      writeJsonAtomic(statePath, state);
    } catch {
      // Ignore startup cleanup failure
    }
  }

  const persist = () => {
    // Prune oldest threads beyond cap to keep memory bounded on Render workers
    const entries = Object.entries(state.threads);
    if (entries.length > MAX_STORED_THREADS) {
      entries.sort((a, b) => Date.parse(b[1].updatedAt) - Date.parse(a[1].updatedAt));
      state.threads = Object.fromEntries(entries.slice(0, MAX_STORED_THREADS));
    }
    writeJsonAtomic(statePath, state);
  };

  const getOrResetUserQuota = (userId: string, nowMs: number): UserQuotaRecord => {
    const today = currentUtcDayKey(nowMs);
    const existing = state.users[userId];
    if (!existing || existing.utcDay !== today) {
      const fresh: UserQuotaRecord = {
        userId,
        utcDay: today,
        runsToday: 0,
        charsToday: 0,
        lastRunAtMs: existing?.lastRunAtMs ?? 0,
        activeRunId: existing?.activeRunId ?? null,
      };
      state.users[userId] = fresh;
      return fresh;
    }
    return existing;
  };

  return {
    appendAuditEvent(event: Omit<CodingAgentAuditEvent, 'timestamp'>): void {
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        const line: CodingAgentAuditEvent = {
          timestamp: new Date().toISOString(),
          action: event.action,
          userId: event.userId,
          threadId: event.threadId,
          runId: event.runId,
          repo: event.repo,
          toolName: event.toolName,
          details: redactSecrets(event.details).slice(0, 600),
        };
        fs.appendFileSync(auditLogPath, `${JSON.stringify(line)}\n`, 'utf8');
      } catch {
        // Never crash worker on audit write failure
      }
    },

    reserveUserBudget(
      userId: string,
      runId: string,
      cfg: DiscordAgentConfig,
      nowMs = Date.now()
    ): BudgetReservationResult {
      const rec = getOrResetUserQuota(userId, nowMs);

      if (rec.activeRunId) {
        return {
          allowed: false,
          reason: 'You already have an active `/code` run in progress. Wait for it to finish or press Cancel.',
          remainingRunsToday: Math.max(0, cfg.dailyRunCap - rec.runsToday),
          remainingCharsToday: Math.max(0, cfg.dailyCharCap - rec.charsToday),
        };
      }

      const elapsedSec = Math.floor((nowMs - rec.lastRunAtMs) / 1000);
      if (rec.lastRunAtMs > 0 && cfg.cooldownSeconds > 0 && elapsedSec < cfg.cooldownSeconds) {
        const waitSec = cfg.cooldownSeconds - elapsedSec;
        return {
          allowed: false,
          reason: `Cooldown active. Try again in ${waitSec}s.`,
          remainingRunsToday: Math.max(0, cfg.dailyRunCap - rec.runsToday),
          remainingCharsToday: Math.max(0, cfg.dailyCharCap - rec.charsToday),
        };
      }

      if (rec.runsToday >= cfg.dailyRunCap) {
        return {
          allowed: false,
          reason: `Daily run cap reached (${cfg.dailyRunCap}/${cfg.dailyRunCap} runs today UTC).`,
          remainingRunsToday: 0,
          remainingCharsToday: Math.max(0, cfg.dailyCharCap - rec.charsToday),
        };
      }

      if (rec.charsToday >= cfg.dailyCharCap) {
        return {
          allowed: false,
          reason: `Daily spending/context budget reached (${cfg.dailyCharCap.toLocaleString()} chars today UTC).`,
          remainingRunsToday: Math.max(0, cfg.dailyRunCap - rec.runsToday),
          remainingCharsToday: 0,
        };
      }

      rec.activeRunId = runId;
      rec.runsToday += 1;
      rec.lastRunAtMs = nowMs;
      persist();

      let settled = false;
      return {
        allowed: true,
        remainingRunsToday: Math.max(0, cfg.dailyRunCap - rec.runsToday),
        remainingCharsToday: Math.max(0, cfg.dailyCharCap - rec.charsToday),
        settle: ({ charsUsed, refundRun, nowMs: settleNowMs }) => {
          if (settled) return;
          settled = true;
          const latest = getOrResetUserQuota(userId, settleNowMs ?? Date.now());
          if (latest.activeRunId === runId) {
            latest.activeRunId = null;
          }
          if (refundRun && latest.runsToday > 0) {
            latest.runsToday -= 1;
          }
          if (Number.isFinite(charsUsed) && charsUsed > 0) {
            latest.charsToday += Math.round(charsUsed);
          }
          persist();
        },
      };
    },

    getThreadSession(threadId: string): DiscordThreadSession | null {
      return state.threads[threadId] ?? null;
    },

    upsertThreadSession(session: {
      threadId: string;
      guildId: string;
      channelId: string;
      ownerId: string;
      repo: string;
      previousInteractionId?: string;
      userMessage?: string;
      assistantMessage?: string;
      lastToolSummary?: string;
    }): DiscordThreadSession {
      const nowIso = new Date().toISOString();
      const existing = state.threads[session.threadId];
      const turns: ThreadTurnRecord[] = existing ? [...existing.turns] : [];

      if (session.userMessage) {
        turns.push({
          role: 'user',
          content: redactSecrets(session.userMessage).slice(0, 1500),
          timestamp: nowIso,
        });
      }
      if (session.assistantMessage) {
        turns.push({
          role: 'assistant',
          content: redactSecrets(session.assistantMessage).slice(0, 2500),
          timestamp: nowIso,
        });
      }

      const next: DiscordThreadSession = {
        threadId: session.threadId,
        guildId: session.guildId,
        channelId: session.channelId,
        ownerId: session.ownerId,
        repo: session.repo,
        previousInteractionId:
          session.previousInteractionId !== undefined
            ? session.previousInteractionId
            : existing?.previousInteractionId,
        turns: turns.slice(-MAX_TURNS_PER_THREAD),
        lastToolSummary:
          session.lastToolSummary !== undefined
            ? session.lastToolSummary
            : existing?.lastToolSummary,
        createdAt: existing?.createdAt ?? nowIso,
        updatedAt: nowIso,
      };
      state.threads[session.threadId] = next;
      persist();
      return next;
    },
  };
}

export type DiscordAgentStore = ReturnType<typeof createDiscordAgentStore>;
