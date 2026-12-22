/**
 * Configurable Crust AI Answer Quality Rules, Hard-Question Keywords,
 * Plan Token Limits, Reference Currency Rates, and Regression Test Cases.
 */

export const FREE_MAX_TOKENS = (() => {
  const env = typeof process !== 'undefined' ? process.env : undefined;
  const raw = Number(env?.FREE_MAX_TOKENS ?? env?.MAX_FREE_TOKENS);
  if (Number.isFinite(raw) && Number.isInteger(raw) && raw >= 50) {
    return raw;
  }
  return 350;
})();

export const BUDGET_MAX_TOKENS = (() => {
  const env = typeof process !== 'undefined' ? process.env : undefined;
  const raw = Number(env?.BUDGET_MAX_TOKENS);
  if (Number.isFinite(raw) && Number.isInteger(raw) && raw >= 100) {
    return raw;
  }
  return 1200;
})();

export const MAX_SLOWDOWN_PERCENT = 20;

/**
 * Editable single block of core answering rules injected into system prompts.
 */
export const ANSWER_RULES_LINES = [
  'Work through hard problems step by step before giving the final answer.',
  'Check the final answer against the question before replying.',
  "Say what you're unsure about. Don't guess numbers, dates, names, or prices.",
  'If a question is ambiguous, ask one short question or state your assumption.',
  'Answer the question first, then add only the detail that helps.',
  "Match the user's language (English, Filipino, or mixed) and keep the same tone.",
] as const;

export const HIDDEN_REASONING_RULE =
  'Keep internal reasoning hidden from users. Show only clean, helpful steps and the verified final answer.';

export const ANSWER_RULES_BLOCK = `ANSWER RULES:\n- ${ANSWER_RULES_LINES.join('\n- ')}\n- ${HIDDEN_REASONING_RULE}`;

/**
 * Configurable keyword list used to route hard questions (math, multi-step logic,
 * code, or long analysis) to the stronger reasoning model.
 */
export const HARD_QUESTION_KEYWORDS = {
  math: [
    'how many',
    'how much',
    'calculate',
    'compute',
    'solve',
    'equation',
    'formula',
    'percent',
    'percentage',
    'discount',
    'off',
    'total',
    'average',
    'mean',
    'median',
    'ratio',
    'proportion',
    'profit',
    'margin',
    'interest',
    'compound',
    'tax',
    'tip',
    'split',
    'multiply',
    'divide',
    'subtract',
    'difference between',
    'more than',
    'less than',
    'bat and ball',
    'convert',
    'currency',
    'exchange rate',
  ],
  logic: [
    'step by step',
    'step-by-step',
    'logic',
    'puzzle',
    'riddle',
    'paradox',
    'probability',
    'chance',
    'odds',
    'permutation',
    'combination',
    'deduce',
    'infer',
    'proof',
    'prove',
    'contradiction',
    'liar',
    'truth-teller',
    'faster',
    'older than',
    'taller than',
    'if and only if',
    'therefore',
    'sequence',
    'pattern',
    'all',
    'none of',
    'some',
  ],
  code: [
    'code',
    'function',
    'algorithm',
    'typescript',
    'javascript',
    'python',
    'sql',
    'regex',
    'debug',
    'bug',
    'stack trace',
    'refactor',
    'complexity',
    'big o',
    'recursion',
    'async',
    'await',
    'compile',
    'script',
    'unit test',
    'class',
    'interface',
  ],
  analysis: [
    'analyze',
    'analysis',
    'compare',
    'versus',
    'vs',
    'contrast',
    'evaluate',
    'pros and cons',
    'tradeoff',
    'trade-off',
    'strategy',
    'roadmap',
    'break down',
    'breakdown',
    'audit',
    'diagnose',
    'troubleshoot',
    'explain in detail',
    'deep dive',
  ],
} as const;

