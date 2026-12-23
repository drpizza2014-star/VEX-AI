import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import { transform as esbuildTransform } from 'esbuild';
import { GoogleGenAI } from '@google/genai';
import type {
  CodeAnalysisFileInput,
  CodeAnalysisReport,
  CodeRepairResult,
} from '../src/types/bugDetector.ts';
import type { DiagnosticEvent, DiagnosticEventKind } from '../src/types/diagnostics.ts';
import type { ProjectMemoryRecord } from '../src/types/projectMemory.ts';
import type {
  AgentPermissions,
  DelegatedAgentTask,
  MultiAgentConflict,
  SpecialistAgentRole,
} from '../src/types/multiAgent.ts';
import {
  analyzeProjectCode,
  detectLanguageFromPath,
} from '../src/lib/codeBugAnalyzer.ts';
import { runQualityAssuranceChecks } from '../src/lib/qaEngine.ts';
import { buildProjectDocsSnapshot } from '../src/lib/docsSnapshotBuilder.ts';
import { executeIsolatedProjectCommand } from '../src/lib/sandboxTerminal.ts';
import {
  buildDiagnosticReportFromEvents,
  READ_ONLY_DIAGNOSTICS_NOTICE,
} from '../src/lib/performanceMonitor.ts';
import {
  AGENT_ROLE_META,
  clampAgentPermissions,
  selectDelegatedRoles,
} from '../src/lib/multiAgentConfig.ts';
import {
  redactSecrets,
  sanitizeJsonValue,
  toSafeErrorMessage,
  validateSafeRelativePath,
} from '../src/lib/securityUtils.ts';

interface VexPlatformDeps {
  ai: GoogleGenAI;
  modelId: string;
  hasApiKey: () => boolean;
  checkRateLimit: (req: Request) => { allowed: boolean };
  dataDir: string;
  writeJsonAtomic: (filePath: string, data: unknown) => void;
  readJsonSafe: <T>(filePath: string, fallback: T) => T;
}

interface StoredApiIntegration {
  id: string;
  name: string;
  baseUrl: string;
  authType: 'none' | 'bearer' | 'header';
  headerName?: string;
  maskedSecret?: string;
  /** Stored strictly on server; never returned to client */
  secretValue?: string;
  lastTestStatus?: number;
  lastTestOk?: boolean;
  lastTestLatencyMs?: number;
  lastTestError?: string;
  lastTestedAt?: string;
  createdAt: string;
}

