import type { CodeAnalysisFileInput, CodeAnalysisReport } from '../types/bugDetector.ts';
import type { ProjectCompletionReport, QaCheckItem } from '../types/qaEngine.ts';
import { analyzeProjectCode } from './codeBugAnalyzer.ts';

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

/**
 * Runs honest, tool-backed Quality Assurance checks on a project before delivery.
 * Never fabricates runtime test passes when no test runner executed them.
 */
export function runQualityAssuranceChecks(input: {
  projectName: string;
  files: CodeAnalysisFileInput[];
  requestedFiles?: string[];
  requirements?: string[];
  existingReport?: CodeAnalysisReport;
  runtimeTestsExecuted?: boolean;
  runtimeTestsPassed?: boolean;
  runtimeTestsOutput?: string;
}): ProjectCompletionReport {
  const files = input.files.filter((f) => f && typeof f.path === 'string' && typeof f.content === 'string');
  const fileMap = new Map(files.map((f) => [normalizePath(f.path), f.content]));
  const analysis = input.existingReport ?? analyzeProjectCode(files);

  const checks: QaCheckItem[] = [];
  const limitations: string[] = [];

  // 1. Requested files exist & are non-empty
  const requested = (input.requestedFiles ?? []).map((r) => normalizePath(r)).filter(Boolean);
  if (requested.length > 0) {
    for (const reqPath of requested) {
      const matchKey = [...fileMap.keys()].find(
        (k) => k.toLowerCase() === reqPath.toLowerCase() || k.toLowerCase().endsWith(`/${reqPath.toLowerCase()}`)
      );
      if (!matchKey) {
        checks.push({
          id: `file-missing-${reqPath}`,
          category: 'files',
          label: `Requested file exists: ${reqPath}`,
          status: 'failed',
          details: `File "${reqPath}" was not found in the project bundle.`,
        });
      } else if (!fileMap.get(matchKey)?.trim()) {
        checks.push({
          id: `file-empty-${reqPath}`,
          category: 'files',
          label: `Requested file non-empty: ${reqPath}`,
          status: 'failed',
          details: `File "${matchKey}" exists but has empty content.`,
        });
      } else {
        checks.push({
          id: `file-ok-${reqPath}`,
          category: 'files',
          label: `Requested file ready: ${matchKey}`,
          status: 'passed',
          details: `${fileMap.get(matchKey)!.length} characters present.`,
        });
      }
    }
  } else {
    const nonEmptyCount = files.filter((f) => f.content.trim().length > 0).length;
    checks.push({
      id: 'files-present',
      category: 'files',
      label: 'Project files present and non-empty',
      status: nonEmptyCount > 0 && nonEmptyCount === files.length ? 'passed' : 'failed',
      details: `${nonEmptyCount} of ${files.length} file(s) contain code/content.`,
    });
  }

  // 2. Dependencies connected
  const depFindings = analysis.findings.filter((f) => f.category === 'missing_dependency');
  if (depFindings.length > 0) {
    checks.push({
      id: 'deps-check',
      category: 'dependencies',
      label: 'Project dependencies connected',
      status: depFindings.some((f) => f.severity === 'error') ? 'failed' : 'warning',
      details: depFindings.map((d) => `${d.filePath}: ${d.message}`).slice(0, 4).join(' | '),
    });
  } else {
    const hasManifest = [...fileMap.keys()].some(
      (k) => k.toLowerCase().endsWith('package.json') || k.toLowerCase().endsWith('requirements.txt')
    );
    checks.push({
      id: 'deps-check',
      category: 'dependencies',
      label: 'Project dependencies connected',
      status: hasManifest ? 'passed' : 'warning',
      details: hasManifest
        ? 'No missing packages flagged against manifest.'
        : 'No package.json or requirements.txt found to cross-check external imports.',
    });
  }

  // 3. Imports resolve
  const importFindings = analysis.findings.filter((f) => f.category === 'broken_import');
  checks.push({
    id: 'imports-check',
    category: 'imports',
    label: 'Relative imports and local asset links resolve',
    status: importFindings.some((f) => f.severity === 'error')
      ? 'failed'
      : importFindings.length > 0
      ? 'warning'
      : 'passed',
    details:
      importFindings.length === 0
        ? 'No broken relative imports or missing local HTML references detected.'
        : importFindings.map((f) => `${f.filePath}: ${f.message}`).slice(0, 4).join(' | '),
  });

  // 4. Static syntax / function / runtime checks
  const syntaxFindings = analysis.findings.filter(
    (f) => f.category === 'syntax' || f.category === 'incorrect_function' || f.category === 'runtime_risk'
  );
  const syntaxErrors = syntaxFindings.filter((f) => f.severity === 'error');
  checks.push({
    id: 'static-analysis',
    category: 'syntax_tests',
    label: 'Static syntax & runtime safety analysis',
    status: syntaxErrors.length > 0 ? 'failed' : syntaxFindings.length > 0 ? 'warning' : 'passed',
    details:
      syntaxErrors.length > 0
        ? `${syntaxErrors.length} error(s): ${syntaxErrors.map((e) => `${e.filePath}: ${e.message}`).slice(0, 3).join(' | ')}`
        : syntaxFindings.length > 0
        ? `0 blocking errors, ${syntaxFindings.length} warning/info note(s).`
        : 'Static checks found zero errors.',
  });

  // 5. Requirements check (heuristic keyword presence — explicitly noted as heuristic!)
  const reqs = (input.requirements ?? []).map((r) => r.trim()).filter(Boolean);
  if (reqs.length > 0) {
    const combinedLower = files.map((f) => `${f.path}\n${f.content}`).join('\n').toLowerCase();
    for (let i = 0; i < reqs.length; i++) {
      const req = reqs[i];
      const tokens = req
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 4 && !['with', 'that', 'this', 'from', 'have', 'make', 'need', 'must', 'should', 'using', 'into'].includes(t));
      const hitCount = tokens.filter((t) => combinedLower.includes(t)).length;
      const ratio = tokens.length > 0 ? hitCount / tokens.length : 0;
      checks.push({
        id: `req-${i}`,
        category: 'requirements',
        label: `Requirement: ${req.slice(0, 80)}`,
        status: ratio >= 0.5 ? 'passed' : ratio >= 0.25 ? 'warning' : 'not_run',
        details:
          tokens.length === 0
            ? 'Could not verify automatically; review manually.'
            : ratio >= 0.5
            ? `Matching implementation references found (${hitCount}/${tokens.length} terms). Manual functional test still advised.`
            : `Limited static match (${hitCount}/${tokens.length} terms); verify manually.`,
      });
    }
    limitations.push('Requirement checks use static text matching and cannot replace manual functional testing.');
  }

  // 6. Runtime / unit tests (strictly honest!)
  if (input.runtimeTestsExecuted) {
    checks.push({
      id: 'runtime-tests',
      category: 'syntax_tests',
      label: 'Automated test execution',
      status: input.runtimeTestsPassed ? 'passed' : 'failed',
      details: input.runtimeTestsOutput?.slice(0, 300) || (input.runtimeTestsPassed ? 'Executed tests passed.' : 'Executed tests failed.'),
    });
  } else {
    checks.push({
      id: 'runtime-tests',
      category: 'syntax_tests',
      label: 'Live runtime / unit test execution',
      status: 'not_run',
      details: 'No runtime test suite was executed on the server for safety (untrusted project code is never executed).',
    });
    limitations.push('Untrusted project code is not executed on the server; test live behavior locally or in the sandboxed browser preview.');
  }

  const passedChecks = checks.filter((c) => c.status === 'passed');
  const failedChecks = checks.filter((c) => c.status === 'failed');
  const warningChecks = checks.filter((c) => c.status === 'warning');
  const notRunChecks = checks.filter((c) => c.status === 'not_run');

  const overallStatus: ProjectCompletionReport['overallStatus'] =
    failedChecks.length > 0
      ? 'issues_found'
      : notRunChecks.length > 0 && passedChecks.length === 0
      ? 'incomplete'
      : 'ready';

  return {
    projectName: input.projectName.trim().slice(0, 80) || 'Project',
    overallStatus,
    passedChecks,
    failedChecks,
    warningChecks,
    notRunChecks,
    limitations,
    summary:
      overallStatus === 'issues_found'
        ? `${failedChecks.length} failed check(s), ${passedChecks.length} passed, ${warningChecks.length} warning(s), ${notRunChecks.length} not run.`
        : `${passedChecks.length} passed, ${warningChecks.length} warning(s), ${notRunChecks.length} not run (zero blocking failures detected).`,
    generatedAt: new Date().toISOString(),
  };
}
