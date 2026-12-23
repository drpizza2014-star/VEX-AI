export type QaCheckStatus = 'passed' | 'failed' | 'warning' | 'not_run';

export interface QaCheckItem {
  id: string;
  category: 'files' | 'dependencies' | 'imports' | 'requirements' | 'syntax_tests';
  label: string;
  status: QaCheckStatus;
  details: string;
}

export interface ProjectCompletionReport {
  projectName: string;
  overallStatus: 'ready' | 'issues_found' | 'incomplete';
  passedChecks: QaCheckItem[];
  failedChecks: QaCheckItem[];
  warningChecks: QaCheckItem[];
  notRunChecks: QaCheckItem[];
  limitations: string[];
  summary: string;
  generatedAt: string;
}