function isBlockedPrivateHost(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return true;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h === '::1' ||
      h === '[::1]' ||
      h.endsWith('.local') ||
      h.endsWith('.internal') ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^169\.254\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function maskSecret(secret?: string): string | undefined {
  if (!secret) return undefined;
  const trimmed = secret.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

function sanitizeInputFiles(raw: unknown, maxFiles = 40): CodeAnalysisFileInput[] {
  if (!Array.isArray(raw)) return [];
  const out: CodeAnalysisFileInput[] = [];
  for (const item of raw.slice(0, maxFiles)) {
    const obj = item as { path?: unknown; content?: unknown };
    if (typeof obj?.path !== 'string' || typeof obj?.content !== 'string') continue;
    const pathCheck = validateSafeRelativePath(obj.path);
    if (!pathCheck.ok) continue;
    if (obj.content.length > 250_000) continue;
    out.push({ path: pathCheck.path, content: obj.content });
  }
  return out;
}

/**
 * Runs real esbuild syntax verification on JS/TS/JSX/TSX files + static analysis.
 */
async function runDeepCodeAnalysis(files: CodeAnalysisFileInput[]): Promise<CodeAnalysisReport> {
  const report = analyzeProjectCode(files);
  let esbuildChecked = 0;
  let esbuildErrors = 0;

  for (const file of files) {
    const lang = detectLanguageFromPath(file.path);
    if (!['js', 'ts', 'jsx', 'tsx'].includes(lang)) continue;
    esbuildChecked++;
    try {
      await esbuildTransform(file.content, {
        loader: lang as 'js' | 'ts' | 'jsx' | 'tsx',
        sourcefile: file.path,
        format: 'esm',
        target: 'es2022',
      });
    } catch (err: unknown) {
      esbuildErrors++;
      const e = err as { errors?: Array<{ text?: string; location?: { line?: number; column?: number; lineText?: string } }>; message?: string };
      const first = e?.errors?.[0];
      report.findings.unshift({
        id: `esbuild-${file.path}-${first?.location?.line ?? 0}-${Math.random().toString(36).slice(2, 6)}`,
        filePath: file.path,
        line: first?.location?.line,
        column: first?.location?.column,
        category: 'syntax',
        severity: 'error',
        message: first?.text || toSafeErrorMessage(err, 'Syntax parse error'),
        suggestion: 'Fix the syntax error flagged by esbuild parser before running or shipping this file.',
        snippet: first?.location?.lineText?.slice(0, 140),
      });
    }
  }

  if (esbuildChecked > 0) {
    report.verificationTools.unshift({
      tool: 'esbuild.transform parser (JS/TS/JSX/TSX)',
      passed: esbuildErrors === 0,
      details: `Parsed ${esbuildChecked} JS/TS file(s); ${esbuildErrors} syntax failure(s).`,
    });
  }

  report.errorCount = report.findings.filter((f) => f.severity === 'error').length;
  report.warningCount = report.findings.filter((f) => f.severity === 'warning').length;
  report.ok = report.errorCount === 0;
  report.summary = report.ok
    ? `Verified clean across ${files.length} file(s)${report.warningCount > 0 ? ` (${report.warningCount} warning(s))` : ''}.`
    : `Found ${report.errorCount} blocking error(s) and ${report.warningCount} warning(s) across ${files.length} file(s).`;

  return report;
}

export function registerVexPlatformRoutes(app: Express, deps: VexPlatformDeps): void {
  const memoryPath = path.join(deps.dataDir, 'vex-project-memory.json');
  const diagnosticsPath = path.join(deps.dataDir, 'vex-diagnostics-events.json');
  const integrationsPath = path.join(deps.dataDir, 'vex-api-integrations.json');

  try {
    fs.mkdirSync(deps.dataDir, { recursive: true });
  } catch {}

  const recordServerDiagnostic = (input: {
    kind: DiagnosticEventKind;
    route: string;
    message?: string;
    statusCode?: number;
    latencyMs?: number;
    outputChars?: number;
    qualityFlags?: string[];
  }) => {
    try {
      const existing = deps.readJsonSafe<DiagnosticEvent[]>(diagnosticsPath, []);
      const evt: DiagnosticEvent = {
        id: `srv-diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: input.kind,
        route: input.route.slice(0, 80),
        message: input.message ? redactSecrets(input.message).slice(0, 240) : undefined,
        statusCode: input.statusCode,
        latencyMs: input.latencyMs,
        outputChars: input.outputChars,
        qualityFlags: input.qualityFlags,
        createdAt: new Date().toISOString(),
      };
      deps.writeJsonAtomic(diagnosticsPath, [evt, ...existing].slice(0, 300));
    } catch {}
  };

  // Safe HTTP security headers (compatible with sandboxed preview iframes)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // 1. Advanced Bug Detection (real esbuild + JSON.parse + static analyzer)
  app.post('/api/code/analyze', async (req: Request, res: Response) => {
    const started = Date.now();
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as { files?: unknown };
      const files = sanitizeInputFiles(body.files);
      if (files.length === 0) {
        res.status(400).json({ error: 'Provide at least one valid project file to analyze.' });
        return;
      }
      const report = await runDeepCodeAnalysis(files);
      recordServerDiagnostic({
        kind: 'bug_scan',
        route: '/api/code/analyze',
        latencyMs: Date.now() - started,
        message: report.summary,
      });
      res.json({ report });
    } catch (err) {
      recordServerDiagnostic({ kind: 'tool_failure', route: '/api/code/analyze', message: toSafeErrorMessage(err) });
      res.status(500).json({ error: toSafeErrorMessage(err, 'Bug analysis failed.') });
    }
  });

  // 2. Authorized Auto-Repair with real post-repair verification
  app.post('/api/code/repair', async (req: Request, res: Response) => {
    const started = Date.now();
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as {
        files?: unknown;
        authorized?: unknown;
        goal?: unknown;
      };
      if (body.authorized !== true) {
        res.status(403).json({
          error: 'Auto-repair requires explicit authorization. Confirm repair before modifying code.',
        });
        return;
      }
      if (!deps.hasApiKey()) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }
      if (!deps.checkRateLimit(req).allowed) {
        res.status(429).json({ error: 'Rate limit reached. Please wait a moment and try again.' });
        return;
      }
      const files = sanitizeInputFiles(body.files, 20);
      if (files.length === 0) {
        res.status(400).json({ error: 'Provide valid project files to repair.' });
        return;
      }

      const beforeReport = await runDeepCodeAnalysis(files);
      if (beforeReport.ok && beforeReport.warningCount === 0) {
        const result: CodeRepairResult = {
          ok: true,
          authorized: true,
          repaired: false,
          verified: true,
          fixedFiles: files,
          changes: ['No blocking errors or warnings detected; files left unchanged.'],
          attemptsUsed: 0,
          beforeReport,
          afterReport: beforeReport,
          verificationLog: beforeReport.verificationTools.map((t) => `${t.passed ? 'PASS' : 'FAIL'}: ${t.tool} — ${t.details}`),
          statusMessage: 'Verified clean — no repair required.',
        };
        res.json({ result });
        return;
      }

      let workingFiles = files;
      let afterReport = beforeReport;
      let changes: string[] = [];
      let attemptsUsed = 0;
      const verificationLog: string[] = [];
      const goal = typeof body.goal === 'string' ? body.goal.slice(0, 600) : '';

      for (let attempt = 1; attempt <= 2; attempt++) {
        attemptsUsed = attempt;
        const issueList = afterReport.findings
          .slice(0, 25)
          .map((f) => `[${f.severity}] ${f.filePath}${f.line ? `:${f.line}` : ''} (${f.category}): ${f.message}`)
          .join('\n');

        const fileBundle = workingFiles
          .map((f) => `--- FILE: ${f.path} ---\n${f.content}`)
          .join('\n\n');

        const prompt = `You are VEX AI Bug Repair Engine. Fix ALL reported bugs while preserving intended functionality.
${goal ? `User goal: ${goal}\n` : ''}
Detected issues:
${issueList}

Return STRICT JSON inside \`\`\`json ... \`\`\`:
{
  "changes": ["short description of fix 1", "..."],
  "files": [{ "path": "exact/path.ext", "content": "COMPLETE repaired file content" }]
}

Project files:
${fileBundle}`;

        const aiRes = await deps.ai.models.generateContent({
          model: deps.modelId,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: { temperature: 0.15, maxOutputTokens: 8192 },
        });
        const rawText = aiRes.text?.trim() ?? '';
        const match = rawText.match(/```json\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);
        const parsed = sanitizeJsonValue(
          JSON.parse((match ? match[1] : rawText).trim())
        ) as { changes?: unknown; files?: unknown };
        const candidateFiles = sanitizeInputFiles(parsed.files, 20);
        if (candidateFiles.length === 0) {
          verificationLog.push(`Attempt ${attempt}: AI returned no valid repaired files.`);
          continue;
        }
        workingFiles = candidateFiles;
        changes = Array.isArray(parsed.changes)
          ? parsed.changes.filter((c): c is string => typeof c === 'string').slice(0, 20)
          : ['Applied automated fixes.'];

        afterReport = await runDeepCodeAnalysis(workingFiles);
        verificationLog.push(
          `Attempt ${attempt}: ${afterReport.ok ? 'VERIFIED PASS' : 'FAILED'} — ${afterReport.summary}`
        );
        if (afterReport.ok) break;
      }

      const verified = afterReport.ok;
      recordServerDiagnostic({
        kind: verified ? 'bug_repair_verified' : 'bug_repair_unverified',
        route: '/api/code/repair',
        latencyMs: Date.now() - started,
        message: afterReport.summary,
      });

      const result: CodeRepairResult = {
        ok: verified,
        authorized: true,
        repaired: true,
        verified,
        fixedFiles: workingFiles,
        changes,
        attemptsUsed,
        beforeReport,
        afterReport,
        verificationLog,
        statusMessage: verified
          ? `Repair verified after ${attemptsUsed} attempt(s): ${afterReport.summary}`
          : `NOT verified clean after ${attemptsUsed} attempt(s): ${afterReport.errorCount} error(s) remain. Review manually before using.`,
      };
      res.json({ result });
    } catch (err) {
      recordServerDiagnostic({ kind: 'tool_failure', route: '/api/code/repair', message: toSafeErrorMessage(err) });
      res.status(500).json({ error: toSafeErrorMessage(err, 'Automated repair failed.') });
    }
  });

  // 3. Intelligent Code Refactoring Engine (with verification + client keeps original backup)
  app.post('/api/code/refactor', async (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as { files?: unknown; focus?: unknown };
      if (!deps.hasApiKey()) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }
      if (!deps.checkRateLimit(req).allowed) {
        res.status(429).json({ error: 'Rate limit reached. Please wait a moment and try again.' });
        return;
      }
      const files = sanitizeInputFiles(body.files, 16);
      if (files.length === 0) {
        res.status(400).json({ error: 'Provide at least one project file to refactor.' });
        return;
      }
      const focus = typeof body.focus === 'string' && body.focus.trim()
        ? body.focus.trim().slice(0, 400)
        : 'readability, organization, maintainability, and performance without changing intended functionality';

      const bundle = files.map((f) => `--- FILE: ${f.path} ---\n${f.content}`).join('\n\n');
      const aiRes = await deps.ai.models.generateContent({
        model: deps.modelId,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are VEX AI Code Refactoring Engine. Improve ${focus}. Preserve exact behavior and public APIs. Do NOT introduce placeholders or drop features.
Return STRICT JSON inside \`\`\`json ... \`\`\`:
{
  "changes": ["clear bullet describing each improvement"],
  "files": [{ "path": "exact/path.ext", "content": "COMPLETE refactored file" }]
}

Files:
${bundle}`,
              },
            ],
          },
        ],
        config: { temperature: 0.25, maxOutputTokens: 8192 },
      });

      const rawText = aiRes.text?.trim() ?? '';
      const match = rawText.match(/```json\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);
      const parsed = sanitizeJsonValue(JSON.parse((match ? match[1] : rawText).trim())) as {
        changes?: unknown;
        files?: unknown;
      };
      const refactoredFiles = sanitizeInputFiles(parsed.files, 16);
      if (refactoredFiles.length === 0) {
        res.status(502).json({ error: 'Refactoring engine returned no valid files.' });
        return;
      }
      const verificationReport = await runDeepCodeAnalysis(refactoredFiles);
      res.json({
        originalFiles: files,
        refactoredFiles,
        changes: Array.isArray(parsed.changes)
          ? parsed.changes.filter((c): c is string => typeof c === 'string').slice(0, 20)
          : ['Refactored code structure and readability.'],
        verified: verificationReport.ok,
        verificationReport,
      });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Code refactoring failed.') });
    }
  });

  // 4. Intelligent Error Explanation System (distinguishes verified cause vs hypotheses)
  app.post('/api/errors/explain', async (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as {
        errorText?: unknown;
        code?: unknown;
        filePath?: unknown;
      };
      const errorText = typeof body.errorText === 'string' ? redactSecrets(body.errorText).slice(0, 4000) : '';
      const code = typeof body.code === 'string' ? body.code.slice(0, 25000) : '';
      const filePath = typeof body.filePath === 'string' ? body.filePath.slice(0, 120) : 'snippet.js';
      if (!errorText && !code) {
        res.status(400).json({ error: 'Paste an error message or source code first.' });
        return;
      }

      const verifiedFindings = code ? (await runDeepCodeAnalysis([{ path: filePath, content: code }])).findings : [];
      if (!deps.hasApiKey()) {
        res.json({
          explanation: {
            verifiedCauses: verifiedFindings.map((f) => `${f.filePath}${f.line ? `:${f.line}` : ''}: ${f.message}`),
            hypotheses: errorText ? ['AI deep explanation unavailable (GEMINI_API_KEY missing).'] : [],
            plainExplanation: verifiedFindings[0]?.suggestion || 'Review the error message and verified syntax findings.',
            solutions: verifiedFindings.map((f) => f.suggestion),
            correctedCode: null,
          },
        });
        return;
      }

      const aiRes = await deps.ai.models.generateContent({
        model: deps.modelId,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are VEX AI Error Explanation System. Clearly distinguish VERIFIED causes (confirmed by static parser findings below) from unverified LIKELY HYPOTHESES.
Return STRICT JSON inside \`\`\`json ... \`\`\`:
{
  "verifiedCauses": ["only causes actually confirmed by tool findings or explicit error syntax"],
  "hypotheses": ["possible unverified causes clearly phrased as hypotheses"],
  "plainExplanation": "clear plain-English explanation",
  "solutions": ["ordered actionable fix steps"],
  "correctedCode": "full corrected code string or null if not enough code provided"
}

Error message:
${errorText || '(none provided)'}

Tool-verified static findings:
${verifiedFindings.length > 0 ? verifiedFindings.map((f) => `- [${f.severity}] line ${f.line ?? '?'}: ${f.message}`).join('\n') : '(none)'}

Code (${filePath}):
${code || '(none provided)'}`,
              },
            ],
          },
        ],
        config: { temperature: 0.2, maxOutputTokens: 4096 },
      });
      const rawText = aiRes.text?.trim() ?? '';
      const match = rawText.match(/```json\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);
      const parsed = sanitizeJsonValue(JSON.parse((match ? match[1] : rawText).trim()));
      res.json({ explanation: parsed, verifiedFindings });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Error explanation failed.') });
    }
  });

  // 5. Automatic Documentation Generator (grounded strictly in actual project files)
  app.post('/api/docs/generate', async (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as {
        projectName?: unknown;
        files?: unknown;
        enrichWithAi?: unknown;
      };
      const projectName = typeof body.projectName === 'string' ? body.projectName.slice(0, 80) : 'Project';
      const files = sanitizeInputFiles(body.files, 40);
      if (files.length === 0) {
        res.status(400).json({ error: 'Provide project files to generate documentation.' });
        return;
      }
      const snapshot = buildProjectDocsSnapshot(projectName, files);
      let markdown = snapshot.markdownFallback;

      if (body.enrichWithAi === true && deps.hasApiKey() && deps.checkRateLimit(req).allowed) {
        const aiRes = await deps.ai.models.generateContent({
          model: deps.modelId,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Generate comprehensive developer documentation (README.md, Installation Guide, API Docs, Architecture/Code Explanations, Configuration, Project Structure) based STRICTLY on these real facts. Do NOT invent routes, dependencies, scripts, or files not listed.\n\nProject facts:\n${JSON.stringify(snapshot, null, 2)}`,
                },
              ],
            },
          ],
          config: { temperature: 0.25, maxOutputTokens: 4096 },
        });
        if (aiRes.text?.trim()) {
          markdown = aiRes.text.trim();
        }
      }

      res.json({ snapshot, markdown });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Documentation generation failed.') });
    }
  });

  // 6. Quality Assurance Engine (honest project completion report)
  app.post('/api/qa/verify', async (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as {
        projectName?: unknown;
        files?: unknown;
        requestedFiles?: unknown;
        requirements?: unknown;
      };
      const projectName = typeof body.projectName === 'string' ? body.projectName.slice(0, 80) : 'Project';
      const files = sanitizeInputFiles(body.files, 40);
      if (files.length === 0) {
        res.status(400).json({ error: 'Provide project files to verify.' });
        return;
      }
      const analysis = await runDeepCodeAnalysis(files);
      const report = runQualityAssuranceChecks({
        projectName,
        files,
        requestedFiles: Array.isArray(body.requestedFiles)
          ? body.requestedFiles.filter((x): x is string => typeof x === 'string')
          : undefined,
        requirements: Array.isArray(body.requirements)
          ? body.requirements.filter((x): x is string => typeof x === 'string')
          : undefined,
        existingReport: analysis,
      });
      res.json({ report, analysis });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'QA verification failed.') });
    }
  });

  // 7. Automated Testing Engine (real validation tests; skips runtime/browser tests honestly)
  app.post('/api/tests/run', async (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as { files?: unknown; projectName?: unknown };
      const files = sanitizeInputFiles(body.files, 40);
      if (files.length === 0) {
        res.status(400).json({ error: 'Provide project files to test.' });
        return;
      }
      const analysis = await runDeepCodeAnalysis(files);
      const testCases: Array<{ suite: 'unit' | 'integration' | 'validation' | 'browser'; name: string; status: 'passed' | 'failed' | 'skipped'; details: string }> = [];

      // Real validation tests
      for (const tool of analysis.verificationTools) {
        testCases.push({
          suite: 'validation',
          name: tool.tool,
          status: tool.passed ? 'passed' : 'failed',
          details: tool.details,
        });
      }
      // Integration: relative imports & dependency graph
      const importErrs = analysis.findings.filter((f) => f.category === 'broken_import' && f.severity === 'error');
      testCases.push({
        suite: 'integration',
        name: 'Relative import & local HTML reference integrity',
        status: importErrs.length === 0 ? 'passed' : 'failed',
        details: importErrs.length === 0 ? 'All checked relative references resolved.' : importErrs.map((e) => e.message).slice(0, 3).join(' | '),
      });
      const depErrs = analysis.findings.filter((f) => f.category === 'missing_dependency' && f.severity === 'error');
      testCases.push({
        suite: 'integration',
        name: 'Manifest dependency coverage',
        status: depErrs.length === 0 ? 'passed' : 'failed',
        details: depErrs.length === 0 ? 'No missing declared packages detected.' : depErrs.map((e) => e.message).slice(0, 3).join(' | '),
      });

      // Honest skipped tests for untrusted code execution / headless browser
      testCases.push({
        suite: 'unit',
        name: 'Runtime unit test execution',
        status: 'skipped',
        details: 'Skipped on server because untrusted generated code is never executed on the host.',
      });
      testCases.push({
        suite: 'browser',
        name: 'Headless browser DOM/E2E tests',
        status: 'skipped',
        details: 'Skipped in API context; preview HTML/JS apps interactively inside VEX sandboxed preview.',
      });

      res.json({
        projectName: typeof body.projectName === 'string' ? body.projectName.slice(0, 80) : 'Project',
        passed: testCases.filter((t) => t.status === 'passed').length,
        failed: testCases.filter((t) => t.status === 'failed').length,
        skipped: testCases.filter((t) => t.status === 'skipped').length,
        tests: testCases,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Test run failed.') });
    }
  });

  // 8. Secure Isolated Virtual Terminal (ZERO production host execution!)
  app.post('/api/terminal/exec', (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as {
        command?: unknown;
        files?: unknown;
        authorized?: unknown;
        projectName?: unknown;
      };
      const result = executeIsolatedProjectCommand({
        command: typeof body.command === 'string' ? body.command : '',
        files: sanitizeInputFiles(body.files, 60),
        authorized: body.authorized === true,
        projectName: typeof body.projectName === 'string' ? body.projectName.slice(0, 60) : 'project',
      });
      res.json({ result });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Terminal execution error.') });
    }
  });

  // 9. Multi-Agent Orchestrator (task limits + permission controls + conflict resolution)
  app.post('/api/agents/orchestrate', async (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as {
        prompt?: unknown;
        code?: unknown;
        permissions?: Partial<AgentPermissions>;
      };
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2500) : '';
      const code = typeof body.code === 'string' ? body.code.slice(0, 15000) : '';
      if (!prompt) {
        res.status(400).json({ error: 'Enter a task for the multi-agent team.' });
        return;
      }
      if (!deps.hasApiKey()) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }
      if (!deps.checkRateLimit(req).allowed) {
        res.status(429).json({ error: 'Rate limit reached. Please wait a moment and try again.' });
        return;
      }

      const permissions = clampAgentPermissions(body.permissions);
      const roles = selectDelegatedRoles(prompt, Boolean(code), permissions);
      const tasks: DelegatedAgentTask[] = [];
      let staticFindings = '';

      if (code && permissions.allowCodeAnalysis) {
        const analysis = await runDeepCodeAnalysis([{ path: 'input.ts', content: code }]);
        staticFindings = analysis.summary + (analysis.findings.length > 0 ? '\n' + analysis.findings.slice(0, 8).map((f) => `- [${f.severity}] ${f.message}`).join('\n') : '');
      }

      // Run delegated specialist tasks in bounded parallel
      const results = await Promise.all(
        roles.map(async (role: SpecialistAgentRole): Promise<DelegatedAgentTask> => {
          const t0 = Date.now();
          if (role === 'researcher' && !permissions.allowResearchNotes) {
            return {
              id: `agt-${role}-${t0}`,
              role,
              title: AGENT_ROLE_META[role].label,
              instruction: AGENT_ROLE_META[role].purpose,
              status: 'blocked_permission',
              output: 'Blocked by permission setting (allowResearchNotes is off).',
              durationMs: 0,
            };
          }
          try {
            const aiRes = await deps.ai.models.generateContent({
              model: deps.modelId,
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `You are the VEX AI ${AGENT_ROLE_META[role].label} specialist agent. Role: ${AGENT_ROLE_META[role].purpose}
Be concise (max 140 words), concrete, and honest about unknowns.
Task: ${prompt}
${role === 'debugger' && staticFindings ? `Tool-verified static findings:\n${staticFindings}` : ''}
${code ? `Attached code:\n${code.slice(0, 6000)}` : ''}`,
                    },
                  ],
                },
              ],
              config: { temperature: 0.3, maxOutputTokens: 450 },
            });
            return {
              id: `agt-${role}-${t0}`,
              role,
              title: AGENT_ROLE_META[role].label,
              instruction: AGENT_ROLE_META[role].purpose,
              status: 'completed',
              output: aiRes.text?.trim() || 'No output produced.',
              durationMs: Date.now() - t0,
            };
          } catch (err) {
            return {
              id: `agt-${role}-${t0}`,
              role,
              title: AGENT_ROLE_META[role].label,
              instruction: AGENT_ROLE_META[role].purpose,
              status: 'failed',
              output: toSafeErrorMessage(err, 'Specialist task failed.'),
              durationMs: Date.now() - t0,
            };
          }
        })
      );
      tasks.push(...results);

      const completed = tasks.filter((t) => t.status === 'completed');
      const synthPrompt = `You are the main VEX AI orchestrator. Combine the specialist agent outputs into ONE crisp, organized final response. Resolve any conflicting recommendations explicitly and include a brief "Conflicts Resolved" note if any differed. Preserve user intent. Do not claim tests passed unless verified by tool findings.

User request: ${prompt}
${staticFindings ? `Tool findings: ${staticFindings}\n` : ''}
Agent outputs:
${completed.map((t) => `### ${t.title}\n${t.output}`).join('\n\n')}