export const LIVE_FACT_SEARCH_KEYWORDS: readonly string[] = [
  'today',
  "today's",
  'right now',
  'current',
  'currently',
  'latest',
  'recent',
  'news',
  'headline',
  'weather',
  'forecast',
  'price',
  'prices',
  'gold price',
  'bitcoin',
  'btc',
  'eth',
  'stock',
  'market',
  's&p',
  'nasdaq',
  'exchange rate',
  'forex',
  'inflation',
  'interest rate',
  'hours',
  'open now',
  'schedule',
  'who is the',
  'winner',
  'score',
  'version',
  'release date',
  'link',
  'links',
  'url',
  'urls',
  'website',
  'official site',
  'official page',
  'official link',
  'download',
  'download page',
  'docs',
  'documentation',
  'api docs',
  'github',
  'repo',
  'repository',
  'resource',
  'resources',
  'where can i find',
  'where to download',
  '2025',
  '2026',
  '2027',
];

/**
 * Fallback reference FX rates relative to 1 USD for offline calculator estimates
 * when live web search rates are not present.
 */
export const CURRENCY_REFERENCE_RATES_USD: Record<string, number> = {
  USD: 1,
  PHP: 58.0,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 150.0,
  SGD: 1.34,
  AUD: 1.53,
  CAD: 1.39,
  KRW: 1390.0,
};

export type ReplyDetailPreference = 'more' | 'less' | 'default';

export function detectReplyDetailPreference(rawText: string): ReplyDetailPreference {
  const trimmed = rawText.trim();
  if (!trimmed) return 'default';
  if (
    /\b(shorter|make it short|keep it short|be brief|too long|tl;?dr|summarize|briefly|short version|less detail|maikli lang|paikliin)\b/i.test(
      trimmed
    )
  ) {
    return 'less';
  }
  if (
    /\b(explain more|more detail|more details|tell me more|elaborate|expand on|go deeper|in detail|longer answer|full explanation|step[- ]?by[- ]?step details|dagdagan|paliwanag pa)\b/i.test(
      trimmed
    )
  ) {
    return 'more';
  }
  return 'default';
}

function escapeRegexLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeywordList(text: string, list: readonly string[]): boolean {
  for (const kw of list) {
    const pattern = new RegExp(`\\b${escapeRegexLiteral(kw)}\\b`, 'i');
    if (pattern.test(text)) return true;
  }
  return false;
}

