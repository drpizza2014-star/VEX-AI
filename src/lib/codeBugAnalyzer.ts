import type {
  BugCategory,
  BugFinding,
  BugSeverity,
  CodeAnalysisFileInput,
  CodeAnalysisReport,
  VerificationToolResult,
} from '../types/bugDetector.ts';

const NODE_BUILTINS = new Set([
  'assert', 'buffer', 'child_process', 'cluster', 'crypto', 'dgram', 'dns', 'events',
  'fs', 'http', 'http2', 'https', 'module', 'net', 'os', 'path', 'perf_hooks',
  'process', 'querystring', 'readline', 'stream', 'string_decoder', 'timers', 'tls',
  'tty', 'url', 'util', 'v8', 'vm', 'worker_threads', 'zlib',
  'fs/promises', 'path/posix', 'stream/promises', 'timers/promises', 'assert/strict',
]);

const PY_STDLIB = new Set([
  'abc', 'argparse', 'asyncio', 'base64', 'collections', 'contextlib', 'copy', 'csv',
  'dataclasses', 'datetime', 'decimal', 'enum', 'functools', 'glob', 'hashlib', 'heapq',
  'html', 'http', 'io', 'itertools', 'json', 'logging', 'math', 'os', 'pathlib',
  'pickle', 'random', 're', 'shutil', 'socket', 'sqlite3', 'statistics', 'string',
  'subprocess', 'sys', 'tempfile', 'threading', 'time', 'typing', 'unittest', 'urllib',
  'uuid', 'warnings', 'xml', 'zipfile',
]);

export function detectLanguageFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts') || lower.endsWith('.mts') || lower.endsWith('.cts')) return 'ts';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'js';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.java')) return 'java';
  if (lower.endsWith('.cpp') || lower.endsWith('.cc') || lower.endsWith('.hpp')) return 'cpp';
  if (lower.endsWith('.c') || lower.endsWith('.h')) return 'c';
  if (lower.endsWith('.cs')) return 'csharp';
  if (lower.endsWith('.php')) return 'php';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.kt') || lower.endsWith('.kts')) return 'kotlin';
  if (lower.endsWith('.swift')) return 'swift';
  if (lower.endsWith('.dart')) return 'dart';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.rb')) return 'ruby';
  if (lower.endsWith('.sh') || lower.endsWith('.bash')) return 'shell';
  return 'text';
}

function makeFinding(
  filePath: string,
  category: BugCategory,
  severity: BugSeverity,
  message: string,
  suggestion: string,
  line?: number,
  snippet?: string
): BugFinding {
  return {
    id: `${category}-${filePath}-${line ?? 0}-${Math.random().toString(36).slice(2, 6)}`,
    filePath,
    line,
    category,
    severity,
    message,
    suggestion,
    snippet: snippet?.slice(0, 140),
  };
}

function normalizePathKey(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function resolveRelativeImport(fromPath: string, specifier: string): string {
  const fromDirParts = normalizePathKey(fromPath).split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') fromDirParts.pop();
    else fromDirParts.push(part);
  }
  return fromDirParts.join('/');
}

function getPackageRoot(specifier: string): string {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split('/')[0];
}

function checkBalancedDelimiters(file: CodeAnalysisFileInput, findings: BugFinding[]): void {
  const lines = file.content.split('\n');
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inBlockComment = false;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const next = line[i + 1];
      const prev = line[i - 1];

      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (!inSingle && !inDouble && !inTemplate) {
        if (ch === '/' && next === '*') {
          inBlockComment = true;
          i++;
          continue;
        }
        if (ch === '/' && next === '/') break;
      }

      if (ch === '\\' && (inSingle || inDouble || inTemplate)) {
        i++;
        continue;
      }
      if (!inDouble && !inTemplate && ch === "'") {
        inSingle = !inSingle;
        continue;
      }
      if (!inSingle && !inTemplate && ch === '"') {
        inDouble = !inDouble;
        continue;
      }
      if (!inSingle && !inDouble && ch === '`') {
        inTemplate = !inTemplate;
        continue;
      }
      if (inSingle || inDouble || inTemplate) continue;

      if (ch === '(' || ch === '[' || ch === '{') {
        stack.push({ ch, line: li + 1 });
      } else if (pairs[ch]) {
        const top = stack[stack.length - 1];
        if (!top || top.ch !== pairs[ch]) {
          // Ignore common single-quote contractions or regex edge cases sparingly
          if (prev !== '\\') {
            findings.push(
              makeFinding(
                file.path,
                'syntax',
                'error',
                `Unexpected closing "${ch}" on line ${li + 1}.`,
                `Check matching opening "${pairs[ch]}" before line ${li + 1}.`,
                li + 1,
                line.trim()
              )
            );
            return;
          }
        } else {
          stack.pop();
        }
      }
    }
    inSingle = false;
    inDouble = false;
  }

  if (inBlockComment) {
    findings.push(
      makeFinding(file.path, 'syntax', 'error', 'Unclosed block comment (/* ...).', 'Add closing */ at the end of the comment.')
    );
  }
  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    findings.push(
      makeFinding(
        file.path,
        'syntax',
        'error',
        `Unclosed "${unclosed.ch}" starting on line ${unclosed.line}.`,
        `Add the matching closing delimiter for "${unclosed.ch}".`,
        unclosed.line,
        lines[unclosed.line - 1]?.trim()
      )
    );
  }
}

