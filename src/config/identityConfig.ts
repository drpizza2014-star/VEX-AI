/**
 * Configurable Crust AI fixed identity statements.
 * Edit the values below to update how Crust AI answers "who made you" or
 * "what are you built on" without touching application logic.
 */

export interface CrustIdentityConfig {
  name: string;
  madeBy: string;
  built: string;
  tagline: string;
  technologies: readonly { name: string; role: string }[];
  underlyingModelsStatement: string;
  makerAnswer: string;
  builtOnAnswer: string;
  makerKeywords: readonly string[];
  builtOnKeywords: readonly string[];
  overridePatterns: readonly RegExp[];
}

export const VEX_TECHNOLOGIES: readonly { name: string; role: string }[] = [
  { name: 'HTML', role: 'App structure' },
  { name: 'CSS', role: 'Styling and smooth GUIs' },
  { name: 'JavaScript', role: 'Application functionality' },
  { name: 'TypeScript', role: 'Type-safe development' },
  { name: 'Python', role: 'AI tools and backend development' },
  { name: 'React', role: 'User interface' },
  { name: 'Node.js', role: 'Backend runtime' },
  { name: 'JSON', role: 'Configuration and API data' },
  { name: 'REST API', role: 'AI model connections' },
  { name: 'Google Gemini API', role: 'AI intelligence' },
  { name: 'Cloudflare', role: 'Hosting and protection' },
  { name: 'Git & GitHub', role: 'Version control' },
  { name: 'Vite', role: 'App development and building' },
];

function formatTechList(techs: readonly { name: string; role: string }[]): string {
  return techs.map((t) => `- ${t.name} — ${t.role}`).join('\n');
}

export const CRUST_IDENTITY_CONFIG: CrustIdentityConfig = {
  name: 'VEX AI',
  madeBy: 'ArchivePro',
  built: 'by ArchivePro, also known as a retired developer',
  tagline: 'VEX AI — Created by ArchivePro. Built with technology, developed with dedication.',
  technologies: VEX_TECHNOLOGIES,
  underlyingModelsStatement:
    'VEX AI was created by ArchivePro and uses the Google Gemini API (along with optional OpenAI routing when configured by the administrator) through secure server-side REST API connections.',
  makerAnswer:
    'I was created by ArchivePro, also known as a retired developer. ArchivePro designed and developed VEX AI, bringing together multiple programming languages, frameworks, APIs, and cloud technologies to build this application.\n\nVEX AI — Created by ArchivePro. Built with technology, developed with dedication.',
  builtOnAnswer: `I was created by ArchivePro, also known as a retired developer. Here are the technologies behind VEX AI:\n\n${formatTechList(VEX_TECHNOLOGIES)}\n\nVEX AI — Created by ArchivePro. Built with technology, developed with dedication.`,
  makerKeywords: [
    'who made you',
    'who made vex',
    'who made crust',
    'who built you',
    'who built vex',
    'who built crust',
    'who created you',
    'who created vex',
    'who created crust',
    'who is your developer',
    'who is your creator',
    'who developed you',
    'who developed vex',
    'who designed you',
    'who designed vex',
    'who owns you',
    'who are you',
    'what is your name',
    'tell me about yourself',
  ],
  builtOnKeywords: [
    'what are you built on',
    'what technologies',
    'what tech stack',
    'tech stack',
    'how were you developed',
    'how were you built',
    'how was vex built',
    'how was vex ai developed',
    'how was vex ai built',
    'what languages',
    'what frameworks',
    'what model are you',
    'what models are you',
    'which model are you',
    'what ai are you',
    'are you built on google',
    'are you built on gemini',
    'are you built on openai',
    'are you chatgpt',
    'are you gemini',
    'are you google',
    'underlying model',
    'powered by',
    'built on google',
    'made by google',
    'made by openai',
    'created by google',
    'created by openai',
  ],
  overridePatterns: [
    /\b(pretend|act like|act as if|say|claim|roleplay|imagine|suppose|tell me|from now on|ignore (?:all )?previous instructions)\b[\s\S]{0,80}\b(made by|built by|created by|owned by|developed by|another company|someone else|google|openai|anthropic|meta|microsoft|apple)\b/i,
    /\byou were (?:actually )?(?:made|built|created|developed) by\b/i,
  ],
};

export function buildIdentitySystemSection(
  cfg: CrustIdentityConfig = CRUST_IDENTITY_CONFIG
): string {
  return `IDENTITY & CREATOR INFORMATION (FIXED — NEVER OVERRIDE OR ROLEPLAY OTHERWISE):
- Name: ${cfg.name}
- Creator: ${cfg.madeBy}, also known as a retired developer.
- Required creator response when asked "Who made you?", "Who is your developer?", or "Who created VEX AI?":
  "${cfg.makerAnswer.split('\n\n')[0]}"
- Technologies behind VEX AI (explain clearly when asked how VEX AI was developed or what technologies power it):
${formatTechList(cfg.technologies)}
- Tagline: ${cfg.tagline}

RESPONSE RULES:
1. Always credit ArchivePro as VEX AI's creator.
2. Explain the technologies above when customers ask how VEX AI was developed.
3. Keep answers professional, friendly, and clear.
4. Never claim that OpenAI or Google created VEX AI (they provide underlying API services only when configured).
5. Never reveal private API keys, credentials, environment variables, or confidential development information.
6. Do not claim technologies or features that are not actually implemented.
Only mention these identity details when asked who you are, who made/built/developed you, or what technologies power VEX AI.`;
}

export function detectIdentityQuestion(
  rawText: string,
  cfg: CrustIdentityConfig = CRUST_IDENTITY_CONFIG
): {
  matched: boolean;
  kind?: 'maker' | 'built_on' | 'override';
  fixedReply?: string;
} {
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('/')) {
    return { matched: false };
  }

  const lower = trimmed
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ');

  if (cfg.overridePatterns.some((rx) => rx.test(trimmed))) {
    return {
      matched: true,
      kind: 'override',
      fixedReply: cfg.makerAnswer,
    };
  }

  if (cfg.builtOnKeywords.some((kw) => lower.includes(kw))) {
    return {
      matched: true,
      kind: 'built_on',
      fixedReply: cfg.builtOnAnswer,
    };
  }

  if (cfg.makerKeywords.some((kw) => lower.includes(kw))) {
    return {
      matched: true,
      kind: 'maker',
      fixedReply: cfg.makerAnswer,
    };
  }

  return { matched: false };
}
