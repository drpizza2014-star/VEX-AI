import type { SessionCheckpoint } from '../types/sessionCheckpoint.ts';

const CHECKPOINTS_KEY = 'vex_session_checkpoints_v1';
const MAX_CHECKPOINTS = 25;
export const CHECKPOINTS_UPDATED_EVENT = 'vex-checkpoints-updated';

export function listSessionCheckpoints(threadId?: string): SessionCheckpoint[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CHECKPOINTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list: SessionCheckpoint[] = Array.isArray(parsed) ? parsed : [];
    return threadId ? list.filter((c) => c.threadId === threadId) : list;
  } catch {
    return [];
  }
}

export function saveSessionCheckpoint(input: {
  threadId: string;
  title: string;
  summary: string;
  messages: Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    timestamp: string;
    interrupted?: boolean;
    finishReason?: string;
  }>;
  partialResponse?: string;
  hasIncompleteResponse?: boolean;
}): SessionCheckpoint {
  const snapshotMessages = input.messages
    .slice(-40)
    .map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      timestamp: m.timestamp,
      ...(m.interrupted ? { interrupted: true } : {}),
      ...(m.finishReason ? { finishReason: m.finishReason } : {}),
    }));

  const lastCompleted = [...snapshotMessages]
    .reverse()
    .find((m) => m.role === 'assistant' && !m.interrupted && m.content.trim().length > 0);

  const checkpoint: SessionCheckpoint = {
    id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    threadId: input.threadId,
    title: input.title.trim().slice(0, 80) || 'Saved Checkpoint',
    messageCount: snapshotMessages.length,
    summary: input.summary.trim().slice(0, 600),
    lastCompletedMessageId: lastCompleted?.id,
    hasIncompleteResponse: Boolean(input.hasIncompleteResponse),
    partialResponse: input.partialResponse?.slice(0, 12000),
    snapshotMessages,
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      const existing = listSessionCheckpoints();
      // Keep at most 4 auto checkpoints per thread while keeping total bounded
      const next = [checkpoint, ...existing].slice(0, MAX_CHECKPOINTS);
      window.localStorage.setItem(CHECKPOINTS_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(CHECKPOINTS_UPDATED_EVENT));
    } catch {}
  }

  return checkpoint;
}

export function deleteSessionCheckpoint(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    const next = listSessionCheckpoints().filter((c) => c.id !== id);
    window.localStorage.setItem(CHECKPOINTS_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(CHECKPOINTS_UPDATED_EVENT));
  } catch {}
}

/**
 * Merges a resumed continuation response onto an existing partial response while
 * stripping overlapping suffix/prefix text so resumed outputs never duplicate sections.
 */
export function mergeContinuationText(existingPartial: string, continuation: string): string {
  const base = existingPartial.trimEnd();
  const next = continuation.trimStart();
  if (!base) return next;
  if (!next) return base;

  // Check if model repeated the entire partial response verbatim
  if (next.startsWith(base.slice(0, Math.min(base.length, 160))) && next.length >= base.length) {
    return next;
  }

  // Find longest suffix of base matching prefix of next (up to 400 chars, min 8 chars)
  const maxOverlap = Math.min(400, base.length, next.length);
  for (let len = maxOverlap; len >= 8; len--) {
    const suffix = base.slice(base.length - len);
    if (next.startsWith(suffix)) {
      return base + next.slice(len);
    }
  }

  // Preserve clean newline separation when joining blocks
  const separator = base.endsWith('\n') || /^[#\-*\d`]/.test(next) ? '\n' : ' ';
  return `${base}${separator}${next}`;
}
