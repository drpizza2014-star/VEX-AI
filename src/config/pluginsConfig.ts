export const PROMPT_MAKER_PLUGIN_ID = 'prompt-maker' as const;

export type CrustPluginId = typeof PROMPT_MAKER_PLUGIN_ID;

export type UserPluginStates = Partial<Record<CrustPluginId, boolean>>;

const envMaxWords =
  typeof process !== 'undefined' && process.env?.PROMPT_MAKER_MAX_WORDS
    ? Number(process.env.PROMPT_MAKER_MAX_WORDS)
    : NaN;

const envDefaultEnabled =
  typeof process !== 'undefined' && process.env?.PROMPT_MAKER_DEFAULT_ENABLED !== undefined
    ? process.env.PROMPT_MAKER_DEFAULT_ENABLED.trim().toLowerCase() !== 'false'
    : undefined;

export interface PromptMakerConfig {
  id: CrustPluginId;
  name: string;
  trigger: string;
  description: string;
  defaultEnabled: boolean;
  maxWords: number;
  requiresVerifiedAccount: boolean;
}

export const PROMPT_MAKER_DEFAULTS: PromptMakerConfig = {
  id: PROMPT_MAKER_PLUGIN_ID,
  name: 'Prompt Maker',
  trigger: '/prompt',
  description:
    'Turn any idea into a structured prompt for coding agents and AI tools with /prompt.',
  defaultEnabled: envDefaultEnabled ?? true,
  maxWords:
    Number.isFinite(envMaxWords) && Number.isInteger(envMaxWords) && envMaxWords >= 50
      ? envMaxWords
      : 300,
  requiresVerifiedAccount: true,
};

const envAutoPromptMaxWords =
  typeof process !== 'undefined' && process.env?.AUTO_PROMPT_MAX_WORDS
    ? Number(process.env.AUTO_PROMPT_MAX_WORDS)
    : NaN;

export const AUTO_PROMPT_DEFAULTS = {
  maxWords:
    Number.isFinite(envAutoPromptMaxWords) &&
    Number.isInteger(envAutoPromptMaxWords) &&
    envAutoPromptMaxWords >= 100
      ? envAutoPromptMaxWords
      : 500,
  minLengthForStructuredDoc: 160,
  introLine: "Here's a ready-to-paste prompt:",
  keywords: [
    'write me a prompt',
    'write me a long prompt',
    'write a prompt',
    'write a long prompt',
    'create a prompt',
    'make a prompt',
    'generate a prompt',
    'draft a prompt',
    'build a prompt',
    'prompt for a',
    'prompt for an',
    'prompt for the',
    'system prompt',
    'instruction set',
    'instructions for an ai',
    'instructions for a coding agent',
    'for a coding agent',
    'for an ai agent',
    'coding agent prompt',
    'write a brief',
    'write me a brief',
    'create a brief',
    'project brief',
    'creative brief',
    'design brief',
    'structured document to paste',
    'document to paste',
    'ready-to-paste prompt',
  ] as readonly string[],
};

export function buildPromptMakerSystemInstruction(
  maxWords: number = PROMPT_MAKER_DEFAULTS.maxWords
): string {
  return `You write clear, complete prompts for AI coding agents and assistants. Include: the goal, the context, the exact files or steps, what not to change, the expected output, and a short checklist for testing. Put the final prompt in a single code block. Keep it under ${maxWords} words unless the user asks for longer.`;
}

export function buildAutoPromptSystemInstruction(
  maxWords: number = AUTO_PROMPT_DEFAULTS.maxWords
): string {
  return `Write a complete, ready-to-paste prompt. Include: the goal, the context, the exact steps, what not to change, the expected output, and a testing checklist. Put the prompt in one code block. Make it as long as the task needs, up to ${maxWords} words.`;
}

export function detectAutoPromptRequest(rawText: string): {
  isPromptRequest: boolean;
  reason?: string;
  systemInstruction?: string;
  maxWords: number;
} {
  const trimmed = rawText.trim();
  const maxWords = AUTO_PROMPT_DEFAULTS.maxWords;
  if (!trimmed || trimmed.startsWith(PROMPT_MAKER_DEFAULTS.trigger)) {
    return { isPromptRequest: false, maxWords };
  }

  const lower = trimmed.toLowerCase();
  const matchedKeyword = AUTO_PROMPT_DEFAULTS.keywords.find((kw) => lower.includes(kw));
  if (matchedKeyword) {
    return {
      isPromptRequest: true,
      reason: `keyword:${matchedKeyword}`,
      systemInstruction: buildAutoPromptSystemInstruction(maxWords),
      maxWords,
    };
  }

  const asksStructuredPasteDoc =
    trimmed.length >= AUTO_PROMPT_DEFAULTS.minLengthForStructuredDoc &&
    /\b(write|draft|create|generate|prepare)\b/i.test(lower) &&
    /\b(prompt|brief|instruction set|instructions|specification|spec|structured document)\b/i.test(
      lower
    ) &&
    /\b(paste|agent|assistant|ai|handoff|team|coder|developer)\b/i.test(lower);

  if (asksStructuredPasteDoc) {
    return {
      isPromptRequest: true,
      reason: 'length_and_structured_doc',
      systemInstruction: buildAutoPromptSystemInstruction(maxWords),
      maxWords,
    };
  }

  return { isPromptRequest: false, maxWords };
}

export function resolveUserPluginStates(
  raw?: Record<string, boolean> | null
): Record<CrustPluginId, boolean> {
  return {
    [PROMPT_MAKER_PLUGIN_ID]:
      typeof raw?.[PROMPT_MAKER_PLUGIN_ID] === 'boolean'
        ? raw[PROMPT_MAKER_PLUGIN_ID]
        : PROMPT_MAKER_DEFAULTS.defaultEnabled,
  };
}
