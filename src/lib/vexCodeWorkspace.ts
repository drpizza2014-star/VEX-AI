import JSZip from 'jszip';
import type {
  VexCodeBackup,
  VexCodeFile,
  VexCodeLanguage,
  VexCodeWorkspace,
} from '../types/vexCode.ts';

export const VEX_CODE_STORAGE_KEY = 'vex_code_workspace_v1';
export const MAX_BACKUPS = 15;
export const MAX_ZIP_FILES = 150;
export const MAX_SINGLE_FILE_BYTES = 1_500_000;

const TEXT_EXTENSIONS = new Set([
  'py',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'html',
  'htm',
  'css',
  'scss',
  'json',
  'java',
  'kt',
  'kts',
  'txt',
  'xml',
  'svg',
  'yaml',
  'yml',
  'md',
  'markdown',
  'sql',
  'sh',
  'bash',
  'env',
  'gitignore',
  'gradle',
  'properties',
  'toml',
  'ini',
  'csv',
  'c',
  'h',
  'cpp',
  'hpp',
  'go',
  'rs',
  'php',
  'rb',
]);

export function sanitizeWorkspacePath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .replace(/\u0000/g, '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!cleaned) return null;
  if (/^[a-zA-Z]:/.test(cleaned)) return null;

  const segments = cleaned.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..') return null;
    if (/[\x00-\x1f<>:"|?*]/.test(seg)) return null;
  }
  return segments.join('/');
}

export function detectLanguageFromPath(filePath: string): VexCodeLanguage {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  const dot = base.lastIndexOf('.');
  const ext = dot >= 0 ? base.slice(dot + 1) : '';

  switch (ext) {
    case 'py':
      return 'python';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'html':
    case 'htm':
      return 'html';
    case 'css':
    case 'scss':
      return 'css';
    case 'json':
      return 'json';
    case 'java':
      return 'java';
    case 'kt':
    case 'kts':
      return 'kotlin';
    case 'xml':
    case 'svg':
      return 'xml';
    case 'yaml':
    case 'yml':
      return 'yaml';
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'sql':
      return 'sql';
    case 'sh':
    case 'bash':
      return 'shell';
    case 'gradle':
      return 'gradle';
    default:
      return 'text';
  }
}

export function getParentFolders(filePath: string): string[] {
  const parts = filePath.split('/');
  const folders: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    folders.push(parts.slice(0, i).join('/'));
  }
  return folders;
}

export function isLikelyTextFile(name: string): boolean {
  const lower = name.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (base === 'dockerfile' || base === 'makefile' || base === 'readme' || base === 'license') {
    return true;
  }
  const dot = base.lastIndexOf('.');
  if (dot < 0) return true;
  const ext = base.slice(dot + 1);
  return TEXT_EXTENSIONS.has(ext);
}

export function makeFileId(): string {
  return `file-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createStarterWorkspace(): VexCodeWorkspace {
  const now = new Date().toISOString();
  const starterFiles: Array<{ path: string; content: string }> = [
    {
      path: 'README.md',
      content: `# VEX Code Starter Project

Open, edit, upload files or ZIP archives, and ask **VEX AI** to rewrite, debug, or create complete projects.

- Every AI change is shown in a **Diff Preview** before applying.
- Backups are saved automatically before edits, renames, or deletes.
- Export your entire workspace as a **ZIP** anytime.
`,
    },
    {
      path: 'index.html',
      content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>VEX Starter App</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main class="card">
    <h1>Hello from VEX Code</h1>
    <p id="status">Ready to build something fast.</p>
    <button id="actionBtn">Run Check</button>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
    },
    {
      path: 'styles.css',
      content: `* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #09090b;
  color: #fafafa;
  font-family: system-ui, sans-serif;
}

.card {
  width: min(92vw, 420px);
  padding: 2rem;
  border: 1px solid #27272a;
  border-radius: 16px;
  background: #111113;
}

button {
  margin-top: 1rem;
  padding: 0.7rem 1.2rem;
  border: 0;
  border-radius: 10px;
  background: #ffffff;
  color: #09090b;
  font-weight: 600;
  cursor: pointer;
}
`,
    },
    {
      path: 'app.js',
      content: `const statusEl = document.getElementById('status');
const buttonEl = document.getElementById('actionBtn');

if (buttonEl && statusEl) {
  buttonEl.addEventListener('click', () => {
    const now = new Date().toLocaleTimeString();
    statusEl.textContent = \`Last check passed at \${now}\`;
  });
}
`,
    },
    {
      path: 'scripts/hello.py',
      content: `def greet(name: str) -> str:
    return f"Hello, {name}! Welcome to VEX Code."


if __name__ == "__main__":
    print(greet("Builder"))
`,
    },
  ];

  const files: VexCodeFile[] = starterFiles.map((item) => ({
    id: makeFileId(),
    path: item.path,
    content: item.content,
    savedContent: item.content,
    language: detectLanguageFromPath(item.path),
    updatedAt: now,
  }));

  const folders = Array.from(
    new Set(files.flatMap((file) => getParentFolders(file.path)))
  ).sort();

  return {
    name: 'vex-starter',
    files,
    folders,
    activeFileId: files[1]?.id ?? files[0]?.id ?? null,
    backups: [],
    updatedAt: now,
  };
}

