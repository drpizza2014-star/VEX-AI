import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';
import JSZip from 'jszip';

export interface VexDriveFolderItem {
  id: string;
  ownerKey: string;
  parentId: string | null;
  name: string;
  starred?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface VexDriveFileItem {
  id: string;
  ownerKey: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  storageRelPath: string;
  sha256?: string;
  starred?: boolean;
  lastAccessedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface VexDriveStore {
  folders: VexDriveFolderItem[];
  files: VexDriveFileItem[];
  updatedAt: string;
}

export interface VexDriveAiHelper {
  isConfigured: () => boolean;
  checkRateLimit: (req: Request) => { allowed: boolean };
  analyzeText: (params: {
    action: 'summarize' | 'analyze-code' | 'explain' | 'find-problems' | 'generate-docs';
    filename: string;
    mimeType: string;
    content: string;
    prompt?: string;
  }) => Promise<string>;
}

export interface VexDriveServiceDeps {
  dataDir: string;
  isPersistentConfigured?: boolean;
  signingSecret?: string;
  writeJsonAtomic: (filePath: string, data: unknown) => void;
  readJsonSafe: <T>(filePath: string, fallback: T) => T;
  getAuthenticatedUser: (req: Request) => { id: string } | null;
  aiHelper?: VexDriveAiHelper;
}

function parsePositiveIntEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw) || raw < min) return fallback;
  return Math.min(max, Math.floor(raw));
}

const DEFAULT_MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per file
const DEFAULT_OWNER_QUOTA_BYTES = 250 * 1024 * 1024; // 250 MB per owner
const MAX_DOWNLOAD_ZIP_BYTES = 60 * 1024 * 1024; // 60 MB combined source files
const MAX_CONTENT_SEARCH_FILE_BYTES = 512 * 1024; // 512 KB per text file scanned
const MAX_AI_FILE_CHARS = 120_000;
const DOWNLOAD_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes

const TEXT_EXTENSIONS_RX =
  /\.(html?|css|scss|sass|less|m?js|cjs|jsx|ts|tsx|py|java|kt|c|h|cpp|hpp|cc|cs|go|rs|rb|php|swift|dart|sql|json|csv|tsv|md|markdown|txt|svg|xml|yaml|yml|toml|ini|conf|env\.example|gitignore|sh|bash|log|prisma|graphql|gql)$/i;

function isTextReadableFile(name: string, mimeType: string): boolean {
  const lowerMime = (mimeType || '').toLowerCase();
  if (
    lowerMime.startsWith('text/') ||
    lowerMime.includes('json') ||
    lowerMime.includes('xml') ||
    lowerMime.includes('javascript') ||
    lowerMime.includes('typescript') ||
    lowerMime.includes('svg') ||
    lowerMime.includes('yaml') ||
    lowerMime.includes('sql') ||
    lowerMime.includes('csv')
  ) {
    return true;
  }
  return TEXT_EXTENSIONS_RX.test(name);
}

