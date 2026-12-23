import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express, type Request, type Response } from 'express';

export interface VexDriveFolderItem {
  id: string;
  ownerKey: string;
  parentId: string | null;
  name: string;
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
  createdAt: string;
  updatedAt: string;
}

interface VexDriveStore {
  folders: VexDriveFolderItem[];
  files: VexDriveFileItem[];
  updatedAt: string;
}

export interface VexDriveServiceDeps {
  dataDir: string;
  writeJsonAtomic: (filePath: string, data: unknown) => void;
  readJsonSafe: <T>(filePath: string, fallback: T) => T;
  getAuthenticatedUser: (req: Request) => { id: string } | null;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB per file
const OWNER_STORAGE_LIMIT_BYTES = 100 * 1024 * 1024; // 100 MB per workspace owner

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

function sanitizeMimeType(raw: string): string {
  const clean = String(raw || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(clean)) {
    return clean;
  }
  return 'application/octet-stream';
}

function decodeHeaderFilename(raw: string | undefined): string {
  if (!raw) return 'upload.bin';
  try {
    return sanitizeItemName(decodeURIComponent(raw), 'upload.bin');
  } catch {
    return sanitizeItemName(raw, 'upload.bin');
  }
}

function buildContentDisposition(dispositionType: 'attachment' | 'inline', filename: string): string {
  const safeAscii = sanitizeItemName(filename, 'download.bin').replace(/["\\]/g, '_');
  const utf8Encoded = encodeURIComponent(safeAscii);
  return `${dispositionType}; filename="${safeAscii}"; filename*=UTF-8''${utf8Encoded}`;
}

export function createVexDriveService(deps: VexDriveServiceDeps) {
  const indexFilePath = path.resolve(deps.dataDir, 'vex-drive-index.json');
  const storageRoot = path.resolve(deps.dataDir, 'vex-drive');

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

  const buildBreadcrumbs = (
    folders: VexDriveFolderItem[],
    ownerKey: string,
    folderId: string | null
  ): Array<{ id: string | null; name: string }> => {
    const crumbs: Array<{ id: string | null; name: string }> = [{ id: null, name: 'VEX Drive' }];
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

  const registerRoutes = (app: Express): void => {
    ensureDir(storageRoot);

    app.get('/api/drive/items', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const store = loadStore();

      const rawFolderId = typeof req.query.folderId === 'string' ? req.query.folderId.trim() : '';
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

      const folderExists =
        !rawFolderId ||
        store.folders.some((f) => f.id === rawFolderId && f.ownerKey === ownerKey);
      const currentFolderId = rawFolderId && folderExists ? rawFolderId : null;

      let folders = store.folders.filter((f) => f.ownerKey === ownerKey);
      let files = store.files.filter((f) => f.ownerKey === ownerKey);

      if (q) {
        folders = folders.filter((f) => f.name.toLowerCase().includes(q));
        files = files.filter(
          (f) => f.name.toLowerCase().includes(q) || f.mimeType.toLowerCase().includes(q)
        );
      } else {
        folders = folders.filter((f) => (f.parentId ?? null) === currentFolderId);
        files = files.filter((f) => (f.folderId ?? null) === currentFolderId);
      }

      folders.sort((a, b) => a.name.localeCompare(b.name));
      files.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

      res.json({
        ok: true,
        currentFolderId,
        breadcrumbs: buildBreadcrumbs(store.folders, ownerKey, currentFolderId),
        folders,
        files,
        storageUsedBytes: computeOwnerStorageBytes(store, ownerKey),
        storageLimitBytes: OWNER_STORAGE_LIMIT_BYTES,
      });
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
        createdAt: now,
        updatedAt: now,
      };

      store.folders.push(folder);
      saveStore(store);

      res.status(201).json({ ok: true, folder });
    });

    app.post(
      '/api/drive/upload',
      express.raw({ type: '*/*', limit: '16mb' }),
      (req: Request, res: Response) => {
        const user = deps.getAuthenticatedUser(req);
        const ownerKey = sanitizeOwnerKey(req, user);
        const payload = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

        if (payload.length === 0) {
          res.status(400).json({ error: 'Empty file upload received.' });
          return;
        }
        if (payload.length > MAX_UPLOAD_BYTES) {
          res.status(413).json({
            error: `File exceeds the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB per-file limit.`,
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
            : 'application/octet-stream'
        );
        const rawFolderHeader =
          typeof req.headers['x-drive-folder-id'] === 'string'
            ? req.headers['x-drive-folder-id'].trim()
            : '';

        const store = loadStore();
        const folderId = rawFolderHeader || null;
        if (
          folderId &&
          !store.folders.some((f) => f.id === folderId && f.ownerKey === ownerKey)
        ) {
          res.status(404).json({ error: 'Destination folder not found.' });
          return;
        }

        const used = computeOwnerStorageBytes(store, ownerKey);
        if (used + payload.length > OWNER_STORAGE_LIMIT_BYTES) {
          res.status(413).json({
            error: 'VEX Drive storage limit (100 MB) reached. Delete unused files to free space.',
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
          res.status(500).json({ error: 'Failed to store uploaded file on disk.' });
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
          createdAt: now,
          updatedAt: now,
        };

        store.files.push(fileItem);
        saveStore(store);

        res.status(201).json({
          ok: true,
          file: fileItem,
          storageUsedBytes: used + payload.length,
          storageLimitBytes: OWNER_STORAGE_LIMIT_BYTES,
        });
      }
    );

    app.patch('/api/drive/items/:id', (req: Request, res: Response) => {
      const user = deps.getAuthenticatedUser(req);
      const ownerKey = sanitizeOwnerKey(req, user);
      const itemId = String(req.params.id || '').trim();
      const body = (req.body || {}) as { name?: unknown };
      const nextName = sanitizeItemName(typeof body.name === 'string' ? body.name : '', '');

      if (!nextName) {
        res.status(400).json({ error: 'Enter a valid name.' });
        return;
      }

      const store = loadStore();
      const now = new Date().toISOString();

      const folder = store.folders.find((f) => f.id === itemId && f.ownerKey === ownerKey);
      if (folder) {
        const conflict = store.folders.some(
          (f) =>
            f.id !== folder.id &&
            f.ownerKey === ownerKey &&
            (f.parentId ?? null) === (folder.parentId ?? null) &&
            f.name.toLowerCase() === nextName.toLowerCase()
        );
        if (conflict) {
          res.status(409).json({ error: `A folder named "${nextName}" already exists here.` });
          return;
        }
        folder.name = nextName;
        folder.updatedAt = now;
        saveStore(store);
        res.json({ ok: true, kind: 'folder', item: folder });
        return;
      }

      const file = store.files.find((f) => f.id === itemId && f.ownerKey === ownerKey);
      if (file) {
        file.name = nextName;
        file.updatedAt = now;
        saveStore(store);
        res.json({ ok: true, kind: 'file', item: file });
        return;
      }

      res.status(404).json({ error: 'File or folder not found.' });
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

      res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        buildContentDisposition(inline ? 'inline' : 'attachment', file.name)
      );
      res.sendFile(resolvedPath);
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

      // Collect folder and all nested descendant folders iteratively
      const folderIdsToDelete = new Set<string>([targetFolder.id]);
      let added = true;
      while (added) {
        added = false;
        for (const f of store.folders) {
          if (
            f.ownerKey === ownerKey &&
            f.parentId &&
            folderIdsToDelete.has(f.parentId) &&
            !folderIdsToDelete.has(f.id)
          ) {
            folderIdsToDelete.add(f.id);
            added = true;
          }
        }
      }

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