Return STRICT JSON inside \`\`\`json ... \`\`\`:
{
  "conflicts": [{ "topic": "...", "resolution": "..." }],
  "finalResponse": "clean Markdown unified response"
}`;

      const synthRes = await deps.ai.models.generateContent({
        model: deps.modelId,
        contents: [{ role: 'user', parts: [{ text: synthPrompt }] }],
        config: { temperature: 0.25, maxOutputTokens: 2048 },
      });
      const rawSynth = synthRes.text?.trim() ?? '';
      const match = rawSynth.match(/```json\s*([\s\S]*?)\s*```/i) || rawSynth.match(/```\s*([\s\S]*?)\s*```/i);
      let finalResponse = rawSynth;
      const conflictsResolved: MultiAgentConflict[] = [];
      try {
        const parsed = sanitizeJsonValue(JSON.parse((match ? match[1] : rawSynth).trim())) as {
          finalResponse?: unknown;
          conflicts?: Array<{ topic?: unknown; resolution?: unknown }>;
        };
        if (typeof parsed.finalResponse === 'string') finalResponse = parsed.finalResponse;
        if (Array.isArray(parsed.conflicts)) {
          for (const c of parsed.conflicts.slice(0, 5)) {
            if (typeof c?.topic === 'string' && typeof c?.resolution === 'string') {
              conflictsResolved.push({ topic: c.topic, positions: [], resolution: c.resolution });
            }
          }
        }
      } catch {
        // Fallback to raw text cleanly
      }

      res.json({
        result: {
          ok: true,
          prompt,
          tasks,
          conflictsResolved,
          finalResponse,
          limitsApplied: {
            maxDelegatedTasks: permissions.maxDelegatedTasks,
            tasksExecuted: completed.length,
            tasksSkipped: tasks.filter((t) => t.status !== 'completed').length,
          },
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Multi-agent orchestration failed.') });
    }
  });

  // 10. Persistent Project Memory API
  app.get('/api/projects/memory', (_req: Request, res: Response) => {
    const projects = deps.readJsonSafe<ProjectMemoryRecord[]>(memoryPath, []);
    res.json({ projects });
  });

  app.post('/api/projects/memory', (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as Partial<ProjectMemoryRecord>;
      if (!body.id || !body.name) {
        res.status(400).json({ error: 'Project id and name are required.' });
        return;
      }
      const existing = deps.readJsonSafe<ProjectMemoryRecord[]>(memoryPath, []);
      const record: ProjectMemoryRecord = {
        id: String(body.id).slice(0, 80),
        name: String(body.name).slice(0, 80),
        summary: String(body.summary ?? '').slice(0, 800),
        requirements: Array.isArray(body.requirements) ? body.requirements.slice(0, 30).map(String) : [],
        languages: Array.isArray(body.languages) ? body.languages.slice(0, 20).map(String) : [],
        folderStructure: Array.isArray(body.folderStructure) ? body.folderStructure.slice(0, 60).map(String) : [],
        decisions: Array.isArray(body.decisions) ? body.decisions.slice(0, 30) : [],
        tasks: Array.isArray(body.tasks) ? body.tasks.slice(0, 40) : [],
        autoInject: body.autoInject !== false,
        createdAt: typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastResumedAt: typeof body.lastResumedAt === 'string' ? body.lastResumedAt : undefined,
      };
      const idx = existing.findIndex((p) => p.id === record.id);
      const next = idx >= 0 ? existing.map((p, i) => (i === idx ? record : p)) : [record, ...existing].slice(0, 40);
      deps.writeJsonAtomic(memoryPath, next);
      res.json({ project: record, projects: next });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Could not save project memory.') });
    }
  });

  app.delete('/api/projects/memory/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const existing = deps.readJsonSafe<ProjectMemoryRecord[]>(memoryPath, []);
    const next = existing.filter((p) => p.id !== id);
    deps.writeJsonAtomic(memoryPath, next);
    res.json({ ok: true, projects: next });
  });

  // 11. Read-Only Performance Diagnostics API (never modifies code or system instructions!)
  app.get('/api/diagnostics/report', (_req: Request, res: Response) => {
    const events = deps.readJsonSafe<DiagnosticEvent[]>(diagnosticsPath, []);
    res.json({ report: buildDiagnosticReportFromEvents(events), readOnlyNotice: READ_ONLY_DIAGNOSTICS_NOTICE });
  });

  app.post('/api/diagnostics/event', (req: Request, res: Response) => {
    const body = sanitizeJsonValue(req.body ?? {}) as Partial<DiagnosticEvent>;
    if (!body.kind || !body.route) {
      res.status(400).json({ error: 'kind and route are required.' });
      return;
    }
    recordServerDiagnostic({
      kind: body.kind,
      route: String(body.route),
      message: typeof body.message === 'string' ? body.message : undefined,
      statusCode: typeof body.statusCode === 'number' ? body.statusCode : undefined,
      latencyMs: typeof body.latencyMs === 'number' ? body.latencyMs : undefined,
      outputChars: typeof body.outputChars === 'number' ? body.outputChars : undefined,
      qualityFlags: Array.isArray(body.qualityFlags) ? body.qualityFlags.map(String) : undefined,
    });
    res.json({ ok: true });
  });

  app.post('/api/diagnostics/reset', (req: Request, res: Response) => {
    const body = sanitizeJsonValue(req.body ?? {}) as { confirm?: unknown };
    if (body.confirm !== true) {
      res.status(400).json({ error: 'Confirm reset before clearing diagnostics history.' });
      return;
    }
    deps.writeJsonAtomic(diagnosticsPath, []);
    res.json({ ok: true });
  });

  // 12. Server-Side API Integration Manager (SSRF-protected, secrets masked)
  app.get('/api/integrations', (_req: Request, res: Response) => {
    const list = deps.readJsonSafe<StoredApiIntegration[]>(integrationsPath, []);
    res.json({
      integrations: list.map(({ secretValue: _hidden, ...pub }) => pub),
    });
  });

  app.post('/api/integrations', (req: Request, res: Response) => {
    try {
      const body = sanitizeJsonValue(req.body ?? {}) as {
        name?: unknown;
        baseUrl?: unknown;
        authType?: unknown;
        headerName?: unknown;
        secret?: unknown;
      };
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
      const baseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim().slice(0, 300) : '';
      if (!name || !baseUrl || isBlockedPrivateHost(baseUrl)) {
        res.status(400).json({ error: 'Provide a valid public HTTPS/HTTP base URL (private/localhost hosts are blocked).' });
        return;
      }
      const authType = body.authType === 'bearer' || body.authType === 'header' ? body.authType : 'none';
      const secretValue = typeof body.secret === 'string' && body.secret.trim() ? body.secret.trim().slice(0, 400) : undefined;
      const item: StoredApiIntegration = {
        id: `int-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        baseUrl,
        authType,
        headerName: typeof body.headerName === 'string' ? body.headerName.trim().slice(0, 60) : undefined,
        secretValue,
        maskedSecret: maskSecret(secretValue),
        createdAt: new Date().toISOString(),
      };
      const existing = deps.readJsonSafe<StoredApiIntegration[]>(integrationsPath, []);
      const next = [item, ...existing].slice(0, 30);
      deps.writeJsonAtomic(integrationsPath, next);
      const { secretValue: _hidden, ...pub } = item;
      res.json({ integration: pub });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Could not save integration.') });
    }
  });

  app.post('/api/integrations/:id/test', async (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const list = deps.readJsonSafe<StoredApiIntegration[]>(integrationsPath, []);
    const item = list.find((x) => x.id === id);
    if (!item) {
      res.status(404).json({ error: 'Integration not found.' });
      return;
    }
    if (isBlockedPrivateHost(item.baseUrl)) {
      res.status(400).json({ error: 'Blocked private or invalid URL.' });
      return;
    }
    const t0 = Date.now();
    try {
      const headers: Record<string, string> = { Accept: 'application/json, text/plain, */*' };
      if (item.authType === 'bearer' && item.secretValue) headers.Authorization = `Bearer ${item.secretValue}`;
      if (item.authType === 'header' && item.headerName && item.secretValue) headers[item.headerName] = item.secretValue;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      try {
        const resp = await fetch(item.baseUrl, { method: 'GET', headers, signal: controller.signal });
        const preview = redactSecrets(await resp.text()).slice(0, 500);
        item.lastTestStatus = resp.status;
        item.lastTestOk = resp.ok;
        item.lastTestLatencyMs = Date.now() - t0;
        item.lastTestError = resp.ok ? undefined : `HTTP ${resp.status}`;
        item.lastTestedAt = new Date().toISOString();
        deps.writeJsonAtomic(integrationsPath, list);
        res.json({ ok: resp.ok, status: resp.status, latencyMs: item.lastTestLatencyMs, preview });
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (err) {
      item.lastTestOk = false;
      item.lastTestLatencyMs = Date.now() - t0;
      item.lastTestError = toSafeErrorMessage(err, 'Connection failed');
      item.lastTestedAt = new Date().toISOString();
      deps.writeJsonAtomic(integrationsPath, list);
      res.status(502).json({ ok: false, error: item.lastTestError, latencyMs: item.lastTestLatencyMs });
    }
  });

  app.delete('/api/integrations/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const list = deps.readJsonSafe<StoredApiIntegration[]>(integrationsPath, []);
    const next = list.filter((x) => x.id !== id);
    deps.writeJsonAtomic(integrationsPath, next);
    res.json({ ok: true });
  });

  // 13. GitHub Workflows Proxy (token stays strictly server-side; confirmWrite required for mutations)
  const getGithubToken = () => process.env.GITHUB_TOKEN?.trim() || '';
  const safeRepoSegment = (s: string) => /^[A-Za-z0-9._-]+$/.test(s);

  app.get('/api/github/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean(getGithubToken()),
      note: getGithubToken()
        ? 'GitHub token is configured server-side (never exposed to browser).'
        : 'Set GITHUB_TOKEN on the server to connect live GitHub repositories.',
    });
  });

  app.get('/api/github/repos/:owner/:repo/tree', async (req: Request, res: Response) => {
    const token = getGithubToken();
    if (!token) {
      res.status(503).json({ error: 'GITHUB_TOKEN is not configured on the server.' });
      return;
    }
    const { owner, repo } = req.params;
    const branch = typeof req.query.branch === 'string' && /^[A-Za-z0-9._\-/]+$/.test(req.query.branch) ? req.query.branch : 'main';
    if (!safeRepoSegment(owner) || !safeRepoSegment(repo)) {
      res.status(400).json({ error: 'Invalid repository owner or name.' });
      return;
    }
    try {
      const ghRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'vex-ai' },
      });
      const data = await ghRes.json();
      if (!ghRes.ok) {
        res.status(ghRes.status).json({ error: toSafeErrorMessage((data as { message?: string })?.message || 'GitHub API error') });
        return;
      }
      const tree = Array.isArray((data as { tree?: unknown[] }).tree)
        ? (data as { tree: Array<{ path?: string; type?: string; size?: number }> }).tree.slice(0, 300)
        : [];
      res.json({ owner, repo, branch, tree });
    } catch (err) {
      res.status(502).json({ error: toSafeErrorMessage(err, 'Could not fetch repository tree.') });
    }
  });

  app.post('/api/github/repos/:owner/:repo/branch', async (req: Request, res: Response) => {
    const body = sanitizeJsonValue(req.body ?? {}) as { branchName?: unknown; fromBranch?: unknown; confirmWrite?: unknown };
    if (body.confirmWrite !== true) {
      res.status(403).json({ error: 'Confirmation required before creating a GitHub branch.' });
      return;
    }
    const token = getGithubToken();
    if (!token) {
      res.status(503).json({ error: 'GITHUB_TOKEN is not configured on the server.' });
      return;
    }
    const { owner, repo } = req.params;
    const branchName = typeof body.branchName === 'string' ? body.branchName.trim() : '';
    const fromBranch = typeof body.fromBranch === 'string' ? body.fromBranch.trim() : 'main';
    if (!safeRepoSegment(owner) || !safeRepoSegment(repo) || !/^[A-Za-z0-9._\-/]+$/.test(branchName)) {
      res.status(400).json({ error: 'Invalid repository or branch name.' });
      return;
    }
    try {
      const refRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(fromBranch)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'vex-ai' },
      });
      const refData = (await refRes.json()) as { object?: { sha?: string }; message?: string };
      if (!refRes.ok || !refData?.object?.sha) {
        res.status(refRes.status).json({ error: toSafeErrorMessage(refData?.message || 'Base branch not found.') });
        return;
      }
      const createRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'vex-ai' },
        body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: refData.object.sha }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) {
        res.status(createRes.status).json({ error: toSafeErrorMessage((createData as { message?: string })?.message || 'Could not create branch.') });
        return;
      }
      res.json({ ok: true, branchName, fromBranch });
    } catch (err) {
      res.status(502).json({ error: toSafeErrorMessage(err, 'GitHub branch creation failed.') });
    }
  });

  app.post('/api/github/repos/:owner/:repo/pr', async (req: Request, res: Response) => {
    const body = sanitizeJsonValue(req.body ?? {}) as { title?: unknown; body?: unknown; head?: unknown; base?: unknown; confirmWrite?: unknown };
    if (body.confirmWrite !== true) {
      res.status(403).json({ error: 'Confirmation required before opening a GitHub pull request.' });
      return;
    }
    const token = getGithubToken();
    if (!token) {
      res.status(503).json({ error: 'GITHUB_TOKEN is not configured on the server.' });
      return;
    }
    const { owner, repo } = req.params;
    if (!safeRepoSegment(owner) || !safeRepoSegment(repo) || typeof body.title !== 'string' || typeof body.head !== 'string') {
      res.status(400).json({ error: 'Valid repository, title, and head branch are required.' });
      return;
    }
    try {
      const ghRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'vex-ai' },
        body: JSON.stringify({
          title: body.title.slice(0, 140),
          body: typeof body.body === 'string' ? body.body.slice(0, 4000) : '',
          head: body.head.trim(),
          base: typeof body.base === 'string' ? body.base.trim() : 'main',
        }),
      });
      const data = (await ghRes.json()) as { html_url?: string; number?: number; message?: string };
      if (!ghRes.ok) {
        res.status(ghRes.status).json({ error: toSafeErrorMessage(data?.message || 'Could not create pull request.') });
        return;
      }
      res.json({ ok: true, url: data.html_url, number: data.number });
    } catch (err) {
      res.status(502).json({ error: toSafeErrorMessage(err, 'GitHub PR creation failed.') });
    }
  });

  // 14. Smart Session Management Persistence (strict sessionId isolation & dedup)
  const sessionsStorePath = path.join(deps.dataDir, 'vex-sessions-store.json');
  const validSessionId = (s: string) => /^[A-Za-z0-9._\-]{4,100}$/.test(s);

  interface StoredSessionRecord {
    id: string;
    title: string;
    titleLocked?: boolean;
    isTemporaryTitle?: boolean;
    memory?: unknown;
    messages: Array<{ id: string; role: string; content: string; timestamp?: string }>;
    dateGroup?: string;
    createdAt?: string;
    updatedAt: string;
  }

  const dedupMsgs = (msgs: unknown): StoredSessionRecord['messages'] => {
    if (!Array.isArray(msgs)) return [];
    const seen = new Set<string>();
    const out: StoredSessionRecord['messages'] = [];
    for (const m of msgs.slice(-200)) {
      const obj = m as { id?: unknown; role?: unknown; content?: unknown; timestamp?: unknown };
      if (typeof obj?.id !== 'string' || !obj.id || seen.has(obj.id)) continue;
      if (obj.role !== 'user' && obj.role !== 'assistant') continue;
      if (typeof obj.content !== 'string') continue;
      seen.add(obj.id);
      out.push({
        id: obj.id.slice(0, 120),
        role: obj.role,
        content: obj.content.slice(0, 60_000),
        timestamp: typeof obj.timestamp === 'string' ? obj.timestamp.slice(0, 40) : undefined,
      });
    }
    return out;
  };

  app.get('/api/sessions', (_req: Request, res: Response) => {
    const map = deps.readJsonSafe<Record<string, StoredSessionRecord>>(sessionsStorePath, {});
    const sessions = Object.values(map).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    res.json({ sessions });
  });

  app.get('/api/sessions/:sessionId', (req: Request, res: Response) => {
    const id = String(req.params.sessionId || '');
    if (!validSessionId(id)) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const map = deps.readJsonSafe<Record<string, StoredSessionRecord>>(sessionsStorePath, {});
    const session = map[id];
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json({ session });
  });

  app.put('/api/sessions/:sessionId', (req: Request, res: Response) => {
    try {
      const id = String(req.params.sessionId || '');
      if (!validSessionId(id)) {
        res.status(400).json({ error: 'Invalid session ID.' });
        return;
      }
      const body = sanitizeJsonValue(req.body ?? {}) as Partial<StoredSessionRecord>;
      const map = deps.readJsonSafe<Record<string, StoredSessionRecord>>(sessionsStorePath, {});
      const prev = map[id];
      const titleLocked = body.titleLocked === true || prev?.titleLocked === true;
      const resolvedTitle = prev?.titleLocked && body.titleLocked !== true
        ? prev.title
        : typeof body.title === 'string' && body.title.trim()
        ? body.title.trim().slice(0, 80)
        : prev?.title || 'New conversation';

      const record: StoredSessionRecord = {
        id,
        title: resolvedTitle,
        titleLocked,
        isTemporaryTitle: titleLocked ? false : Boolean(body.isTemporaryTitle),
        memory: body.memory ?? prev?.memory,
        messages: dedupMsgs(body.messages),
        dateGroup: typeof body.dateGroup === 'string' ? body.dateGroup : prev?.dateGroup || 'Today',
        createdAt: prev?.createdAt || (typeof body.createdAt === 'string' ? body.createdAt : new Date().toISOString()),
        updatedAt: new Date().toISOString(),
      };
      map[id] = record;
      // Keep most recent 80 sessions bounded cleanly
      const entries = Object.entries(map).sort((a, b) => (b[1].updatedAt || '').localeCompare(a[1].updatedAt || '')).slice(0, 80);
      deps.writeJsonAtomic(sessionsStorePath, Object.fromEntries(entries));
      res.json({ ok: true, session: record });
    } catch (err) {
      res.status(500).json({ error: toSafeErrorMessage(err, 'Could not persist session.') });
    }
  });

  app.patch('/api/sessions/:sessionId/rename', (req: Request, res: Response) => {
    const id = String(req.params.sessionId || '');
    const body = sanitizeJsonValue(req.body ?? {}) as { title?: unknown };
    const nextTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 80) : '';
    if (!validSessionId(id) || !nextTitle) {
      res.status(400).json({ error: 'Valid session ID and non-empty title are required.' });
      return;
    }
    const map = deps.readJsonSafe<Record<string, StoredSessionRecord>>(sessionsStorePath, {});
    const prev = map[id] ?? {
      id,
      title: nextTitle,
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    map[id] = {
      ...prev,
      title: nextTitle,
      titleLocked: true,
      isTemporaryTitle: false,
      updatedAt: new Date().toISOString(),
    };
    deps.writeJsonAtomic(sessionsStorePath, map);
    res.json({ ok: true, session: map[id] });
  });

  app.delete('/api/sessions/:sessionId', (req: Request, res: Response) => {
    const id = String(req.params.sessionId || '');
    if (!validSessionId(id)) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const map = deps.readJsonSafe<Record<string, StoredSessionRecord>>(sessionsStorePath, {});
    delete map[id];
    deps.writeJsonAtomic(sessionsStorePath, map);
    res.json({ ok: true });
  });
}
