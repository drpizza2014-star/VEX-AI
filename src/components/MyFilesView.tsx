import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  Bug,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  Eye,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSearch,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderInput,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Loader2,
  Pencil,
  Presentation,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
import type {
  GeneratedFileKind,
  GeneratedFileSpec,
  GeneratedZipEntry,
  SavedFileRecord,
} from '../types/generatedFiles.ts';
import {
  buildRealFileBlob,
  formatFileSize,
  triggerBlobDownload,
} from '../lib/fileBuilder.ts';
import {
  deleteSavedFile,
  listSavedFiles,
  MY_FILES_UPDATED_EVENT,
  savedRecordToSpec,
  updateSavedFileRecord,
} from '../lib/fileHistoryStore.ts';
import { inspectAndRecoverZip } from '../lib/zipInspector.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';
import { FilePreviewModal } from './FilePreviewModal.tsx';
import { ZipFixerPanel } from './ZipFixerPanel.tsx';
import { ErrorFixerPanel } from './ErrorFixerPanel.tsx';

type SubTab = 'drive' | 'zip-fix' | 'error-fix';
type DriveView = 'all' | 'recent' | 'starred';
type SortBy = 'updated' | 'name' | 'size';
type ViewMode = 'grid' | 'list';

interface DriveFolderItem {
  id: string;
  parentId: string | null;
  name: string;
  starred?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface DriveFolderOption {
  id: string;
  parentId: string | null;
  name: string;
}

interface DriveFileItem {
  id: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  starred?: boolean;
  lastAccessedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface DriveBreadcrumb {
  id: string | null;
  name: string;
}

interface StorageBackendInfo {
  mode: 'persistent-disk' | 'local-filesystem';
  persistentConfigured: boolean;
  maxUploadBytes: number;
  storageLimitBytes: number;
}

interface UploadQueueItem {
  id: string;
  file: File;
  name: string;
  sizeBytes: number;
  loadedBytes: number;
  progressPct: number;
  status: 'uploading' | 'done' | 'error' | 'duplicate' | 'cancelled';
  error?: string;
  folderId: string | null;
}

interface ContentSearchMatch {
  fileId: string;
  fileName: string;
  folderId: string | null;
  lineNumber: number;
  snippet: string;
  matchCount: number;
}

type ConfirmDeleteTarget =
  | { source: 'drive-file'; id: string; name: string }
  | { source: 'drive-folder'; id: string; name: string }
  | { source: 'saved-build'; id: string; name: string };

type RenameTarget =
  | { source: 'drive'; id: string; currentName: string; kind: 'file' | 'folder' }
  | { source: 'saved'; id: string; currentName: string };

type MoveTarget = {
  id: string;
  name: string;
  kind: 'file' | 'folder';
  currentParentId: string | null;
};

type AiAction = 'summarize' | 'analyze-code' | 'explain' | 'find-problems' | 'generate-docs';

const TEXT_FILE_EXT_RX =
  /\.(html?|css|scss|m?js|cjs|jsx|ts|tsx|py|java|kt|c|h|cpp|hpp|cs|go|rs|rb|php|swift|dart|sql|json|csv|md|markdown|txt|svg|xml|yaml|yml|toml|ini|env\.example|gitignore|sh)$/i;

interface MyFilesViewProps {
  authToken?: string | null;
  clientId?: string;
}

function isPreviewableDriveFile(file: DriveFileItem): boolean {
  const lower = file.name.toLowerCase();
  const mime = (file.mimeType || '').toLowerCase();
  return (
    mime.startsWith('text/') ||
    mime.startsWith('image/') ||
    mime.startsWith('audio/') ||
    mime.startsWith('video/') ||
    mime.includes('pdf') ||
    mime.includes('json') ||
    mime.includes('xml') ||
    mime.includes('javascript') ||
    TEXT_FILE_EXT_RX.test(lower)
  );
}

function isTextAnalyzable(file: DriveFileItem): boolean {
  const mime = (file.mimeType || '').toLowerCase();
  return (
    mime.startsWith('text/') ||
    mime.includes('json') ||
    mime.includes('xml') ||
    mime.includes('javascript') ||
    mime.includes('sql') ||
    mime.includes('csv') ||
    TEXT_FILE_EXT_RX.test(file.name.toLowerCase())
  );
}

function renderSavedTypeIcon(type: GeneratedFileKind) {
  switch (type) {
    case 'zip':
      return <FileArchive className="w-4 h-4 text-[#A5A49F] shrink-0" />;
    case 'xlsx':
      return <FileSpreadsheet className="w-4 h-4 text-[#A5A49F] shrink-0" />;
    case 'pptx':
      return <Presentation className="w-4 h-4 text-[#A5A49F] shrink-0" />;
    case 'pdf':
    case 'docx':
    case 'text':
      return <FileText className="w-4 h-4 text-[#A5A49F] shrink-0" />;
    default:
      return <FileCode2 className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
}

function renderDriveFileIcon(name: string, mimeType: string) {
  const lowerName = name.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();
  if (lowerMime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|ico)$/.test(lowerName)) {
    return <FileImage className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  if (lowerMime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(lowerName)) {
    return <FileVideo className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  if (lowerMime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(lowerName)) {
    return <FileAudio className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  if (lowerMime.includes('zip') || /\.(zip|tar|gz|rar|7z)$/.test(lowerName)) {
    return <FileArchive className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  if (lowerMime.includes('spreadsheet') || /\.(xlsx|xls|csv)$/.test(lowerName)) {
    return <FileSpreadsheet className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  if (lowerMime.includes('presentation') || /\.(pptx|ppt)$/.test(lowerName)) {
    return <Presentation className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  if (TEXT_FILE_EXT_RX.test(lowerName) || lowerMime.includes('javascript') || lowerMime.includes('json')) {
    return <FileCode2 className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  if (lowerMime.includes('pdf') || /\.(pdf|docx?|rtf|txt|md)$/.test(lowerName)) {
    return <FileText className="w-4 h-4 text-[#A5A49F] shrink-0" />;
  }
  return <FileIcon className="w-4 h-4 text-[#777670] shrink-0" />;
}

function getDriveExtensionBadge(name: string, mimeType: string): string {
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) return name.slice(dot + 1, dot + 6).toUpperCase();
  return (mimeType.split('/')[1] || 'FILE').slice(0, 6).toUpperCase();
}

function matchesDriveFilter(filterType: string, name: string, mimeType: string): boolean {
  if (filterType === 'all') return true;
  const lower = name.toLowerCase();
  const mime = (mimeType || '').toLowerCase();
  if (filterType === 'image') return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/.test(lower);
  if (filterType === 'zip') return mime.includes('zip') || /\.zip$/.test(lower);
  if (filterType === 'pdf') return mime.includes('pdf') || /\.pdf$/.test(lower);
  if (filterType === 'xlsx') return mime.includes('spreadsheet') || /\.(xlsx|csv)$/.test(lower);
  if (filterType === 'docx') return mime.includes('word') || /\.docx?$/.test(lower);
  if (filterType === 'pptx') return mime.includes('presentation') || /\.pptx?$/.test(lower);
  if (filterType === 'html') return /\.html?$/.test(lower);
  if (filterType === 'code') return TEXT_FILE_EXT_RX.test(lower) && !/\.txt$/.test(lower);
  if (filterType === 'text') return mime.startsWith('text/') || /\.(txt|md)$/.test(lower);
  return true;
}

export function MyFilesView({ authToken = null, clientId = '' }: MyFilesViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('drive');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [driveView, setDriveView] = useState<DriveView>('all');
  const [sortBy, setSortBy] = useState<SortBy>('updated');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Backend VEX Drive state
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<DriveBreadcrumb[]>([{ id: null, name: 'VEX Drive' }]);
  const [driveFolders, setDriveFolders] = useState<DriveFolderItem[]>([]);
  const [allFolders, setAllFolders] = useState<DriveFolderOption[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveNotice, setDriveNotice] = useState<string | null>(null);
  const [storageUsedBytes, setStorageUsedBytes] = useState(0);
  const [storageLimitBytes, setStorageLimitBytes] = useState(250 * 1024 * 1024);
  const [maxUploadBytes, setMaxUploadBytes] = useState(25 * 1024 * 1024);
  const [storageBackend, setStorageBackend] = useState<StorageBackendInfo | null>(null);
  const [starredCount, setStarredCount] = useState(0);
  const [selectedFileIds, setSelectedFileIds] = useState<Set<string>>(new Set());

  // Upload queue with cancellation
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const xhrMapRef = useRef<Map<string, XMLHttpRequest>>(new Map());
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const driveFileInputRef = useRef<HTMLInputElement>(null);
  const zipExtractInputRef = useRef<HTMLInputElement>(null);

  // Content Search
  const [contentSearchMode, setContentSearchMode] = useState(false);
  const [contentMatches, setContentMatches] = useState<ContentSearchMatch[]>([]);
  const [contentSearchBusy, setContentSearchBusy] = useState(false);

  // Modals
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderBusy, setNewFolderBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null);
  const [moveDestId, setMoveDestId] = useState<string>('');
  const [moveBusy, setMoveBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ConfirmDeleteTarget | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Drive File Preview modal
  const [drivePreviewFile, setDrivePreviewFile] = useState<DriveFileItem | null>(null);
  const [drivePreviewUrl, setDrivePreviewUrl] = useState<string | null>(null);
  const [drivePreviewText, setDrivePreviewText] = useState<string | null>(null);
  const [drivePreviewLoading, setDrivePreviewLoading] = useState(false);

  // Drive AI Analyzer modal
  const [aiFile, setAiFile] = useState<DriveFileItem | null>(null);
  const [aiAction, setAiAction] = useState<AiAction>('summarize');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiOutput, setAiOutput] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Local generated AI builds history
  const [savedFiles, setSavedFiles] = useState<SavedFileRecord[]>(() => listSavedFiles());
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [previewRecord, setPreviewRecord] = useState<SavedFileRecord | null>(null);
  const [editingRecord, setEditingRecord] = useState<SavedFileRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editZipIdx, setEditZipIdx] = useState(0);
  const [editZipEntries, setEditZipEntries] = useState<GeneratedZipEntry[]>([]);
  const [editError, setEditError] = useState<string | null>(null);

  const driveHeaders = useCallback(
    (extra?: Record<string, string>) =>
      crustAuthHeaders({
        ...(clientId ? { 'x-vex-client-id': clientId } : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...extra,
      }),
    [authToken, clientId]
  );

  const loadDriveItems = useCallback(
    async (
      folderId: string | null = currentFolderId,
      query = searchQuery,
      view: DriveView = driveView,
      sort: SortBy = sortBy,
      dir: 'asc' | 'desc' = sortDir
    ) => {
      setDriveLoading(true);
      setDriveError(null);
      try {
        const params = new URLSearchParams();
        if (folderId && view === 'all') params.set('folderId', folderId);
        if (query.trim() && !contentSearchMode) params.set('q', query.trim());
        params.set('view', view);
        params.set('sortBy', sort);
        params.set('sortDir', dir);
        const res = await fetch(apiUrl(`/api/drive/items?${params.toString()}`), {
          credentials: 'include',
          headers: driveHeaders(),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          breadcrumbs?: DriveBreadcrumb[];
          folders?: DriveFolderItem[];
          allFolders?: DriveFolderOption[];
          files?: DriveFileItem[];
          storageUsedBytes?: number;
          storageLimitBytes?: number;
          maxUploadBytes?: number;
          storageBackend?: StorageBackendInfo;
          starredCount?: number;
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not load VEX Drive items.');
        }
        setDriveFolders(Array.isArray(data.folders) ? data.folders : []);
        setAllFolders(Array.isArray(data.allFolders) ? data.allFolders : []);
        setDriveFiles(Array.isArray(data.files) ? data.files : []);
        if (Array.isArray(data.breadcrumbs)) setBreadcrumbs(data.breadcrumbs);
        if (typeof data.storageUsedBytes === 'number') setStorageUsedBytes(data.storageUsedBytes);
        if (typeof data.storageLimitBytes === 'number') setStorageLimitBytes(data.storageLimitBytes);
        if (typeof data.maxUploadBytes === 'number') setMaxUploadBytes(data.maxUploadBytes);
        if (data.storageBackend) setStorageBackend(data.storageBackend);
        if (typeof data.starredCount === 'number') setStarredCount(data.starredCount);
      } catch (err) {
        setDriveError(err instanceof Error ? err.message : 'Unable to reach VEX Drive.');
      } finally {
        setDriveLoading(false);
      }
    },
    [currentFolderId, searchQuery, driveView, sortBy, sortDir, contentSearchMode, driveHeaders]
  );

  useEffect(() => {
    void loadDriveItems(currentFolderId, searchQuery, driveView, sortBy, sortDir);
  }, [loadDriveItems, currentFolderId, searchQuery, driveView, sortBy, sortDir, authToken]);

  const reloadHistory = useCallback(() => setSavedFiles(listSavedFiles()), []);
  useEffect(() => {
    const handler = () => reloadHistory();
    window.addEventListener(MY_FILES_UPDATED_EVENT, handler);
    return () => window.removeEventListener(MY_FILES_UPDATED_EVENT, handler);
  }, [reloadHistory]);

  const filteredSavedFiles = useMemo(() => {
    if (currentFolderId !== null || driveView !== 'all') return [];
    const q = searchQuery.trim().toLowerCase();
    return savedFiles.filter((f) => {
      if (filterType !== 'all' && f.type !== filterType) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.type.toLowerCase().includes(q) ||
        (f.summary ?? '').toLowerCase().includes(q)
      );
    });
  }, [savedFiles, searchQuery, filterType, currentFolderId, driveView]);

  const filteredDriveFiles = useMemo(
    () => driveFiles.filter((f) => matchesDriveFilter(filterType, f.name, f.mimeType)),
    [driveFiles, filterType]
  );

  const uploadSingleFile = useCallback(
    async (
      file: File,
      options?: { allowDuplicate?: boolean; targetFolderId?: string | null; queueId?: string }
    ) => {
      const queueId =
        options?.queueId || `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const targetFolderId =
        options?.targetFolderId !== undefined ? options.targetFolderId : currentFolderId;

      if (file.size === 0) {
        setUploadQueue((prev) => [
          {
            id: queueId,
            file,
            name: file.name,
            sizeBytes: 0,
            loadedBytes: 0,
            progressPct: 0,
            status: 'error',
            error: 'Empty file skipped.',
            folderId: targetFolderId,
          },
          ...prev.filter((q) => q.id !== queueId),
        ]);
        return;
      }

      if (file.size > maxUploadBytes) {
        const mb = Math.round(maxUploadBytes / (1024 * 1024));
        setUploadQueue((prev) => [
          {
            id: queueId,
            file,
            name: file.name,
            sizeBytes: file.size,
            loadedBytes: 0,
            progressPct: 0,
            status: 'error',
            error: `File exceeds ${mb} MB upload limit.`,
            folderId: targetFolderId,
          },
          ...prev.filter((q) => q.id !== queueId),
        ]);
        return;
      }

      setUploadQueue((prev) => [
        {
          id: queueId,
          file,
          name: file.name,
          sizeBytes: file.size,
          loadedBytes: 0,
          progressPct: 0,
          status: 'uploading',
          folderId: targetFolderId,
        },
        ...prev.filter((q) => q.id !== queueId),
      ]);

      await new Promise<void>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhrMapRef.current.set(queueId, xhr);
        xhr.open('POST', apiUrl('/api/drive/upload'), true);
        xhr.withCredentials = true;

        const headers = driveHeaders({
          'Content-Type': 'application/octet-stream',
          'x-drive-filename': encodeURIComponent(file.name),
          'x-drive-mime': file.type || 'application/octet-stream',
          ...(targetFolderId ? { 'x-drive-folder-id': targetFolderId } : {}),
          ...(options?.allowDuplicate ? { 'x-drive-allow-duplicate': '1' } : {}),
        });
        for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);

        xhr.upload.onprogress = (ev) => {
          if (!ev.lengthComputable) return;
          const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
          setUploadQueue((prev) =>
            prev.map((q) => (q.id === queueId ? { ...q, loadedBytes: ev.loaded, progressPct: pct } : q))
          );
        };

        xhr.onload = () => {
          xhrMapRef.current.delete(queueId);
          if (xhr.status >= 200 && xhr.status < 300) {
            setUploadQueue((prev) =>
              prev.map((q) =>
                q.id === queueId ? { ...q, loadedBytes: file.size, progressPct: 100, status: 'done' } : q
              )
            );
            void loadDriveItems();
          } else {
            let msg = 'Upload failed.';
            let isDuplicate = false;
            try {
              const parsed = JSON.parse(xhr.responseText) as { error?: string; duplicate?: boolean };
              if (parsed.error) msg = parsed.error;
              if (parsed.duplicate) isDuplicate = true;
            } catch {
              // ignore parse failure
            }
            setUploadQueue((prev) =>
              prev.map((q) =>
                q.id === queueId
                  ? { ...q, status: isDuplicate ? 'duplicate' : 'error', error: msg }
                  : q
              )
            );
          }
          resolve();
        };

        xhr.onabort = () => {
          xhrMapRef.current.delete(queueId);
          setUploadQueue((prev) =>
            prev.map((q) => (q.id === queueId ? { ...q, status: 'cancelled', error: 'Cancelled' } : q))
          );
          resolve();
        };

        xhr.onerror = () => {
          xhrMapRef.current.delete(queueId);
          setUploadQueue((prev) =>
            prev.map((q) => (q.id === queueId ? { ...q, status: 'error', error: 'Network error.' } : q))
          );
          resolve();
        };

        xhr.send(file);
      });
    },
    [currentFolderId, maxUploadBytes, driveHeaders, loadDriveItems]
  );

  const uploadFilesToDrive = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      for (const file of list) {
        await uploadSingleFile(file);
      }
    },
    [uploadSingleFile]
  );

  const cancelUpload = (id: string) => {
    const xhr = xhrMapRef.current.get(id);
    if (xhr) xhr.abort();
  };

  const handleUploadAndExtractZip = async (zipFile: File | undefined) => {
    if (!zipFile) return;
    setDriveError(null);
    setDriveNotice(`Scanning ${zipFile.name} safely…`);
    try {
      const report = await inspectAndRecoverZip(zipFile);
      const usable = report.entries.filter(
        (e) => e.safePath && e.data && (e.status === 'valid' || e.status === 'recovered')
      );
      if (usable.length === 0) {
        setDriveNotice(null);
        setDriveError('No valid files could be extracted from that ZIP archive.');
        return;
      }
      // Also upload the extracted files into the current folder
      setDriveNotice(`Uploading ${usable.length} extracted file(s) from ${zipFile.name}…`);
      for (const entry of usable.slice(0, 40)) {
        if (!entry.data || !entry.safePath) continue;
        const copy = new Uint8Array(entry.data.byteLength);
        copy.set(entry.data);
        const flatName = entry.safePath.replace(/\//g, '__');
        await uploadSingleFile(new File([copy], flatName), { allowDuplicate: true });
      }
      setDriveNotice(`Extracted and uploaded up to ${Math.min(40, usable.length)} file(s) from ${zipFile.name}.`);
    } catch (err) {
      setDriveNotice(null);
      setDriveError(err instanceof Error ? err.message : 'ZIP extraction failed.');
    }
  };

  const handleRunContentSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setDriveError('Enter at least 2 characters to search inside documents.');
      return;
    }
    setContentSearchBusy(true);
    setDriveError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/drive/search-content?q=${encodeURIComponent(q)}`),
        { credentials: 'include', headers: driveHeaders() }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        matches?: ContentSearchMatch[];
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Content search failed.');
      setContentMatches(Array.isArray(data.matches) ? data.matches : []);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Content search failed.');
    } finally {
      setContentSearchBusy(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || newFolderBusy) return;
    setNewFolderBusy(true);
    setDriveError(null);
    try {
      const res = await fetch(apiUrl('/api/drive/folders'), {
        method: 'POST',
        credentials: 'include',
        headers: driveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: trimmed, parentId: currentFolderId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not create folder.');
      setNewFolderName('');
      setNewFolderOpen(false);
      await loadDriveItems();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not create folder.');
    } finally {
      setNewFolderBusy(false);
    }
  };

  const handleSubmitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || renameBusy) return;
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    setRenameBusy(true);
    setDriveError(null);
    try {
      if (renameTarget.source === 'drive') {
        const res = await fetch(apiUrl(`/api/drive/items/${encodeURIComponent(renameTarget.id)}`), {
          method: 'PATCH',
          credentials: 'include',
          headers: driveHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ name: trimmed }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Rename failed.');
        await loadDriveItems();
      } else {
        updateSavedFileRecord(renameTarget.id, { name: trimmed });
        reloadHistory();
      }
      setRenameTarget(null);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not rename item.');
    } finally {
      setRenameBusy(false);
    }
  };

  const handleSubmitMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget || moveBusy) return;
    setMoveBusy(true);
    setDriveError(null);
    try {
      const payload =
        moveTarget.kind === 'folder'
          ? { parentId: moveDestId || null }
          : { folderId: moveDestId || null };
      const res = await fetch(apiUrl(`/api/drive/items/${encodeURIComponent(moveTarget.id)}`), {
        method: 'PATCH',
        credentials: 'include',
        headers: driveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Move failed.');
      setMoveTarget(null);
      setDriveNotice(`Moved "${moveTarget.name}".`);
      await loadDriveItems();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not move item.');
    } finally {
      setMoveBusy(false);
    }
  };

  const handleToggleStar = async (id: string, nextStarred: boolean) => {
    setDriveError(null);
    try {
      const res = await fetch(apiUrl(`/api/drive/items/${encodeURIComponent(id)}`), {
        method: 'PATCH',
        credentials: 'include',
        headers: driveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ starred: nextStarred }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not update star.');
      }
      await loadDriveItems();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not update star.');
    }
  };

  const handleCopyFile = async (file: DriveFileItem) => {
    setDriveError(null);
    try {
      const res = await fetch(apiUrl(`/api/drive/items/${encodeURIComponent(file.id)}/copy`), {
        method: 'POST',
        credentials: 'include',
        headers: driveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ targetFolderId: file.folderId }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; file?: DriveFileItem };
      if (!res.ok) throw new Error(data.error || 'Duplicate failed.');
      setDriveNotice(`Created copy: ${data.file?.name || file.name}`);
      await loadDriveItems();
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not copy file.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    setDriveError(null);
    try {
      if (deleteTarget.source === 'saved-build') {
        deleteSavedFile(deleteTarget.id);
        reloadHistory();
      } else {
        const res = await fetch(apiUrl(`/api/drive/items/${encodeURIComponent(deleteTarget.id)}`), {
          method: 'DELETE',
          credentials: 'include',
          headers: driveHeaders(),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Delete failed.');
        if (deleteTarget.source === 'drive-folder' && currentFolderId === deleteTarget.id) {
          setCurrentFolderId(null);
        } else {
          setSelectedFileIds((prev) => {
            const next = new Set(prev);
            next.delete(deleteTarget.id);
            return next;
          });
          await loadDriveItems();
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not delete item.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const requestSignedDownloadUrl = async (fileId: string, inline = false): Promise<string> => {
    const res = await fetch(
      apiUrl(`/api/drive/items/${encodeURIComponent(fileId)}/share-token`),
      {
        method: 'POST',
        credentials: 'include',
        headers: driveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ inline }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      downloadUrl?: string;
    };
    if (!res.ok || !data.downloadUrl) {
      throw new Error(data.error || 'Could not generate temporary download link.');
    }
    return apiUrl(data.downloadUrl);
  };

  const handleDownloadDriveFile = async (file: DriveFileItem) => {
    setDriveError(null);
    try {
      const signedUrl = await requestSignedDownloadUrl(file.id, false);
      const a = document.createElement('a');
      a.href = signedUrl;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setDriveNotice(`Started download: ${file.name}`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleDownloadZipExport = async (payload: {
    folderId?: string;
    fileIds?: string[];
    zipName?: string;
  }) => {
    setDriveError(null);
    setDriveNotice('Preparing ZIP archive…');
    try {
      const res = await fetch(apiUrl('/api/drive/download-zip'), {
        method: 'POST',
        credentials: 'include',
        headers: driveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'ZIP export failed.');
      }
      const blob = await res.blob();
      const name = payload.zipName
        ? payload.zipName.endsWith('.zip')
          ? payload.zipName
          : `${payload.zipName}.zip`
        : 'vex-drive-export.zip';
      triggerBlobDownload(blob, name);
      setDriveNotice(`Downloaded ${name}.`);
    } catch (err) {
      setDriveNotice(null);
      setDriveError(err instanceof Error ? err.message : 'ZIP export failed.');
    }
  };

  const openDrivePreview = async (file: DriveFileItem) => {
    setDrivePreviewFile(file);
    setDrivePreviewUrl(null);
    setDrivePreviewText(null);
    setDrivePreviewLoading(true);
    try {
      const signedUrl = await requestSignedDownloadUrl(file.id, true);
      setDrivePreviewUrl(signedUrl);
      if (isTextAnalyzable(file) && file.sizeBytes <= 600 * 1024) {
        const textRes = await fetch(signedUrl);
        if (textRes.ok) {
          setDrivePreviewText(await textRes.text());
        }
      }
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Preview failed.');
      setDrivePreviewFile(null);
    } finally {
      setDrivePreviewLoading(false);
    }
  };

  const handleRunDriveAi = async (file: DriveFileItem, action: AiAction) => {
    setAiFile(file);
    setAiAction(action);
    setAiBusy(true);
    setAiError(null);
    setAiOutput(null);
    try {
      const res = await fetch(apiUrl('/api/drive/ai-analyze'), {
        method: 'POST',
        credentials: 'include',
        headers: driveHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ fileId: file.id, action, prompt: aiPrompt.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        result?: string;
        truncated?: boolean;
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'AI analysis failed.');
      setAiOutput(data.result || 'No output returned.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI analysis failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveErrorFixToDrive = async (file: {
    name: string;
    content: string;
    mimeType: string;
  }) => {
    const f = new File([file.content], file.name, { type: file.mimeType });
    await uploadSingleFile(f, { allowDuplicate: true });
  };

  const handleDownloadSaved = async (record: SavedFileRecord) => {
    try {
      const built = await buildRealFileBlob(savedRecordToSpec(record));
      triggerBlobDownload(built.blob, record.name);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const openEditor = (record: SavedFileRecord) => {
    setEditingRecord(record);
    setEditName(record.name);
    setEditError(null);
    if (record.type === 'zip' && record.entries) {
      setEditZipEntries(record.entries.map((e) => ({ ...e })));
      setEditZipIdx(0);
      setEditContent(record.entries[0]?.content ?? '');
    } else {
      setEditZipEntries([]);
      setEditContent(record.content);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingRecord) return;
    setEditError(null);
    try {
      const nextEntries =
        editingRecord.type === 'zip'
          ? editZipEntries.map((e, i) => (i === editZipIdx ? { ...e, content: editContent } : e))
          : undefined;
      const nextSpec: GeneratedFileSpec = {
        ...savedRecordToSpec(editingRecord),
        name: editName.trim() || editingRecord.name,
        content:
          editingRecord.type === 'zip'
            ? (nextEntries ?? []).map((e) => e.path).join('\n')
            : editContent,
        entries: nextEntries,
      };
      const built = await buildRealFileBlob(nextSpec);
      updateSavedFileRecord(editingRecord.id, {
        name: nextSpec.name,
        content: nextSpec.content,
        entries: nextSpec.entries,
        sizeBytes: built.sizeBytes,
      });
      setEditingRecord(null);
      reloadHistory();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not save file changes.');
    }
  };

  const navItems: Array<{ id: SubTab; label: string; icon: typeof HardDrive }> = [
    { id: 'drive', label: 'VEX Drive', icon: HardDrive },
    { id: 'zip-fix', label: 'ZIP Fixer', icon: Bug },
    { id: 'error-fix', label: 'Error Fixer', icon: Wrench },
  ];

  const storagePct = Math.min(100, Math.round((storageUsedBytes / Math.max(1, storageLimitBytes)) * 100));
  const availableBytes = Math.max(0, storageLimitBytes - storageUsedBytes);
  const totalDriveCount = driveFolders.length + filteredDriveFiles.length + filteredSavedFiles.length;

  return (
    <div
      className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[#141413] text-[#F5F4F0]"
      onDragEnter={(e) => {
        if (subTab !== 'drive' || !e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDragOver(true);
      }}
      onDragOver={(e) => {
        if (subTab !== 'drive' || !e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (subTab !== 'drive') return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragOver(false);
      }}
      onDrop={(e) => {
        if (subTab !== 'drive') return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDragOver(false);
        if (e.dataTransfer?.files?.length) void uploadFilesToDrive(e.dataTransfer.files);
      }}
    >
      {isDragOver && subTab === 'drive' && (
        <div className="absolute inset-0 z-40 bg-[#141413]/90 border-2 border-dashed border-[#D97757] m-3 rounded-xl flex flex-col items-center justify-center gap-2 pointer-events-none">
          <UploadCloud className="w-8 h-8 text-[#D97757]" />
          <p className="text-sm font-semibold text-[#F5F4F0]">Drop files to upload to VEX Drive</p>
          <p className="text-xs text-[#A5A49F]">
            Target: {breadcrumbs[breadcrumbs.length - 1]?.name ?? 'VEX Drive'} · Max {formatFileSize(maxUploadBytes)}
          </p>
        </div>
      )}

      {/* Sub-navigation: strictly VEX Drive | ZIP Fixer | Error Fixer */}
      <div className="border-b border-[#343431] bg-[#1B1B19] px-3 sm:px-6 py-2 flex items-center gap-1.5 touch-scroll-x select-none shrink-0">
        {navItems.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`min-h-[36px] px-3 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === id
                ? 'bg-[#D97757] text-[#141413] font-semibold'
                : 'bg-transparent text-[#A5A49F] hover:text-[#F5F4F0] hover:bg-[#2B2B28] border border-[#343431]'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable workspace */}
      <div className="flex-1 min-h-0 touch-scroll p-4 sm:p-6 pb-8">
        <div className="max-w-5xl mx-auto space-y-4">
          {subTab === 'drive' && (
            <>
              {/* Header + Storage Meter + Primary Actions */}
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-lg sm:text-xl font-semibold text-[#F5F4F0]">
                      VEX Drive
                    </h1>
                    {storageBackend && !storageBackend.persistentConfigured && (
                      <span className="px-2 py-0.5 rounded bg-[#262624] border border-[#343431] text-[10px] text-[#A5A49F]">
                        Local filesystem storage
                      </span>
                    )}
                    {storageBackend?.persistentConfigured && (
                      <span className="px-2 py-0.5 rounded bg-[#262624] border border-[#343431] text-[10px] text-[#F5F4F0]">
                        Persistent disk connected
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 max-w-md">
                    <div className="h-1.5 flex-1 rounded-full bg-[#262624] overflow-hidden">
                      <div
                        className="h-full bg-[#D97757] transition-all"
                        style={{ width: `${storagePct}%` }}
                      />
                    </div>
                    <span className="text-[11px] text-[#A5A49F] tabular-nums shrink-0">
                      {formatFileSize(storageUsedBytes)} used · {formatFileSize(availableBytes)} free
                    </span>
                  </div>
                  <p className="text-[11px] text-[#777670]">
                    Max {formatFileSize(maxUploadBytes)} per file · Private per-account access · Signed temporary links
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <input
                    ref={driveFileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) void uploadFilesToDrive(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={zipExtractInputRef}
                    type="file"
                    accept=".zip,application/zip"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadAndExtractZip(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => driveFileInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload
                  </button>
                  <button
                    type="button"
                    onClick={() => zipExtractInputRef.current?.click()}
                    className="min-h-[36px] px-3 rounded-lg border border-[#343431] bg-[#20201E] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FileArchive className="w-3.5 h-3.5 text-[#A5A49F]" />
                    Extract ZIP
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewFolderName('');
                      setNewFolderOpen(true);
                    }}
                    className="min-h-[36px] px-3 rounded-lg border border-[#343431] bg-[#20201E] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-[#A5A49F]" />
                    Folder
                  </button>
                </div>
              </div>

              {/* View Tabs + Sort + Search Bar */}
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 bg-[#1B1B19] border border-[#343431] rounded-lg p-0.5">
                    {(
                      [
                        { id: 'all', label: 'All Files', icon: HardDrive },
                        { id: 'recent', label: 'Recent', icon: Clock },
                        { id: 'starred', label: `Starred${starredCount ? ` (${starredCount})` : ''}`, icon: Star },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setDriveView(id);
                          setContentMatches([]);
                        }}
                        className={`min-h-[30px] px-2.5 rounded-md text-xs inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          driveView === id
                            ? 'bg-[#2B2B28] text-[#F5F4F0] font-medium'
                            : 'text-[#A5A49F] hover:text-[#F5F4F0]'
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {selectedFileIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleDownloadZipExport({
                            fileIds: Array.from(selectedFileIds),
                            zipName: 'vex-drive-selected.zip',
                          })
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-[#262624] hover:bg-[#2B2B28] border border-[#343431] text-xs text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        ZIP ({selectedFileIds.size})
                      </button>
                    )}
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as SortBy)}
                      aria-label="Sort files"
                      className="min-h-[32px] px-2 rounded-lg bg-[#262624] border border-[#343431] text-xs text-[#F5F4F0] focus:outline-none focus:border-[#D97757]"
                    >
                      <option value="updated">Sort: Modified</option>
                      <option value="name">Sort: Name</option>
                      <option value="size">Sort: Size</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      aria-label="Toggle sort direction"
                      className="min-h-[32px] min-w-[32px] rounded-lg bg-[#262624] hover:bg-[#2B2B28] border border-[#343431] text-[#A5A49F] hover:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer"
                    >
                      <ArrowDownUp className="w-3.5 h-3.5" />
                    </button>
                    <div className="inline-flex rounded-lg border border-[#343431] bg-[#1B1B19] p-0.5">
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        aria-label="Grid view"
                        className={`min-h-[28px] min-w-[28px] rounded flex items-center justify-center cursor-pointer ${
                          viewMode === 'grid' ? 'bg-[#2B2B28] text-[#F5F4F0]' : 'text-[#777670]'
                        }`}
                      >
                        <LayoutGrid className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('list')}
                        aria-label="List view"
                        className={`min-h-[28px] min-w-[28px] rounded flex items-center justify-center cursor-pointer ${
                          viewMode === 'list' ? 'bg-[#2B2B28] text-[#F5F4F0]' : 'text-[#777670]'
                        }`}
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Breadcrumbs + Search + Content Search + Type Filter */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  {driveView === 'all' ? (
                    <nav className="flex items-center gap-1 touch-scroll-x select-none text-xs min-w-0 py-0.5">
                      {breadcrumbs.map((crumb, idx) => {
                        const isLast = idx === breadcrumbs.length - 1;
                        return (
                          <React.Fragment key={crumb.id ?? 'root'}>
                            {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#777670] shrink-0" />}
                            <button
                              type="button"
                              onClick={() => setCurrentFolderId(crumb.id)}
                              className={`px-2 py-1 rounded-md whitespace-nowrap cursor-pointer ${
                                isLast
                                  ? 'bg-[#262624] text-[#F5F4F0] font-medium'
                                  : 'text-[#A5A49F] hover:text-[#F5F4F0] hover:bg-[#2B2B28]'
                              }`}
                            >
                              {crumb.name}
                            </button>
                          </React.Fragment>
                        );
                      })}
                    </nav>
                  ) : (
                    <span className="text-xs text-[#A5A49F]">
                      Showing {driveView === 'recent' ? 'recently accessed files' : 'starred items'}
                    </span>
                  )}

                  <form
                    onSubmit={(e) => {
                      if (contentSearchMode) void handleRunContentSearch(e);
                      else e.preventDefault();
                    }}
                    className="flex items-center gap-1.5 shrink-0"
                  >
                    <div className="relative flex-1 sm:w-56">
                      <Search className="w-3.5 h-3.5 text-[#777670] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          if (!e.target.value.trim()) setContentMatches([]);
                        }}
                        placeholder={contentSearchMode ? 'Search inside files…' : 'Search names…'}
                        className="w-full min-h-[36px] pl-8 pr-2.5 rounded-lg bg-[#262624] border border-[#343431] text-xs text-[#F5F4F0] placeholder-[#777670] focus:outline-none focus:border-[#D97757]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setContentSearchMode((v) => !v);
                        setContentMatches([]);
                      }}
                      title="Toggle search inside document text"
                      className={`min-h-[36px] px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 cursor-pointer ${
                        contentSearchMode
                          ? 'bg-[#D97757]/15 border-[#D97757]/50 text-[#D97757]'
                          : 'bg-[#262624] border-[#343431] text-[#A5A49F] hover:text-[#F5F4F0]'
                      }`}
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Text</span>
                    </button>
                    {contentSearchMode && (
                      <button
                        type="submit"
                        disabled={contentSearchBusy}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#262624] hover:bg-[#2B2B28] border border-[#343431] text-xs text-[#F5F4F0] cursor-pointer"
                      >
                        {contentSearchBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Go'}
                      </button>
                    )}
                    <select
                      value={filterType}
                      onChange={(e) => setFilterType(e.target.value)}
                      aria-label="Filter file type"
                      className="min-h-[36px] px-2 rounded-lg bg-[#262624] border border-[#343431] text-xs text-[#F5F4F0] focus:outline-none focus:border-[#D97757]"
                    >
                      <option value="all">All</option>
                      <option value="image">Images</option>
                      <option value="html">HTML</option>
                      <option value="code">Code</option>
                      <option value="text">Text</option>
                      <option value="pdf">PDF</option>
                      <option value="docx">DOCX</option>
                      <option value="xlsx">XLSX</option>
                      <option value="pptx">PPTX</option>
                      <option value="zip">ZIP</option>
                    </select>
                  </form>
                </div>
              </div>

              {/* In-Document Content Search Matches */}
              {contentMatches.length > 0 && (
                <div className="rounded-xl border border-[#343431] bg-[#20201E] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F5F4F0]">
                      Text Matches ({contentMatches.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setContentMatches([])}
                      className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {contentMatches.map((m) => (
                      <div key={`${m.fileId}-${m.lineNumber}`} className="rounded-lg bg-[#1B1B19] border border-[#343431] p-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#F5F4F0] truncate">{m.fileName}</span>
                          <span className="text-[10px] text-[#A5A49F] shrink-0">
                            Line {m.lineNumber} · {m.matchCount} hit{m.matchCount === 1 ? '' : 's'}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-[#A5A49F] truncate mt-0.5">{m.snippet}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Upload Progress Queue */}
              {uploadQueue.length > 0 && (
                <div className="rounded-xl border border-[#343431] bg-[#20201E] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F5F4F0]">
                      Uploads ({uploadQueue.filter((u) => u.status === 'uploading').length} active)
                    </span>
                    <button
                      type="button"
                      onClick={() => setUploadQueue((prev) => prev.filter((u) => u.status === 'uploading'))}
                      className="text-[11px] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                    >
                      Clear finished
                    </button>
                  </div>
                  <div className="space-y-2">
                    {uploadQueue.slice(0, 6).map((item) => (
                      <div key={item.id} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[#F5F4F0] font-medium">{item.name}</span>
                          <div className="flex items-center gap-2 shrink-0 text-[11px]">
                            {item.status === 'uploading' && (
                              <>
                                <span className="text-[#A5A49F] tabular-nums">{item.progressPct}%</span>
                                <button
                                  type="button"
                                  onClick={() => cancelUpload(item.id)}
                                  className="text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                            {item.status === 'done' && (
                              <span className="text-[#A5A49F]">Uploaded</span>
                            )}
                            {item.status === 'duplicate' && (
                              <>
                                <span className="text-[#D97757]">Duplicate</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void uploadSingleFile(item.file, {
                                      allowDuplicate: true,
                                      targetFolderId: item.folderId,
                                      queueId: item.id,
                                    })
                                  }
                                  className="text-[#F5F4F0] underline cursor-pointer"
                                >
                                  Upload anyway
                                </button>
                              </>
                            )}
                            {(item.status === 'error' || item.status === 'cancelled') && (
                              <>
                                <span className="text-red-300 truncate max-w-[140px]">{item.error || 'Failed'}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void uploadSingleFile(item.file, {
                                      targetFolderId: item.folderId,
                                      queueId: item.id,
                                    })
                                  }
                                  className="text-[#F5F4F0] inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" /> Retry
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="h-1 w-full rounded-full bg-[#262624] overflow-hidden">
                          <div
                            className={`h-full transition-all duration-150 ${
                              item.status === 'error' ? 'bg-red-500' : 'bg-[#D97757]'
                            }`}
                            style={{ width: `${item.progressPct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {driveNotice && (
                <div className="rounded-lg border border-[#343431] bg-[#20201E] px-3 py-2 text-xs text-[#F5F4F0] flex items-center justify-between gap-2">
                  <span>{driveNotice}</span>
                  <button type="button" onClick={() => setDriveNotice(null)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {driveError && (
                <div role="alert" className="rounded-lg border border-red-900/70 bg-red-950/35 px-3 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2">
                  <span>{driveError}</span>
                  <button type="button" onClick={() => setDriveError(null)} className="text-red-200 hover:text-white cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Content Area */}
              {driveLoading && totalDriveCount === 0 ? (
                <div className="rounded-xl border border-[#343431] bg-[#20201E] p-8 text-center space-y-2">
                  <Loader2 className="w-5 h-5 text-[#D97757] animate-spin mx-auto" />
                  <p className="text-xs text-[#A5A49F]">Loading VEX Drive…</p>
                </div>
              ) : totalDriveCount === 0 ? (
                <div className="rounded-xl border border-dashed border-[#343431] bg-[#1B1B19] p-8 text-center space-y-3">
                  <HardDrive className="w-7 h-7 text-[#777670] mx-auto" />
                  <p className="text-sm font-medium text-[#F5F4F0]">
                    {searchQuery.trim()
                      ? 'No matching files or folders'
                      : driveView === 'starred'
                      ? 'No starred items yet'
                      : driveView === 'recent'
                      ? 'No recent files yet'
                      : currentFolderId
                      ? 'This folder is empty'
                      : 'Your VEX Drive is empty'}
                  </p>
                  <p className="text-xs text-[#777670] max-w-md mx-auto">
                    Upload documents, images, code, or ZIP archives to store, organize, preview, and analyze them with VEX AI.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => driveFileInputRef.current?.click()}
                      className="min-h-[38px] px-4 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Files
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Folders */}
                  {driveFolders.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#777670]">
                        Folders ({driveFolders.length})
                      </h2>
                      <div
                        className={
                          viewMode === 'grid'
                            ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2'
                            : 'space-y-1.5'
                        }
                      >
                        {driveFolders.map((folder) => (
                          <div
                            key={folder.id}
                            className="rounded-xl border border-[#343431] bg-[#20201E] hover:bg-[#2B2B28]/70 p-3 flex items-center justify-between gap-2 transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setDriveView('all');
                                setCurrentFolderId(folder.id);
                              }}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <Folder className="w-4 h-4 text-[#D97757] shrink-0" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#F5F4F0] truncate">
                                  {folder.name}
                                </p>
                                <p className="text-[10px] text-[#777670]">
                                  {new Date(folder.updatedAt).toLocaleDateString()}
                                </p>
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Star ${folder.name}`}
                                onClick={() => void handleToggleStar(folder.id, !folder.starred)}
                                className="p-1.5 rounded-md text-[#777670] hover:text-[#D97757] cursor-pointer"
                              >
                                <Star className={`w-3.5 h-3.5 ${folder.starred ? 'fill-[#D97757] text-[#D97757]' : ''}`} />
                              </button>
                              <button
                                type="button"
                                aria-label={`Download folder ${folder.name} as ZIP`}
                                onClick={() =>
                                  void handleDownloadZipExport({
                                    folderId: folder.id,
                                    zipName: `${folder.name}.zip`,
                                  })
                                }
                                className="p-1.5 rounded-md text-[#777670] hover:text-[#F5F4F0] cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${folder.name}`}
                                onClick={() => {
                                  setMoveTarget({
                                    id: folder.id,
                                    name: folder.name,
                                    kind: 'folder',
                                    currentParentId: folder.parentId,
                                  });
                                  setMoveDestId(folder.parentId || '');
                                }}
                                className="p-1.5 rounded-md text-[#777670] hover:text-[#F5F4F0] cursor-pointer"
                              >
                                <FolderInput className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Rename ${folder.name}`}
                                onClick={() => {
                                  setRenameTarget({
                                    source: 'drive',
                                    id: folder.id,
                                    currentName: folder.name,
                                    kind: 'folder',
                                  });
                                  setRenameValue(folder.name);
                                }}
                                className="p-1.5 rounded-md text-[#777670] hover:text-[#F5F4F0] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${folder.name}`}
                                onClick={() =>
                                  setDeleteTarget({
                                    source: 'drive-folder',
                                    id: folder.id,
                                    name: folder.name,
                                  })
                                }
                                className="p-1.5 rounded-md text-[#777670] hover:text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {/* Uploaded Drive Files */}
                  {filteredDriveFiles.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#777670]">
                        Files ({filteredDriveFiles.length})
                      </h2>
                      <div
                        className={
                          viewMode === 'grid'
                            ? 'grid grid-cols-1 md:grid-cols-2 gap-2.5'
                            : 'rounded-xl border border-[#343431] bg-[#20201E] divide-y divide-[#343431] overflow-hidden'
                        }
                      >
                        {filteredDriveFiles.map((file) => {
                          const isChecked = selectedFileIds.has(file.id);
                          const toggleCheck = () =>
                            setSelectedFileIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(file.id)) next.delete(file.id);
                              else next.add(file.id);
                              return next;
                            });

                          return (
                            <div
                              key={file.id}
                              className={
                                viewMode === 'grid'
                                  ? 'rounded-xl border border-[#343431] bg-[#20201E] p-3.5 flex flex-col justify-between gap-2.5 hover:bg-[#2B2B28]/50 transition-colors'
                                  : 'px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#2B2B28]/50'
                              }
                            >
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={toggleCheck}
                                  aria-label={`Select ${file.name}`}
                                  className="mt-1 accent-[#D97757] cursor-pointer"
                                />
                                {renderDriveFileIcon(file.name, file.mimeType)}
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-[#F5F4F0] truncate">
                                    {file.name}
                                  </p>
                                  <p className="text-[11px] text-[#777670] tabular-nums">
                                    {getDriveExtensionBadge(file.name, file.mimeType)} ·{' '}
                                    {formatFileSize(file.sizeBytes)} ·{' '}
                                    {new Date(file.updatedAt).toLocaleDateString()}
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1 shrink-0">
                                {isPreviewableDriveFile(file) && (
                                  <button
                                    type="button"
                                    onClick={() => void openDrivePreview(file)}
                                    title="Preview"
                                    className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {isTextAnalyzable(file) && (
                                  <button
                                    type="button"
                                    onClick={() => void handleRunDriveAi(file, 'summarize')}
                                    title="Analyze with VEX AI"
                                    className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#D97757] cursor-pointer"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadDriveFile(file)}
                                  title="Download"
                                  className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#F5F4F0] cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleStar(file.id, !file.starred)}
                                  title={file.starred ? 'Unstar' : 'Star'}
                                  className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#777670] hover:text-[#D97757] cursor-pointer"
                                >
                                  <Star className={`w-3.5 h-3.5 ${file.starred ? 'fill-[#D97757] text-[#D97757]' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyFile(file)}
                                  title="Duplicate"
                                  className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMoveTarget({
                                      id: file.id,
                                      name: file.name,
                                      kind: 'file',
                                      currentParentId: file.folderId,
                                    });
                                    setMoveDestId(file.folderId || '');
                                  }}
                                  title="Move"
                                  className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                                >
                                  <FolderInput className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenameTarget({
                                      source: 'drive',
                                      id: file.id,
                                      currentName: file.name,
                                      kind: 'file',
                                    });
                                    setRenameValue(file.name);
                                  }}
                                  title="Rename"
                                  className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      source: 'drive-file',
                                      id: file.id,
                                      name: file.name,
                                    })
                                  }
                                  title="Delete"
                                  className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-red-950/60 hover:border-red-900 text-[#777670] hover:text-red-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* AI-Generated Files History */}
                  {filteredSavedFiles.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#777670]">
                        Generated Builds ({filteredSavedFiles.length})
                      </h2>
                      <div
                        className={
                          viewMode === 'grid'
                            ? 'grid grid-cols-1 md:grid-cols-2 gap-2.5'
                            : 'rounded-xl border border-[#343431] bg-[#20201E] divide-y divide-[#343431] overflow-hidden'
                        }
                      >
                        {filteredSavedFiles.map((rec) => (
                          <div
                            key={rec.id}
                            className={
                              viewMode === 'grid'
                                ? 'rounded-xl border border-[#343431] bg-[#20201E] p-3.5 flex flex-col justify-between gap-2.5'
                                : 'px-3.5 py-2.5 flex items-center justify-between gap-2'
                            }
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              {renderSavedTypeIcon(rec.type)}
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#F5F4F0] truncate">{rec.name}</p>
                                <p className="text-[11px] text-[#777670] tabular-nums">
                                  {rec.type.toUpperCase()} · {formatFileSize(rec.sizeBytes)} ·{' '}
                                  {new Date(rec.updatedAt).toLocaleDateString()}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPreviewRecord(rec)}
                                title="Preview"
                                className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadSaved(rec)}
                                title="Download"
                                className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#F5F4F0] cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditor(rec)}
                                title="Edit"
                                className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({ source: 'saved-build', id: rec.id, name: rec.name })
                                }
                                title="Delete"
                                className="p-1.5 rounded-md border border-[#343431] bg-[#262624] hover:bg-red-950/60 hover:border-red-900 text-[#777670] hover:text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}

          {subTab === 'zip-fix' && <ZipFixerPanel authToken={authToken} />}

          {subTab === 'error-fix' && (
            <ErrorFixerPanel
              authToken={authToken}
              onSaveToDrive={handleSaveErrorFixToDrive}
            />
          )}
        </div>
      </div>

      {/* Create Folder Modal */}
      {newFolderOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setNewFolderOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateFolder(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#343431] bg-[#20201E] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F5F4F0]">New Folder</h2>
              <button type="button" onClick={() => setNewFolderOpen(false)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={120}
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name"
              className="w-full min-h-[40px] rounded-lg bg-[#262624] border border-[#343431] px-3 text-sm text-[#F5F4F0] placeholder-[#777670] focus:outline-none focus:border-[#D97757]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewFolderOpen(false)} className="min-h-[36px] px-3.5 rounded-lg border border-[#343431] text-xs text-[#A5A49F] cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={!newFolderName.trim() || newFolderBusy} className="min-h-[36px] px-4 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold cursor-pointer disabled:opacity-50">
                {newFolderBusy ? 'Creating…' : 'Create'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setRenameTarget(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitRename(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#343431] bg-[#20201E] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F5F4F0]">Rename Item</h2>
              <button type="button" onClick={() => setRenameTarget(null)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={140}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full min-h-[40px] rounded-lg bg-[#262624] border border-[#343431] px-3 text-sm text-[#F5F4F0] focus:outline-none focus:border-[#D97757]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenameTarget(null)} className="min-h-[36px] px-3.5 rounded-lg border border-[#343431] text-xs text-[#A5A49F] cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={!renameValue.trim() || renameBusy} className="min-h-[36px] px-4 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold cursor-pointer disabled:opacity-50">
                {renameBusy ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Modal */}
      {moveTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setMoveTarget(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitMove(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#343431] bg-[#20201E] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F5F4F0]">Move &ldquo;{moveTarget.name}&rdquo;</h2>
              <button type="button" onClick={() => setMoveTarget(null)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={moveDestId}
              onChange={(e) => setMoveDestId(e.target.value)}
              className="w-full min-h-[40px] rounded-lg bg-[#262624] border border-[#343431] px-3 text-sm text-[#F5F4F0] focus:outline-none focus:border-[#D97757]"
            >
              <option value="">VEX Drive (Root)</option>
              {allFolders
                .filter((f) => !(moveTarget.kind === 'folder' && f.id === moveTarget.id))
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setMoveTarget(null)} className="min-h-[36px] px-3.5 rounded-lg border border-[#343431] text-xs text-[#A5A49F] cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={moveBusy} className="min-h-[36px] px-4 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold cursor-pointer disabled:opacity-50">
                {moveBusy ? 'Moving…' : 'Move'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !deleteBusy && setDeleteTarget(null)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-xl border border-[#343431] bg-[#20201E] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[#F5F4F0]">Delete permanently?</h2>
            <p className="text-xs text-[#A5A49F] break-words">
              &ldquo;{deleteTarget.name}&rdquo;
              {deleteTarget.source === 'drive-folder'
                ? ' and every item inside it will be permanently removed.'
                : ' will be permanently removed.'}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={deleteBusy} onClick={() => setDeleteTarget(null)} className="min-h-[36px] px-3.5 rounded-lg border border-[#343431] text-xs text-[#A5A49F] cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={deleteBusy} onClick={() => void handleConfirmDelete()} className="min-h-[36px] px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                {deleteBusy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drive File Preview Modal */}
      {drivePreviewFile && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          onClick={() => setDrivePreviewFile(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[88dvh] rounded-xl border border-[#343431] bg-[#1B1B19] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#343431] flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-[#F5F4F0] truncate">{drivePreviewFile.name}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDownloadDriveFile(drivePreviewFile)}
                  className="min-h-[32px] px-3 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
                <button type="button" onClick={() => setDrivePreviewFile(null)} className="p-1.5 rounded-lg border border-[#343431] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-auto p-4 bg-[#141413] flex items-center justify-center">
              {drivePreviewLoading ? (
                <Loader2 className="w-6 h-6 animate-spin text-[#D97757]" />
              ) : drivePreviewFile.mimeType.startsWith('image/') && drivePreviewUrl ? (
                <img src={drivePreviewUrl} alt={drivePreviewFile.name} className="max-w-full max-h-[70dvh] rounded-lg border border-[#343431]" />
              ) : drivePreviewFile.mimeType.startsWith('video/') && drivePreviewUrl ? (
                <video src={drivePreviewUrl} controls className="max-w-full max-h-[70dvh] rounded-lg" />
              ) : drivePreviewFile.mimeType.startsWith('audio/') && drivePreviewUrl ? (
                <audio src={drivePreviewUrl} controls className="w-full max-w-md" />
              ) : drivePreviewFile.mimeType.includes('pdf') && drivePreviewUrl ? (
                <iframe src={drivePreviewUrl} title={drivePreviewFile.name} className="w-full h-[70dvh] rounded-lg border border-[#343431] bg-white" />
              ) : drivePreviewText !== null ? (
                <pre className="w-full h-full overflow-auto text-xs font-mono text-[#F5F4F0] whitespace-pre-wrap break-words self-start">
                  {drivePreviewText}
                </pre>
              ) : (
                <p className="text-xs text-[#A5A49F]">Preview unavailable for this file type. Use Download to open it.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Drive AI File Analyzer Modal */}
      {aiFile && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          onClick={() => setAiFile(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88dvh] rounded-xl border border-[#343431] bg-[#1B1B19] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#343431] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-[#D97757] shrink-0" />
                <span className="text-sm font-semibold text-[#F5F4F0] truncate">
                  VEX AI · {aiFile.name}
                </span>
              </div>
              <button type="button" onClick={() => setAiFile(null)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'summarize', label: 'Summarize' },
                    { id: 'analyze-code', label: 'Analyze Code' },
                    { id: 'explain', label: 'Explain' },
                    { id: 'find-problems', label: 'Find Problems' },
                    { id: 'generate-docs', label: 'Generate Docs' },
                  ] as const
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    disabled={aiBusy}
                    onClick={() => void handleRunDriveAi(aiFile, a.id)}
                    className={`min-h-[32px] px-2.5 rounded-lg text-xs cursor-pointer border ${
                      aiAction === a.id
                        ? 'bg-[#D97757] text-[#141413] border-[#D97757] font-semibold'
                        : 'bg-[#262624] text-[#F5F4F0] border-[#343431] hover:bg-[#2B2B28]'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Optional follow-up question about this file…"
                className="w-full min-h-[36px] rounded-lg bg-[#262624] border border-[#343431] px-3 text-xs text-[#F5F4F0] placeholder-[#777670] focus:outline-none focus:border-[#D97757]"
              />
              {aiBusy && (
                <div className="py-6 text-center text-xs text-[#A5A49F] flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D97757]" /> Analyzing file…
                </div>
              )}
              {aiError && (
                <div className="rounded-lg border border-red-900/70 bg-red-950/35 p-3 text-xs text-red-200">{aiError}</div>
              )}
              {aiOutput && (
                <pre className="rounded-lg bg-[#141413] border border-[#343431] p-3.5 text-xs text-[#F5F4F0] whitespace-pre-wrap break-words font-sans leading-relaxed">
                  {aiOutput}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal for Generated Builds */}
      <FilePreviewModal
        open={Boolean(previewRecord)}
        spec={previewRecord ? savedRecordToSpec(previewRecord) : null}
        sizeBytes={previewRecord?.sizeBytes}
        onClose={() => setPreviewRecord(null)}
        onDownload={(spec) => {
          const rec = previewRecord;
          if (rec) void handleDownloadSaved(rec);
          else void buildRealFileBlob(spec).then((b) => triggerBlobDownload(b.blob, spec.name));
        }}
      />

      {/* Edit Modal for Generated Builds */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3" role="dialog" aria-modal="true">
          <div className="w-full max-w-3xl max-h-[90dvh] bg-[#1B1B19] border border-[#343431] rounded-xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#343431]">
              <h2 className="text-sm font-semibold text-[#F5F4F0]">Edit File</h2>
              <button type="button" onClick={() => setEditingRecord(null)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 flex-1 min-h-0 overflow-y-auto">
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[38px] rounded-lg bg-[#262624] border border-[#343431] px-3 text-xs text-[#F5F4F0]"
              />
              {editingRecord.type === 'zip' && editZipEntries.length > 0 && (
                <div className="flex gap-1.5 touch-scroll-x select-none pb-1">
                  {editZipEntries.map((entry, idx) => (
                    <button
                      key={entry.path}
                      type="button"
                      onClick={() => {
                        setEditZipEntries((prev) =>
                          prev.map((e, i) => (i === editZipIdx ? { ...e, content: editContent } : e))
                        );
                        setEditZipIdx(idx);
                        setEditContent(editZipEntries[idx].content);
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs whitespace-nowrap cursor-pointer ${
                        idx === editZipIdx
                          ? 'bg-[#D97757] text-[#141413] font-semibold'
                          : 'bg-[#262624] text-[#A5A49F] border border-[#343431]'
                      }`}
                    >
                      {entry.path}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                rows={14}
                className="w-full rounded-lg bg-[#141413] border border-[#343431] p-3 text-xs font-mono text-[#F5F4F0]"
              />
              {editError && <p className="text-xs text-red-400">{editError}</p>}
            </div>
            <div className="px-4 py-3 border-t border-[#343431] flex justify-end gap-2">
              <button type="button" onClick={() => setEditingRecord(null)} className="min-h-[36px] px-3.5 rounded-lg border border-[#343431] text-xs text-[#A5A49F] cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={() => void handleSaveEdit()} className="min-h-[36px] px-4 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
                <Save className="w-3.5 h-3.5" /> Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
