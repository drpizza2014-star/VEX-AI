export type BugCategory =
  | 'syntax'
  | 'missing_dependency'
  | 'broken_import'
  | 'incorrect_function'
  | 'runtime_risk';

export type BugSeverity = 'error' | 'warning' | 'info';

export interface BugFinding {
  id: string;
  filePath: string;
  line?: number;
  column?: number;
  category: BugCategory;
  severity: BugSeverity;
  message: string;
  suggestion: string;
  snippet?: string;
}

export interface VerificationToolResult {
  tool: string;
  passed: boolean;
  details: string;
}

export interface CodeAnalysisFileInput {
  path: string;
  content: string;
}

export interface CodeAnalysisReport {
  ok: boolean;
  languages: string[];
  errorCount: number;
  warningCount: number;
  findings: BugFinding[];
  verificationTools: VerificationToolResult[];
  summary: string;
  analyzedAt: string;
}

export interface CodeRepairResult {
  ok: boolean;
  authorized: boolean;
  repaired: boolean;
  verified: boolean;
  fixedFiles: CodeAnalysisFileInput[];
  changes: string[];
  attemptsUsed: number;
  beforeReport: CodeAnalysisReport;
  afterReport: CodeAnalysisReport;
  verificationLog: string[];
  statusMessage: string;
  error?: string;
}
