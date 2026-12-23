import type {
  DiagnosticEvent,
  DiagnosticEventKind,
  DiagnosticRecommendation,
  DiagnosticReport,
} from '../types/diagnostics.ts';

const STORAGE_KEY = 'vex_diagnostics_events_v1';
const MAX_EVENTS = 250;
export const DIAGNOSTICS_UPDATED_EVENT = 'vex-diagnostics-updated';

export const READ_ONLY_DIAGNOSTICS_NOTICE =
  'Read-only advisory report. VEX AI never modifies production code or system instructions without explicit developer approval.';

export function listDiagnosticEvents(): DiagnosticEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordDiagnosticEvent(input: {
  kind: DiagnosticEventKind;
  route: string;
  message?: string;
  statusCode?: number;
  latencyMs?: number;
  outputChars?: number;
  qualityFlags?: string[];
}): DiagnosticEvent {
  const evt: DiagnosticEvent = {
    id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    kind: input.kind,
    route: input.route.slice(0, 80),
    message: input.message?.slice(0, 240),
    statusCode: input.statusCode,
    latencyMs: typeof input.latencyMs === 'number' ? Math.max(0, Math.round(input.latencyMs)) : undefined,
    outputChars: typeof input.outputChars === 'number' ? Math.max(0, Math.round(input.outputChars)) : undefined,
    qualityFlags: input.qualityFlags?.slice(0, 6),
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      const next = [evt, ...listDiagnosticEvents()].slice(0, MAX_EVENTS);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(DIAGNOSTICS_UPDATED_EVENT));
    } catch {}
  }

  return evt;
}

export function clearClientDiagnosticEvents(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.dispatchEvent(new CustomEvent(DIAGNOSTICS_UPDATED_EVENT));
  } catch {}
}

export function buildDiagnosticReportFromEvents(events: DiagnosticEvent[]): DiagnosticReport {
  const totals = {
    events: events.length,
    responsesOk: 0,
    failedRequests: 0,
    interruptedGenerations: 0,
    apiErrors: 0,
    toolFailures: 0,
    retries: 0,
    bugScans: 0,
    repairsVerified: 0,
    repairsUnverified: 0,
  };

  let latencySum = 0;
  let latencyCount = 0;

  for (const e of events) {
    if (e.kind === 'response_ok') totals.responsesOk++;
    else if (e.kind === 'request_failed') totals.failedRequests++;
    else if (e.kind === 'generation_interrupted') totals.interruptedGenerations++;
    else if (e.kind === 'api_error') totals.apiErrors++;
    else if (e.kind === 'tool_failure') totals.toolFailures++;
    else if (e.kind === 'retry_attempt') totals.retries++;
    else if (e.kind === 'bug_scan') totals.bugScans++;
    else if (e.kind === 'bug_repair_verified') totals.repairsVerified++;
    else if (e.kind === 'bug_repair_unverified') totals.repairsUnverified++;

    if (typeof e.latencyMs === 'number' && e.latencyMs >= 0) {
      latencySum += e.latencyMs;
      latencyCount++;
    }
  }

  const totalResponses = Math.max(
    1,
    totals.responsesOk + totals.failedRequests + totals.interruptedGenerations + totals.apiErrors
  );
  const pct = (n: number) => Math.round((n / totalResponses) * 1000) / 10;

  const rates = {
    successRatePct: events.length === 0 ? 100 : pct(totals.responsesOk),
    interruptionRatePct: events.length === 0 ? 0 : pct(totals.interruptedGenerations),
    apiErrorRatePct: events.length === 0 ? 0 : pct(totals.apiErrors),
    toolFailureRatePct: events.length === 0 ? 0 : pct(totals.toolFailures),
  };

  const avgLatencyMs = latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0;

  const recommendations: DiagnosticRecommendation[] = [];
  if (totals.interruptedGenerations >= 2 || rates.interruptionRatePct >= 10) {
    recommendations.push({
      id: 'rec-interruptions',
      severity: 'high',
      title: 'Reduce interrupted long generations',
      rationale: `${totals.interruptedGenerations} interrupted generation(s) detected (${rates.interruptionRatePct}%).`,
      suggestedAction:
        'Consider splitting large multi-file outputs into staged checkpoints or increasing maxOutputTokens on complex prompts after developer review.',
      requiresDeveloperApproval: true,
    });
  }
  if (totals.apiErrors >= 2 || rates.apiErrorRatePct >= 8) {
    recommendations.push({
      id: 'rec-api-errors',
      severity: 'high',
      title: 'Investigate recurring API errors',
      rationale: `${totals.apiErrors} API error event(s) logged (${rates.apiErrorRatePct}%).`,
      suggestedAction:
        'Review server logs for rate limits (429), timeout thresholds, or model fallback behavior before adjusting production config.',
      requiresDeveloperApproval: true,
    });
  }
  if (totals.toolFailures >= 1) {
    recommendations.push({
      id: 'rec-tool-failures',
      severity: 'medium',
      title: 'Harden failing tool or file-builder paths',
      rationale: `${totals.toolFailures} tool failure(s) detected.`,
      suggestedAction:
        'Inspect the recent failing route events below and add stricter input validation for malformed model outputs.',
      requiresDeveloperApproval: true,
    });
  }
  if (avgLatencyMs > 12000) {
    recommendations.push({
      id: 'rec-latency',
      severity: 'medium',
      title: 'Average response latency is elevated',
      rationale: `Average latency is ${(avgLatencyMs / 1000).toFixed(1)}s.`,
      suggestedAction:
        'Evaluate using lower thinkingLevel for simple chat turns while keeping escalated reasoning only for complex requests.',
      requiresDeveloperApproval: true,
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      id: 'rec-healthy',
      severity: 'low',
      title: 'System metrics look stable',
      rationale: events.length === 0
        ? 'No diagnostic events have been recorded yet in this session.'
        : `Success rate is ${rates.successRatePct}% across ${events.length} recorded events.`,
      suggestedAction: 'Continue monitoring; no code or system-instruction changes are recommended right now.',
      requiresDeveloperApproval: true,
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    totals,
    rates,
    avgLatencyMs,
    recentEvents: events.slice(0, 40),
    recommendations,
    readOnlyNotice: READ_ONLY_DIAGNOSTICS_NOTICE,
  };
}
