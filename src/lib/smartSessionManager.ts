import type { ChatMessage, ChatThread, SessionMemoryState } from '../types/crust.ts';

export const DEFAULT_TEMP_TITLE = 'New conversation';

const GREETING_NOISE_RX =
  /^(?:yo+|yoo+|hey+|heyy+|hi+|hii+|hello+|hiya|sup+|wassup|what'?s\s*up|good\s*(?:morning|afternoon|evening|night)|gm|gn|ok+|okay+|k+|sure|cool|nice|great|thanks?|thank\s*you|ty|thx|pls|plz|help|test|testing|ping|idk|nah|yeah|yep|yup|no|yes|bro|bruh|lol|lmao|hmm+|huh|uhh+|oh+|ah+|welp|👋|👍|🙏|🔥|😊|[\s!?.,:;'"()\-_]+)$/i;

const FILLER_PREFIX_RX =
  /^(?:(?:please|pls|plz|can\s+you|could\s+you|would\s+you|help\s+me(?:\s+to)?|i\s+need\s+(?:you\s+to|help\s+with|a|an)?|i\s+want\s+(?:you\s+to|to)?|let'?s|tell\s+me\s+about|give\s+me|make\s+me|create\s+me|build\s+me|show\s+me|write\s+me|explain\s+to\s+me|what\s+is|what\s+are|how\s+do\s+i|how\s+to)\s+)+/i;

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'my', 'our', 'your', 'this', 'that', 'these', 'those',
  'me', 'us', 'you', 'it', 'is', 'are', 'was', 'were', 'be', 'been', 'for',
  'to', 'of', 'in', 'on', 'at', 'with', 'about', 'and', 'or', 'please', 'pls',
  'can', 'could', 'would', 'should', 'do', 'does', 'help', 'some', 'any',
]);

const TOPIC_TEMPLATES: Array<{ rx: RegExp; title: string }> = [
  { rx: /\bdiscord\s+bot\b/i, title: 'Discord Bot Development' },
  { rx: /\btelegram\s+bot\b/i, title: 'Telegram Bot Development' },
  { rx: /\b(fix|debug|error|broken|crash|issue).{0,24}\bpython\b|\bpython\b.{0,24}\b(fix|debug|error|bug|code)\b/i, title: 'Python Code Debugging' },
  { rx: /\b(fix|debug|error|broken|bug).{0,24}\b(javascript|js)\b|\b(javascript|js)\b.{0,24}\b(fix|debug|error|bug)\b/i, title: 'JavaScript Code Debugging' },
  { rx: /\b(fix|debug|error|broken|bug).{0,24}\b(typescript|ts)\b|\b(typescript|ts)\b.{0,24}\b(fix|debug|error|bug)\b/i, title: 'TypeScript Code Debugging' },
  { rx: /\b(3d\s*video|three\.?js|spinning\s+in\s+space)\b/i, title: '3D Video Scene Creation' },
  { rx: /\b(artificial\s+intelligence|\bai\b)\b.{0,12}\b|\bexplain\b.{0,15}\b(artificial\s+intelligence|\bai\b)\b/i, title: 'Artificial Intelligence Discussion' },
  { rx: /\b(landing\s+page)\b/i, title: 'Landing Page Design' },
  { rx: /\b(portfolio)\b.{0,20}\b(site|website|page|build|create)?\b/i, title: 'Portfolio Website Development' },
  { rx: /\b(build|create|make|design|develop)\b.{0,25}\b(website|web\s*page|webpage|site|web\s*app)\b/i, title: 'Website Development' },
  { rx: /\b(build|create|make|develop)\b.{0,25}\b(mobile\s*app|android\s*app|ios\s*app|flutter\s*app)\b/i, title: 'Mobile App Development' },
  { rx: /\b(build|create|make|develop)\b.{0,25}\b(rest\s*api|api|backend|server|endpoint)\b/i, title: 'API Backend Development' },
  { rx: /\b(resume|cv)\b.{0,20}\b(pdf|build|create|make|write)?\b/i, title: 'Resume Document Creation' },
  { rx: /\b(spreadsheet|excel|xlsx|budget\s+sheet)\b/i, title: 'Spreadsheet Data Creation' },
  { rx: /\b(presentation|powerpoint|pptx|slides|deck)\b/i, title: 'Presentation Deck Creation' },
  { rx: /\b(sql|database|schema|postgres|mysql|sqlite)\b/i, title: 'Database Schema Design' },
  { rx: /\b(refactor|clean\s+up|optimize)\b.{0,25}\b(code|project|file|script)\b/i, title: 'Code Refactoring & Cleanup' },
  { rx: /\b(game|platformer|shooter|puzzle|tetris|snake)\b/i, title: 'Game Development Project' },
];

export function createStableSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess-${crypto.randomUUID()}`;
  }
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isGreetingOrNoiseOnly(rawText: string): boolean {
  const cleaned = (rawText || '').trim();
  if (!cleaned) return true;
  if (GREETING_NOISE_RX.test(cleaned)) return true;
  const alphaWords = cleaned.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (alphaWords.length === 0) return true;
  // Single short greeting-like token (<= 3 chars, e.g. "yo", "hey", "ok", "hi")
  if (alphaWords.length === 1 && alphaWords[0].length <= 3) return true;
  return false;
}

function toTitleCaseWord(word: string): string {
  const acronyms = new Set(['AI', 'API', 'SQL', 'CSS', 'HTML', 'JS', 'TS', 'UI', 'UX', 'PDF', 'ZIP', 'JSON', '3D', 'PHP', 'CLI', 'SDK', 'URL', 'JWT', 'HTTP', 'REST', 'CSV', 'DOCX', 'XLSX', 'PPTX', 'VEX']);
  const upper = word.toUpperCase();
  if (acronyms.has(upper)) return upper;
  if (/^[a-z0-9]+$/.test(word)) {
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return word;
}

function deriveTitleFromText(text: string): string | null {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (isGreetingOrNoiseOnly(cleaned)) return null;

  for (const tpl of TOPIC_TEMPLATES) {
    if (tpl.rx.test(cleaned)) {
      return tpl.title;
    }
  }

  // Strip filler openers & punctuation
  const stripped = cleaned
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(FILLER_PREFIX_RX, '')
    .replace(/[^\w\s+#.\-]/g, ' ')
    .trim();

  const words = stripped
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));

  if (words.length === 0) return null;

  const picked = words.slice(0, 6).map(toTitleCaseWord);
  if (picked.length === 1) {
    return `${picked[0]} Discussion`;
  }
  if (picked.length === 2 && !/(guide|tips|help|fix|code|design|setup|project|plan|review|chat|build|list|notes|api|app|bot)$/i.test(picked[1])) {
    picked.push('Discussion');
  }
  return picked.join(' ').slice(0, 56);
}

export function generateSmartSessionTitle(params: {
  messages: readonly ChatMessage[];
  currentTitle: string;
  titleLocked?: boolean;
  isTemporaryTitle?: boolean;
}): { title: string; isTemporaryTitle: boolean; changed: boolean } {
  const current = (params.currentTitle || DEFAULT_TEMP_TITLE).trim();

  // Never overwrite manually renamed sessions
  if (params.titleLocked) {
    return { title: current, isTemporaryTitle: false, changed: false };
  }

  const isCurrentlyTemp =
    params.isTemporaryTitle === true ||
    current === DEFAULT_TEMP_TITLE ||
    isGreetingOrNoiseOnly(current);

  // Never rename an already meaningful non-temporary title unnecessarily
  if (!isCurrentlyTemp) {
    return { title: current, isTemporaryTitle: false, changed: false };
  }

  // Inspect user messages in order to find the first meaningful topic/intent
  const userMsgs = params.messages.filter((m) => m.role === 'user' && m.content.trim().length > 0);
  for (const msg of userMsgs) {
    const candidate = deriveTitleFromText(msg.content);
    if (candidate) {
      return {
        title: candidate,
        isTemporaryTitle: false,
        changed: candidate !== current,
      };
    }
  }

  // No meaningful context yet (e.g., user only said "yo" or "hello")
  return {
    title: DEFAULT_TEMP_TITLE,
    isTemporaryTitle: true,
    changed: current !== DEFAULT_TEMP_TITLE,
  };
}

export function createEmptySessionMemory(): SessionMemoryState {
  return {
    instructions: [],
    requirements: [],
    decisions: [],
    generatedFileRefs: [],
    pendingTasks: [],
    summary: '',
    updatedAt: new Date().toISOString(),
  };
}

function pushUniqueBounded(target: string[], item: string, maxLen: number, maxItems = 12): void {
  const clean = item.replace(/\s+/g, ' ').trim().slice(0, maxLen);
  if (!clean || clean.length < 4) return;
  const key = clean.toLowerCase();
  if (target.some((t) => t.toLowerCase() === key)) return;
  target.push(clean);
  if (target.length > maxItems) target.splice(0, target.length - maxItems);
}

/**
 * Extracts and updates isolated per-session memory (instructions, requirements,
 * decisions, generated file refs, pending tasks, and compact summary).
 */
export function extractSessionMemory(
  messages: readonly ChatMessage[],
  existing?: SessionMemoryState
): SessionMemoryState {
  const instructions = [...(existing?.instructions ?? [])];
  const requirements = [...(existing?.requirements ?? [])];
  const decisions = [...(existing?.decisions ?? [])];
  const generatedFileRefs = [...(existing?.generatedFileRefs ?? [])];
  const pendingTasks = [...(existing?.pendingTasks ?? [])];

  for (const msg of messages) {
    const text = (msg.content || '').replace(/\s+/g, ' ').trim();
    if (!text || isGreetingOrNoiseOnly(text)) continue;

    if (msg.role === 'user') {
      if (/\b(always|never|from now on|make sure|don'?t use|do not use|remember to|only use|keep using)\b/i.test(text)) {
        pushUniqueBounded(instructions, text, 160, 8);
      }
      if (
        /\b(build|create|make|add|include|support|use|theme|color|black|white|purple|dark|light|animation|responsive|mobile|login|auth|database|api|export|feature|style|button|page|dashboard|bot)\b/i.test(text)
      ) {
        pushUniqueBounded(requirements, text, 160, 12);
      }
      if (/\b(decided|let'?s go with|we'?ll use|use .* instead|switch to)\b/i.test(text)) {
        pushUniqueBounded(decisions, text, 140, 8);
      }
      if (/\b(next|later|todo|still need|remaining|also need|after that|unfinished)\b/i.test(text)) {
        pushUniqueBounded(pendingTasks, text, 140, 8);
      }
    }

    if (msg.role === 'assistant') {
      if (Array.isArray(msg.generatedFiles)) {
        for (const f of msg.generatedFiles) {
          if (f?.name) pushUniqueBounded(generatedFileRefs, f.name, 80, 16);
        }
      }
      if (msg.interrupted) {
        pushUniqueBounded(pendingTasks, 'Resume unfinished interrupted response', 120, 8);
      }
    }
  }

  const summaryParts: string[] = [];
  if (requirements.length > 0) summaryParts.push(`Requirements: ${requirements.slice(-6).join('; ')}`);
  if (instructions.length > 0) summaryParts.push(`Instructions: ${instructions.slice(-4).join('; ')}`);
  if (decisions.length > 0) summaryParts.push(`Decisions: ${decisions.slice(-4).join('; ')}`);
  if (generatedFileRefs.length > 0) summaryParts.push(`Files: ${generatedFileRefs.slice(-8).join(', ')}`);
  if (pendingTasks.length > 0) summaryParts.push(`Pending: ${pendingTasks.slice(-4).join('; ')}`);

  return {
    instructions,
    requirements,
    decisions,
    generatedFileRefs,
    pendingTasks,
    summary: summaryParts.join(' | ').slice(0, 1400),
    updatedAt: new Date().toISOString(),
  };
}

export function formatSessionMemoryForPrompt(memory?: SessionMemoryState): string {
  if (!memory) return '';
  const parts: string[] = [];
  if (memory.requirements.length > 0) {
    parts.push(`Session Requirements:\n${memory.requirements.slice(-8).map((r) => `- ${r}`).join('\n')}`);
  }
  if (memory.instructions.length > 0) {
    parts.push(`Session Instructions:\n${memory.instructions.slice(-6).map((i) => `- ${i}`).join('\n')}`);
  }
  if (memory.decisions.length > 0) {
    parts.push(`Session Decisions:\n${memory.decisions.slice(-5).map((d) => `- ${d}`).join('\n')}`);
  }
  if (memory.generatedFileRefs.length > 0) {
    parts.push(`Generated Files in This Session: ${memory.generatedFileRefs.slice(-10).join(', ')}`);
  }
  if (memory.pendingTasks.length > 0) {
    parts.push(`Pending Tasks in This Session: ${memory.pendingTasks.slice(-5).join('; ')}`);
  }
  if (parts.length === 0) return '';
  return `ACTIVE SESSION MEMORY (keep follow-ups connected to this exact conversation):\n${parts.join('\n')}`.slice(0, 2200);
}

/**
 * Prevents duplicate messages and preserves exact conversation order inside a session.
 */
export function deduplicateSessionMessages(messages: readonly ChatMessage[]): ChatMessage[] {
  const seenIds = new Set<string>();
  const out: ChatMessage[] = [];
  for (const msg of messages) {
    if (!msg || typeof msg.id !== 'string' || !msg.id) continue;
    if (seenIds.has(msg.id)) continue;
    seenIds.add(msg.id);
    out.push(msg);
  }
  return out;
}

/**
 * Safely upgrades a legacy ChatThread without deleting or breaking any history.
 */
export function migrateLegacyThread(thread: ChatThread): ChatThread {
  const msgs = deduplicateSessionMessages(Array.isArray(thread.messages) ? thread.messages : []);
  const smart = generateSmartSessionTitle({
    messages: msgs,
    currentTitle: thread.title,
    titleLocked: thread.titleLocked,
    isTemporaryTitle: thread.isTemporaryTitle,
  });
  return {
    ...thread,
    id: thread.id || createStableSessionId(),
    title: smart.title,
    titleLocked: Boolean(thread.titleLocked),
    isTemporaryTitle: smart.isTemporaryTitle,
    memory: extractSessionMemory(msgs, thread.memory),
    createdAt: thread.createdAt || new Date().toISOString(),
    messages: msgs,
  };
}
