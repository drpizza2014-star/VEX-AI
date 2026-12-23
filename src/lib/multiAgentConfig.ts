import type { AgentPermissions, SpecialistAgentRole } from '../types/multiAgent.ts';

export const DEFAULT_AGENT_PERMISSIONS: AgentPermissions = {
  enabledRoles: {
    planner: true,
    researcher: true,
    coder: true,
    debugger: true,
    analyst: true,
  },
  allowCodeAnalysis: true,
  allowFileSuggestions: true,
  allowResearchNotes: true,
  maxDelegatedTasks: 4,
};

export const AGENT_ROLE_META: Record<
  SpecialistAgentRole,
  { label: string; purpose: string }
> = {
  planner: {
    label: 'Planner',
    purpose: 'Breaks multi-part requests into ordered stages, dependencies, and milestones.',
  },
  researcher: {
    label: 'Researcher',
    purpose: 'Identifies best practices, library trade-offs, documentation needs, and unknowns.',
  },
  coder: {
    label: 'Coder',
    purpose: 'Designs file structure, interfaces, and complete implementation steps or code.',
  },
  debugger: {
    label: 'Debugger',
    purpose: 'Checks code/logic for bugs, missing dependencies, edge cases, and failure modes.',
  },
  analyst: {
    label: 'Technical Analyst',
    purpose: 'Reviews security, performance, scalability, and conflicting design trade-offs.',
  },
};

export function clampAgentPermissions(raw?: Partial<AgentPermissions>): AgentPermissions {
  const maxTasks = Number(raw?.maxDelegatedTasks);
  return {
    enabledRoles: {
      planner: raw?.enabledRoles?.planner ?? DEFAULT_AGENT_PERMISSIONS.enabledRoles.planner,
      researcher: raw?.enabledRoles?.researcher ?? DEFAULT_AGENT_PERMISSIONS.enabledRoles.researcher,
      coder: raw?.enabledRoles?.coder ?? DEFAULT_AGENT_PERMISSIONS.enabledRoles.coder,
      debugger: raw?.enabledRoles?.debugger ?? DEFAULT_AGENT_PERMISSIONS.enabledRoles.debugger,
      analyst: raw?.enabledRoles?.analyst ?? DEFAULT_AGENT_PERMISSIONS.enabledRoles.analyst,
    },
    allowCodeAnalysis: raw?.allowCodeAnalysis ?? true,
    allowFileSuggestions: raw?.allowFileSuggestions ?? true,
    allowResearchNotes: raw?.allowResearchNotes ?? true,
    maxDelegatedTasks: Number.isFinite(maxTasks)
      ? Math.min(5, Math.max(1, Math.round(maxTasks)))
      : DEFAULT_AGENT_PERMISSIONS.maxDelegatedTasks,
  };
}

/**
 * Selects which specialist agents should handle a prompt based on intent & limits.
 */
export function selectDelegatedRoles(
  prompt: string,
  hasCode: boolean,
  permissions: AgentPermissions
): SpecialistAgentRole[] {
  const lower = prompt.toLowerCase();
  const candidates: SpecialistAgentRole[] = ['planner'];

  if (/\b(compare|library|framework|best|option|recommend|docs|api|research|alternative)\b/.test(lower)) {
    candidates.push('researcher');
  }
  if (hasCode || /\b(bug|error|crash|fix|broken|issue|debug|fail|exception|undefined|null)\b/.test(lower)) {
    candidates.push('debugger');
  }
  if (/\b(build|create|code|write|implement|app|site|script|refactor|function|endpoint|api)\b/.test(lower)) {
    candidates.push('coder');
  }
  candidates.push('analyst');

  const unique = Array.from(new Set(candidates));
  return unique
    .filter((r) => permissions.enabledRoles[r])
    .slice(0, permissions.maxDelegatedTasks);
}
