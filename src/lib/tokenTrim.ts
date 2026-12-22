export interface MinimalChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface TrimmedHistoryResult {
  recentMessages: MinimalChatTurn[];
  conversationSummary: string;
  droppedCount: number;
  estimatedHistoryTokens: number;
  maxContextTokens: number;
  usageRatioBeforeReset: number;
  contextResetTriggered: boolean;
  deduplicatedAttachmentsCount: number;
}

export const MAX_HISTORY_TURNS = 10;
export const MAX_HISTORY_TOKENS = 8000;
export const CONTEXT_RESET_THRESHOLD_RATIO = 0.8;
export const CONTEXT_RESET_TARGET_RATIO = 0.5;
export const MAX_SUMMARY_WORDS = 280;
export const DEFAULT_OUTPUT_TOKEN_CAP = 1024;

export function estimateTokens(text: string): number {
  const normalized = text.trim();
  if (!normalized) return 0;
  return Math.ceil(normalized.length / 3.8) + 6;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function clampToWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return text.trim();
  return `${words.slice(0, maxWords).join(' ')}...`;
}

/**
 * Removes repeated/unchanged large document attachments or huge verbatim blocks
 * from older turns so they are sent once rather than re-tokenized on every message.
 */
export function compactRepeatedDocuments<T extends MinimalChatTurn>(
  messages: readonly T[]
): { messages: T[]; compactedCount: number } {
  const seenDocs = new Set<string>();
  let compactedCount = 0;
  const lastIdx = messages.length - 1;

  const compacted = messages.map((msg, idx) => {
    const content = msg.content ?? '';
    const attachmentMatch = content.match(
      /^([\s\S]*?)(\n*---\s*Attached file:\s*([^\n-]+?)\s*---\n)([\s\S]+)$/i
    );

    if (attachmentMatch) {
      const prefix = attachmentMatch[1].trim();
      const header = attachmentMatch[2];
      const fileName = attachmentMatch[3].trim();
      const fileBody = attachmentMatch[4].trim();
      const docKey = `${fileName.toLowerCase()}::${fileBody.length}::${fileBody.slice(0, 120)}`;
      const isOlderTurn = idx < lastIdx - 1;

      if (seenDocs.has(docKey) || (isOlderTurn && fileBody.length > 500)) {
        seenDocs.add(docKey);
        compactedCount++;
        const shortNote = `[Document "${fileName}" already shared earlier (${fileBody.length} chars)]`;
        return {
          ...msg,
          content: prefix ? `${prefix}\n\n${shortNote}` : shortNote,
        };
      }

      seenDocs.add(docKey);
      return {
        ...msg,
        content: prefix ? `${prefix}${header}${fileBody}` : `${header.trimStart()}${fileBody}`,
      };
    }

    // Condense very large older verbatim outputs (e.g., long recipes/tool outputs) beyond the latest 2 turns
    if (idx < lastIdx - 1 && content.length > 1600) {
      compactedCount++;
      return {
        ...msg,
        content: `${content.slice(0, 480).trim()}... [Earlier long message condensed]`,
      };
    }

    return msg;
  });

  return { messages: compacted, compactedCount };
}

function condenseTurnForSummary(turn: MinimalChatTurn): string {
  const speaker = turn.role === 'user' ? 'Customer' : 'Assistant';
  const cleaned = turn.content
    .replace(/\n*---\s*Attached file:\s*([^\n-]+?)\s*---[\s\S]*/i, ' [shared file: $1]')
    .replace(/\s+/g, ' ')
    .trim();
  return `${speaker}: ${clampToWords(cleaned, 24)}`;
}

