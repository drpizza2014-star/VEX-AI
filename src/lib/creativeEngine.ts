import type {
  CreativeAnalysis,
  CreativeEngineStep,
  CreativeStepStatus,
  CreativeStudioTarget,
} from '../types/creativeEngine.ts';

export const CREATIVE_STEPS_BASE: Array<{ step: CreativeEngineStep; label: string }> = [
  { step: 'understand', label: '1. Understand Request' },
  { step: 'plan', label: '2. Plan Output & Architecture' },
  { step: 'method', label: '3. Select Generation Method' },
  { step: 'generate', label: '4. Autonomous Generation' },
  { step: 'validate', label: '5. Deep Validation & Lint' },
  { step: 'repair', label: '6. Auto-Repair Verification' },
  { step: 'present', label: '7. Deliver Production Result' },
];

export function createInitialStepStatuses(): CreativeStepStatus[] {
  return CREATIVE_STEPS_BASE.map((s, idx) => ({
    step: s.step,
    label: s.label,
    detail: idx === 0 ? 'Analyzing input and objectives...' : 'Waiting...',
    status: idx === 0 ? 'in_progress' : 'pending',
  }));
}

export function analyzeCreativePrompt(rawPrompt: string, defaultTarget: CreativeStudioTarget): CreativeAnalysis {
  const trimmed = (rawPrompt || '').trim();
  const lower = trimmed.toLowerCase();

  let target = defaultTarget;
  if (lower.includes('video') || lower.includes('3d') || lower.includes('animation') || lower.includes('three.js')) {
    target = 'video3d';
  } else if (
    lower.includes('website') ||
    lower.includes('page') ||
    lower.includes('landing') ||
    lower.includes('html') ||
    lower.includes('web app') ||
    lower.includes('portfolio') ||
    lower.includes('dashboard')
  ) {
    target = 'html-studio';
  } else if (lower.includes('prompt') || lower.includes('engineer') || lower.includes('spec') || lower.includes('instructions')) {
    target = 'prompt-engineer';
  }

  let aesthetic = 'Modern Obsidian Dark Minimal';
  if (lower.includes('cyber') || lower.includes('neon') || lower.includes('future') || lower.includes('sci-fi')) {
    aesthetic = 'Cyberpunk Neon Holographic';
  } else if (lower.includes('retro') || lower.includes('arcade') || lower.includes('80s') || lower.includes('90s') || lower.includes('pixel')) {
    aesthetic = 'Retro Synthwave Nostalgic';
  } else if (lower.includes('apple') || lower.includes('clean') || lower.includes('light') || lower.includes('minimal')) {
    aesthetic = 'Clean Architectural Minimalist';
  } else if (lower.includes('luxury') || lower.includes('gold') || lower.includes('premium')) {
    aesthetic = 'Luxury Obsidian & Gold';
  } else if (lower.includes('playful') || lower.includes('cartoon') || lower.includes('colorful') || lower.includes('game')) {
    aesthetic = 'Vibrant Dynamic Gaming';
  }

  const explicitRequirements: string[] = [];
  if (lower.includes('nav') || lower.includes('header') || lower.includes('menu')) explicitRequirements.push('Responsive Navigation Header');
  if (lower.includes('login') || lower.includes('sign in') || lower.includes('auth')) explicitRequirements.push('Authentication / Login Dialog');
  if (lower.includes('pricing') || lower.includes('pro') || lower.includes('tier')) explicitRequirements.push('Pricing & Subscription Cards');
  if (lower.includes('mobile') || lower.includes('phone') || lower.includes('responsive')) explicitRequirements.push('Strict Mobile & Tablet Viewport Adaptability');
  if (lower.includes('dark') || lower.includes('black')) explicitRequirements.push('Deep Dark Mode Palette');
  if (lower.includes('form') || lower.includes('contact')) explicitRequirements.push('Interactive Contact / Submission Form');
  if (lower.includes('shadow') || lower.includes('light')) explicitRequirements.push('Cinematic 3-Point Lighting with Shadows');

  const inferredEnhancements: string[] = [];
  if (trimmed.length < 25) {
    inferredEnhancements.push('Expanded short prompt into a complete production structure');
    inferredEnhancements.push('Added interactive feedback, micro-animations, and responsive layout');
    inferredEnhancements.push('Configured cohesive typography, contrast ratios, and accessible color balance');
  }

  return {
    rawPrompt: trimmed,
    cleanedObjective: trimmed || 'Create a modern, high-quality production project',
    inferredTarget: target,
    aesthetic,
    tone: 'Professional, polished, responsive, and reliable',
    targetAudience: 'End users expecting modern interactive web software',
    technicalRequirements: [
      'HTML5 semantic structure & Tailwind CSS styling',
      'Vanilla JavaScript with modular component state',
      'Zero broken external assets or blank placeholders',
      'Self-contained, downloadable, and fully functional',
    ],
    explicitUserRequirements: explicitRequirements,
    inferredEnhancements,
  };
}

export function validateAndRepairHtmlProject(htmlContent: string): {
  repairedCode: string;
  hasRepairs: boolean;
  warnings: string[];
} {
  let content = htmlContent || '';
  const warnings: string[] = [];
  let hasRepairs = false;

  if (!/<!DOCTYPE\s+html>/i.test(content)) {
    content = '<!DOCTYPE html>\n' + content;
    hasRepairs = true;
    warnings.push('Added missing <!DOCTYPE html> declaration.');
  }

  if (!/<meta\s+charset=/i.test(content)) {
    content = content.replace(/<head[^>]*>/i, (m) => `${m}\n<meta charset="UTF-8">`);
    hasRepairs = true;
    warnings.push('Added UTF-8 charset declaration.');
  }
  if (!/<meta\s+name=["']viewport["']/i.test(content)) {
    content = content.replace(/<head[^>]*>/i, (m) => `${m}\n<meta name="viewport" content="width=device-width, initial-scale=1.0">`);
    hasRepairs = true;
    warnings.push('Added responsive viewport meta tag.');
  }

  if (content.includes('class="') && !content.includes('tailwindcss.com') && !content.includes('<style>')) {
    content = content.replace(/<\/head>/i, '<script src="https://cdn.tailwindcss.com"></script>\n</head>');
    hasRepairs = true;
    warnings.push('Injected Tailwind CSS runtime engine for utility class rendering.');
  }

  if (!content.includes('</body>')) {
    content += '\n</body>';
    hasRepairs = true;
    warnings.push('Closed missing </body> tag.');
  }
  if (!content.includes('</html>')) {
    content += '\n</html>';
    hasRepairs = true;
    warnings.push('Closed missing </html> tag.');
  }

  const scriptRegex = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRegex.exec(content)) !== null) {
    const scriptBody = match[1];
    if (!scriptBody.trim()) continue;
    try {
      new Function(scriptBody);
    } catch (err: any) {
      warnings.push(`Detected JS syntax issue in embedded script: ${err?.message || 'SyntaxError'}`);
    }
  }

  return {
    repairedCode: content,
    hasRepairs,
    warnings,
  };
}