function checkJsTsFile(
  file: CodeAnalysisFileInput,
  allFileKeys: Set<string>,
  declaredDeps: Set<string> | null,
  findings: BugFinding[]
): void {
  const lines = file.content.split('\n');
  const importSpecifiers = new Map<string, number>();
  const fnNames = new Map<string, number>();

  const importRx = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = importRx.exec(file.content)) !== null) {
    const spec = (match[1] || match[2] || '').trim();
    if (!spec) continue;
    const lineNum = file.content.slice(0, match.index).split('\n').length;

    if (importSpecifiers.has(spec)) {
      findings.push(
        makeFinding(
          file.path,
          'broken_import',
          'warning',
          `Duplicate import specifier "${spec}" on line ${lineNum}.`,
          `Combine imports from "${spec}" into a single statement.`,
          lineNum
        )
      );
    } else {
      importSpecifiers.set(spec, lineNum);
    }

    if (spec.startsWith('./') || spec.startsWith('../')) {
      if (allFileKeys.size > 1) {
        const resolved = resolveRelativeImport(file.path, spec);
        const candidates = [
          resolved,
          `${resolved}.ts`, `${resolved}.tsx`, `${resolved}.js`, `${resolved}.jsx`,
          `${resolved}.mjs`, `${resolved}.cjs`, `${resolved}.json`, `${resolved}.css`,
          `${resolved}/index.ts`, `${resolved}/index.tsx`, `${resolved}/index.js`,
        ];
        if (!candidates.some((c) => allFileKeys.has(c))) {
          findings.push(
            makeFinding(
              file.path,
              'broken_import',
              'error',
              `Broken relative import "${spec}" — target file not found in project.`,
              `Create "${spec}" or fix the import path.`,
              lineNum
            )
          );
        }
      }
    } else if (!spec.startsWith('node:') && !spec.startsWith('http://') && !spec.startsWith('https://')) {
      const rootPkg = getPackageRoot(spec);
      if (!NODE_BUILTINS.has(spec) && !NODE_BUILTINS.has(rootPkg) && declaredDeps && !declaredDeps.has(rootPkg)) {
        findings.push(
          makeFinding(
            file.path,
            'missing_dependency',
            'error',
            `Package "${rootPkg}" is imported on line ${lineNum} but missing from package.json.`,
            `Add "${rootPkg}" to dependencies in package.json or run npm install ${rootPkg}.`,
            lineNum
          )
        );
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;

    // Duplicate top-level function declaration
    const fnMatch = line.match(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/);
    if (fnMatch) {
      const name = fnMatch[1];
      if (fnNames.has(name)) {
        findings.push(
          makeFinding(
            file.path,
            'incorrect_function',
            'error',
            `Duplicate function declaration "${name}" (first seen on line ${fnNames.get(name)}).`,
            `Rename or remove the duplicate "${name}" function.`,
            i + 1,
            trimmed
          )
        );
      } else {
        fnNames.set(name, i + 1);
      }
    }

    // Assignment inside conditional if (x = y)
    if (/\bif\s*\(\s*[A-Za-z_$][\w$]*\s*=\s*[^=>]/.test(trimmed)) {
      findings.push(
        makeFinding(
          file.path,
          'incorrect_function',
          'warning',
          `Possible accidental assignment inside if(...) on line ${i + 1}.`,
          'Use === or == for comparison instead of single =.',
          i + 1,
          trimmed
        )
      );
    }

    // Dangerous runtime patterns
    if (/\beval\s*\(/.test(trimmed) || /\bnew\s+Function\s*\(/.test(trimmed)) {
      findings.push(
        makeFinding(
          file.path,
          'runtime_risk',
          'warning',
          `Dynamic code execution (eval / new Function) detected on line ${i + 1}.`,
          'Avoid eval/new Function for security and predictable behavior.',
          i + 1,
          trimmed
        )
      );
    }
    if (/\.innerHTML\s*=(?!=)/.test(trimmed)) {
      findings.push(
        makeFinding(
          file.path,
          'runtime_risk',
          'warning',
          `Direct innerHTML assignment on line ${i + 1} may introduce XSS vulnerabilities.`,
          'Prefer textContent or sanitize HTML before inserting.',
          i + 1,
          trimmed
        )
      );
    }
    if (/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(trimmed)) {
      findings.push(
        makeFinding(
          file.path,
          'runtime_risk',
          'info',
          `Empty catch block on line ${i + 1} silently hides runtime errors.`,
          'Log or handle the caught error appropriately.',
          i + 1,
          trimmed
        )
      );
    }
    if (/\bwhile\s*\(\s*true\s*\)/.test(trimmed) && !/\b(break|return)\b/.test(file.content.slice(file.content.indexOf(line)))) {
      findings.push(
        makeFinding(
          file.path,
          'runtime_risk',
          'error',
          `Potential infinite while(true) loop on line ${i + 1} with no visible break/return.`,
          'Add an exit condition or break statement.',
          i + 1,
          trimmed
        )
      );
    }
  }
}

function checkPythonFile(
  file: CodeAnalysisFileInput,
  declaredPyDeps: Set<string> | null,
  findings: BugFinding[]
): void {
  const lines = file.content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Missing colon on compound statements
    if (/^(?:def|class|if|elif|else|for|while|try|except|finally|with)\b/.test(trimmed) && !trimmed.endsWith(':') && !trimmed.endsWith('\\') && !trimmed.includes(':') && !/[(\[{]/.test(trimmed)) {
      findings.push(
        makeFinding(
          file.path,
          'syntax',
          'error',
          `Possible missing ":" at end of Python statement on line ${i + 1}.`,
          'Add a trailing colon ":" to close the statement header.',
          i + 1,
          trimmed
        )
      );
    }

    // Missing Python package check
    const impMatch = trimmed.match(/^(?:import\s+([A-Za-z_][\w]*)|from\s+([A-Za-z_][\w]*)\s+import)/);
    if (impMatch && declaredPyDeps) {
      const mod = (impMatch[1] || impMatch[2] || '').toLowerCase();
      if (mod && !PY_STDLIB.has(mod) && !declaredPyDeps.has(mod)) {
        findings.push(
          makeFinding(
            file.path,
            'missing_dependency',
            'warning',
            `Python module "${mod}" is imported on line ${i + 1} but not listed in requirements.txt.`,
            `Add "${mod}" to requirements.txt or verify it is a local module.`,
            i + 1,
            trimmed
          )
        );
      }
    }

    // Bare except
    if (/^except\s*:/.test(trimmed)) {
      findings.push(
        makeFinding(
          file.path,
          'runtime_risk',
          'warning',
          `Bare "except:" on line ${i + 1} catches system exits and keyboard interrupts.`,
          'Use "except Exception as err:" instead.',
          i + 1,
          trimmed
        )
      );
    }

    // Dangerous eval/exec
    if (/\b(?:eval|exec)\s*\(/.test(trimmed)) {
      findings.push(
        makeFinding(
          file.path,
          'runtime_risk',
          'warning',
          `Unsafe ${trimmed.includes('exec(') ? 'exec()' : 'eval()'} call detected on line ${i + 1}.`,
          'Use safer parsing (e.g., ast.literal_eval or json.loads).',
          i + 1,
          trimmed
        )
      );
    }
  }
}

function checkHtmlFile(file: CodeAnalysisFileInput, allFileKeys: Set<string>, findings: BugFinding[]): void {
  const html = file.content;
  if (!/<!doctype\s+html>/i.test(html) && /<html/i.test(html)) {
    findings.push(
      makeFinding(file.path, 'syntax', 'warning', 'Missing <!DOCTYPE html> declaration.', 'Add <!DOCTYPE html> at the top of the file.', 1)
    );
  }
  // Broken local asset references
  if (allFileKeys.size > 1) {
    const assetRx = /\b(?:src|href)\s*=\s*["']([^"'#?]+)(?:[?#][^"']*)?["']/gi;
    let m: RegExpExecArray | null;
    while ((m = assetRx.exec(html)) !== null) {
      const ref = m[1].trim();
      if (!ref || /^(https?:|data:|mailto:|tel:|javascript:|\/\/)/i.test(ref)) continue;
      const resolved = resolveRelativeImport(file.path, ref);
      if (!allFileKeys.has(resolved) && !allFileKeys.has(normalizePathKey(ref))) {
        const lineNum = html.slice(0, m.index).split('\n').length;
        findings.push(
          makeFinding(
            file.path,
            'broken_import',
            'error',
            `Referenced local file "${ref}" not found in project.`,
            `Ensure "${ref}" exists at that path or update the HTML attribute.`,
            lineNum
          )
        );
      }
    }
  }
  if (/javascript\s*:/i.test(html)) {
    findings.push(
      makeFinding(file.path, 'runtime_risk', 'error', 'Unsafe javascript: URL detected in HTML.', 'Replace with a proper event listener.')
    );
  }
}

export function analyzeProjectCode(files: CodeAnalysisFileInput[]): CodeAnalysisReport {
  const normalized = files
    .filter((f) => f && typeof f.path === 'string' && typeof f.content === 'string')
    .map((f) => ({ path: normalizePathKey(f.path), content: f.content }));

  const allFileKeys = new Set(normalized.map((f) => f.path));
  const languages = Array.from(new Set(normalized.map((f) => detectLanguageFromPath(f.path))));
  const findings: BugFinding[] = [];
  const verificationTools: VerificationToolResult[] = [];

  // Read package.json if included
  let declaredDeps: Set<string> | null = null;
  const pkgFile = normalized.find((f) => f.path.toLowerCase() === 'package.json' || f.path.toLowerCase().endsWith('/package.json'));
  if (pkgFile) {
    try {
      const parsed = JSON.parse(pkgFile.content) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
      };
      declaredDeps = new Set([
        ...Object.keys(parsed.dependencies ?? {}),
        ...Object.keys(parsed.devDependencies ?? {}),
        ...Object.keys(parsed.peerDependencies ?? {}),
      ]);
      verificationTools.push({
        tool: 'JSON.parse (package.json)',
        passed: true,
        details: `Parsed ${declaredDeps.size} declared npm dependencies.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid JSON';
      findings.push(makeFinding(pkgFile.path, 'syntax', 'error', `Invalid package.json: ${msg}`, 'Fix JSON syntax errors in package.json.'));
      verificationTools.push({ tool: 'JSON.parse (package.json)', passed: false, details: msg });
    }
  }

  // Read requirements.txt if included
  let declaredPyDeps: Set<string> | null = null;
  const reqFile = normalized.find((f) => f.path.toLowerCase().endsWith('requirements.txt'));
  if (reqFile) {
    declaredPyDeps = new Set(
      reqFile.content
        .split('\n')
        .map((l) => l.replace(/#.*/, '').trim().split(/[=<>!~\[;]/)[0]?.trim().toLowerCase())
        .filter(Boolean)
    );
  }

  for (const file of normalized) {
    const lang = detectLanguageFromPath(file.path);

    if (lang === 'json') {
      if (file === pkgFile) continue;
      try {
        JSON.parse(file.content);
        verificationTools.push({ tool: `JSON.parse (${file.path})`, passed: true, details: 'Valid JSON syntax.' });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid JSON';
        findings.push(makeFinding(file.path, 'syntax', 'error', `JSON syntax error: ${msg}`, 'Fix missing quotes, commas, or braces.'));
        verificationTools.push({ tool: `JSON.parse (${file.path})`, passed: false, details: msg });
      }
      continue;
    }

    if (['js', 'ts', 'jsx', 'tsx'].includes(lang)) {
      checkBalancedDelimiters(file, findings);
      checkJsTsFile(file, allFileKeys, declaredDeps, findings);
    } else if (lang === 'python') {
      checkBalancedDelimiters(file, findings);
      checkPythonFile(file, declaredPyDeps, findings);
    } else if (lang === 'html') {
      checkHtmlFile(file, allFileKeys, findings);
    } else if (['css', 'java', 'c', 'cpp', 'csharp', 'php', 'go', 'rust', 'kotlin', 'swift', 'dart'].includes(lang)) {
      checkBalancedDelimiters(file, findings);
    }
  }

  verificationTools.push({
    tool: 'VEX Static Analyzer (syntax, imports, dependencies, runtime risks)',
    passed: findings.filter((f) => f.severity === 'error').length === 0,
    details: `Scanned ${normalized.length} file(s); ${findings.filter((f) => f.severity === 'error').length} error(s), ${findings.filter((f) => f.severity === 'warning').length} warning(s).`,
  });

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const ok = errorCount === 0;

  return {
    ok,
    languages,
    errorCount,
    warningCount,
    findings,
    verificationTools,
    summary: ok
      ? `No blocking errors detected across ${normalized.length} file(s)${warningCount > 0 ? ` (${warningCount} warning(s))` : ''}.`
      : `Found ${errorCount} error(s) and ${warningCount} warning(s) across ${normalized.length} file(s).`,
    analyzedAt: new Date().toISOString(),
  };
}