function sanitizeItemName(raw: string, fallback = 'untitled'): string {
  const cleaned = String(raw || '')
    .replace(/[\x00-\x1f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

function sanitizeOwnerKey(req: Request, user: { id: string } | null): string {
  if (user?.id) {
    const cleanId = user.id.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80);
    if (cleanId) return `user_${cleanId}`;
  }
  const headerClient =
    typeof req.headers['x-vex-client-id'] === 'string'
      ? req.headers['x-vex-client-id']
      : '';
  const queryClient = typeof req.query.clientId === 'string' ? req.query.clientId : '';
  const raw = (headerClient || queryClient).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (raw.length >= 6) return `guest_${raw}`;
  const ip = (req.ip || req.socket?.remoteAddress || 'local')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 48);
  return `guest_ip_${ip}`;
}

function sanitizeMimeType(raw: string, filename = ''): string {
  const clean = String(raw || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(clean) && clean !== 'application/octet-stream') {
    return clean;
  }
  const ext = filename.toLowerCase().split('.').pop() || '';
  const map: Record<string, string> = {
    html: 'text/html',
    htm: 'text/html',
    css: 'text/css',
    js: 'text/javascript',
    mjs: 'text/javascript',
    ts: 'text/plain',
    tsx: 'text/plain',
    jsx: 'text/plain',
    json: 'application/json',
    md: 'text/markdown',
    txt: 'text/plain',
    csv: 'text/csv',
    xml: 'application/xml',
    svg: 'image/svg+xml',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    pdf: 'application/pdf',
    zip: 'application/zip',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    py: 'text/x-python',
    java: 'text/x-java-source',
    c: 'text/x-c',
    cpp: 'text/x-c++src',
    php: 'application/x-httpd-php',
    sql: 'application/sql',
  };
  return map[ext] || (clean || 'application/octet-stream');
}

function decodeHeaderFilename(raw: string | undefined): string {
  if (!raw) return 'upload.bin';
  try {
    return sanitizeItemName(decodeURIComponent(raw), 'upload.bin');
  } catch {
    return sanitizeItemName(raw, 'upload.bin');
  }
}

function buildContentDisposition(
  dispositionType: 'attachment' | 'inline',
  filename: string
): string {
  const safeAscii = sanitizeItemName(filename, 'download.bin').replace(/["\\]/g, '_');
  const utf8Encoded = encodeURIComponent(safeAscii);
  return `${dispositionType}; filename="${safeAscii}"; filename*=UTF-8''${utf8Encoded}`;
}

function buildCopyName(originalName: string, existingNames: Set<string>): string {
  const dotIdx = originalName.lastIndexOf('.');
  const hasExt = dotIdx > 0 && dotIdx < originalName.length - 1;
  const stem = hasExt ? originalName.slice(0, dotIdx) : originalName;
  const ext = hasExt ? originalName.slice(dotIdx) : '';
  let candidate = `${stem} (copy)${ext}`;
  let counter = 2;
  while (existingNames.has(candidate.toLowerCase()) && counter < 200) {
    candidate = `${stem} (copy ${counter})${ext}`;
    counter += 1;
  }
  return candidate.slice(0, 140);
}

function sanitizeZipEntryPath(parts: string[]): string {
  return parts
    .map((p) => sanitizeItemName(p, 'item'))
    .filter(Boolean)
    .join('/');
}

interface DownloadTokenPayload {
  fid: string;
  own: string;
  exp: number;
  inl: 0 | 1;
}

export function createVexDriveService(deps: VexDriveServiceDeps) {
  const maxUploadBytes = parsePositiveIntEnv(
    'VEX_DRIVE_MAX_FILE_BYTES',
    DEFAULT_MAX_UPLOAD_BYTES,
    1024 * 1024,
    100 * 1024 * 1024
  );
  const ownerStorageLimitBytes = parsePositiveIntEnv(
    'VEX_DRIVE_QUOTA_BYTES',
    DEFAULT_OWNER_QUOTA_BYTES,
    10 * 1024 * 1024,
    5 * 1024 * 1024 * 1024
  );

  const indexFilePath = path.resolve(deps.dataDir, 'vex-drive-index.json');
  const storageRoot = path.resolve(deps.dataDir, 'vex-drive');
  const tokenSecret =
    deps.signingSecret ||
    process.env.AUTH_SESSION_SECRET?.trim() ||
    crypto.randomBytes(32).toString('hex');

  const signDownloadToken = (payload: DownloadTokenPayload): string => {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', tokenSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  };

  const verifyDownloadToken = (token: string): DownloadTokenPayload | null => {
    const dot = token.indexOf('.');
    if (dot <= 0 || dot === token.length - 1) return null;
    const encoded = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expectedSig = crypto
      .createHmac('sha256', tokenSecret)
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const parsed = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8')
      ) as Partial<DownloadTokenPayload>;
      if (
        typeof parsed.fid !== 'string' ||
        typeof parsed.own !== 'string' ||
        typeof parsed.exp !== 'number'
      ) {
        return null;
      }
      if (Date.now() > parsed.exp) return null;
      return {
        fid: parsed.fid,
        own: parsed.own,
        exp: parsed.exp,
        inl: parsed.inl === 1 ? 1 : 0,
      };
    } catch {
      return null;
    }
  };

  const ensureDir = (dirPath: string) => {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
  };

  const resolveSafeStoragePath = (relPath: string): string | null => {
    const cleanRel = relPath.replace(/^\/+/, '');
    const resolved = path.resolve(storageRoot, cleanRel);
    if (!resolved.startsWith(storageRoot + path.sep)) {
      return null;
    }
    return resolved;
  };

  const loadStore = (): VexDriveStore => {
    const fallback: VexDriveStore = {
      folders: [],
      files: [],
      updatedAt: new Date().toISOString(),
    };
    const raw = deps.readJsonSafe<Partial<VexDriveStore>>(indexFilePath, fallback);
    return {
      folders: Array.isArray(raw?.folders) ? raw.folders : [],
      files: Array.isArray(raw?.files) ? raw.files : [],
      updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
    };
  };

  const saveStore = (store: VexDriveStore): void => {
    store.updatedAt = new Date().toISOString();
    deps.writeJsonAtomic(indexFilePath, store);
  };

  const computeOwnerStorageBytes = (store: VexDriveStore, ownerKey: string): number => {
    return store.files
      .filter((f) => f.ownerKey === ownerKey)
      .reduce((sum, f) => sum + Math.max(0, Number(f.sizeBytes) || 0), 0);
  };

  const getFolderDescendantIds = (
    folders: VexDriveFolderItem[],
    ownerKey: string,
    rootId: string
  ): Set<string> => {
    const ids = new Set<string>([rootId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (
          f.ownerKey === ownerKey &&
          f.parentId &&
          ids.has(f.parentId) &&
          !ids.has(f.id)
        ) {
          ids.add(f.id);
          added = true;
        }
      }
    }
    return ids;
  };

  const buildBreadcrumbs = (
    folders: VexDriveFolderItem[],
    ownerKey: string,
    folderId: string | null
  ): Array<{ id: string | null; name: string }> => {
    const crumbs: Array<{ id: string | null; name: string }> = [
      { id: null, name: 'VEX Drive' },
    ];
    if (!folderId) return crumbs;
    const ownerFolders = new Map(
      folders.filter((f) => f.ownerKey === ownerKey).map((f) => [f.id, f])
    );
    const chain: Array<{ id: string; name: string }> = [];
    const seen = new Set<string>();
    let cursor: string | null = folderId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const found = ownerFolders.get(cursor);
      if (!found) break;
      chain.unshift({ id: found.id, name: found.name });
      cursor = found.parentId;
    }
    return [...crumbs, ...chain];
  };

  const buildFolderPathParts = (
    folders: VexDriveFolderItem[],
    ownerKey: string,
    folderId: string | null
  ): string[] => {
    if (!folderId) return [];
    const ownerFolders = new Map(
      folders.filter((f) => f.ownerKey === ownerKey).map((f) => [f.id, f])
    );
    const parts: string[] = [];
    const seen = new Set<string>();
    let cursor: string | null = folderId;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const found = ownerFolders.get(cursor);
      if (!found) break;
      parts.unshift(found.name);
      cursor = found.parentId;
    }
    return parts;
  };

  const removePhysicalFile = (relPath: string) => {
    const resolved = resolveSafeStoragePath(relPath);
    if (!resolved) return;
    try {
      if (fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    } catch {
      // Non-fatal cleanup error
    }
  };

  const storageBackendInfo = () => ({
    mode: deps.isPersistentConfigured ? 'persistent-disk' : 'local-filesystem',
    persistentConfigured: Boolean(deps.isPersistentConfigured),
    maxUploadBytes,
    storageLimitBytes: ownerStorageLimitBytes,
  });

  const registerRoutes = (app: Express): void => {
    ensureDir(storageRoot);

    app.get('/api/drive/items', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const store = loadStore();

      const rawFolderId =
        typeof req.query.folderId === 'string' ? req.query.folderId.trim() : '';
      const q =
        typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const view =
        typeof req.query.view === 'string' ? req.query.view.trim().toLowerCase() : 'all';
      const sortBy =
        typeof req.query.sortBy === 'string' ? req.query.sortBy.trim().toLowerCase() : 'updated';
      const sortDir =
        typeof req.query.sortDir === 'string' && req.query.sortDir.trim().toLowerCase() === 'asc'
          ? 1
          : -1;

      const ownerAllFolders = store.folders.filter((f) => f.ownerKey === ownerKey);
      const ownerAllFiles = store.files.filter((f) => f.ownerKey === ownerKey);

      const folderExists =
        !rawFolderId || ownerAllFolders.some((f) => f.id === rawFolderId);
      const currentFolderId = rawFolderId && folderExists ? rawFolderId : null;

      let folders = ownerAllFolders;
      let files = ownerAllFiles;

      if (q) {
        folders = folders.filter((f) => f.name.toLowerCase().includes(q));
        files = files.filter(
          (f) => f.name.toLowerCase().includes(q) || f.mimeType.toLowerCase().includes(q)
        );
      } else if (view === 'starred') {
        folders = folders.filter((f) => Boolean(f.starred));
        files = files.filter((f) => Boolean(f.starred));
      } else if (view === 'recent') {
        folders = [];
        files = [...files]
          .sort((a, b) =>
            (b.lastAccessedAt || b.updatedAt).localeCompare(a.lastAccessedAt || a.updatedAt)
          )
          .slice(0, 40);
      } else {
        folders = folders.filter((f) => (f.parentId ?? null) === currentFolderId);
        files = files.filter((f) => (f.folderId ?? null) === currentFolderId);
      }

      if (view !== 'recent') {
        folders.sort((a, b) => {
          if (sortBy === 'name') return a.name.localeCompare(b.name) * sortDir;
          return a.updatedAt.localeCompare(b.updatedAt) * sortDir;
        });
        files.sort((a, b) => {
          if (sortBy === 'name') return a.name.localeCompare(b.name) * sortDir;
          if (sortBy === 'size') return (a.sizeBytes - b.sizeBytes) * sortDir;
          return a.updatedAt.localeCompare(b.updatedAt) * sortDir;
        });
      }

      const publicFolders = ownerAllFolders
        .map((f) => ({ id: f.id, parentId: f.parentId, name: f.name }))
        .sort((a, b) => a.name.localeCompare(b.name));

      res.json({
        ok: true,
        currentFolderId,
        view,
        breadcrumbs: buildBreadcrumbs(store.folders, ownerKey, currentFolderId),
        folders,
        allFolders: publicFolders,
        files,
        storageUsedBytes: computeOwnerStorageBytes(store, ownerKey),
        storageLimitBytes: ownerStorageLimitBytes,
        maxUploadBytes,
        storageBackend: storageBackendInfo(),
        authenticated: Boolean(user),
        totalFilesCount: ownerAllFiles.length,
        starredCount:
          ownerAllFolders.filter((f) => f.starred).length +
          ownerAllFiles.filter((f) => f.starred).length,
      });
    });

    app.get('/api/drive/search-content', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (q.length < 2) {
        res.status(400).json({ error: 'Enter at least 2 characters to search inside files.' });
        return;
      }

      const qLower = q.toLowerCase();
      const store = loadStore();
      const ownerFiles = store.files
        .filter((f) => f.ownerKey === ownerKey)
        .filter(
          (f) => f.sizeBytes <= MAX_CONTENT_SEARCH_FILE_BYTES && isTextReadableFile(f.name, f.mimeType)
        )
        .slice(0, 200);

      const matches: Array<{
        fileId: string;
        fileName: string;
        folderId: string | null;
        lineNumber: number;
        snippet: string;
        matchCount: number;
      }> = [];

      let scannedFiles = 0;
      for (const file of ownerFiles) {
        const resolved = resolveSafeStoragePath(file.storageRelPath);
        if (!resolved || !fs.existsSync(resolved)) continue;
        try {
          const text = fs.readFileSync(resolved, 'utf8');
          scannedFiles += 1;
          const lower = text.toLowerCase();
          if (!lower.includes(qLower)) continue;

          const lines = text.split(/\r?\n/);
          let firstLine = 1;
          let firstSnippet = '';
          let matchCount = 0;
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(qLower)) {
              if (matchCount === 0) {
                firstLine = i + 1;
                firstSnippet = lines[i].trim().slice(0, 180);
              }
              matchCount += 1;
            }
          }
          if (matchCount > 0) {
            matches.push({
              fileId: file.id,
              fileName: file.name,
              folderId: file.folderId,
              lineNumber: firstLine,
              snippet: firstSnippet,
              matchCount,
            });
          }
          if (matches.length >= 40) break;
        } catch {
          // Skip unreadable files
        }
      }

      res.json({ ok: true, query: q, scannedFiles, matches });
    });

    app.post('/api/drive/folders', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const body = (req.body || {}) as { name?: unknown; parentId?: unknown };

      const name = sanitizeItemName(typeof body.name === 'string' ? body.name : '', '');
      if (!name) {
        res.status(400).json({ error: 'Enter a valid folder name.' });
        return;
      }

      const store = loadStore();
      const parentId =
        typeof body.parentId === 'string' && body.parentId.trim()
          ? body.parentId.trim()
          : null;

      if (
        parentId &&
        !store.folders.some((f) => f.id === parentId && f.ownerKey === ownerKey)
      ) {
        res.status(404).json({ error: 'Parent folder not found.' });
        return;
      }

      const duplicate = store.folders.some(
        (f) =>
          f.ownerKey === ownerKey &&
          (f.parentId ?? null) === parentId &&
          f.name.toLowerCase() === name.toLowerCase()
      );
      if (duplicate) {
        res.status(409).json({ error: `A folder named "${name}" already exists here.` });
        return;
      }

      const now = new Date().toISOString();
      const folder: VexDriveFolderItem = {
        id: `fld_${crypto.randomBytes(8).toString('hex')}`,
        ownerKey,
        parentId,
        name,
        starred: false,
        createdAt: now,
        updatedAt: now,
      };

      store.folders.push(folder);
      saveStore(store);

      res.status(201).json({ ok: true, folder });
    });

    app.post(
      '/api/drive/upload',
      express.raw({ type: '*/*', limit: `${Math.ceil(maxUploadBytes / (1024 * 1024)) + 2}mb` }),
      (req: Request, res: Response) => {
        const user = deps.getAuthenticatedUser(req);
        const ownerKey = sanitizeOwnerKey(req, user);
        const payload = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

        if (payload.length === 0) {
          res.status(400).json({ error: 'Empty file upload received.' });
          return;
        }
        if (payload.length > maxUploadBytes) {
          res.status(413).json({
            error: `File exceeds the ${Math.round(maxUploadBytes / (1024 * 1024))} MB per-file limit.`,
          });
          return;
        }

        const rawNameHeader =
          typeof req.headers['x-drive-filename'] === 'string'
            ? req.headers['x-drive-filename']
            : typeof req.query.filename === 'string'
            ? req.query.filename
            : 'upload.bin';
        const filename = decodeHeaderFilename(rawNameHeader);
        const mimeType = sanitizeMimeType(
          typeof req.headers['x-drive-mime'] === 'string'
            ? req.headers['x-drive-mime']
            : 'application/octet-stream',
          filename
        );
        const rawFolderHeader =
          typeof req.headers['x-drive-folder-id'] === 'string'
            ? req.headers['x-drive-folder-id'].trim()
            : '';
        const allowDuplicate =
          req.headers['x-drive-allow-duplicate'] === '1' || req.query.allowDuplicate === '1';

        const store = loadStore();
        const folderId = rawFolderHeader || null;
        if (
          folderId &&
          !store.folders.some((f) => f.id === folderId && f.ownerKey === ownerKey)
        ) {
          res.status(404).json({ error: 'Destination folder not found.' });
          return;
        }

        const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
        if (!allowDuplicate) {
          const existing = store.files.find(
            (f) =>
              f.ownerKey === ownerKey &&
              (f.folderId ?? null) === folderId &&
              ((f.sha256 && f.sha256 === sha256) ||
                (f.name.toLowerCase() === filename.toLowerCase() && f.sizeBytes === payload.length))
          );
          if (existing) {
            res.status(409).json({
              ok: false,
              duplicate: true,
              error: `"${existing.name}" already exists in this folder with identical content.`,
              existingFile: existing,
            });
            return;
          }
        }

        const used = computeOwnerStorageBytes(store, ownerKey);
        if (used + payload.length > ownerStorageLimitBytes) {
          const limitMb = Math.round(ownerStorageLimitBytes / (1024 * 1024));
          res.status(413).json({
            error: `VEX Drive storage limit (${limitMb} MB) reached. Delete unused files to free space.`,
          });
          return;
        }

        const fileId = `drv_${crypto.randomBytes(10).toString('hex')}`;
        const ownerDirRel = ownerKey;
        const relPath = path.join(ownerDirRel, fileId);
        const resolvedOwnerDir = resolveSafeStoragePath(ownerDirRel);
        const resolvedFilePath = resolveSafeStoragePath(relPath);

        if (!resolvedOwnerDir || !resolvedFilePath) {
          res.status(400).json({ error: 'Invalid storage path.' });
          return;
        }

        try {
          ensureDir(resolvedOwnerDir);
          fs.writeFileSync(resolvedFilePath, payload);
        } catch (err) {
          console.error('[VEX Drive Write Error]', err);
          res.status(500).json({ error: 'Failed to store uploaded file.' });
          return;
        }

        const now = new Date().toISOString();
        const fileItem: VexDriveFileItem = {
          id: fileId,
          ownerKey,
          folderId,
          name: filename,
          mimeType,
          sizeBytes: payload.length,
          storageRelPath: relPath,
          sha256,
          starred: false,
          lastAccessedAt: now,
          createdAt: now,
          updatedAt: now,
        };

        store.files.push(fileItem);
        saveStore(store);

        res.status(201).json({
          ok: true,
          file: fileItem,
          storageUsedBytes: used + payload.length,
          storageLimitBytes: ownerStorageLimitBytes,
        });
      }
    );

    // Rename, move, or star/unstar a file or folder (strictly owner-scoped)
    app.patch('/api/drive/items/:id', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const itemId = String(req.params.id || '').trim();
      const body = (req.body || {}) as {
        name?: unknown;
        starred?: unknown;
        folderId?: unknown;
        parentId?: unknown;
      };

      const store = loadStore();
      const now = new Date().toISOString();

      const folder = store.folders.find((f) => f.id === itemId && f.ownerKey === ownerKey);
      if (folder) {
        let changed = false;
        if (typeof body.name === 'string') {
          const nextName = sanitizeItemName(body.name, '');
          if (!nextName) {
            res.status(400).json({ error: 'Enter a valid folder name.' });
            return;
          }
          const targetParentId =
            body.parentId !== undefined
              ? typeof body.parentId === 'string' && body.parentId.trim()
                ? body.parentId.trim()
                : null
              : folder.parentId ?? null;
          const conflict = store.folders.some(
            (f) =>
              f.id !== folder.id &&
              f.ownerKey === ownerKey &&
              (f.parentId ?? null) === targetParentId &&
              f.name.toLowerCase() === nextName.toLowerCase()
          );
          if (conflict) {
            res.status(409).json({
              error: `A folder named "${nextName}" already exists in that location.`,
            });
            return;
          }
          folder.name = nextName;
          changed = true;
        }
        if (body.parentId !== undefined) {
          const nextParentId =
            typeof body.parentId === 'string' && body.parentId.trim()
              ? body.parentId.trim()
              : null;
          if (nextParentId) {
            const exists = store.folders.some(
              (f) => f.id === nextParentId && f.ownerKey === ownerKey
            );
            if (!exists) {
              res.status(404).json({ error: 'Target folder not found.' });
              return;
            }
            const descendants = getFolderDescendantIds(store.folders, ownerKey, folder.id);
            if (descendants.has(nextParentId)) {
              res.status(400).json({ error: 'Cannot move a folder into itself or a subfolder.' });
              return;
            }
          }
          folder.parentId = nextParentId;
          changed = true;
        }
        if (typeof body.starred === 'boolean') {
          folder.starred = body.starred;
          changed = true;
        }
        if (!changed) {
          res.status(400).json({ error: 'No valid update fields supplied.' });
          return;
        }
        folder.updatedAt = now;
        saveStore(store);
        res.json({ ok: true, kind: 'folder', item: folder });
        return;
      }

      const file = store.files.find((f) => f.id === itemId && f.ownerKey === ownerKey);
      if (file) {
        let changed = false;
        if (typeof body.name === 'string') {
          const nextName = sanitizeItemName(body.name, '');
          if (!nextName) {
            res.status(400).json({ error: 'Enter a valid file name.' });
            return;
          }
          file.name = nextName;
          file.mimeType = sanitizeMimeType(file.mimeType, nextName);
          changed = true;
        }
        if (body.folderId !== undefined) {
          const nextFolderId =
            typeof body.folderId === 'string' && body.folderId.trim()
              ? body.folderId.trim()
              : null;
          if (
            nextFolderId &&
            !store.folders.some((f) => f.id === nextFolderId && f.ownerKey === ownerKey)
          ) {
            res.status(404).json({ error: 'Destination folder not found.' });
            return;
          }
          file.folderId = nextFolderId;
          changed = true;
        }
        if (typeof body.starred === 'boolean') {
          file.starred = body.starred;
          changed = true;
        }
        if (!changed) {
          res.status(400).json({ error: 'No valid update fields supplied.' });
          return;
        }
        file.updatedAt = now;
        saveStore(store);
        res.json({ ok: true, kind: 'file', item: file });
        return;
      }

      res.status(404).json({ error: 'File or folder not found.' });
    });

    // Copy / duplicate a file into the same or another owner folder
    app.post('/api/drive/items/:id/copy', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const itemId = String(req.params.id || '').trim();
      const body = (req.body || {}) as { targetFolderId?: unknown };

      const store = loadStore();
      const source = store.files.find((f) => f.id === itemId && f.ownerKey === ownerKey);
      if (!source) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const targetFolderId =
        body.targetFolderId !== undefined
          ? typeof body.targetFolderId === 'string' && body.targetFolderId.trim()
            ? body.targetFolderId.trim()
            : null
          : source.folderId ?? null;

      if (
        targetFolderId &&
        !store.folders.some((f) => f.id === targetFolderId && f.ownerKey === ownerKey)
      ) {
        res.status(404).json({ error: 'Destination folder not found.' });
        return;
      }

      const used = computeOwnerStorageBytes(store, ownerKey);
      if (used + source.sizeBytes > ownerStorageLimitBytes) {
        res.status(413).json({
          error: 'Not enough VEX Drive storage space to copy this file.',
        });
        return;
      }

      const sourcePath = resolveSafeStoragePath(source.storageRelPath);
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        res.status(404).json({ error: 'Stored file payload is missing.' });
        return;
      }

      const newId = `drv_${crypto.randomBytes(10).toString('hex')}`;
      const newRelPath = path.join(ownerKey, newId);
      const destPath = resolveSafeStoragePath(newRelPath);
      const ownerDir = resolveSafeStoragePath(ownerKey);
      if (!destPath || !ownerDir) {
        res.status(400).json({ error: 'Invalid storage path.' });
        return;
      }

      try {
        ensureDir(ownerDir);
        fs.copyFileSync(sourcePath, destPath);
      } catch (err) {
        console.error('[VEX Drive Copy Error]', err);
        res.status(500).json({ error: 'Failed to duplicate file.' });
        return;
      }

      const existingNames = new Set(
        store.files
          .filter(
            (f) => f.ownerKey === ownerKey && (f.folderId ?? null) === targetFolderId
          )
          .map((f) => f.name.toLowerCase())
      );
      const now = new Date().toISOString();
      const copied: VexDriveFileItem = {
        id: newId,
        ownerKey,
        folderId: targetFolderId,
        name: buildCopyName(source.name, existingNames),
        mimeType: source.mimeType,
        sizeBytes: source.sizeBytes,
        storageRelPath: newRelPath,
        sha256: source.sha256,
        starred: false,
        lastAccessedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      store.files.push(copied);
      saveStore(store);

      res.status(201).json({
        ok: true,
        file: copied,
        storageUsedBytes: used + copied.sizeBytes,
        storageLimitBytes: ownerStorageLimitBytes,
      });
    });

    // Issue short-lived signed download link bound to owner + file
    app.post('/api/drive/items/:id/share-token', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const itemId = String(req.params.id || '').trim();
      const inline = req.body?.inline === true;

      const store = loadStore();
      const file = store.files.find((f) => f.id === itemId && f.ownerKey === ownerKey);
      if (!file) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const exp = Date.now() + DOWNLOAD_TOKEN_TTL_MS;
      const token = signDownloadToken({
        fid: file.id,
        own: ownerKey,
        exp,
        inl: inline ? 1 : 0,
      });
      res.json({
        ok: true,
        downloadUrl: `/api/drive/dl/${encodeURIComponent(token)}`,
        expiresAt: new Date(exp).toISOString(),
        ttlSeconds: Math.round(DOWNLOAD_TOKEN_TTL_MS / 1000),
      });
    });

    // Redeem signed temporary download link (works cleanly on Android downloads/previews)
    app.get('/api/drive/dl/:token', (req: Request, res: Response) => {
      const rawToken = String(req.params.token || '');
      const verified = verifyDownloadToken(rawToken);
      if (!verified) {
        res.status(403).json({ error: 'Download link is invalid or has expired.' });
        return;
      }

      const store = loadStore();
      const file = store.files.find(
        (f) => f.id === verified.fid && f.ownerKey === verified.own
      );
      if (!file) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const resolvedPath = resolveSafeStoragePath(file.storageRelPath);
      if (!resolvedPath || !fs.existsSync(resolvedPath)) {
        res.status(404).json({ error: 'Stored file payload is missing.' });
        return;
      }

      file.lastAccessedAt = new Date().toISOString();
      try {
        saveStore(store);
      } catch {
        // Non-fatal metadata touch failure
      }

      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader(
        'Content-Disposition',
        buildContentDisposition(verified.inl === 1 ? 'inline' : 'attachment', file.name)
      );
      res.sendFile(resolvedPath);
    });

    app.get('/api/drive/items/:id/download', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const itemId = String(req.params.id || '').trim();
      const inline = req.query.inline === '1';

      const store = loadStore();
      const file = store.files.find((f) => f.id === itemId && f.ownerKey === ownerKey);
      if (!file) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const resolvedPath = resolveSafeStoragePath(file.storageRelPath);
      if (!resolvedPath || !fs.existsSync(resolvedPath)) {
        res.status(404).json({ error: 'Stored file payload is missing.' });
        return;
      }

      file.lastAccessedAt = new Date().toISOString();
      try {
        saveStore(store);
      } catch {
        // Non-fatal
      }

      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader(
        'Content-Disposition',
        buildContentDisposition(inline ? 'inline' : 'attachment', file.name)
      );
      res.sendFile(resolvedPath);
    });

    // Download a folder (with nested subfolders) or selected file IDs as a real ZIP archive
    app.post('/api/drive/download-zip', express.json({ limit: '512kb' }), async (req: Request, res: Response) => {
      try {
        const user = deps.getAuthenticatedUser(req);
        const ownerKey = sanitizeOwnerKey(req, user);
        const body = (req.body || {}) as {
          folderId?: unknown;
          fileIds?: unknown;
          zipName?: unknown;
        };

        const store = loadStore();
        const targetFiles: Array<{ item: VexDriveFileItem; entryPath: string }> = [];
        let archiveBaseName = 'vex-drive-export';

        if (typeof body.folderId === 'string' && body.folderId.trim()) {
          const folder = store.folders.find(
            (f) => f.id === body.folderId && f.ownerKey === ownerKey
          );
          if (!folder) {
            res.status(404).json({ error: 'Folder not found.' });
            return;
          }
          archiveBaseName = sanitizeItemName(folder.name, 'vex-folder');
          const rootParts = buildFolderPathParts(store.folders, ownerKey, folder.id);
          const ids = getFolderDescendantIds(store.folders, ownerKey, folder.id);
          for (const file of store.files) {
            if (file.ownerKey === ownerKey && file.folderId && ids.has(file.folderId)) {
              const fullParts = buildFolderPathParts(store.folders, ownerKey, file.folderId);
              const relParts = fullParts.slice(Math.max(0, rootParts.length - 1));
              targetFiles.push({
                item: file,
                entryPath: sanitizeZipEntryPath([...relParts, file.name]),
              });
            }
          }
        } else if (Array.isArray(body.fileIds) && body.fileIds.length > 0) {
          const idSet = new Set(
            body.fileIds.filter((id): id is string => typeof id === 'string').slice(0, 150)
          );
          archiveBaseName = sanitizeItemName(
            typeof body.zipName === 'string' ? body.zipName.replace(/\.zip$/i, '') : 'vex-drive-files',
            'vex-drive-files'
          );
          for (const file of store.files) {
            if (file.ownerKey === ownerKey && idSet.has(file.id)) {
              const folderParts = buildFolderPathParts(store.folders, ownerKey, file.folderId);
              targetFiles.push({
                item: file,
                entryPath: sanitizeZipEntryPath([...folderParts, file.name]),
              });
            }
          }
        } else {
          res.status(400).json({ error: 'Select a folder or at least one file to download as ZIP.' });
          return;
        }

        if (targetFiles.length === 0) {
          res.status(400).json({ error: 'No files found to include in the ZIP archive.' });
          return;
        }

        const totalBytes = targetFiles.reduce((sum, t) => sum + t.item.sizeBytes, 0);
        if (totalBytes > MAX_DOWNLOAD_ZIP_BYTES) {
          res.status(413).json({
            error: `Selected files exceed the ${Math.round(MAX_DOWNLOAD_ZIP_BYTES / (1024 * 1024))} MB ZIP export limit.`,
          });
          return;
        }

        const zip = new JSZip();
        const usedPaths = new Set<string>();
        let addedCount = 0;

        for (const { item, entryPath } of targetFiles) {
          const resolved = resolveSafeStoragePath(item.storageRelPath);
          if (!resolved || !fs.existsSync(resolved)) continue;
          let finalPath = entryPath || sanitizeItemName(item.name, 'file.bin');
          if (usedPaths.has(finalPath.toLowerCase())) {
            const dot = finalPath.lastIndexOf('.');
            const base = dot > 0 ? finalPath.slice(0, dot) : finalPath;
            const ext = dot > 0 ? finalPath.slice(dot) : '';
            let n = 2;
            while (usedPaths.has(`${base}-${n}${ext}`.toLowerCase())) n += 1;
            finalPath = `${base}-${n}${ext}`;
          }
          usedPaths.add(finalPath.toLowerCase());
          zip.file(finalPath, fs.readFileSync(resolved));
          addedCount += 1;
        }

        if (addedCount === 0) {
          res.status(404).json({ error: 'Stored files could not be read for archive export.' });
          return;
        }

        const zipBuffer = await zip.generateAsync({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
        });
        const downloadName = archiveBaseName.toLowerCase().endsWith('.zip')
          ? archiveBaseName
          : `${archiveBaseName}.zip`;

        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('Content-Length', String(zipBuffer.length));
        res.setHeader('Content-Disposition', buildContentDisposition('attachment', downloadName));
        res.send(zipBuffer);
      } catch (err) {
        console.error('[VEX Drive ZIP Export Error]', err);
        res.status(500).json({ error: 'Failed to create ZIP archive.' });
      }
    });

    // AI integration for Drive files (owner-verified, uses existing VEX AI backend)
    app.post('/api/drive/ai-analyze', express.json({ limit: '512kb' }), async (req: Request, res: Response) => {
      try {
        if (!deps.aiHelper || !deps.aiHelper.isConfigured()) {
          res.status(503).json({
            error: 'VEX AI analysis is currently unavailable because GEMINI_API_KEY is not configured.',
          });
          return;
        }
        const rate = deps.aiHelper.checkRateLimit(req);
        if (!rate.allowed) {
          res.status(429).json({ error: 'Rate limit reached. Please wait a moment and try again.' });
          return;
        }

        const user = deps.getAuthenticatedUser(req);
        const ownerKey = sanitizeOwnerKey(req, user);
        const body = (req.body || {}) as {
          fileId?: unknown;
          action?: unknown;
          prompt?: unknown;
        };

        const fileId = typeof body.fileId === 'string' ? body.fileId.trim() : '';
        const actionRaw = typeof body.action === 'string' ? body.action.trim() : 'summarize';
        const allowedActions = new Set([
          'summarize',
          'analyze-code',
          'explain',
          'find-problems',
          'generate-docs',
        ]);
        const action = (allowedActions.has(actionRaw) ? actionRaw : 'summarize') as
          | 'summarize'
          | 'analyze-code'
          | 'explain'
          | 'find-problems'
          | 'generate-docs';

        const store = loadStore();
        const file = store.files.find((f) => f.id === fileId && f.ownerKey === ownerKey);
        if (!file) {
          res.status(404).json({ error: 'File not found.' });
          return;
        }

        if (!isTextReadableFile(file.name, file.mimeType)) {
          res.status(400).json({
            error: `"${file.name}" is a binary file type that cannot be directly analyzed as text yet.`,
          });
          return;
        }

        const resolved = resolveSafeStoragePath(file.storageRelPath);
        if (!resolved || !fs.existsSync(resolved)) {
          res.status(404).json({ error: 'Stored file payload is missing.' });
          return;
        }

        const rawText = fs.readFileSync(resolved, 'utf8');
        const truncated = rawText.length > MAX_AI_FILE_CHARS;
        const content = truncated ? rawText.slice(0, MAX_AI_FILE_CHARS) : rawText;

        const result = await deps.aiHelper.analyzeText({
          action,
          filename: file.name,
          mimeType: file.mimeType,
          content,
          prompt: typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1000) : undefined,
        });

        res.json({
          ok: true,
          fileId: file.id,
          fileName: file.name,
          action,
          truncated,
          result,
        });
      } catch (err) {
        console.error('[VEX Drive AI Analyze Error]', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to analyze file.',
        });
      }
    });

    app.delete('/api/drive/items/:id', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const itemId = String(req.params.id || '').trim();

      const store = loadStore();
      const fileIndex = store.files.findIndex(
        (f) => f.id === itemId && f.ownerKey === ownerKey
      );
      if (fileIndex !== -1) {
        const [removed] = store.files.splice(fileIndex, 1);
        removePhysicalFile(removed.storageRelPath);
        saveStore(store);
        res.json({
          ok: true,
          deletedFiles: 1,
          deletedFolders: 0,
          storageUsedBytes: computeOwnerStorageBytes(store, ownerKey),
        });
        return;
      }

      const targetFolder = store.folders.find(
        (f) => f.id === itemId && f.ownerKey === ownerKey
      );
      if (!targetFolder) {
        res.status(404).json({ error: 'File or folder not found.' });
        return;
      }

      const folderIdsToDelete = getFolderDescendantIds(store.folders, ownerKey, targetFolder.id);

      let deletedFiles = 0;
      const keptFiles: VexDriveFileItem[] = [];
      for (const file of store.files) {
        if (file.ownerKey === ownerKey && file.folderId && folderIdsToDelete.has(file.folderId)) {
          removePhysicalFile(file.storageRelPath);
          deletedFiles += 1;
        } else {
          keptFiles.push(file);
        }
      }

      const beforeFolders = store.folders.length;
      store.files = keptFiles;
      store.folders = store.folders.filter(
        (f) => !(f.ownerKey === ownerKey && folderIdsToDelete.has(f.id))
      );
      const deletedFolders = beforeFolders - store.folders.length;
      saveStore(store);

      res.json({
        ok: true,
        deletedFiles,
        deletedFolders,
        storageUsedBytes: computeOwnerStorageBytes(store, ownerKey),
      });
    });
  };

  return { registerRoutes };
}