function extractEssentialMemory(turns: readonly MinimalChatTurn[]): {
  preferences: string[];
  activeTasks: string[];
  instructions: string[];
} {
  const preferences: string[] = [];
  const activeTasks: string[] = [];
  const instructions: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (target: string[], label: string) => {
    const clean = clampToWords(label.replace(/\s+/g, ' ').trim(), 22);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key) || target.length >= 3) return;
    seen.add(key);
    target.push(clean);
  };

  for (const turn of turns) {
    const text = turn.content.replace(/\s+/g, ' ').trim();
    if (!text) continue;

    if (
      turn.role === 'user' &&
      /\b(prefer|allergic|allergy|gluten|dairy|nut|vegan|taglish|tagalog|english|sweet|savory|metric|grams|celsius|short|concise|brief|detail)\b/i.test(
        text
      )
    ) {
      pushUnique(preferences, text);
    }

    if (
      /\b(order note|pre-order|preorder|pickup|pick up|pending staff confirmation|cake|bread box|dozen|quantity|contact number)\b/i.test(
        text
      )
    ) {
      pushUnique(activeTasks, `${turn.role === 'user' ? 'User' : 'AI'}: ${text}`);
    }

    if (
      turn.role === 'user' &&
      /\b(always|never|from now on|make sure|please use|remember|format as|use a table|numbered list|only)\b/i.test(
        text
      )
    ) {
      pushUnique(instructions, text);
    }
  }

  return { preferences, activeTasks, instructions };
}

export function buildConversationSummary(
  droppedMessages: readonly MinimalChatTurn[],
  existingSummary = '',
  maxWords = MAX_SUMMARY_WORDS
): string {
  const essentialParts: string[] = [];
  const turnParts: string[] = [];
  const cleanExisting = existingSummary.trim();
  const existingLower = cleanExisting.toLowerCase();
  if (cleanExisting) {
    essentialParts.push(cleanExisting);
  }

  const memory = extractEssentialMemory(droppedMessages);
  const newPreferences = memory.preferences.filter(
    (item) => !existingLower.includes(item.toLowerCase())
  );
  const newInstructions = memory.instructions.filter(
    (item) => !existingLower.includes(item.toLowerCase())
  );
  const newActiveTasks = memory.activeTasks.filter(
    (item) => !existingLower.includes(item.toLowerCase())
  );

  if (newPreferences.length > 0) {
    essentialParts.push(`Preferences: ${newPreferences.join('; ')}`);
  }
  if (newInstructions.length > 0) {
    essentialParts.push(`Instructions: ${newInstructions.join('; ')}`);
  }
  if (newActiveTasks.length > 0) {
    essentialParts.push(`Active tasks: ${newActiveTasks.join('; ')}`);
  }

  for (const msg of droppedMessages) {
    if (!msg.content.trim()) continue;
    const condensed = condenseTurnForSummary(msg);
    if (cleanExisting && existingLower.includes(condensed.toLowerCase())) {
      continue;
    }
    turnParts.push(condensed);
  }

  const allParts = [...essentialParts, ...turnParts];
  if (allParts.length === 0) return '';

  const joined = allParts.join(' | ');
  if (countWords(joined) <= maxWords) {
    return joined;
  }

  // Always reserve budget for essential memory first, then fill with most recent turn snippets
  const essentialJoined = essentialParts.join(' | ');
  const essentialWords = countWords(essentialJoined);
  if (essentialWords >= maxWords) {
    return clampToWords(essentialJoined, maxWords);
  }

  const keptTurns: string[] = [];
  let runningWords = essentialWords;
  for (let i = turnParts.length - 1; i >= 0; i--) {
    const w = countWords(turnParts[i]);
    if (runningWords + w > maxWords && (keptTurns.length > 0 || essentialWords > 0)) {
      break;
    }
    keptTurns.unshift(turnParts[i]);
    runningWords += w;
  }

  return clampToWords([...essentialParts, ...keptTurns].join(' | '), maxWords);
}

/**
 * Monitors active context token usage against MAX_HISTORY_TOKENS (8,000).
 * When context reaches >= 80% capacity (or exceeds maxTurns), triggers an automatic
 * context reset: summarizes user preferences, active tasks, instructions, and key details,
 * clears older unnecessary turns down to ~50% active target without dropping the latest
 * ongoing exchange, and restores the summary as context while leaving permanent settings untouched.
 */
