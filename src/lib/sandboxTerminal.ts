import type { CodeAnalysisFileInput } from '../types/bugDetector.ts';
import { analyzeProjectCode } from './codeBugAnalyzer.ts';
import { buildProjectDocsSnapshot } from './docsSnapshotBuilder.ts';
import { runQualityAssuranceChecks } from './qaEngine.ts';
import { validateSafeRelativePath } from './securityUtils.ts';

export interface SandboxTerminalResult {
  ok: boolean;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  isolated: true;
  blockedReason?: string;
}

const ALLOWED_COMMANDS = new Set([
  'help',
  'pwd',
  'ls',
  'tree',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'find',
  'echo',
  'check',
  'qa',
  'docs',
  'clear',
]);

const FORBIDDEN_METACHAR_RX = /[;&|`$<>\\]/;
const MAX_OUTPUT_CHARS = 16_000;
const EXEC_TIMEOUT_MS = 5_000;

function clampOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n... [Output truncated at ${MAX_OUTPUT_CHARS} chars]`;
}

/**
 * Validates and executes a safe allowlisted development command STRICTLY inside
 * an isolated in-memory virtual workspace built from the provided project files.
 * NEVER spawns a shell or executes commands on the production host!
 */
export function executeIsolatedProjectCommand(input: {
  command: string;
  files: CodeAnalysisFileInput[];
  authorized: boolean;
  projectName?: string;
}): SandboxTerminalResult {
  const started = Date.now();
  const raw = (input.command || '').trim();

  if (!input.authorized) {
    return {
      ok: false,
      command: raw,
      stdout: '',
      stderr: 'Permission denied: enable terminal authorization before running commands.',
      exitCode: 126,
      durationMs: Date.now() - started,
      isolated: true,
      blockedReason: 'unauthorized',
    };
  }

  if (!raw || raw.length > 240) {
    return {
      ok: false,
      command: raw,
      stdout: '',
      stderr: 'Command must be between 1 and 240 characters.',
      exitCode: 2,
      durationMs: Date.now() - started,
      isolated: true,
      blockedReason: 'invalid_length',
    };
  }

  if (FORBIDDEN_METACHAR_RX.test(raw)) {
    return {
      ok: false,
      command: raw,
      stdout: '',
      stderr: 'Blocked shell metacharacters (;, &, |, `, $, <, >, \\). Run one simple allowlisted command at a time.',
      exitCode: 126,
      durationMs: Date.now() - started,
      isolated: true,
      blockedReason: 'forbidden_metachar',
    };
  }

  const tokens = raw.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)?.map((t) => t.replace(/^['"]|['"]$/g, '')) ?? [];
  const cmd = (tokens[0] || '').toLowerCase();
  const args = tokens.slice(1);

  if (!ALLOWED_COMMANDS.has(cmd)) {
    return {
      ok: false,
      command: raw,
      stdout: '',
      stderr: `Command "${cmd}" is blocked in the isolated sandbox. Allowed: ${Array.from(ALLOWED_COMMANDS).join(', ')}`,
      exitCode: 127,
      durationMs: Date.now() - started,
      isolated: true,
      blockedReason: 'command_not_allowlisted',
    };
  }

  const safeFiles = input.files
    .filter((f) => f && typeof f.path === 'string' && typeof f.content === 'string')
    .slice(0, 100);
  const fileMap = new Map(
    safeFiles
      .map((f) => [validateSafeRelativePath(f.path), f.content] as const)
      .filter(([check]) => check.ok)
      .map(([check, content]) => [check.path, content])
  );

  // Guard timeout conceptually (all ops here are bounded synchronous memory scans)
  if (Date.now() - started > EXEC_TIMEOUT_MS) {
    return {
      ok: false,
      command: raw,
      stdout: '',
      stderr: 'Execution timed out.',
      exitCode: 124,
      durationMs: Date.now() - started,
      isolated: true,
      blockedReason: 'timeout',
    };
  }

  let stdout = '';
  let stderr = '';
  let exitCode = 0;

  if (cmd === 'help') {
    stdout = [
      'VEX Isolated Virtual Terminal (zero production host access)',
      'Commands:',
      '  help                 Show available commands',
      '  pwd                  Print virtual project root',
      '  ls [folder]          List project files',
      '  tree                 Show full virtual project tree',
      '  cat <file>           Display file contents',
      '  head <file> [n]      Show first N lines (default 20)',
      '  tail <file> [n]      Show last N lines (default 20)',
      '  wc <file>            Count lines, words, and bytes',
      '  grep <term>          Search text across project files',
      '  find <pattern>       Find file paths matching substring',
      '  echo <text>          Print safe text',
      '  check                Run static bug detector on project files',
      '  qa                   Generate Quality Assurance report summary',
      '  docs                 Generate grounded README summary',
    ].join('\n');
  } else if (cmd === 'pwd') {
    stdout = `/sandbox/${(input.projectName || 'project').replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  } else if (cmd === 'echo') {
    stdout = args.join(' ');
  } else if (cmd === 'ls' || cmd === 'tree') {
    const prefix = args[0] ? args[0].replace(/^\/+|\/+$/g, '') : '';
    const keys = Array.from(fileMap.keys()).sort();
    const filtered = prefix ? keys.filter((k) => k === prefix || k.startsWith(`${prefix}/`)) : keys;
    stdout = filtered.length > 0 ? filtered.join('\n') : '(no files in virtual workspace)';
  } else if (cmd === 'find') {
    const needle = (args[0] || '').toLowerCase();
    const matches = Array.from(fileMap.keys()).sort().filter((k) => k.toLowerCase().includes(needle));
    stdout = matches.length > 0 ? matches.join('\n') : `No files matching "${needle}".`;
  } else if (cmd === 'cat' || cmd === 'head' || cmd === 'tail' || cmd === 'wc') {
    const target = args[0] || '';
    const safeCheck = validateSafeRelativePath(target);
    if (!safeCheck.ok) {
      stderr = safeCheck.error || 'Invalid file path.';
      exitCode = 1;
    } else if (!fileMap.has(safeCheck.path)) {
      stderr = `File not found in virtual workspace: ${safeCheck.path}`;
      exitCode = 1;
    } else {
      const content = fileMap.get(safeCheck.path)!;
      const lines = content.split('\n');
      if (cmd === 'cat') stdout = content;
      else if (cmd === 'head') stdout = lines.slice(0, Math.min(200, Math.max(1, Number(args[1]) || 20))).join('\n');
      else if (cmd === 'tail') stdout = lines.slice(-Math.min(200, Math.max(1, Number(args[1]) || 20))).join('\n');
      else {
        const words = content.trim() ? content.trim().split(/\s+/).length : 0;
        stdout = `${lines.length} lines  ${words} words  ${content.length} chars  ${safeCheck.path}`;
      }
    }
  } else if (cmd === 'grep') {
    const needle = args.join(' ');
    if (!needle) {
      stderr = 'Usage: grep <search term>';
      exitCode = 1;
    } else {
      const needleLower = needle.toLowerCase();
      const hits: string[] = [];
      for (const [path, content] of fileMap.entries()) {
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(needleLower)) {
            hits.push(`${path}:${i + 1}: ${lines[i].trim()}`);
            if (hits.length >= 80) break;
          }
        }
        if (hits.length >= 80) break;
      }
      stdout = hits.length > 0 ? hits.join('\n') : `No matches for "${needle}".`;
    }
  } else if (cmd === 'check') {
    const report = analyzeProjectCode(safeFiles);
    stdout = [
      report.summary,
      ...report.findings.slice(0, 20).map((f) => `[${f.severity.toUpperCase()}] ${f.filePath}${f.line ? `:${f.line}` : ''} (${f.category}) - ${f.message}`),
    ].join('\n');
    exitCode = report.ok ? 0 : 1;
  } else if (cmd === 'qa') {
    const qa = runQualityAssuranceChecks({
      projectName: input.projectName || 'Project',
      files: safeFiles,
    });
    stdout = [
      `QA Status: ${qa.overallStatus.toUpperCase()}`,
      qa.summary,
      ...qa.failedChecks.map((c) => `FAIL: ${c.label} — ${c.details}`),
      ...qa.passedChecks.map((c) => `PASS: ${c.label}`),
      ...qa.notRunChecks.map((c) => `NOT_RUN: ${c.label} — ${c.details}`),
    ].join('\n');
    exitCode = qa.failedChecks.length > 0 ? 1 : 0;
  } else if (cmd === 'docs') {
    stdout = buildProjectDocsSnapshot(input.projectName || 'Project', safeFiles).markdownFallback;
  } else if (cmd === 'clear') {
    stdout = '__CLEAR__';
  }

  return {
    ok: exitCode === 0,
    command: raw,
    stdout: clampOutput(stdout),
    stderr: clampOutput(stderr),
    exitCode,
    durationMs: Date.now() - started,
    isolated: true,
  };
}