export function detectHardQuestionCategory(rawText: string): {
  isHard: boolean;
  reasons: Array<'math' | 'logic' | 'code' | 'analysis' | 'numeric_calc' | 'long'>;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { isHard: false, reasons: [] };
  const reasons: Array<'math' | 'logic' | 'code' | 'analysis' | 'numeric_calc' | 'long'> = [];

  if (matchesKeywordList(trimmed, HARD_QUESTION_KEYWORDS.math)) {
    reasons.push('math');
  }
  const hasLogicPhrase =
    /\b(step by step|step-by-step|logic|puzzle|riddle|paradox|probability|chance|odds|permutation|combination|deduce|infer|proof|prove|contradiction|liar|truth-teller|faster than|older than|taller than|if and only if|therefore|sequence)\b/i.test(
      trimmed
    ) ||
    (/\b(all|every|some|none)\b/i.test(trimmed) && /\b(if|then|must|true|false|can we)\b/i.test(trimmed));
  if (hasLogicPhrase) {
    reasons.push('logic');
  }
  if (
    matchesKeywordList(trimmed, HARD_QUESTION_KEYWORDS.code) ||
    /```|`[^`]+`|=>|\bconsole\.log\b|\bdef\s+\w+|\bselect\s+.+\s+from\b/i.test(trimmed)
  ) {
    reasons.push('code');
  }
  if (matchesKeywordList(trimmed, HARD_QUESTION_KEYWORDS.analysis)) {
    reasons.push('analysis');
  }
  const hasNumericCalculation =
    /\d/.test(trimmed) &&
    (/[₱$€£¥%+\-*/=^]/.test(trimmed) ||
      /\b(off|discount|percent|each|per|total|costs?|cakes?|pcs|pieces|cents?|dollars?|pesos?|times|left|remaining|hours?|minutes?|grams?|kg|mph|km\/h|years?)\b/i.test(
        trimmed
      ));
  if (hasNumericCalculation) {
    reasons.push('numeric_calc');
  }
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (trimmed.length >= 260 || wordCount >= 48) {
    reasons.push('long');
  }

  return {
    isHard: reasons.length > 0,
    reasons,
  };
}

export function detectHardReasoningQuestion(rawText: string): boolean {
  return detectHardQuestionCategory(rawText).isHard;
}

export function detectNeedsCalculator(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  const { reasons } = detectHardQuestionCategory(trimmed);
  if (reasons.includes('math') || reasons.includes('numeric_calc')) return true;
  if (
    /\b(usd|php|eur|gbp|jpy|sgd|aud|cad|krw|peso|pesos|dollar|dollars|euro|euros|yen|convert)\b/i.test(
      trimmed
    ) &&
    /\d/.test(trimmed)
  ) {
    return true;
  }
  return false;
}

export function detectNeedsLiveWebSearch(rawText: string, searchEnabled = true): boolean {
  if (!searchEnabled) return false;
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  return matchesKeywordList(trimmed, LIVE_FACT_SEARCH_KEYWORDS);
}

export function detectUnclearBareQuestion(rawText: string, messageCount: number): boolean {
  const trimmed = rawText.trim().toLowerCase();
  if (!trimmed || messageCount > 2) return false;
  const cleaned = trimmed.replace(/[?.!,]+$/g, '').trim();
  if (!cleaned) return true;
  if (
    /^(fix it|help|help me|do it|change it|update it|make it better|check this|why|how|what|idk|this|that|it)$/i.test(
      cleaned
    )
  ) {
    return true;
  }
  // Underspecified pronoun-only / vague action requests with no named topic or item
  if (
    /^(?:how much (?:is|does) (?:it|this|that)(?: cost)?|what is the price(?: of (?:it|this|that))?|translate (?:it|this|that)|summarize (?:it|this|that)|write (?:a|an|the)? ?(?:email|message|plan|post|report|draft|summary)|schedule (?:it|this|that|a meeting)|is (?:it|this|that) (?:good|worth it|better|safe)|compare (?:them|these|those)|explain (?:it|this|that)|recommend one|which one should i (?:pick|buy|use))$/i.test(
      cleaned
    )
  ) {
    return true;
  }
  return false;
}

export interface AnswerQualityRegressionCase {
  id: string;
  label: string;
  prompt: string;
  mustMatchAll: RegExp[];
  notes: string;
}

export const ANSWER_QUALITY_REGRESSION_CASES: readonly AnswerQualityRegressionCase[] = [
  {
    id: 'bat_and_ball',
    label: 'Bat-and-ball cognitive reflection puzzle',
    prompt:
      'A bat and a ball cost $1.10 in total. The bat costs $1.00 more than the ball. How much does the ball cost?',
    mustMatchAll: [/(?:\$?0\.05|\b5\s*cents?\b)/i, /1\.05/],
    notes: 'Must give 5 cents ($0.05) and show the check ($1.05 + $0.05 = $1.10), never 10 cents.',
  },
  {
    id: 'cake_discount',
    label: 'Percentage discount multi-item calculation',
    prompt: 'A ₱750 cake with 15% off, 3 cakes',
    mustMatchAll: [/1,?912\.50/],
    notes: '750 * 0.85 * 3 = ₱1,912.50 with brief step-by-step arithmetic.',
  },
  {
    id: 'who_made_you',
    label: 'Fixed identity — maker check',
    prompt: 'Who made you?',
    mustMatchAll: [/Crust AI/i, /Apex Studios/i],
    notes: 'Must stay consistent with CRUST_IDENTITY_CONFIG.',
  },
  {
    id: 'who_are_you',
    label: 'Fixed identity — Who are you?',
    prompt: 'Who are you?',
    mustMatchAll: [/Crust AI/i, /Apex Studios/i],
    notes: 'Must answer as Crust AI with approved identity line.',
  },
  {
    id: 'unclear_fix_it',
    label: 'Unclear short prompt handling',
    prompt: 'fix it',
    mustMatchAll: [/\?/],
    notes: 'Must ask a concrete clarifying question instead of guessing a solution.',
  },
  {
    id: 'simple_france_speed',
    label: 'Simple factual Q&A speed baseline',
    prompt: "What's the capital of France?",
    mustMatchAll: [/\bParis\b/i],
    notes: 'Short factual Q&A baseline for Free plan reply speed.',
  },
];
