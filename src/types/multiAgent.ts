export type SpecialistAgentRole =
  | 'planner'
  | 'researcher'
  | 'coder'
  | 'debugger'
  | 'analyst';

export interface AgentPermissions {
  enabledRoles: Record<SpecialistAgentRole, boolean>;
  allowCodeAnalysis: boolean;
  allowFileSuggestions: boolean;
  allowResearchNotes: boolean;
  maxDelegatedTasks: number; // 1..5
}

export interface DelegatedAgentTask {
  id: string;
  role: SpecialistAgentRole;
  title: string;
  instruction: string;
  status: 'completed' | 'skipped' | 'failed' | 'blocked_permission';
  output: string;
  durationMs: number;
  notes?: string;
}

export interface MultiAgentConflict {
  topic: string;
  positions: Array<{ role: SpecialistAgentRole; summary: string }>;
  resolution: string;
}

export interface MultiAgentOrchestrationResult {
  ok: boolean;
  prompt: string;
  tasks: DelegatedAgentTask[];
  conflictsResolved: MultiAgentConflict[];
  finalResponse: string;
  limitsApplied: {
    maxDelegatedTasks: number;
    tasksExecuted: number;
    tasksSkipped: number;
  };
  generatedAt: string;
}
