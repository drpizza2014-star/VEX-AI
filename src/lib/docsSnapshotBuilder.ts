import type { CodeAnalysisFileInput } from '../types/bugDetector.ts';
import { detectLanguageFromPath } from './codeBugAnalyzer.ts';

export interface ProjectDocsSnapshot {
  projectName: string;
  fileCount: number;
  languages: string[];
  tree: string[];
  dependencies: string[];
  scripts: Record<string, string>;
  routes: Array<{ method: string; path: string; file: string }>;
  exports: Array<{ name: string; file: string }>;
  envKeys: string[];
  markdownFallback: string;
}

/**
 * Deterministically inspects actual project files to build grounded documentation
 * metadata without inventing files, routes, dependencies, or scripts.
 */
export function buildProjectDocsSnapshot(
  projectName: string,
  files: CodeAnalysisFileInput[]
): ProjectDocsSnapshot {
  const safeFiles = files.filter((f) => f && typeof f.path === 'string' && typeof f.content === 'string');
  const tree = safeFiles.map((f) => f.path.replace(/\\/g, '/').replace(/^\/+/, '')).sort();
  const languages = Array.from(
    new Set(safeFiles.map((f) => detectLanguageFromPath(f.path)).filter((l) => l !== 'text'))
  );

  let dependencies: string[] = [];
  let scripts: Record<string, string> = {};
  const pkgFile = safeFiles.find((f) => f.path.toLowerCase().endsWith('package.json'));
  if (pkgFile) {
    try {
      const parsed = JSON.parse(pkgFile.content) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      dependencies = [
        ...Object.keys(parsed.dependencies ?? {}),
        ...Object.keys(parsed.devDependencies ?? {}),
      ].sort();
      scripts = parsed.scripts ?? {};
    } catch {
      // Leave empty if package.json is invalid JSON
    }
  }

  const reqFile = safeFiles.find((f) => f.path.toLowerCase().endsWith('requirements.txt'));
  if (reqFile) {
    const pyDeps = reqFile.content
      .split('\n')
      .map((l) => l.replace(/#.*/, '').trim())
      .filter(Boolean);
    dependencies = Array.from(new Set([...dependencies, ...pyDeps])).sort();
  }

  const routes: Array<{ method: string; path: string; file: string }> = [];
  const exportsList: Array<{ name: string; file: string }> = [];
  const envKeys = new Set<string>();

  for (const file of safeFiles) {
    const expressRx = /\b(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/g;
    let m: RegExpExecArray | null;
    while ((m = expressRx.exec(file.content)) !== null && routes.length < 60) {
      routes.push({ method: m[1].toUpperCase(), path: m[2], file: file.path });
    }

    const flaskRx = /@app\.route\(\s*['"]([^'"]+)['"]/g;
    while ((m = flaskRx.exec(file.content)) !== null && routes.length < 60) {
      routes.push({ method: 'ROUTE', path: m[1], file: file.path });
    }

    const expRx = /\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|interface|type)\s+([A-Za-z_$][\w$]*)/g;
    while ((m = expRx.exec(file.content)) !== null && exportsList.length < 80) {
      exportsList.push({ name: m[1], file: file.path });
    }

    const envRx = /\b(?:process\.env\.|import\.meta\.env\.|os\.environ(?:\.get)?\(\s*['"]?)([A-Z][A-Z0-9_]{2,})/g;
    while ((m = envRx.exec(file.content)) !== null && envKeys.size < 40) {
      envKeys.add(m[1]);
    }
  }

  const envList = Array.from(envKeys).sort();
  const safeName = projectName.trim() || 'Project';

  const lines: string[] = [
    `# ${safeName}`,
    '',
    `Automatically generated documentation based strictly on the ${safeFiles.length} file(s) provided.`,
    '',
    '## Tech Stack',
    languages.length > 0 ? languages.map((l) => `- ${l}`).join('\n') : '- Not automatically detected',
    '',
    '## Project Structure',
    '```text',
    ...tree.map((p) => p),
    '```',
    '',
    '## Installation & Scripts',
    ...(Object.keys(scripts).length > 0
      ? [
          '```bash',
          'npm install',
          ...Object.entries(scripts).map(([k, v]) => `# ${k}: ${v}`),
          '```',
        ]
      : reqFile
      ? ['```bash', 'pip install -r requirements.txt', '```']
      : ['No `package.json` or `requirements.txt` was present in the provided files.']),
    '',
    '## Dependencies',
    dependencies.length > 0 ? dependencies.map((d) => `- \`${d}\``).join('\n') : '- None declared in project manifests.',
    '',
    '## Configuration / Environment Variables',
    envList.length > 0
      ? envList.map((k) => `- \`${k}\``).join('\n')
      : '- No environment variable references detected.',
    '',
    '## API Routes Detected',
    routes.length > 0
      ? ['| Method | Path | Source File |', '| --- | --- | --- |', ...routes.map((r) => `| ${r.method} | \`${r.path}\` | \`${r.file}\` |`)].join('\n')
      : 'No HTTP route definitions detected in the provided files.',
    '',
    '## Key Exports',
    exportsList.length > 0
      ? exportsList.slice(0, 40).map((e) => `- \`${e.name}\` (\`${e.file}\`)`).join('\n')
      : '- No ES module exports detected.',
  ];

  return {
    projectName: safeName,
    fileCount: safeFiles.length,
    languages,
    tree,
    dependencies,
    scripts,
    routes,
    exports: exportsList,
    envKeys: envList,
    markdownFallback: lines.join('\n'),
  };
}
