import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  HardDrive,
  ImagePlus,
  LayoutGrid,
  LayoutTemplate,
  List,
  Loader2,
  Pencil,
  Presentation,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  UploadCloud,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ErrorFixResponse,
  GeneratedFileKind,
  GeneratedFileSpec,
  GeneratedZipEntry,
  SavedFileRecord,
  ZipFixResponse,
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
  saveFileToHistory,
  updateSavedFileRecord,
} from '../lib/fileHistoryStore.ts';
import { sanitizeRelativeZipPath } from '../lib/fileProtocol.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';
import { VEX_STARTER_TEMPLATES } from '../data/fileTemplates.ts';
import { FilePreviewModal } from './FilePreviewModal.tsx';
import { GeneratedFileCard } from './GeneratedFileCard.tsx';

type SubTab = 'drive' | 'zip-fix' | 'error-fix' | 'templates';
type ViewMode = 'grid' | 'list';

interface DriveFolderItem {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
}

interface DriveFileItem {
  id: string;
  folderId: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

interface DriveBreadcrumb {
  id: string | null;
  name: string;
}

interface UploadQueueItem {
  id: string;
  name: string;
  sizeBytes: number;
  loadedBytes: number;
  progressPct: number;
  status: 'uploading' | 'done' | 'error';
  error?: string;
}

type ConfirmDeleteTarget =
  | { source: 'drive-file'; id: string; name: string }
  | { source: 'drive-folder'; id: string; name: string }
  | { source: 'saved-build'; id: string; name: string };

type RenameTarget =
  | { source: 'drive'; id: string; currentName: string; kind: 'file' | 'folder' }
  | { source: 'saved'; id: string; currentName: string };

const MAX_UPLOAD_ZIP_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_UPLOAD_ZIP_FILES = 50;
const MAX_UPLOAD_SINGLE_BYTES = 400 * 1024;
const MAX_DRIVE_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB per file

const TEXT_FILE_EXT_RX =
  /\.(html?|css|scss|m?js|cjs|jsx|ts|tsx|py|java|kt|c|h|cpp|hpp|cs|go|rs|rb|php|swift|dart|sql|json|csv|md|markdown|txt|svg|xml|yaml|yml|toml|ini|env\.example|gitignore|sh)$/i;

interface MyFilesViewProps {
  authToken?: string | null;
  clientId?: string;
}

function renderSavedTypeIcon(type: GeneratedFileKind) {
  switch (type) {
    case 'zip':
      return <FileArchive className="w-4 h-4 text-[#4ADE80] shrink-0" />;
    case 'xlsx':
      return <FileSpreadsheet className="w-4 h-4 text-[#4ADE80] shrink-0" />;
    case 'pptx':
      return <Presentation className="w-4 h-4 text-[#4ADE80] shrink-0" />;
    case 'pdf':
    case 'docx':
    case 'text':
      return <FileText className="w-4 h-4 text-[#4ADE80] shrink-0" />;
    default:
      return <FileCode2 className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
}

function renderDriveFileIcon(name: string, mimeType: string) {
  const lowerName = name.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();

  if (lowerMime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|ico)$/.test(lowerName)) {
    return <FileImage className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  if (lowerMime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(lowerName)) {
    return <FileVideo className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  if (lowerMime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/.test(lowerName)) {
    return <FileAudio className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  if (
    lowerMime.includes('zip') ||
    lowerMime.includes('compressed') ||
    /\.(zip|tar|gz|rar|7z)$/.test(lowerName)
  ) {
    return <FileArchive className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  if (
    lowerMime.includes('spreadsheet') ||
    lowerMime.includes('csv') ||
    /\.(xlsx|xls|csv)$/.test(lowerName)
  ) {
    return <FileSpreadsheet className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  if (lowerMime.includes('presentation') || /\.(pptx|ppt)$/.test(lowerName)) {
    return <Presentation className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  if (TEXT_FILE_EXT_RX.test(lowerName) || lowerMime.includes('javascript') || lowerMime.includes('json')) {
    return <FileCode2 className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  if (lowerMime.includes('pdf') || /\.(pdf|docx?|rtf|txt|md)$/.test(lowerName)) {
    return <FileText className="w-4 h-4 text-[#4ADE80] shrink-0" />;
  }
  return <File className="w-4 h-4 text-zinc-300 shrink-0" />;
}

function getDriveExtensionBadge(name: string, mimeType: string): string {
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    return name.slice(dot + 1, dot + 6).toUpperCase();
  }
  const sub = mimeType.split('/')[1] || 'FILE';
  return sub.slice(0, 6).toUpperCase();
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

  // Backend VEX Drive state
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<DriveBreadcrumb[]>([
    { id: null, name: 'VEX Drive' },
  ]);
  const [driveFolders, setDriveFolders] = useState<DriveFolderItem[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [storageUsedBytes, setStorageUsedBytes] = useState(0);
  const [storageLimitBytes, setStorageLimitBytes] = useState(100 * 1024 * 1024);

  // Upload & Drag-and-Drop state
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const driveFileInputRef = useRef<HTMLInputElement>(null);

  // Create Folder modal
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderBusy, setNewFolderBusy] = useState(false);

  // Rename modal
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<ConfirmDeleteTarget | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Local generated AI builds history (for Preview / Inline Edit / Templates integration)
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

  // ZIP Upload & Fix
  const [zipName, setZipName] = useState('');
  const [zipEntries, setZipEntries] = useState<GeneratedZipEntry[]>([]);
  const [zipSkipped, setZipSkipped] = useState<string[]>([]);
  const [zipNotes, setZipNotes] = useState('');
  const [zipBusy, setZipBusy] = useState(false);
  const [zipError, setZipError] = useState<string | null>(null);
  const [zipResult, setZipResult] = useState<ZipFixResponse | null>(null);
  const [zipFixedSpec, setZipFixedSpec] = useState<GeneratedFileSpec | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  // Error Fixer
  const [errText, setErrText] = useState('');
  const [errCode, setErrCode] = useState('');
  const [errFilename, setErrFilename] = useState('app.js');
  const [errImageUrl, setErrImageUrl] = useState<string | null>(null);
  const [errBusy, setErrBusy] = useState(false);
  const [errFailure, setErrFailure] = useState<string | null>(null);
  const [errResult, setErrResult] = useState<ErrorFixResponse | null>(null);
  const errImgRef = useRef<HTMLInputElement>(null);

  // Templates
  const [activeTemplateSpec, setActiveTemplateSpec] = useState<GeneratedFileSpec | null>(null);

  // Prevent accidental clicks after a horizontal or vertical touch swipe
  const touchGestureRef = useRef<{ x: number; y: number; moved: boolean; resetTimer: number | null }>({
    x: 0,
    y: 0,
    moved: false,
    resetTimer: null,
  });

  const handleTouchAreaPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const g = touchGestureRef.current;
    if (g.resetTimer !== null) {
      window.clearTimeout(g.resetTimer);
      g.resetTimer = null;
    }
    g.x = e.clientX;
    g.y = e.clientY;
    g.moved = false;
  }, []);

  const handleTouchAreaPointerMove = useCallback((e: React.PointerEvent<HTMLElement>) => {
    const g = touchGestureRef.current;
    if (g.moved) return;
    if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > 9) {
      g.moved = true;
    }
  }, []);

  const handleTouchAreaPointerEnd = useCallback(() => {
    const g = touchGestureRef.current;
    if (g.resetTimer !== null) {
      window.clearTimeout(g.resetTimer);
    }
    g.resetTimer = window.setTimeout(() => {
      g.moved = false;
      g.resetTimer = null;
    }, 120);
  }, []);

  const handleTouchAreaClickCapture = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (touchGestureRef.current.moved) {
      e.preventDefault();
      e.stopPropagation();
      touchGestureRef.current.moved = false;
    }
  }, []);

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
    async (folderId: string | null = currentFolderId, query = searchQuery) => {
      setDriveLoading(true);
      setDriveError(null);
      try {
        const params = new URLSearchParams();
        if (folderId) params.set('folderId', folderId);
        if (query.trim()) params.set('q', query.trim());
        const res = await fetch(apiUrl(`/api/drive/items?${params.toString()}`), {
          credentials: 'include',
          headers: driveHeaders(),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          currentFolderId?: string | null;
          breadcrumbs?: DriveBreadcrumb[];
          folders?: DriveFolderItem[];
          files?: DriveFileItem[];
          storageUsedBytes?: number;
          storageLimitBytes?: number;
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not load VEX Drive items.');
        }
        setDriveFolders(Array.isArray(data.folders) ? data.folders : []);
        setDriveFiles(Array.isArray(data.files) ? data.files : []);
        if (Array.isArray(data.breadcrumbs)) {
          setBreadcrumbs(data.breadcrumbs);
        }
        if (typeof data.storageUsedBytes === 'number') {
          setStorageUsedBytes(data.storageUsedBytes);
        }
        if (typeof data.storageLimitBytes === 'number') {
          setStorageLimitBytes(data.storageLimitBytes);
        }
      } catch (err) {
        setDriveError(err instanceof Error ? err.message : 'Unable to reach VEX Drive.');
      } finally {
        setDriveLoading(false);
      }
    },
    [currentFolderId, searchQuery, driveHeaders]
  );

  useEffect(() => {
    void loadDriveItems(currentFolderId, searchQuery);
  }, [loadDriveItems, currentFolderId, searchQuery, authToken]);

  const reloadHistory = useCallback(() => {
    setSavedFiles(listSavedFiles());
  }, []);

  useEffect(() => {
    const handler = () => reloadHistory();
    window.addEventListener(MY_FILES_UPDATED_EVENT, handler);
    return () => window.removeEventListener(MY_FILES_UPDATED_EVENT, handler);
  }, [reloadHistory]);

  const filteredSavedFiles = useMemo(() => {
    if (currentFolderId !== null) return [];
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
  }, [savedFiles, searchQuery, filterType, currentFolderId]);

  const filteredDriveFiles = useMemo(
    () => driveFiles.filter((f) => matchesDriveFilter(filterType, f.name, f.mimeType)),
    [driveFiles, filterType]
  );

  // Real XHR upload with live progress per file
  const uploadFilesToDrive = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      setDriveError(null);

      for (const file of list) {
        const queueId = `up-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if (file.size === 0) {
          setUploadQueue((prev) => [
            {
              id: queueId,
              name: file.name,
              sizeBytes: 0,
              loadedBytes: 0,
              progressPct: 0,
              status: 'error',
              error: 'Empty file skipped.',
            },
            ...prev,
          ]);
          continue;
        }
        if (file.size > MAX_DRIVE_UPLOAD_BYTES) {
          setUploadQueue((prev) => [
            {
              id: queueId,
              name: file.name,
              sizeBytes: file.size,
              loadedBytes: 0,
              progressPct: 0,
              status: 'error',
              error: 'File exceeds 15 MB limit.',
            },
            ...prev,
          ]);
          continue;
        }

        setUploadQueue((prev) => [
          {
            id: queueId,
            name: file.name,
            sizeBytes: file.size,
            loadedBytes: 0,
            progressPct: 0,
            status: 'uploading',
          },
          ...prev,
        ]);

        await new Promise<void>((resolve) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', apiUrl('/api/drive/upload'), true);
          xhr.withCredentials = true;

          const headers = driveHeaders({
            'Content-Type': 'application/octet-stream',
            'x-drive-filename': encodeURIComponent(file.name),
            'x-drive-mime': file.type || 'application/octet-stream',
            ...(currentFolderId ? { 'x-drive-folder-id': currentFolderId } : {}),
          });
          for (const [k, v] of Object.entries(headers)) {
            xhr.setRequestHeader(k, v);
          }

          xhr.upload.onprogress = (ev) => {
            if (!ev.lengthComputable) return;
            const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
            setUploadQueue((prev) =>
              prev.map((q) =>
                q.id === queueId
                  ? { ...q, loadedBytes: ev.loaded, progressPct: pct }
                  : q
              )
            );
          };

          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              setUploadQueue((prev) =>
                prev.map((q) =>
                  q.id === queueId
                    ? { ...q, loadedBytes: file.size, progressPct: 100, status: 'done' }
                    : q
                )
              );
              void loadDriveItems(currentFolderId, searchQuery);
            } else {
              let msg = 'Upload failed.';
              try {
                const parsed = JSON.parse(xhr.responseText) as { error?: string };
                if (parsed.error) msg = parsed.error;
              } catch {
                // keep default message
              }
              setUploadQueue((prev) =>
                prev.map((q) =>
                  q.id === queueId ? { ...q, status: 'error', error: msg } : q
                )
              );
            }
            resolve();
          };

          xhr.onerror = () => {
            setUploadQueue((prev) =>
              prev.map((q) =>
                q.id === queueId ? { ...q, status: 'error', error: 'Network error.' } : q
              )
            );
            resolve();
          };

          xhr.send(file);
        });
      }
    },
    [currentFolderId, driveHeaders, loadDriveItems, searchQuery]
  );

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
      if (!res.ok) {
        throw new Error(data.error || 'Could not create folder.');
      }
      setNewFolderName('');
      setNewFolderOpen(false);
      await loadDriveItems(currentFolderId, searchQuery);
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
        const res = await fetch(
          apiUrl(`/api/drive/items/${encodeURIComponent(renameTarget.id)}`),
          {
            method: 'PATCH',
            credentials: 'include',
            headers: driveHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ name: trimmed }),
          }
        );
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Rename failed.');
        }
        await loadDriveItems(currentFolderId, searchQuery);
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

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    setDriveError(null);
    try {
      if (deleteTarget.source === 'saved-build') {
        deleteSavedFile(deleteTarget.id);
        reloadHistory();
      } else {
        const res = await fetch(
          apiUrl(`/api/drive/items/${encodeURIComponent(deleteTarget.id)}`),
          {
            method: 'DELETE',
            credentials: 'include',
            headers: driveHeaders(),
          }
        );
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Delete failed.');
        }
        if (
          deleteTarget.source === 'drive-folder' &&
          currentFolderId === deleteTarget.id
        ) {
          setCurrentFolderId(null);
        } else {
          await loadDriveItems(currentFolderId, searchQuery);
        }
      }
      setDeleteTarget(null);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Could not delete item.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleDownloadDriveFile = async (file: DriveFileItem) => {
    setDriveError(null);
    try {
      const res = await fetch(
        apiUrl(`/api/drive/items/${encodeURIComponent(file.id)}/download`),
        {
          credentials: 'include',
          headers: driveHeaders(),
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Download failed.');
      }
      const blob = await res.blob();
      triggerBlobDownload(blob, file.name);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Download failed.');
    }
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

  const handleZipFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setZipError(null);
    setZipResult(null);
    setZipFixedSpec(null);
    setZipSkipped([]);
    setZipEntries([]);

    if (file.size > MAX_UPLOAD_ZIP_BYTES) {
      setZipError('ZIP file is too large (max 10 MB). Remove node_modules or media files and try again.');
      return;
    }

    try {
      const zip = await JSZip.loadAsync(file);
      const entries: GeneratedZipEntry[] = [];
      const skipped: string[] = [];

      const names = Object.keys(zip.files);
      for (const rawName of names) {
        const zipObj = zip.files[rawName];
        if (zipObj.dir) continue;
        if (/(^|\/)(node_modules|\.git|dist|build|\.next)\//i.test(rawName)) {
          skipped.push(rawName);
          continue;
        }
        const safePath = sanitizeRelativeZipPath(rawName);
        if (!safePath) {
          skipped.push(rawName);
          continue;
        }
        if (!TEXT_FILE_EXT_RX.test(safePath)) {
          skipped.push(safePath);
          continue;
        }
        if (entries.length >= MAX_UPLOAD_ZIP_FILES) {
          skipped.push(safePath);
          continue;
        }
        const text = await zipObj.async('string');
        if (text.length > MAX_UPLOAD_SINGLE_BYTES) {
          skipped.push(safePath);
          continue;
        }
        entries.push({ path: safePath, content: text });
      }

      if (entries.length === 0) {
        setZipError('No readable code/text files were found inside that ZIP.');
        return;
      }

      setZipName(file.name);
      setZipEntries(entries);
      setZipSkipped(skipped);
    } catch (err) {
      setZipError(err instanceof Error ? err.message : 'Could not read that ZIP file.');
    }
  };

  const runZipFix = async () => {
    if (zipEntries.length === 0 || zipBusy) return;
    setZipBusy(true);
    setZipError(null);
    setZipResult(null);
    setZipFixedSpec(null);
    try {
      const res = await fetch(apiUrl('/api/files/fix-zip'), {
        method: 'POST',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({
          files: zipEntries,
          instructions: zipNotes,
        }),
      });
      const data = (await res.json()) as ZipFixResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fix the uploaded ZIP.');
      }
      setZipResult(data);
      const baseName = zipName.replace(/\.zip$/i, '') || 'project';
      const spec: GeneratedFileSpec = {
        id: `zip-fix-${Date.now()}`,
        name: `${baseName}-fixed.zip`,
        type: 'zip',
        mimeType: 'application/zip',
        content: data.files.map((f) => f.path).join('\n'),
        entries: data.files,
        summary: data.summary,
      };
      setZipFixedSpec(spec);
    } catch (err) {
      setZipError(err instanceof Error ? err.message : 'ZIP fix failed.');
    } finally {
      setZipBusy(false);
    }
  };

  const handleErrorImagePicked = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setErrFailure('Screenshot is too large (max 5 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setErrImageUrl(reader.result);
        setErrFailure(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const runErrorFix = async () => {
    if ((!errText.trim() && !errImageUrl) || errBusy) return;
    setErrBusy(true);
    setErrFailure(null);
    setErrResult(null);
    try {
      const res = await fetch(apiUrl('/api/files/fix-error'), {
        method: 'POST',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({
          errorText: errText.trim(),
          code: errCode,
          filename: errFilename.trim() || 'fixed-code.txt',
          imageDataUrl: errImageUrl || undefined,
        }),
      });
      const data = (await res.json()) as ErrorFixResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Error analysis failed.');
      }
      setErrResult(data);
    } catch (err) {
      setErrFailure(err instanceof Error ? err.message : 'Error fixer failed.');
    } finally {
      setErrBusy(false);
    }
  };

  const handleUseTemplate = async (templateId: string) => {
    const tpl = VEX_STARTER_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const spec = tpl.buildSpec();
    setActiveTemplateSpec(spec);
    try {
      const built = await buildRealFileBlob(spec);
      saveFileToHistory(spec, built.sizeBytes, 'template');
      reloadHistory();
    } catch {
      // GeneratedFileCard will display retry error if building fails
    }
  };

  const navItems: Array<{ id: SubTab; label: string; icon: typeof HardDrive }> = [
    { id: 'drive', label: 'VEX Drive', icon: HardDrive },
    { id: 'zip-fix', label: 'ZIP Fixer', icon: Bug },
    { id: 'error-fix', label: 'Error Fixer', icon: Wrench },
    { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  ];

  const storagePct = Math.min(
    100,
    Math.round((storageUsedBytes / Math.max(1, storageLimitBytes)) * 100)
  );
  const totalDriveCount =
    driveFolders.length + filteredDriveFiles.length + filteredSavedFiles.length;

  return (
    <div
      className="relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[#09090B] text-zinc-100"
      onPointerDown={handleTouchAreaPointerDown}
      onPointerMove={handleTouchAreaPointerMove}
      onPointerUp={handleTouchAreaPointerEnd}
      onPointerCancel={handleTouchAreaPointerEnd}
      onClickCapture={handleTouchAreaClickCapture}
      onDragEnter={(e) => {
        if (subTab !== 'drive') return;
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        dragDepthRef.current += 1;
        setIsDragOver(true);
      }}
      onDragOver={(e) => {
        if (subTab !== 'drive') return;
        if (!e.dataTransfer?.types?.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={(e) => {
        if (subTab !== 'drive') return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (subTab !== 'drive') return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDragOver(false);
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          void uploadFilesToDrive(e.dataTransfer.files);
        }
      }}
    >
      {/* Desktop Drag-and-Drop Overlay */}
      {isDragOver && subTab === 'drive' && (
        <div className="absolute inset-0 z-40 bg-[#09090B]/90 backdrop-blur-xs border-2 border-dashed border-[#22C55E] m-3 rounded-2xl flex flex-col items-center justify-center gap-3 pointer-events-none">
          <div className="w-14 h-14 rounded-2xl bg-[#22C55E]/15 border border-[#22C55E]/40 flex items-center justify-center">
            <UploadCloud className="w-7 h-7 text-[#4ADE80]" />
          </div>
          <p className="text-base font-semibold text-white">Drop files to upload to VEX Drive</p>
          <p className="text-xs text-zinc-400">
            Uploading into {breadcrumbs[breadcrumbs.length - 1]?.name ?? 'VEX Drive'} · Max 15 MB per file
          </p>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="border-b border-zinc-800 bg-zinc-950 px-3 sm:px-6 py-2.5 flex items-center gap-1.5 touch-scroll-x select-none shrink-0">
        {navItems.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`min-h-[40px] px-3.5 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              subTab === id
                ? 'bg-[#22C55E] text-[#052E16] font-semibold'
                : 'bg-[#111113] text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable workspace */}
      <div className="flex-1 min-h-0 touch-scroll p-4 sm:p-6 pb-10">
        <div className="max-w-5xl mx-auto space-y-5">
          {/* VEX DRIVE FILE MANAGER */}
          {subTab === 'drive' && (
            <>
              {/* Header + Actions */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <h1 className="font-display text-lg sm:text-xl font-bold text-white">
                      VEX Drive
                    </h1>
                    <span className="rounded-md bg-[#22C55E]/15 border border-[#22C55E]/35 px-2 py-0.5 text-[11px] font-semibold text-[#4ADE80] tabular-nums">
                      {formatFileSize(storageUsedBytes)} / {formatFileSize(storageLimitBytes)} ({storagePct}%)
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400">
                    Upload files, organize folders, rename, search, preview, and download across sessions. Drag &amp; drop supported on desktop.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={driveFileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        void uploadFilesToDrive(e.target.files);
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => driveFileInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload Files
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewFolderName('');
                      setNewFolderOpen(true);
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl border border-zinc-800 bg-[#111113] hover:border-[#22C55E]/40 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-[#4ADE80]" />
                    New Folder
                  </button>

                  <div className="inline-flex rounded-xl border border-zinc-800 bg-[#111113] p-0.5 ml-auto sm:ml-0">
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      aria-label="Grid view"
                      aria-pressed={viewMode === 'grid'}
                      className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                        viewMode === 'grid'
                          ? 'bg-[#22C55E] text-[#052E16]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      aria-label="List view"
                      aria-pressed={viewMode === 'list'}
                      className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                        viewMode === 'list'
                          ? 'bg-[#22C55E] text-[#052E16]'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Search, Filter & Breadcrumbs */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <nav
                  aria-label="Folder breadcrumbs"
                  className="flex items-center gap-1 touch-scroll-x select-none text-xs min-w-0 py-1"
                >
                  {breadcrumbs.map((crumb, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    return (
                      <React.Fragment key={crumb.id ?? 'root'}>
                        {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />}
                        <button
                          type="button"
                          onClick={() => setCurrentFolderId(crumb.id)}
                          className={`px-2 py-1 rounded-lg whitespace-nowrap cursor-pointer transition-colors ${
                            isLast
                              ? 'bg-[#22C55E]/15 text-[#4ADE80] font-semibold'
                              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                          }`}
                        >
                          {crumb.name}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </nav>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search VEX Drive..."
                      className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#111113] border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#22C55E]"
                    />
                  </div>
                  <select
                    value={filterType}
                    onChange={(e) => setFilterType(e.target.value)}
                    aria-label="Filter file type"
                    className="min-h-[40px] px-2.5 rounded-xl bg-[#111113] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-[#22C55E]"
                  >
                    <option value="all">All types</option>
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
                </div>
              </div>

              {/* Real Upload Progress Queue */}
              {uploadQueue.length > 0 && (
                <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      Uploads ({uploadQueue.filter((u) => u.status === 'uploading').length} active)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setUploadQueue((prev) => prev.filter((u) => u.status === 'uploading'))
                      }
                      className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                    >
                      Clear finished
                    </button>
                  </div>
                  <div className="space-y-2">
                    {uploadQueue.slice(0, 6).map((item) => (
                      <div key={item.id} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-zinc-200 font-medium">{item.name}</span>
                          <span className="shrink-0 tabular-nums text-[11px] text-zinc-400">
                            {item.status === 'error' ? (
                              <span className="text-red-400">{item.error || 'Failed'}</span>
                            ) : item.status === 'done' ? (
                              <span className="text-[#4ADE80]">Uploaded · {formatFileSize(item.sizeBytes)}</span>
                            ) : (
                              `${item.progressPct}% · ${formatFileSize(item.loadedBytes)} / ${formatFileSize(item.sizeBytes)}`
                            )}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-150 ${
                              item.status === 'error' ? 'bg-red-500' : 'bg-[#22C55E]'
                            }`}
                            style={{ width: `${item.progressPct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {driveError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-900 bg-red-950/50 px-4 py-3 text-xs text-red-200 flex items-center justify-between gap-2"
                >
                  <span>{driveError}</span>
                  <button
                    type="button"
                    onClick={() => setDriveError(null)}
                    className="text-red-200 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Content Grid / List */}
              {driveLoading && totalDriveCount === 0 ? (
                <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-10 text-center space-y-2">
                  <Loader2 className="w-6 h-6 text-[#4ADE80] animate-spin mx-auto" />
                  <p className="text-xs text-zinc-400">Loading VEX Drive...</p>
                </div>
              ) : totalDriveCount === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-800 bg-[#111113] p-8 text-center space-y-3">
                  <HardDrive className="w-8 h-8 text-[#4ADE80] mx-auto" />
                  <p className="text-sm font-semibold text-white">
                    {searchQuery.trim()
                      ? 'No matching files or folders'
                      : currentFolderId
                      ? 'This folder is empty'
                      : 'Your VEX Drive is ready'}
                  </p>
                  <p className="text-xs text-zinc-400 max-w-md mx-auto">
                    Upload documents, images, code, or archives—or ask VEX AI to generate files and launch starter templates.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => driveFileInputRef.current?.click()}
                      className="min-h-[40px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Files
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubTab('templates')}
                      className="min-h-[40px] px-4 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-white cursor-pointer"
                    >
                      Browse Templates
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Folders Section */}
                  {driveFolders.length > 0 && (
                    <section className="space-y-2.5">
                      <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-400">
                        Folders ({driveFolders.length})
                      </h2>
                      <div
                        className={
                          viewMode === 'grid'
                            ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5'
                            : 'space-y-2'
                        }
                      >
                        {driveFolders.map((folder) => (
                          <div
                            key={folder.id}
                            className="rounded-xl border border-zinc-800 bg-[#111113] hover:border-[#22C55E]/40 p-3 flex items-center justify-between gap-2.5 transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => setCurrentFolderId(folder.id)}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <div className="w-9 h-9 rounded-xl bg-[#22C55E]/10 border border-[#22C55E]/30 flex items-center justify-center shrink-0">
                                <Folder className="w-4 h-4 text-[#4ADE80]" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-white truncate">
                                  {folder.name}
                                </p>
                                <p className="text-[11px] text-zinc-400">
                                  Folder · {new Date(folder.updatedAt).toLocaleDateString()}
                                </p>
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={`Rename folder ${folder.name}`}
                                onClick={() => {
                                  setRenameTarget({
                                    source: 'drive',
                                    id: folder.id,
                                    currentName: folder.name,
                                    kind: 'folder',
                                  });
                                  setRenameValue(folder.name);
                                }}
                                className="min-h-[32px] min-w-[32px] rounded-lg border border-zinc-800 bg-zinc-950 hover:border-[#22C55E]/40 text-zinc-400 hover:text-white inline-flex items-center justify-center cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete folder ${folder.name}`}
                                onClick={() =>
                                  setDeleteTarget({
                                    source: 'drive-folder',
                                    id: folder.id,
                                    name: folder.name,
                                  })
                                }
                                className="min-h-[32px] min-w-[32px] rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-red-950/60 hover:border-red-900 text-zinc-400 hover:text-red-300 inline-flex items-center justify-center cursor-pointer"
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
                    <section className="space-y-2.5">
                      <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-400">
                        Uploaded Files ({filteredDriveFiles.length})
                      </h2>
                      {viewMode === 'grid' ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {filteredDriveFiles.map((file) => (
                            <div
                              key={file.id}
                              className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 flex flex-col justify-between gap-3 hover:border-zinc-700 transition-colors"
                            >
                              <div className="flex items-start gap-3">
                                <div className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0">
                                  {renderDriveFileIcon(file.name, file.mimeType)}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold text-white truncate">
                                    {file.name}
                                  </p>
                                  <p className="text-xs text-zinc-400 tabular-nums">
                                    {getDriveExtensionBadge(file.name, file.mimeType)} ·{' '}
                                    {formatFileSize(file.sizeBytes)} ·{' '}
                                    {new Date(file.updatedAt).toLocaleDateString()}
                                  </p>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadDriveFile(file)}
                                  className="min-h-[36px] px-3 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Download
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
                                  className="min-h-[36px] px-3 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-[#22C55E]/40 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  Rename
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
                                  aria-label={`Delete ${file.name}`}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-red-950/60 hover:border-red-900 text-zinc-400 hover:text-red-300 inline-flex items-center cursor-pointer ml-auto"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-2xl border border-zinc-800 bg-[#111113] divide-y divide-zinc-800 overflow-hidden">
                          {filteredDriveFiles.map((file) => (
                            <div
                              key={file.id}
                              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-zinc-900/50"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                {renderDriveFileIcon(file.name, file.mimeType)}
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-white truncate">
                                    {file.name}
                                  </p>
                                  <p className="text-[11px] text-zinc-400 tabular-nums">
                                    {getDriveExtensionBadge(file.name, file.mimeType)} ·{' '}
                                    {formatFileSize(file.sizeBytes)} ·{' '}
                                    {new Date(file.updatedAt).toLocaleDateString()}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadDriveFile(file)}
                                  aria-label={`Download ${file.name}`}
                                  className="min-h-[34px] px-2.5 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Download</span>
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
                                  aria-label={`Rename ${file.name}`}
                                  className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-[#22C55E]/40 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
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
                                  aria-label={`Delete ${file.name}`}
                                  className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-red-950/60 hover:border-red-900 text-zinc-400 hover:text-red-300 inline-flex items-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {/* AI-Generated Builds History (root view) */}
                  {filteredSavedFiles.length > 0 && (
                    <section className="space-y-2.5">
                      <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-400">
                        AI Generated Files &amp; Builds ({filteredSavedFiles.length})
                      </h2>
                      <div
                        className={
                          viewMode === 'grid'
                            ? 'grid grid-cols-1 md:grid-cols-2 gap-3'
                            : 'rounded-2xl border border-zinc-800 bg-[#111113] divide-y divide-zinc-800 overflow-hidden'
                        }
                      >
                        {filteredSavedFiles.map((rec) =>
                          viewMode === 'grid' ? (
                            <div
                              key={rec.id}
                              className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 flex flex-col justify-between gap-3"
                            >
                              <div className="flex items-start gap-3">
                                <div className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0">
                                  {renderSavedTypeIcon(rec.type)}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-semibold text-white truncate">
                                    {rec.name}
                                  </p>
                                  <p className="text-xs text-zinc-400 tabular-nums">
                                    {rec.type.toUpperCase()} · {formatFileSize(rec.sizeBytes)} ·{' '}
                                    {new Date(rec.updatedAt).toLocaleDateString()}
                                  </p>
                                  {rec.summary && (
                                    <p className="text-xs text-zinc-500 mt-1 line-clamp-2">
                                      {rec.summary}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPreviewRecord(rec)}
                                  className="min-h-[36px] px-3 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs text-white inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Preview
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadSaved(rec)}
                                  className="min-h-[36px] px-3 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Download
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditor(rec)}
                                  className="min-h-[36px] px-3 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-[#22C55E]/40 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenameTarget({
                                      source: 'saved',
                                      id: rec.id,
                                      currentName: rec.name,
                                    });
                                    setRenameValue(rec.name);
                                  }}
                                  aria-label={`Rename ${rec.name}`}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-[#22C55E]/40 text-zinc-300 inline-flex items-center cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      source: 'saved-build',
                                      id: rec.id,
                                      name: rec.name,
                                    })
                                  }
                                  aria-label={`Delete ${rec.name}`}
                                  className="min-h-[36px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-red-950/60 hover:border-red-900 text-zinc-400 hover:text-red-300 inline-flex items-center cursor-pointer ml-auto"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              key={rec.id}
                              className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-zinc-900/50"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                {renderSavedTypeIcon(rec.type)}
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-white truncate">
                                    {rec.name}
                                  </p>
                                  <p className="text-[11px] text-zinc-400 tabular-nums">
                                    {rec.type.toUpperCase()} · {formatFileSize(rec.sizeBytes)} ·{' '}
                                    {new Date(rec.updatedAt).toLocaleDateString()}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setPreviewRecord(rec)}
                                  aria-label={`Preview ${rec.name}`}
                                  className="min-h-[34px] px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-white inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDownloadSaved(rec)}
                                  aria-label={`Download ${rec.name}`}
                                  className="min-h-[34px] px-2.5 rounded-lg bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditor(rec)}
                                  aria-label={`Edit ${rec.name}`}
                                  className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-200 inline-flex items-center cursor-pointer"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      source: 'saved-build',
                                      id: rec.id,
                                      name: rec.name,
                                    })
                                  }
                                  aria-label={`Delete ${rec.name}`}
                                  className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:bg-red-950/60 text-zinc-400 hover:text-red-300 inline-flex items-center cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}

          {/* ZIP UPLOAD & FIX */}
          {subTab === 'zip-fix' && (
            <div className="space-y-4">
              <div>
                <h1 className="font-display text-lg sm:text-xl font-bold text-white">
                  ZIP Upload &amp; Fix
                </h1>
                <p className="text-xs text-zinc-400">
                  Upload a project ZIP (max 10 MB, max 50 text files). VEX AI skips node_modules, never runs uploaded code on the server, lists bugs &amp; changes, and returns a fixed ZIP.
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 sm:p-6 space-y-4">
                <input
                  ref={zipInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  className="hidden"
                  onChange={(e) => void handleZipFilePicked(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => zipInputRef.current?.click()}
                  className="w-full min-h-[110px] rounded-xl border border-dashed border-zinc-700 hover:border-[#22C55E] bg-zinc-950 flex flex-col items-center justify-center gap-2 p-4 cursor-pointer transition-colors"
                >
                  <Upload className="w-6 h-6 text-[#4ADE80]" />
                  <span className="text-sm font-medium text-white">
                    {zipName ? `Selected: ${zipName} (${zipEntries.length} files)` : 'Tap to upload a .zip project'}
                  </span>
                  <span className="text-xs text-zinc-500">
                    node_modules, .git, dist, and binary files are skipped automatically.
                  </span>
                </button>

                {zipSkipped.length > 0 && (
                  <p className="text-[11px] text-zinc-500">
                    Skipped {zipSkipped.length} item(s) (node_modules, binary, or oversized).
                  </p>
                )}

                {zipEntries.length > 0 && (
                  <div className="space-y-3">
                    <div className="max-h-36 overflow-y-auto rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs text-zinc-300 font-mono space-y-1 touch-scroll">
                      {zipEntries.map((entry) => (
                        <div key={entry.path} className="truncate">
                          {entry.path}
                        </div>
                      ))}
                    </div>
                    <textarea
                      value={zipNotes}
                      onChange={(e) => setZipNotes(e.target.value)}
                      rows={2}
                      placeholder="Optional: describe what's broken or what you want checked..."
                      className="w-full rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#22C55E]"
                    />
                    <button
                      type="button"
                      disabled={zipBusy}
                      onClick={() => void runZipFix()}
                      className="min-h-[44px] px-5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {zipBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bug className="w-4 h-4" />}
                      {zipBusy ? 'Scanning & Fixing...' : 'Find Bugs & Build Fixed ZIP'}
                    </button>
                  </div>
                )}

                {zipError && (
                  <div className="rounded-xl bg-red-950/60 border border-red-900 p-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-red-200 flex-1">{zipError}</p>
                    {zipEntries.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void runZipFix()}
                        className="min-h-[34px] px-3 rounded-lg bg-[#22C55E] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Retry
                      </button>
                    )}
                  </div>
                )}
              </div>

              {zipResult && (
                <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 sm:p-6 space-y-4">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#4ADE80] shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-sm font-semibold text-white">Audit Complete</h2>
                      <p className="text-xs text-zinc-400 mt-1">{zipResult.summary}</p>
                    </div>
                  </div>

                  {zipResult.changes.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                        Changes Made ({zipResult.changes.length})
                      </h3>
                      <div className="space-y-2">
                        {zipResult.changes.map((chg, idx) => (
                          <div
                            key={idx}
                            className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs space-y-1"
                          >
                            <p className="font-mono text-white font-medium">{chg.file}</p>
                            {chg.issue && <p className="text-zinc-400">Issue: {chg.issue}</p>}
                            {chg.fix && <p className="text-zinc-200">Fix: {chg.fix}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {zipFixedSpec && (
                    <GeneratedFileCard
                      spec={zipFixedSpec}
                      source="zip-fix"
                      onRetry={() => void runZipFix()}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* ERROR FIXER */}
          {subTab === 'error-fix' && (
            <div className="space-y-4">
              <div>
                <h1 className="font-display text-lg sm:text-xl font-bold text-white">Error Fixer</h1>
                <p className="text-xs text-zinc-400">
                  Paste an error message or upload a screenshot to get a clear explanation and the corrected complete file.
                </p>
              </div>

              <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 sm:p-6 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-zinc-400 mb-1">Error message or stack trace</label>
                    <textarea
                      value={errText}
                      onChange={(e) => setErrText(e.target.value)}
                      rows={4}
                      placeholder="Paste your error log here (or attach a screenshot below)..."
                      className="w-full rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-[#22C55E]"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <label className="block text-xs text-zinc-400">Screenshot (optional)</label>
                    <input
                      ref={errImgRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleErrorImagePicked(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      onClick={() => errImgRef.current?.click()}
                      className="flex-1 min-h-[86px] rounded-xl border border-dashed border-zinc-700 hover:border-[#22C55E] bg-zinc-950 flex flex-col items-center justify-center gap-1.5 p-2 text-xs text-zinc-300 cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4 text-[#4ADE80]" />
                      <span>{errImageUrl ? 'Replace screenshot' : 'Upload screenshot'}</span>
                    </button>
                    {errImageUrl && (
                      <button
                        type="button"
                        onClick={() => setErrImageUrl(null)}
                        className="text-[11px] text-zinc-400 hover:text-white cursor-pointer text-left"
                      >
                        Remove screenshot
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Filename for corrected output</label>
                  <input
                    type="text"
                    value={errFilename}
                    onChange={(e) => setErrFilename(e.target.value)}
                    placeholder="app.js"
                    className="w-full sm:w-72 min-h-[40px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#22C55E]"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1">Broken code (optional)</label>
                  <textarea
                    value={errCode}
                    onChange={(e) => setErrCode(e.target.value)}
                    rows={5}
                    placeholder="Paste the file with the bug so VEX AI can return the full corrected file..."
                    className="w-full rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-[#22C55E]"
                  />
                </div>

                <button
                  type="button"
                  disabled={errBusy || (!errText.trim() && !errImageUrl)}
                  onClick={() => void runErrorFix()}
                  className="min-h-[44px] px-5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {errBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
                  {errBusy ? 'Analyzing Error...' : 'Explain & Fix Error'}
                </button>

                {errFailure && (
                  <div className="rounded-xl bg-red-950/60 border border-red-900 p-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-red-200 flex-1">{errFailure}</p>
                    <button
                      type="button"
                      onClick={() => void runErrorFix()}
                      className="min-h-[34px] px-3 rounded-lg bg-[#22C55E] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                  </div>
                )}
              </div>

              {errResult && (
                <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 sm:p-6 space-y-3">
                  {errResult.needsTextError ? (
                    <div className="flex items-start gap-2.5 rounded-xl bg-zinc-950 border border-zinc-700 p-3">
                      <AlertTriangle className="w-4 h-4 text-[#4ADE80] shrink-0 mt-0.5" />
                      <p className="text-xs text-zinc-200">{errResult.explanation}</p>
                    </div>
                  ) : (
                    <>
                      {errResult.rootCause && (
                        <p className="text-xs text-zinc-400">
                          <span className="text-white font-semibold">Root cause:</span> {errResult.rootCause}
                        </p>
                      )}
                      <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
                        {errResult.explanation}
                      </p>
                      {errResult.file ? (
                        <GeneratedFileCard
                          spec={errResult.file}
                          source="error-fix"
                          onRetry={() => void runErrorFix()}
                        />
                      ) : (
                        errResult.validationError && (
                          <div className="rounded-xl bg-red-950/60 border border-red-900 p-3 flex items-center justify-between gap-2">
                            <p className="text-xs text-red-200">{errResult.validationError}</p>
                            <button
                              type="button"
                              onClick={() => void runErrorFix()}
                              className="min-h-[34px] px-3 rounded-lg bg-[#22C55E] text-[#052E16] text-xs font-semibold cursor-pointer"
                            >
                              Retry
                            </button>
                          </div>
                        )
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ONE-TAP TEMPLATES */}
          {subTab === 'templates' && (
            <div className="space-y-5">
              <div>
                <h1 className="font-display text-lg sm:text-xl font-bold text-white">
                  One-Tap Templates
                </h1>
                <p className="text-xs text-zinc-400">
                  Launch a complete, working starter project immediately. Every build saves to VEX Drive automatically.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {VEX_STARTER_TEMPLATES.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="rounded-2xl border border-zinc-800 bg-[#111113] p-5 flex flex-col justify-between gap-4 hover:border-[#22C55E]/40 transition-colors"
                  >
                    <div>
                      <p className="text-[11px] text-[#4ADE80] uppercase tracking-wider font-semibold">
                        {tpl.fileBadge}
                      </p>
                      <h2 className="text-base font-bold text-white mt-1">{tpl.title}</h2>
                      <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{tpl.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleUseTemplate(tpl.id)}
                      className="min-h-[42px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold cursor-pointer self-start"
                    >
                      Build {tpl.title}
                    </button>
                  </div>
                ))}
              </div>

              {activeTemplateSpec && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-zinc-300">Ready to preview &amp; download:</p>
                  <GeneratedFileCard spec={activeTemplateSpec} source="template" autoSave={false} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* New Folder Modal */}
      {newFolderOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Create folder"
          onClick={() => setNewFolderOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateFolder(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#111113] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Create New Folder</h2>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={120}
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name (e.g. Client Assets)"
              className="w-full min-h-[42px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#22C55E]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newFolderName.trim() || newFolderBusy}
                className="min-h-[38px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {newFolderBusy ? 'Creating…' : 'Create Folder'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Rename ${renameTarget.currentName}`}
          onClick={() => setRenameTarget(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitRename(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#111113] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Rename Item</h2>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={140}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-sm text-white focus:outline-none focus:border-[#22C55E]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="min-h-[38px] px-4 rounded-xl border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!renameValue.trim() || renameBusy}
                className="min-h-[38px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {renameBusy ? 'Saving…' : 'Save Name'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm deletion"
          onClick={() => !deleteBusy && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#111113] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-red-950/60 border border-red-900 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4 text-red-400" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-sm font-semibold text-white">Delete permanently?</h2>
                <p className="text-xs text-zinc-400 leading-relaxed break-words">
                  &ldquo;{deleteTarget.name}&rdquo;
                  {deleteTarget.source === 'drive-folder'
                    ? ' and every file inside it will be permanently removed from VEX Drive.'
                    : ' will be permanently removed.'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="min-h-[38px] px-4 rounded-xl border border-zinc-700 text-xs text-zinc-300 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[38px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {deleteBusy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      <FilePreviewModal
        open={Boolean(previewRecord)}
        spec={previewRecord ? savedRecordToSpec(previewRecord) : null}
        sizeBytes={previewRecord?.sizeBytes}
        onClose={() => setPreviewRecord(null)}
        onDownload={(spec) => {
          const rec = previewRecord;
          if (rec) void handleDownloadSaved(rec);
          else {
            void buildRealFileBlob(spec).then((b) => triggerBlobDownload(b.blob, spec.name));
          }
        }}
      />

      {/* Edit Modal */}
      {editingRecord && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit ${editingRecord.name}`}
        >
          <div className="w-full max-w-3xl max-h-[90dvh] bg-[#09090B] border border-zinc-800 rounded-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
              <h2 className="text-sm font-semibold text-white">Edit File</h2>
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 flex-1 min-h-0 overflow-y-auto touch-scroll">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">File name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#22C55E]"
                />
              </div>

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
                      className={`px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap cursor-pointer ${
                        idx === editZipIdx
                          ? 'bg-[#22C55E] text-[#052E16] font-semibold'
                          : 'bg-zinc-900 text-zinc-400 border border-zinc-800'
                      }`}
                    >
                      {entry.path}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-xs text-zinc-400 mb-1">
                  {editingRecord.type === 'zip'
                    ? `Editing: ${editZipEntries[editZipIdx]?.path ?? ''}`
                    : 'Content'}
                </label>
                <textarea
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  rows={14}
                  className="w-full rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs font-mono text-zinc-100 focus:outline-none focus:border-[#22C55E]"
                />
              </div>

              {editError && <p className="text-xs text-red-400">{editError}</p>}
            </div>
            <div className="px-4 py-3 border-t border-zinc-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingRecord(null)}
                className="min-h-[38px] px-4 rounded-xl border border-zinc-700 text-xs text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveEdit()}
                className="min-h-[38px] px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-[#052E16] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