export function loadVexCodeWorkspace(): VexCodeWorkspace {
  try {
    const raw = window.localStorage.getItem(VEX_CODE_STORAGE_KEY);
    if (!raw) return createStarterWorkspace();
    const parsed = JSON.parse(raw) as Partial<VexCodeWorkspace>;
    if (!parsed || !Array.isArray(parsed.files)) {
      return createStarterWorkspace();
    }
    const safeFiles: VexCodeFile[] = [];
    const seen = new Set<string>();
    for (const f of parsed.files) {
      const safePath = sanitizeWorkspacePath(f?.path ?? '');
      if (!safePath || seen.has(safePath)) continue;
      seen.add(safePath);
      const content = typeof f.content === 'string' ? f.content : '';
      safeFiles.push({
        id: typeof f.id === 'string' && f.id ? f.id : makeFileId(),
        path: safePath,
        content,
        savedContent: typeof f.savedContent === 'string' ? f.savedContent : content,
        language: detectLanguageFromPath(safePath),
        updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : new Date().toISOString(),
      });
    }
    const folders = Array.from(
      new Set([
        ...(Array.isArray(parsed.folders)
          ? parsed.folders.map((d) => sanitizeWorkspacePath(d)).filter((d): d is string => Boolean(d))
          : []),
        ...safeFiles.flatMap((f) => getParentFolders(f.path)),
      ])
    ).sort();
    const backups = Array.isArray(parsed.backups)
      ? parsed.backups.slice(0, MAX_BACKUPS)
      : [];
    const activeFileId =
      typeof parsed.activeFileId === 'string' &&
      safeFiles.some((f) => f.id === parsed.activeFileId)
        ? parsed.activeFileId
        : safeFiles[0]?.id ?? null;

    return {
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim()
          : 'vex-workspace',
      files: safeFiles,
      folders,
      activeFileId,
      backups,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createStarterWorkspace();
  }
}

export function saveVexCodeWorkspace(workspace: VexCodeWorkspace): { ok: boolean; error?: string } {
  try {
    const payload = JSON.stringify({
      ...workspace,
      backups: workspace.backups.slice(0, MAX_BACKUPS),
    });
    window.localStorage.setItem(VEX_CODE_STORAGE_KEY, payload);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Could not save workspace locally: ${err.message}`
          : 'Browser storage limit reached. Export your project as a ZIP to avoid losing edits.',
    };
  }
}

export function createBackupSnapshot(
  workspace: VexCodeWorkspace,
  label: string
): VexCodeBackup {
  return {
    id: `bak-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label,
    createdAt: new Date().toISOString(),
    files: workspace.files.map((f) => ({ path: f.path, content: f.content })),
    folders: [...workspace.folders],
  };
}

export async function extractZipArchiveToEntries(file: File): Promise<{
  entries: Array<{ path: string; content: string }>;
  folders: string[];
  skipped: number;
}> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const entries: Array<{ path: string; content: string }> = [];
  const folderSet = new Set<string>();
  let skipped = 0;

  const keys = Object.keys(zip.files).sort();
  for (const rawKey of keys) {
    if (entries.length >= MAX_ZIP_FILES) {
      skipped++;
      continue;
    }
    const zipObj = zip.files[rawKey];
    if (rawKey.startsWith('__MACOSX/') || rawKey.includes('/.DS_Store') || rawKey === '.DS_Store') {
      skipped++;
      continue;
    }
    const safePath = sanitizeWorkspacePath(rawKey);
    if (!safePath) {
      skipped++;
      continue;
    }
    if (zipObj.dir) {
      folderSet.add(safePath);
      continue;
    }
    if (!isLikelyTextFile(safePath)) {
      skipped++;
      continue;
    }
    const content = await zipObj.async('string');
    if (content.length > MAX_SINGLE_FILE_BYTES) {
      skipped++;
      continue;
    }
    for (const parent of getParentFolders(safePath)) {
      folderSet.add(parent);
    }
    entries.push({ path: safePath, content });
  }

  return {
    entries,
    folders: Array.from(folderSet).sort(),
    skipped,
  };
}

export async function exportWorkspaceAsZip(workspace: VexCodeWorkspace): Promise<void> {
  const zip = new JSZip();
  for (const folder of workspace.folders) {
    const safe = sanitizeWorkspacePath(folder);
    if (safe) zip.folder(safe);
  }
  for (const file of workspace.files) {
    const safe = sanitizeWorkspacePath(file.path);
    if (safe) zip.file(safe, file.content);
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const safeName = (workspace.name || 'vex-code-project').replace(/[^a-zA-Z0-9_-]/g, '-');
  triggerBlobDownload(blob, `${safeName}.zip`);
}

export function downloadSingleFile(file: VexCodeFile): void {
  const filename = file.path.split('/').pop() || 'file.txt';
  const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, filename);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
