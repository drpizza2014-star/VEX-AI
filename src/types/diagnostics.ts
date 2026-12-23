export type DiagnosticEventKind =
  | 'response_ok'
  | 'request_failed'
  | 'generation_interrupted'
  | 'api_error'
  | 'tool_failure'
  | 'retry_attempt'
  | 'bug_scan'
  | 'bug_repair_verified'
  | 'bug_repair_unverified';

export interface DiagnosticEvent {
  id: string;
  kind: DiagnosticEventKind;
  route: string;
  message?: string;
  statusCode?: number;
  latencyMs?: number;
  outputChars?: number;
  qualityFlags?: string[];
  createdAt: string;
}

export interface DiagnosticRecommendation {
  id: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  rationale: string;
  suggestedAction: string;
  requiresDeveloperApproval: true;
}

export interface DiagnosticReport {
  generatedAt: string;
  totals: {
    events: number;
    responsesOk: number;
    failedRequests: number;
    interruptedGenerations: number;
    apiErrors: number;
    toolFailures: number;
    retries: number;
    bugScans: number;
    repairsVerified: number;
    repairsUnverified: number;
  };
  rates: {
    successRatePct: number;
    interruptionRatePct: number;
    apiErrorRatePct: number;
    toolFailureRatePct: number;
  };
  avgLatencyMs: number;
  recentEvents: DiagnosticEvent[];
  recommendations: DiagnosticRecommendation[];
  readOnlyNotice: string;
}