export function trimConversationHistory<T extends MinimalChatTurn>(
  rawMessages: readonly T[],
  options?: {
    maxTurns?: number;
    maxHistoryTokens?: number;
    maxSummaryWords?: number;
    existingSummary?: string;
  }
): TrimmedHistoryResult {
  const maxTurns = Math.min(
    MAX_HISTORY_TURNS,
    Math.max(1, options?.maxTurns ?? MAX_HISTORY_TURNS)
  );
  const maxHistoryTokens = Math.min(
    MAX_HISTORY_TOKENS,
    Math.max(500, options?.maxHistoryTokens ?? MAX_HISTORY_TOKENS)
  );
  const maxSummaryWords = Math.min(
    MAX_SUMMARY_WORDS,
    Math.max(50, options?.maxSummaryWords ?? MAX_SUMMARY_WORDS)
  );

  const valid = rawMessages.filter((m) => m && typeof m.content === 'string' && m.content.trim());
  const existingSummary = options?.existingSummary?.trim() ?? '';

  if (valid.length === 0) {
    return {
      recentMessages: [],
      conversationSummary: existingSummary ? clampToWords(existingSummary, maxSummaryWords) : '',
      droppedCount: 0,
      estimatedHistoryTokens: estimateTokens(existingSummary),
      maxContextTokens: maxHistoryTokens,
      usageRatioBeforeReset: 0,
      contextResetTriggered: false,
      deduplicatedAttachmentsCount: 0,
    };
  }

  const { messages: compacted, compactedCount } = compactRepeatedDocuments(valid);
  const existingSummaryTokens = estimateTokens(existingSummary);
  const totalCompactedTokens =
    existingSummaryTokens + compacted.reduce((acc, m) => acc + estimateTokens(m.content), 0);
  const usageRatioBeforeReset =
    maxHistoryTokens > 0 ? totalCompactedTokens / maxHistoryTokens : 0;

  const reached80PercentThreshold =
    totalCompactedTokens >= Math.floor(maxHistoryTokens * CONTEXT_RESET_THRESHOLD_RATIO);
  const exceedsTurnCap = compacted.length > maxTurns;
  const contextResetTriggered = reached80PercentThreshold || exceedsTurnCap;

  // When 80% threshold triggers, target ~50% of maxHistoryTokens (preserving ongoing turns)
  const activeTokenBudget = reached80PercentThreshold
    ? Math.max(800, Math.floor(maxHistoryTokens * CONTEXT_RESET_TARGET_RATIO))
    : maxHistoryTokens;
  const activeTurnBudget = reached80PercentThreshold
    ? Math.min(maxTurns, Math.max(4, Math.floor(maxTurns * 0.6)))
    : maxTurns;

  const keptReversed: MinimalChatTurn[] = [];
  let usedTokens = 0;

  for (let i = compacted.length - 1; i >= 0; i--) {
    if (keptReversed.length >= activeTurnBudget) break;
    const msg = compacted[i];
    const msgTokens = estimateTokens(msg.content);

    if (keptReversed.length === 0 && msgTokens > maxHistoryTokens) {
      // Single oversized latest message: cap safely within active budget
      const maxChars = Math.max(1000, Math.floor((maxHistoryTokens - 20) * 3.8));
      const trimmedText = `${msg.content.slice(0, maxChars).trim()}... [truncated]`;
      keptReversed.push({ role: msg.role, content: trimmedText });
      usedTokens += estimateTokens(trimmedText);
      break;
    }

    if (keptReversed.length > 0 && usedTokens + msgTokens > activeTokenBudget) {
      break;
    }

    keptReversed.push({ role: msg.role, content: msg.content });
    usedTokens += msgTokens;
  }

  const recentMessages = keptReversed.reverse();
  const droppedCount = compacted.length - recentMessages.length;
  const droppedMessages = droppedCount > 0 ? compacted.slice(0, droppedCount) : [];

  const conversationSummary =
    droppedMessages.length > 0 || existingSummary
      ? buildConversationSummary(droppedMessages, existingSummary, maxSummaryWords)
      : '';

  const totalEstimatedTokens = usedTokens + estimateTokens(conversationSummary);

  return {
    recentMessages,
    conversationSummary,
    droppedCount,
    estimatedHistoryTokens: totalEstimatedTokens,
    maxContextTokens: maxHistoryTokens,
    usageRatioBeforeReset,
    contextResetTriggered: contextResetTriggered && droppedCount > 0,
    deduplicatedAttachmentsCount: compactedCount,
  };
}
