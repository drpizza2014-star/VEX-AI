export type ReasoningComplexity = 'simple' | 'moderate' | 'complex';
export type UserSkillLevel = 'beginner' | 'intermediate' | 'expert';

export interface PromptReasoningAnalysis {
  complexity: ReasoningComplexity;
  skillLevel: UserSkillLevel;
  requirements: string[];
  ambiguities: string[];
  languagesMentioned: string[];
  isCodeOrProjectTask: boolean;
  isCasualOrTypoHeavy: boolean;
  isFollowUpContinuation: boolean;
  needsClarification: boolean;
  clarificationHint?: string;
  shouldEscalateThinking: boolean;
  recommendedMaxTokens: number;
}

const LANGUAGE_PATTERNS: Array<{ label: string; rx: RegExp }> = [
  { label: 'Python', rx: /\b(python|py|fastapi|django|flask|pandas|numpy)\b/i },
  { label: 'TypeScript', rx: /\b(typescript|\.tsx?|\btsx?\b|tsc)\b/i },
  { label: 'JavaScript', rx: /\b(javascript|node\.?js|\.jsx?|\.mjs|express|react|vue|svelte|next\.?js)\b/i },
  { label: 'HTML', rx: /\b(html5?|webpage|web page|landing page|portfolio)\b/i },
  { label: 'CSS', rx: /\b(css3?|tailwind|scss|sass|flexbox|grid layout)\b/i },
  { label: 'Java', rx: /\b(java|spring boot|maven|gradle)\b/i },
  { label: 'C++', rx: /\b(c\+\+|cpp|cmake)\b/i },
  { label: 'C#', rx: /\b(c#|csharp|\.net|dotnet|unity|asp\.net)\b/i },
  { label: 'C', rx: /\b(c language|clang|gcc|\.c\b)\b/i },
  { label: 'PHP', rx: /\b(php|laravel|wordpress)\b/i },
  { label: 'Go', rx: /\b(golang|\bgo\s+(?:api|server|cli|module|script|code|app)\b)/i },
  { label: 'Rust', rx: /\b(rust|cargo|tokio|axum)\b/i },
  { label: 'Kotlin', rx: /\b(kotlin|jetpack compose|android\s+app)\b/i },
  { label: 'Swift', rx: /\b(swift|swiftui|xcode|ios\s+app)\b/i },
  { label: 'Dart', rx: /\b(dart|flutter)\b/i },
  { label: 'SQL', rx: /\b(sql|postgres(?:ql)?|mysql|sqlite|mariadb|query)\b/i },
  { label: 'Ruby', rx: /\b(ruby|rails)\b/i },
  { label: 'Shell', rx: /\b(bash|shell script|powershell|zsh)\b/i },
];

const BEGINNER_CUES = /\b(beginner|new to|explain like|eli5|simple terms|step by step|no experience|never coded|first time|how do i even|what does .* mean)\b/i;
const EXPERT_CUES = /\b(architecture|concurrency|idempoten|complexity|big-o|deadlock|mutex|ast|benchmark|microservice|ci\/cd|kubernetes|terraform|refactor|race condition|memory leak|profiling|middleware)\b/i;

const CODE_TASK_RX =
  /\b(code|bug|error|debug|fix|refactor|function|class|api|endpoint|database|schema|query|script|app|website|project|component|module|bot|cli|compile|build|lint|test|deploy|repo|codebase|html|css|js|ts|python|java|rust|go|sql|php|swift|kotlin|dart|c\+\+|c#)\b/i;

const CONTINUATION_RX =
  /^\s*(continue|resume|keep going|go on|finish it|finish that|proceed|next part|part 2|more please)\b/i;

const AMBIGUOUS_BUILD_RX =
  /\b(make|build|create|fix|improve|update|refactor|optimize|redesign)\s+(?:an?\s+|the\s+|my\s+)?(app|website|site|bot|project|system|tool|dashboard|code|file|script|it|this|that)\b/i;

function extractMultiRequirements(text: string): string[] {
  const requirements: string[] = [];
  const seen = new Set<string>();

  const push = (raw: string) => {
    const clean = raw.replace(/^[-*•\d.)]+\s*/, '').replace(/\s+/g, ' ').trim();
    if (clean.length < 6 || clean.length > 180) return;
    const key = clean.toLowerCase();
    if (seen.has(key) || requirements.length >= 10) return;
    seen.add(key);
    requirements.push(clean);
  };

  // Explicit numbered/bulleted lines
  for (const line of text.split('\n')) {
    if (/^\s*(?:[-*•]|\d+[.)])\s+/.test(line)) {
      push(line);
    }
  }

  // Inline clauses separated by semicolons, "also", "plus", "and also", or comma-separated imperative items
  if (requirements.length < 2) {
    const clauses = text
      .split(/(?:;|\band\s+also\b|\bplus\b|\badditionally\b|\bmake sure(?:\s+to)?\b|\balso\b)/i)
      .map((c) => c.trim())
      .filter((c) => c.length >= 12);
    if (clauses.length >= 2) {
      clauses.forEach(push);
    }
  }

  return requirements;
}

function detectAmbiguities(
  text: string,
  historyLength: number,
  languagesMentioned: string[],
  requirements: string[]
): { ambiguities: string[]; clarificationHint?: string } {
  const ambiguities: string[] = [];
  const trimmed = text.trim();
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;

  // Bare pronouns without history
  if (historyLength <= 2 && /\b(it|this|that|those|them)\b/i.test(trimmed) && wordCount <= 8) {
    if (!/\b(what is|how is|is it|why is)\b/i.test(trimmed)) {
      ambiguities.push('References an unnamed item ("it/this/that") with no prior context.');
    }
  }

  // Broad build/fix request with missing scope or language
  const isBroadBuild = AMBIGUOUS_BUILD_RX.test(trimmed) && wordCount <= 14 && requirements.length === 0;
  if (isBroadBuild && historyLength <= 2) {
    if (/\b(fix|improve|update|refactor|optimize)\b/i.test(trimmed) && !/```|\n/.test(trimmed)) {
      ambiguities.push('Asks to modify/fix something without providing the target code, error, or file.');
    } else if (
      /\b(app|bot|dashboard|system|tool|script|project)\b/i.test(trimmed) &&
      languagesMentioned.length === 0
    ) {
      ambiguities.push('Target language, platform, or core feature scope is not specified.');
    }
  }

  // Potential contradictions
  if (
    (/\bsimple\b|\bminimal\b|\bbasic\b/i.test(trimmed) && /\beverything\b|\benterprise\b|\bfull-featured\b/i.test(trimmed)) ||
    (/\bno database\b|\blocal only\b/i.test(trimmed) && /\blogin\b|\bmulti-user\b|\bsync across devices\b/i.test(trimmed))
  ) {
    ambiguities.push('Contains conflicting scope constraints (e.g., minimal/local-only vs full/multi-user).');
  }

  let clarificationHint: string | undefined;
  if (ambiguities.length > 0) {
    if (ambiguities[0].includes('without providing the target')) {
      clarificationHint = 'Ask which file/code snippet or error message they want fixed before guessing.';
    } else if (ambiguities[0].includes('conflicting scope')) {
      clarificationHint = 'Briefly flag the conflicting constraints and ask which priority wins.';
    } else {
      clarificationHint = 'Ask 1–2 short, concrete questions covering the missing scope, platform, or language.';
    }
  }

  return { ambiguities, clarificationHint };
}

function detectUserSkillLevel(text: string): UserSkillLevel {
  if (EXPERT_CUES.test(text)) return 'expert';
  if (BEGINNER_CUES.test(text)) return 'beginner';
  return 'intermediate';
}

export function analyzePromptComplexity(
  rawText: string,
  historyLength = 0
): PromptReasoningAnalysis {
  const text = (rawText || '').trim();
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const requirements = extractMultiRequirements(text);
  const languagesMentioned = LANGUAGE_PATTERNS.filter((p) => p.rx.test(text)).map((p) => p.label);
  const isCodeOrProjectTask = CODE_TASK_RX.test(text) || languagesMentioned.length > 0 || /```/.test(text);
  const isFollowUpContinuation = CONTINUATION_RX.test(text);
  const isCasualOrTypoHeavy =
    /\b(pls|plz|idk|tbh|btw|wanna|gonna|kinda|sorta|thx|ty|ur|u\b|r\b|bcz|cuz|teh|recieve|seperate|definately|bro|yo|ngl|fr)\b/i.test(
      text
    );
  const skillLevel = detectUserSkillLevel(text);

  const { ambiguities, clarificationHint } = detectAmbiguities(
    text,
    historyLength,
    languagesMentioned,
    requirements
  );

  // Only block with clarification when genuinely ambiguous AND not a continuation or explicit detailed request
  const needsClarification =
    !isFollowUpContinuation &&
    ambiguities.length > 0 &&
    requirements.length === 0 &&
    wordCount <= 22;

  let complexity: ReasoningComplexity = 'simple';
  if (
    requirements.length >= 3 ||
    wordCount >= 65 ||
    languagesMentioned.length >= 2 ||
    (isCodeOrProjectTask && wordCount >= 30) ||
    /\b(compare|trade-?offs?|architect|design a|step-by-step plan|debug|root cause|analyze)\b/i.test(text)
  ) {
    complexity = 'complex';
  } else if (
    requirements.length >= 2 ||
    wordCount >= 24 ||
    isCodeOrProjectTask ||
    ambiguities.length > 0
  ) {
    complexity = 'moderate';
  }

  const shouldEscalateThinking = complexity === 'complex';
  const recommendedMaxTokens =
    complexity === 'complex' ? 4096 : complexity === 'moderate' ? 2048 : 1024;

  return {
    complexity,
    skillLevel,
    requirements,
    ambiguities,
    languagesMentioned,
    isCodeOrProjectTask,
    isCasualOrTypoHeavy,
    isFollowUpContinuation,
    needsClarification,
    clarificationHint,
    shouldEscalateThinking,
    recommendedMaxTokens,
  };
}

export function buildReasoningSystemDirective(analysis: PromptReasoningAnalysis): string {
  const lines: string[] = [
    'REASONING & CONVERSATIONAL INTELLIGENCE:',
    '- Understand casual wording, incomplete sentences, typos, slang, and technical terminology effortlessly without lecturing about spelling.',
    '- Preserve the user\'s original intent and constraints across the entire answer; never silently drop requested features.',
    '- Avoid repeating what was already explained in earlier turns—move directly to the next useful answer.',
  ];

  if (analysis.skillLevel === 'beginner') {
    lines.push('- SKILL ADAPTATION (BEGINNER): Use plain language, short explanations of jargon, and clear runnable steps.');
  } else if (analysis.skillLevel === 'expert') {
    lines.push('- SKILL ADAPTATION (EXPERT): Be dense, precise, and technically thorough—skip introductory fluff.');
  }

  if (analysis.requirements.length >= 2) {
    lines.push(
      `- MULTI-REQUIREMENT CHECKLIST (${analysis.requirements.length} items detected): Address EVERY requirement explicitly and briefly plan before executing:`
    );
    analysis.requirements.slice(0, 8).forEach((req, idx) => {
      lines.push(`  ${idx + 1}. ${req}`);
    });
  } else if (analysis.complexity === 'complex') {
    lines.push('- COMPLEX TASK PROTOCOL: Break the problem into logical stages, check edge cases/dependencies, and deliver a complete verified answer.');
  }

  if (analysis.needsClarification && analysis.clarificationHint) {
    lines.push(
      `- AMBIGUITY DETECTED: ${analysis.ambiguities.join(' ')} Do NOT guess critical missing facts. ${analysis.clarificationHint} Keep it concise (1–2 direct questions).`
    );
  } else if (analysis.ambiguities.length > 0) {
    lines.push(
      `- MINOR AMBIGUITY NOTE: ${analysis.ambiguities[0]} State any reasonable assumption briefly instead of silently guessing.`
    );
  }

  if (analysis.isCodeOrProjectTask) {
    lines.push(
      '- HONESTY & VERIFICATION: Never claim code was executed, tested, or bug-free unless verified by an actual tool output. Distinguish suggestions from verified fixes.'
    );
  }

  return lines.join('\n');
}

export const ADVANCED_PROGRAMMING_PROMPT_SECTION = `ADVANCED PROGRAMMING LANGUAGES & ENGINEERING:
Supported languages: Python, JavaScript, TypeScript, HTML, CSS, Java, C, C++, C#, PHP, Go, Rust, Kotlin, Swift, Dart, SQL, Ruby, Shell/Bash, JSON, YAML, XML, Markdown, TXT, SVG.
- Understand existing codebases before modifying them; respect existing naming, imports, and architecture.
- When refactoring or fixing errors: explain the root cause clearly, keep fixes minimal and accurate, check imports/types/dependencies/edge cases, and deliver complete updated files (never partial "..." stubs).
- When building multi-file projects: organize files cleanly into folders (e.g., src/, public/, tests/, README.md) and deliver a complete ZIP archive via <vex-files>.
- Never claim a file was created unless it is actually included inside a valid <vex-files> block. Never claim code passed tests unless verified.`;
