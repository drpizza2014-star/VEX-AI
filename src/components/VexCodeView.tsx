import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Columns2,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GitCompareArrows,
  History,
  Loader2,
  MessageSquare,
  Pencil,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Send,
  Square,
  Trash2,
  Undo2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import { apiUrl } from '../lib/runtimeOrigin.ts';
import { computeLineDiff } from '../lib/vexCodeDiff.ts';
import {
  createBackupSnapshot,
  createStarterWorkspace,
  detectLanguageFromPath,
  downloadSingleFile,
  exportWorkspaceAsZip,
  extractZipArchiveToEntries,
  getParentFolders,
  isLikelyTextFile,
  loadVexCodeWorkspace,
  makeFileId,
  MAX_BACKUPS,
  MAX_SINGLE_FILE_BYTES,
  sanitizeWorkspacePath,
  saveVexCodeWorkspace,
} from '../lib/vexCodeWorkspace.ts';
import type {
  VexCodeBackup,
  VexCodeChatMessage,
  VexCodeFile,
  VexCodeOperation,
  VexCodeProposal,
  VexCodeWorkspace,
} from '../types/vexCode.ts';

interface VexCodeViewProps {
  authToken?: string | null;
}

interface TreeNode {
  name: string;
  fullPath: string;
  type: 'folder' | 'file';
  file?: VexCodeFile;
  children: TreeNode[];
}

type MobilePane = 'files' | 'editor' | 'chat';
type CenterMode = 'editor' | 'diff';
type DiffLayout = 'unified' | 'split';

type ConfirmActionState =
  | { type: 'delete-file'; file: VexCodeFile }
  | { type: 'reset-workspace' }
  | { type: 'restore-backup'; backup: VexCodeBackup }
  | { type: 'overwrite-upload'; count: number; entries: Array<{ path: string; content: string }>; folders: string[]; label: string }
  | null;

function buildFileTree(files: VexCodeFile[], folders: string[], filter: string): TreeNode[] {
  const normalizedFilter = filter.trim().toLowerCase();
  const root: TreeNode = { name: '', fullPath: '', type: 'folder', children: [] };
  const folderMap = new Map<string, TreeNode>([['', root]]);

  const ensureFolder = (folderPath: string): TreeNode => {
    const existing = folderMap.get(folderPath);
    if (existing) return existing;
    const parts = folderPath.split('/');
    const name = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join('/');
    const parent = ensureFolder(parentPath);
    const node: TreeNode = { name, fullPath: folderPath, type: 'folder', children: [] };
    parent.children.push(node);
    folderMap.set(folderPath, node);
    return node;
  };

  const visibleFiles = normalizedFilter
    ? files.filter((f) => f.path.toLowerCase().includes(normalizedFilter))
    : files;

  if (!normalizedFilter) {
    for (const folder of folders) {
      ensureFolder(folder);
    }
  }

  for (const file of visibleFiles) {
    const parts = file.path.split('/');
    const parentPath = parts.slice(0, -1).join('/');
    const parent = ensureFolder(parentPath);
    parent.children.push({
      name: parts[parts.length - 1],
      fullPath: file.path,
      type: 'file',
      file,
      children: [],
    });
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.type === 'folder') sortNodes(node.children);
    }
  };
  sortNodes(root.children);
  return root.children;
}

function getFileBadgeColor(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'py':
      return 'text-amber-300';
    case 'js':
    case 'jsx':
    case 'mjs':
      return 'text-yellow-300';
    case 'ts':
    case 'tsx':
      return 'text-sky-300';
    case 'html':
    case 'htm':
      return 'text-orange-300';
    case 'css':
    case 'scss':
      return 'text-blue-300';
    case 'json':
    case 'yaml':
    case 'yml':
      return 'text-emerald-300';
    case 'java':
    case 'kt':
      return 'text-rose-300';
    default:
      return 'text-zinc-400';
  }
}

export function VexCodeView({ authToken = null }: VexCodeViewProps) {
  const [workspace, setWorkspace] = useState<VexCodeWorkspace>(() => loadVexCodeWorkspace());
  const [mobilePane, setMobilePane] = useState<MobilePane>('editor');
  const [centerMode, setCenterMode] = useState<CenterMode>('editor');
  const [diffLayout, setDiffLayout] = useState<DiffLayout>('unified');
  const [fileFilter, setFileFilter] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({ scripts: true });
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );

  // Editor undo/redo stacks keyed by fileId
  const [undoStacks, setUndoStacks] = useState<Record<string, string[]>>({});
  const [redoStacks, setRedoStacks] = useState<Record<string, string[]>>({});

  // File dialogs
  const [newItemDialog, setNewItemDialog] = useState<{
    mode: 'file' | 'folder' | 'rename';
    value: string;
    targetFile?: VexCodeFile;
  } | null>(null);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState>(null);

  // AI chat & staged proposals
  const [chatMessages, setChatMessages] = useState<VexCodeChatMessage[]>([
    {
      id: 'vex-code-welcome',
      role: 'assistant',
      content:
        'Open any file or ask me to edit, debug, explain, or create a complete project. All edits are previewed with highlighted changes before applying.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [proposals, setProposals] = useState<VexCodeProposal[]>([]);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const activeFile = useMemo(
    () => workspace.files.find((f) => f.id === workspace.activeFileId) ?? workspace.files[0] ?? null,
    [workspace.files, workspace.activeFileId]
  );

  const activeProposal = useMemo(
    () => proposals.find((p) => p.id === selectedProposalId) ?? proposals.find((p) => p.status === 'pending') ?? null,
    [proposals, selectedProposalId]
  );

  const activeOperation = useMemo(() => {
    if (!activeProposal) return null;
    return (
      activeProposal.operations.find((op) => op.id === selectedOpId) ??
      activeProposal.operations[0] ??
      null
    );
  }, [activeProposal, selectedOpId]);

  const fileTree = useMemo(
    () => buildFileTree(workspace.files, workspace.folders, fileFilter),
    [workspace.files, workspace.folders, fileFilter]
  );

  const dirtyCount = useMemo(
    () => workspace.files.filter((f) => f.content !== f.savedContent).length,
    [workspace.files]
  );

  // Save workspace whenever it updates
  useEffect(() => {
    const res = saveVexCodeWorkspace(workspace);
    if (!res.ok && res.error) {
      setNotice({ kind: 'error', text: res.error });
    }
  }, [workspace]);

  // Network listeners for offline-friendly UX
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, isAiLoading]);

  const showTempNotice = useCallback((kind: 'info' | 'error', text: string) => {
    setNotice({ kind, text });
    if (kind === 'info') {
      window.setTimeout(() => {
        setNotice((prev) => (prev?.text === text ? null : prev));
      }, 3500);
    }
  }, []);

  const pushBackup = useCallback((ws: VexCodeWorkspace, label: string): VexCodeBackup[] => {
    const snap = createBackupSnapshot(ws, label);
    return [snap, ...ws.backups].slice(0, MAX_BACKUPS);
  }, []);

  const handleSelectFile = (fileId: string) => {
    setWorkspace((prev) => ({ ...prev, activeFileId: fileId }));
    setCenterMode('editor');
    setMobilePane('editor');
  };

  const handleEditorChange = (nextContent: string) => {
    if (!activeFile) return;
    const fileId = activeFile.id;
    const previousContent = activeFile.content;
    if (nextContent === previousContent) return;

    setUndoStacks((prev) => ({
      ...prev,
      [fileId]: [...(prev[fileId] ?? []).slice(-49), previousContent],
    }));
    setRedoStacks((prev) => ({ ...prev, [fileId]: [] }));
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      files: prev.files.map((f) =>
        f.id === fileId ? { ...f, content: nextContent, updatedAt: new Date().toISOString() } : f
      ),
    }));
  };

  const handleSaveActiveFile = useCallback(() => {
    if (!activeFile) return;
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      files: prev.files.map((f) =>
        f.id === activeFile.id ? { ...f, savedContent: f.content, updatedAt: new Date().toISOString() } : f
      ),
    }));
    showTempNotice('info', `Saved ${activeFile.path}`);
  }, [activeFile, showTempNotice]);

  const handleSaveAllFiles = () => {
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      files: prev.files.map((f) => ({ ...f, savedContent: f.content })),
    }));
    showTempNotice('info', 'All files saved');
  };

  const handleUndo = useCallback(() => {
    if (!activeFile) return;
    const stack = undoStacks[activeFile.id] ?? [];
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1];
    const current = activeFile.content;
    setUndoStacks((prev) => ({ ...prev, [activeFile.id]: stack.slice(0, -1) }));
    setRedoStacks((prev) => ({
      ...prev,
      [activeFile.id]: [...(prev[activeFile.id] ?? []).slice(-49), current],
    }));
    setWorkspace((prev) => ({
      ...prev,
      files: prev.files.map((f) =>
        f.id === activeFile.id ? { ...f, content: previous, updatedAt: new Date().toISOString() } : f
      ),
    }));
  }, [activeFile, undoStacks]);

  const handleRedo = useCallback(() => {
    if (!activeFile) return;
    const stack = redoStacks[activeFile.id] ?? [];
    if (stack.length === 0) return;
    const next = stack[stack.length - 1];
    const current = activeFile.content;
    setRedoStacks((prev) => ({ ...prev, [activeFile.id]: stack.slice(0, -1) }));
    setUndoStacks((prev) => ({
      ...prev,
      [activeFile.id]: [...(prev[activeFile.id] ?? []).slice(-49), current],
    }));
    setWorkspace((prev) => ({
      ...prev,
      files: prev.files.map((f) =>
        f.id === activeFile.id ? { ...f, content: next, updatedAt: new Date().toISOString() } : f
      ),
    }));
  }, [activeFile, redoStacks]);

  // Editor keyboard shortcuts (Tab indent, Ctrl/Cmd+S save)
  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSaveActiveFile();
      return;
    }
    if (e.key === 'Tab' && activeFile) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${activeFile.content.slice(0, start)}  ${activeFile.content.slice(end)}`;
      handleEditorChange(next);
      window.requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2;
      });
    }
  };

  const applyUploadedEntries = (
    entries: Array<{ path: string; content: string }>,
    folders: string[],
    label: string
  ) => {
    setWorkspace((prev) => {
      const backups = pushBackup(prev, label);
      const byPath = new Map(prev.files.map((f) => [f.path, f]));
      const now = new Date().toISOString();
      let firstId: string | null = null;

      for (const entry of entries) {
        const existing = byPath.get(entry.path);
        if (existing) {
          byPath.set(entry.path, {
            ...existing,
            content: entry.content,
            savedContent: entry.content,
            language: detectLanguageFromPath(entry.path),
            updatedAt: now,
          });
          if (!firstId) firstId = existing.id;
        } else {
          const id = makeFileId();
          byPath.set(entry.path, {
            id,
            path: entry.path,
            content: entry.content,
            savedContent: entry.content,
            language: detectLanguageFromPath(entry.path),
            updatedAt: now,
          });
          if (!firstId) firstId = id;
        }
      }

      const nextFiles = Array.from(byPath.values()).sort((a, b) => a.path.localeCompare(b.path));
      const nextFolders = Array.from(
        new Set([...prev.folders, ...folders, ...nextFiles.flatMap((f) => getParentFolders(f.path))])
      ).sort();

      return {
        ...prev,
        files: nextFiles,
        folders: nextFolders,
        activeFileId: firstId ?? prev.activeFileId,
        backups,
        updatedAt: now,
      };
    });
    setMobilePane('editor');
    showTempNotice('info', `Loaded ${entries.length} file${entries.length === 1 ? '' : 's'}`);
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    e.target.value = '';
    if (!fileList || fileList.length === 0) return;

    const entries: Array<{ path: string; content: string }> = [];
    const folders = new Set<string>();
    let skipped = 0;

    for (const file of Array.from(fileList)) {
      if (!isLikelyTextFile(file.name) || file.size > MAX_SINGLE_FILE_BYTES) {
        skipped++;
        continue;
      }
      const rel = sanitizeWorkspacePath((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name);
      if (!rel) {
        skipped++;
        continue;
      }
      const text = await file.text();
      for (const p of getParentFolders(rel)) folders.add(p);
      entries.push({ path: rel, content: text });
    }

    if (entries.length === 0) {
      showTempNotice('error', 'No supported text/code files were found in your selection.');
      return;
    }

    const existingPaths = new Set(workspace.files.map((f) => f.path));
    const overwrites = entries.filter((item) => existingPaths.has(item.path)).length;
    if (overwrites > 0) {
      setConfirmAction({
        type: 'overwrite-upload',
        count: overwrites,
        entries,
        folders: Array.from(folders),
        label: `Before uploading ${entries.length} file(s)`,
      });
    } else {
      applyUploadedEntries(entries, Array.from(folders), `Before uploading ${entries.length} file(s)`);
    }
    if (skipped > 0) {
      showTempNotice('info', `Skipped ${skipped} unsupported or oversized file${skipped === 1 ? '' : 's'}.`);
    }
  };

  const handleUploadZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const { entries, folders, skipped } = await extractZipArchiveToEntries(file);
      if (entries.length === 0) {
        showTempNotice('error', 'The ZIP archive did not contain any supported text/code files.');
        return;
      }
      const existingPaths = new Set(workspace.files.map((f) => f.path));
      const overwrites = entries.filter((item) => existingPaths.has(item.path)).length;
      if (overwrites > 0) {
        setConfirmAction({
          type: 'overwrite-upload',
          count: overwrites,
          entries,
          folders,
          label: `Before extracting ${file.name}`,
        });
      } else {
        applyUploadedEntries(entries, folders, `Before extracting ${file.name}`);
      }
      if (skipped > 0) {
        showTempNotice('info', `Extracted ${entries.length} files (${skipped} skipped).`);
      }
    } catch (err) {
      showTempNotice(
        'error',
        err instanceof Error ? `ZIP extraction failed: ${err.message}` : 'Could not extract ZIP archive.'
      );
    }
  };

  const handleSubmitNewItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemDialog) return;
    const safePath = sanitizeWorkspacePath(newItemDialog.value);
    if (!safePath) {
      showTempNotice('error', 'Enter a valid relative path (no ".." or special characters).');
      return;
    }

    if (newItemDialog.mode === 'folder') {
      setWorkspace((prev) => ({
        ...prev,
        folders: Array.from(new Set([...prev.folders, safePath, ...getParentFolders(safePath)])).sort(),
        updatedAt: new Date().toISOString(),
      }));
      setExpandedFolders((prev) => ({ ...prev, [safePath]: true }));
      showTempNotice('info', `Created folder ${safePath}`);
    } else if (newItemDialog.mode === 'file') {
      if (workspace.files.some((f) => f.path === safePath)) {
        showTempNotice('error', `A file named "${safePath}" already exists.`);
        return;
      }
      const id = makeFileId();
      const now = new Date().toISOString();
      const newFile: VexCodeFile = {
        id,
        path: safePath,
        content: '',
        savedContent: '',
        language: detectLanguageFromPath(safePath),
        updatedAt: now,
      };
      setWorkspace((prev) => ({
        ...prev,
        files: [...prev.files, newFile].sort((a, b) => a.path.localeCompare(b.path)),
        folders: Array.from(new Set([...prev.folders, ...getParentFolders(safePath)])).sort(),
        activeFileId: id,
        updatedAt: now,
      }));
      setCenterMode('editor');
      setMobilePane('editor');
      showTempNotice('info', `Created ${safePath}`);
    } else if (newItemDialog.mode === 'rename' && newItemDialog.targetFile) {
      const target = newItemDialog.targetFile;
      if (safePath !== target.path && workspace.files.some((f) => f.path === safePath)) {
        showTempNotice('error', `Cannot rename: "${safePath}" already exists.`);
        return;
      }
      setWorkspace((prev) => {
        const backups = pushBackup(prev, `Before renaming ${target.path}`);
        return {
          ...prev,
          backups,
          files: prev.files
            .map((f) =>
              f.id === target.id
                ? {
                    ...f,
                    path: safePath,
                    language: detectLanguageFromPath(safePath),
                    updatedAt: new Date().toISOString(),
                  }
                : f
            )
            .sort((a, b) => a.path.localeCompare(b.path)),
          folders: Array.from(new Set([...prev.folders, ...getParentFolders(safePath)])).sort(),
          updatedAt: new Date().toISOString(),
        };
      });
      showTempNotice('info', `Renamed to ${safePath}`);
    }
    setNewItemDialog(null);
  };

  const handleConfirmAction = () => {
    if (!confirmAction) return;
    if (confirmAction.type === 'delete-file') {
      const target = confirmAction.file;
      setWorkspace((prev) => {
        const backups = pushBackup(prev, `Before deleting ${target.path}`);
        const remaining = prev.files.filter((f) => f.id !== target.id);
        return {
          ...prev,
          backups,
          files: remaining,
          activeFileId: prev.activeFileId === target.id ? remaining[0]?.id ?? null : prev.activeFileId,
          updatedAt: new Date().toISOString(),
        };
      });
      showTempNotice('info', `Deleted ${target.path} (backup saved)`);
    } else if (confirmAction.type === 'reset-workspace') {
      setWorkspace((prev) => {
        const backups = pushBackup(prev, 'Before resetting workspace');
        const starter = createStarterWorkspace();
        return { ...starter, backups };
      });
      setProposals([]);
      setSelectedProposalId(null);
      setCenterMode('editor');
      showTempNotice('info', 'Reset to starter workspace (backup saved)');
    } else if (confirmAction.type === 'restore-backup') {
      const bak = confirmAction.backup;
      const now = new Date().toISOString();
      setWorkspace((prev) => {
        const backups = pushBackup(prev, `Before restoring "${bak.label}"`);
        const restoredFiles: VexCodeFile[] = bak.files.map((f) => ({
          id: makeFileId(),
          path: f.path,
          content: f.content,
          savedContent: f.content,
          language: detectLanguageFromPath(f.path),
          updatedAt: now,
        }));
        return {
          ...prev,
          files: restoredFiles,
          folders: Array.from(new Set([...bak.folders, ...restoredFiles.flatMap((f) => getParentFolders(f.path))])).sort(),
          activeFileId: restoredFiles[0]?.id ?? null,
          backups,
          updatedAt: now,
        };
      });
      setBackupsOpen(false);
      showTempNotice('info', `Restored backup: ${bak.label}`);
    } else if (confirmAction.type === 'overwrite-upload') {
      applyUploadedEntries(confirmAction.entries, confirmAction.folders, confirmAction.label);
    }
    setConfirmAction(null);
  };

  const handleExportZip = async () => {
    try {
      await exportWorkspaceAsZip(workspace);
      showTempNotice('info', 'Exported workspace as ZIP');
    } catch (err) {
      showTempNotice(
        'error',
        err instanceof Error ? `ZIP export failed: ${err.message}` : 'Failed to export ZIP archive.'
      );
    }
  };

  const handleStopAi = () => {
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setIsAiLoading(false);
  };

  const handleSendAiPrompt = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? chatInput).trim();
    if (!prompt || isAiLoading) return;

    if (!isOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setChatMessages((prev) => [
        ...prev,
        {
          id: `err-off-${Date.now()}`,
          role: 'assistant',
          content: 'No internet connection. Reconnect to use VEX AI — you can still edit, save, and export files offline.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          isError: true,
        },
      ]);
      return;
    }

    const userMsg: VexCodeChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setChatMessages((prev) => [...prev, userMsg]);
    if (!overridePrompt) setChatInput('');
    setIsAiLoading(true);

    const controller = new AbortController();
    aiAbortRef.current = controller;

    try {
      const response = await fetch(apiUrl('/api/vex-code/edit'), {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        signal: controller.signal,
        body: JSON.stringify({
          instruction: prompt,
          workspaceName: workspace.name,
          activeFilePath: activeFile?.path ?? '',
          files: workspace.files.map((f) => ({ path: f.path, content: f.content })),
          history: chatMessages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        summary?: string;
        operations?: Array<{
          action: 'modify' | 'create' | 'delete' | 'rename';
          path: string;
          newPath?: string;
          content?: string;
          reason?: string;
        }>;
        error?: string;
      } | null;

      if (!response.ok || !data) {
        throw new Error(data?.error || `Request failed (HTTP ${response.status})`);
      }

      const rawOps = Array.isArray(data.operations) ? data.operations : [];
      const ops: VexCodeOperation[] = rawOps.map((op, idx) => {
        const existing = workspace.files.find((f) => f.path === op.path);
        return {
          id: `op-${Date.now()}-${idx}`,
          action: op.action,
          path: op.path,
          newPath: op.newPath,
          content: op.content,
          reason: op.reason || `${op.action} ${op.path}`,
          originalContent: existing?.content ?? '',
          selected: true,
        };
      });

      let createdProposalId: string | undefined;
      if (ops.length > 0) {
        createdProposalId = `prop-${Date.now()}`;
        const proposal: VexCodeProposal = {
          id: createdProposalId,
          summary: data.summary || `Prepared ${ops.length} change(s) for review.`,
          operations: ops,
          status: 'pending',
          createdAt: new Date().toISOString(),
        };
        setProposals((prev) => [proposal, ...prev]);
        setSelectedProposalId(createdProposalId);
        setSelectedOpId(ops[0].id);
        setCenterMode('diff');
      }

      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content:
            data.summary ||
            (ops.length > 0
              ? `Prepared ${ops.length} file change(s). Review the diff before applying.`
              : 'Done.'),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          proposalId: createdProposalId,
        },
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `stop-${Date.now()}`,
            role: 'assistant',
            content: 'Stopped.',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } else {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content:
              err instanceof Error
                ? err.message
                : 'Something went wrong while calling VEX Code AI. Please try again.',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isError: true,
          },
        ]);
      }
    } finally {
      aiAbortRef.current = null;
      setIsAiLoading(false);
    }
  };

  const toggleProposalOp = (proposalId: string, opId: string) => {
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposalId
          ? {
              ...p,
              operations: p.operations.map((op) =>
                op.id === opId ? { ...op, selected: !op.selected } : op
              ),
            }
          : p
      )
    );
  };

  const handleApplyProposal = (proposal: VexCodeProposal) => {
    const selectedOps = proposal.operations.filter((op) => op.selected);
    if (selectedOps.length === 0) {
      showTempNotice('error', 'Select at least one change to apply.');
      return;
    }

    setWorkspace((prev) => {
      const backups = pushBackup(prev, `Before applying AI edits (${selectedOps.length})`);
      const byPath = new Map(prev.files.map((f) => [f.path, { ...f }]));
      const now = new Date().toISOString();
      let nextActiveId = prev.activeFileId;

      for (const op of selectedOps) {
        const safePath = sanitizeWorkspacePath(op.path);
        if (!safePath) continue;

        if (op.action === 'delete') {
          byPath.delete(safePath);
        } else if (op.action === 'rename' && op.newPath) {
          const safeNew = sanitizeWorkspacePath(op.newPath);
          const existing = byPath.get(safePath);
          if (existing && safeNew) {
            byPath.delete(safePath);
            byPath.set(safeNew, {
              ...existing,
              path: safeNew,
              language: detectLanguageFromPath(safeNew),
              updatedAt: now,
            });
            nextActiveId = existing.id;
          }
        } else {
          const content = op.content ?? '';
          const existing = byPath.get(safePath);
          if (existing) {
            byPath.set(safePath, {
              ...existing,
              content,
              savedContent: content,
              language: detectLanguageFromPath(safePath),
              updatedAt: now,
            });
            nextActiveId = existing.id;
          } else {
            const id = makeFileId();
            byPath.set(safePath, {
              id,
              path: safePath,
              content,
              savedContent: content,
              language: detectLanguageFromPath(safePath),
              updatedAt: now,
            });
            nextActiveId = id;
          }
        }
      }

      const nextFiles = Array.from(byPath.values()).sort((a, b) => a.path.localeCompare(b.path));
      const nextFolders = Array.from(
        new Set([...prev.folders, ...nextFiles.flatMap((f) => getParentFolders(f.path))])
      ).sort();
      if (!nextFiles.some((f) => f.id === nextActiveId)) {
        nextActiveId = nextFiles[0]?.id ?? null;
      }

      return {
        ...prev,
        files: nextFiles,
        folders: nextFolders,
        activeFileId: nextActiveId,
        backups,
        updatedAt: now,
      };
    });

    setProposals((prev) =>
      prev.map((p) => (p.id === proposal.id ? { ...p, status: 'applied' } : p))
    );
    setChatMessages((prev) =>
      prev.map((m) =>
        m.proposalId === proposal.id ? { ...m, appliedCount: selectedOps.length } : m
      )
    );
    setCenterMode('editor');
    showTempNotice(
      'info',
      `Applied ${selectedOps.length} change${selectedOps.length === 1 ? '' : 's'} (backup saved)`
    );
  };

  const handleDiscardProposal = (proposalId: string) => {
    setProposals((prev) =>
      prev.map((p) => (p.id === proposalId ? { ...p, status: 'discarded' } : p))
    );
    setCenterMode('editor');
    showTempNotice('info', 'Discarded proposed changes');
  };

  const renderTree = (nodes: TreeNode[], depth = 0) =>
    nodes.map((node) => {
      if (node.type === 'folder') {
        const isOpen = fileFilter.trim() ? true : Boolean(expandedFolders[node.fullPath]);
        return (
          <div key={`dir-${node.fullPath}`}>
            <button
              type="button"
              onClick={() =>
                setExpandedFolders((prev) => ({ ...prev, [node.fullPath]: !isOpen }))
              }
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
              className="w-full min-h-[34px] pr-2 flex items-center gap-1.5 text-left text-xs text-zinc-300 hover:bg-zinc-900 rounded-lg cursor-pointer"
            >
              {isOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              )}
              {isOpen ? (
                <FolderOpen className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
              ) : (
                <Folder className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              )}
              <span className="truncate">{node.name}</span>
            </button>
            {isOpen && renderTree(node.children, depth + 1)}
          </div>
        );
      }

      const file = node.file!;
      const isSelected = activeFile?.id === file.id;
      const isDirty = file.content !== file.savedContent;
      return (
        <div
          key={file.id}
          style={{ paddingLeft: `${depth * 12 + 22}px` }}
          className={`group flex items-center gap-1 pr-1 min-h-[34px] rounded-lg transition-colors ${
            isSelected
              ? 'bg-zinc-800 text-white'
              : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectFile(file.id)}
            className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-xs py-1 cursor-pointer"
          >
            {file.language === 'text' || file.language === 'markdown' ? (
              <FileText className={`w-3.5 h-3.5 shrink-0 ${getFileBadgeColor(file.path)}`} />
            ) : (
              <FileCode2 className={`w-3.5 h-3.5 shrink-0 ${getFileBadgeColor(file.path)}`} />
            )}
            <span className="truncate">{node.name}</span>
            {isDirty && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-white shrink-0"
                title="Unsaved changes"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => setNewItemDialog({ mode: 'rename', value: file.path, targetFile: file })}
            title="Rename / move file"
            aria-label={`Rename ${file.path}`}
            className="opacity-70 md:opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-zinc-700 text-zinc-400 hover:text-white cursor-pointer"
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setConfirmAction({ type: 'delete-file', file })}
            title="Delete file"
            aria-label={`Delete ${file.path}`}
            className="opacity-70 md:opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-950 text-zinc-400 hover:text-red-300 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      );
    });

  const lineCount = activeFile ? Math.max(1, activeFile.content.split('\n').length) : 1;
  const activeDiff = useMemo(() => {
    if (!activeOperation) return null;
    const before =
      activeOperation.action === 'create'
        ? ''
        : activeOperation.originalContent ?? '';
    const after =
      activeOperation.action === 'delete'
        ? ''
        : activeOperation.action === 'rename'
        ? activeOperation.originalContent ?? ''
        : activeOperation.content ?? '';
    return computeLineDiff(before, after);
  }, [activeOperation]);

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col bg-[#09090B] text-zinc-100 overflow-hidden">
      {/* Hidden File & ZIP Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={(e) => void handleUploadFiles(e)}
        className="hidden"
      />
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip,application/zip"
        onChange={(e) => void handleUploadZip(e)}
        className="hidden"
      />

      {/* Top IDE Action Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-[#111113]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center shrink-0">
            <Code2 className="w-4 h-4 text-white" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white tracking-wide truncate">
              VEX CODE
              <span className="ml-2 font-mono font-normal text-zinc-400">
                {workspace.name}
              </span>
            </div>
            <div className="text-[11px] text-zinc-500">
              {workspace.files.length} files
              {dirtyCount > 0 ? ` · ${dirtyCount} unsaved` : ' · saved'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {!isOnline && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-950/70 border border-red-800 text-[11px] text-red-200">
              <WifiOff className="w-3 h-3" />
              No internet
            </span>
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Upload</span>
          </button>
          <button
            type="button"
            onClick={() => zipInputRef.current?.click()}
            className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Import ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportZip()}
            className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export ZIP</span>
          </button>
          <button
            type="button"
            onClick={() => setBackupsOpen(true)}
            className="min-h-[34px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Backups ({workspace.backups.length})</span>
          </button>
          {dirtyCount > 0 && (
            <button
              type="button"
              onClick={handleSaveAllFiles}
              className="min-h-[34px] px-2.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save All
            </button>
          )}
        </div>
      </div>

      {/* Inline Status Notice */}
      {notice && (
        <div
          role="status"
          className={`shrink-0 px-3 py-1.5 text-xs flex items-center justify-between gap-2 border-b ${
            notice.kind === 'error'
              ? 'bg-red-950/60 border-red-900 text-red-200'
              : 'bg-zinc-900 border-zinc-800 text-zinc-200'
          }`}
        >
          <span className="truncate">{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="p-0.5 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mobile Pane Switcher */}
      <div className="md:hidden shrink-0 flex border-b border-zinc-800 bg-[#09090B]">
        {(
          [
            { id: 'files', label: 'Files', icon: Folder },
            { id: 'editor', label: centerMode === 'diff' ? 'Review Diff' : 'Editor', icon: Code2 },
            { id: 'chat', label: 'VEX AI', icon: MessageSquare },
          ] as Array<{ id: MobilePane; label: string; icon: typeof Folder }>
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setMobilePane(id)}
            className={`flex-1 min-h-[42px] flex items-center justify-center gap-1.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              mobilePane === id
                ? 'border-white text-white bg-zinc-900/50'
                : 'border-transparent text-zinc-400'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Main 3-Pane Responsive Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT: File Explorer Sidebar */}
        <aside
          className={`${
            mobilePane === 'files' ? 'flex' : 'hidden'
          } md:flex flex-col w-full md:w-60 lg:w-64 shrink-0 border-r border-zinc-800 bg-[#0D0D10] overflow-hidden`}
        >
          <div className="p-2 border-b border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Explorer
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setNewItemDialog({ mode: 'file', value: '' })}
                  title="New file"
                  aria-label="New file"
                  className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setNewItemDialog({ mode: 'folder', value: '' })}
                  title="New folder"
                  aria-label="New folder"
                  className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-300 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ type: 'reset-workspace' })}
                  title="Reset to starter project"
                  aria-label="Reset workspace"
                  className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Filter files..."
                className="w-full h-8 pl-8 pr-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
              />
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto touch-scroll p-1.5 space-y-0.5">
            {fileTree.length > 0 ? (
              renderTree(fileTree)
            ) : (
              <div className="p-4 text-center text-xs text-zinc-500">
                No files match your filter.
              </div>
            )}
          </div>
        </aside>

        {/* CENTER: Editor & Diff Preview */}
        <section
          className={`${
            mobilePane === 'editor' ? 'flex' : 'hidden'
          } md:flex flex-1 min-w-0 flex-col bg-[#09090B] overflow-hidden`}
        >
          {/* Editor Toolbar */}
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-800 bg-[#111113]">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={() => setCenterMode('editor')}
                className={`min-h-[30px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  centerMode === 'editor'
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span className="truncate max-w-[160px]">
                  {activeFile ? activeFile.path : 'Editor'}
                </span>
                {activeFile && activeFile.content !== activeFile.savedContent && (
                  <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />
                )}
              </button>

              {activeProposal && (
                <button
                  type="button"
                  onClick={() => setCenterMode('diff')}
                  className={`min-h-[30px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    centerMode === 'diff'
                      ? 'bg-white text-zinc-950'
                      : 'text-zinc-300 border border-zinc-700 hover:bg-zinc-800'
                  }`}
                >
                  <GitCompareArrows className="w-3.5 h-3.5" />
                  <span>
                    Review ({activeProposal.operations.length})
                  </span>
                </button>
              )}
            </div>

            {centerMode === 'editor' && activeFile && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={(undoStacks[activeFile.id]?.length ?? 0) === 0}
                  title="Undo"
                  aria-label="Undo"
                  className="p-1.5 rounded-lg text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={(redoStacks[activeFile.id]?.length ?? 0) === 0}
                  title="Redo"
                  aria-label="Redo"
                  className="p-1.5 rounded-lg text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleSaveActiveFile}
                  title="Save file (Ctrl+S)"
                  aria-label="Save file"
                  className="p-1.5 rounded-lg text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => downloadSingleFile(activeFile)}
                  title="Download file"
                  aria-label="Download file"
                  className="p-1.5 rounded-lg text-zinc-300 hover:bg-zinc-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {centerMode === 'diff' && activeProposal && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDiffLayout((l) => (l === 'unified' ? 'split' : 'unified'))}
                  title="Toggle diff layout"
                  className="min-h-[30px] px-2 rounded-lg border border-zinc-700 text-[11px] text-zinc-200 hover:bg-zinc-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Columns2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{diffLayout === 'unified' ? 'Split' : 'Unified'}</span>
                </button>
              </div>
            )}
          </div>

          {centerMode === 'editor' ? (
            activeFile ? (
              <div className="flex-1 min-h-0 flex overflow-hidden font-mono text-xs sm:text-[13px] leading-6">
                <div
                  ref={gutterRef}
                  aria-hidden="true"
                  className="w-11 shrink-0 py-3 pr-2 text-right select-none overflow-hidden bg-[#09090B] text-zinc-600 border-r border-zinc-900"
                >
                  {Array.from({ length: lineCount }, (_, idx) => (
                    <div key={idx}>{idx + 1}</div>
                  ))}
                </div>
                <textarea
                  ref={editorRef}
                  value={activeFile.content}
                  onChange={(e) => handleEditorChange(e.target.value)}
                  onKeyDown={handleEditorKeyDown}
                  onScroll={(e) => {
                    if (gutterRef.current) {
                      gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                    }
                  }}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  aria-label={`Code editor for ${activeFile.path}`}
                  className="flex-1 min-w-0 h-full resize-none bg-[#09090B] text-zinc-100 p-3 font-mono text-xs sm:text-[13px] leading-6 focus:outline-none whitespace-pre overflow-auto"
                />
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3 text-zinc-400">
                <Code2 className="w-10 h-10 text-zinc-700" />
                <p className="text-sm">Select a file, upload code, or ask VEX AI to generate a project.</p>
                <button
                  type="button"
                  onClick={() => setNewItemDialog({ mode: 'file', value: '' })}
                  className="min-h-[38px] px-4 rounded-xl bg-white text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  Create New File
                </button>
              </div>
            )
          ) : (
            /* DIFF PREVIEW & REVIEW SYSTEM */
            activeProposal ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="shrink-0 p-3 border-b border-zinc-800 bg-[#111113] flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">
                      Review Changes before applying
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate max-w-md">
                      {activeProposal.summary}
                    </div>
                  </div>
                  {activeProposal.status === 'pending' ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDiscardProposal(activeProposal.id)}
                        className="min-h-[34px] px-3 rounded-lg border border-zinc-700 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                      >
                        Discard
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyProposal(activeProposal)}
                        className="min-h-[34px] px-3 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Apply Selected ({activeProposal.operations.filter((o) => o.selected).length})
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-zinc-400 capitalize">
                      {activeProposal.status}
                    </span>
                  )}
                </div>

                {/* Operation tabs */}
                <div className="shrink-0 flex items-center gap-1.5 px-3 py-2 border-b border-zinc-800 overflow-x-auto bg-[#0D0D10]">
                  {activeProposal.operations.map((op) => {
                    const isSelectedOp = activeOperation?.id === op.id;
                    const badgeClass =
                      op.action === 'create'
                        ? 'text-emerald-300'
                        : op.action === 'delete'
                        ? 'text-red-300'
                        : op.action === 'rename'
                        ? 'text-amber-300'
                        : 'text-sky-300';
                    return (
                      <div
                        key={op.id}
                        className={`shrink-0 flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs ${
                          isSelectedOp
                            ? 'bg-zinc-800 border-zinc-600 text-white'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                        }`}
                      >
                        {activeProposal.status === 'pending' && (
                          <input
                            type="checkbox"
                            checked={op.selected}
                            onChange={() => toggleProposalOp(activeProposal.id, op.id)}
                            aria-label={`Include ${op.path}`}
                            className="accent-white cursor-pointer"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedOpId(op.id)}
                          className="inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span className={`uppercase text-[10px] font-bold ${badgeClass}`}>
                            {op.action}
                          </span>
                          <span className="font-mono">{op.path}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>

                {activeOperation && (
                  <div className="shrink-0 px-3 py-1.5 text-[11px] bg-[#09090B] border-b border-zinc-800 flex items-center justify-between gap-2">
                    <span className="text-zinc-300">{activeOperation.reason}</span>
                    {activeDiff && (
                      <span className="font-mono tabular-nums shrink-0">
                        <span className="text-emerald-400">+{activeDiff.stats.added}</span>
                        <span className="mx-1.5 text-zinc-600">/</span>
                        <span className="text-red-400">-{activeDiff.stats.removed}</span>
                      </span>
                    )}
                  </div>
                )}

                <div className="flex-1 min-h-0 overflow-auto font-mono text-xs leading-5 bg-[#09090B]">
                  {activeDiff && diffLayout === 'unified' ? (
                    <table className="w-full border-collapse">
                      <tbody>
                        {activeDiff.lines.map((line, idx) => (
                          <tr
                            key={idx}
                            className={
                              line.type === 'added'
                                ? 'bg-emerald-950/40 text-emerald-200'
                                : line.type === 'removed'
                                ? 'bg-red-950/40 text-red-200'
                                : 'text-zinc-300'
                            }
                          >
                            <td className="w-10 px-2 text-right text-zinc-600 select-none">
                              {line.oldLineNumber ?? ''}
                            </td>
                            <td className="w-10 px-2 text-right text-zinc-600 select-none border-r border-zinc-800">
                              {line.newLineNumber ?? ''}
                            </td>
                            <td className="w-5 text-center select-none font-bold">
                              {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                            </td>
                            <td className="px-2 whitespace-pre">{line.content}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : activeOperation ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 h-full divide-y md:divide-y-0 md:divide-x divide-zinc-800">
                      <div className="overflow-auto">
                        <div className="sticky top-0 px-3 py-1.5 text-[11px] font-sans font-semibold bg-zinc-900 border-b border-zinc-800 text-zinc-400">
                          Original
                        </div>
                        <pre className="p-3 text-zinc-300 whitespace-pre">
                          {activeOperation.originalContent || '(New file)'}
                        </pre>
                      </div>
                      <div className="overflow-auto">
                        <div className="sticky top-0 px-3 py-1.5 text-[11px] font-sans font-semibold bg-zinc-900 border-b border-zinc-800 text-white">
                          Modified
                        </div>
                        <pre className="p-3 text-emerald-200 whitespace-pre">
                          {activeOperation.action === 'delete'
                            ? '(File will be deleted)'
                            : activeOperation.content ?? ''}
                        </pre>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-zinc-500">
                Ask VEX AI to modify or create files to preview diffs here.
              </div>
            )
          )}

          {/* Status Bar */}
          <div className="shrink-0 px-3 py-1 border-t border-zinc-800 bg-[#111113] flex items-center justify-between text-[11px] text-zinc-500">
            <span className="font-mono uppercase">{activeFile?.language ?? 'idle'}</span>
            <span>
              {activeFile ? `${lineCount} lines · ${activeFile.content.length} chars` : 'No file selected'}
            </span>
          </div>
        </section>

        {/* RIGHT: VEX AI File Editor Chat Panel */}
        <aside
          className={`${
            mobilePane === 'chat' ? 'flex' : 'hidden'
          } md:flex flex-col w-full md:w-80 lg:w-96 shrink-0 border-l border-zinc-800 bg-[#0D0D10] overflow-hidden`}
        >
          <div className="shrink-0 px-3 py-2 border-b border-zinc-800 bg-[#111113] flex items-center justify-between">
            <span className="text-xs font-semibold text-white">VEX AI Assistant</span>
            <span className="text-[11px] text-zinc-500">Preview before apply</span>
          </div>

          <div className="shrink-0 px-2.5 py-2 border-b border-zinc-800 flex items-center gap-1.5 overflow-x-auto">
            {[
              { label: 'Explain', prompt: `Explain ${activeFile?.path || 'this project'} clearly.` },
              { label: 'Improve', prompt: `Improve ${activeFile?.path || 'the active file'} for clarity and edge cases.` },
              { label: 'Debug', prompt: `Check ${activeFile?.path || 'this project'} for bugs and fix any issues.` },
              { label: 'New App', prompt: 'Create a simple Python calculator script with unit tests.' },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={isAiLoading}
                onClick={() => void handleSendAiPrompt(chip.prompt)}
                className="shrink-0 min-h-[28px] px-2.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto touch-scroll p-3 space-y-3">
            {chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-xl px-3 py-2.5 text-xs leading-relaxed border ${
                  msg.role === 'user'
                    ? 'bg-zinc-900 border-zinc-700 text-white ml-6'
                    : msg.isError
                    ? 'bg-red-950/50 border-red-900 text-red-200 mr-4'
                    : 'bg-[#141417] border-zinc-800 text-zinc-200 mr-4'
                }`}
              >
                <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                {msg.proposalId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProposalId(msg.proposalId!);
                      setCenterMode('diff');
                      setMobilePane('editor');
                    }}
                    className="mt-2 min-h-[30px] px-2.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <GitCompareArrows className="w-3.5 h-3.5" />
                    {msg.appliedCount
                      ? `Applied ${msg.appliedCount} change${msg.appliedCount === 1 ? '' : 's'}`
                      : 'Review Diff & Apply'}
                  </button>
                )}
              </div>
            ))}
            {isAiLoading && (
              <div className="rounded-xl px-3 py-2.5 bg-[#141417] border border-zinc-800 text-xs text-zinc-300 flex items-center gap-2 mr-4">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Analyzing workspace and drafting edits…</span>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendAiPrompt();
            }}
            className="shrink-0 p-2.5 border-t border-zinc-800 bg-[#111113] flex items-end gap-2"
          >
            <textarea
              rows={2}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendAiPrompt();
                }
              }}
              placeholder={
                activeFile
                  ? `Tell VEX what to change in ${activeFile.path}...`
                  : 'Describe the project or edit you want...'
              }
              className="flex-1 min-w-0 resize-none rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
            />
            {isAiLoading ? (
              <button
                type="button"
                onClick={handleStopAi}
                aria-label="Stop response"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-zinc-800 border border-zinc-600 text-white hover:bg-zinc-700 inline-flex items-center justify-center cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!chatInput.trim()}
                aria-label="Send code instruction"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 disabled:bg-zinc-800 disabled:text-zinc-500 inline-flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </form>
        </aside>
      </div>

      {/* New File / Folder / Rename Modal */}
      {newItemDialog && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <form
            onSubmit={handleSubmitNewItem}
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#111113] p-5 space-y-4"
          >
            <h2 className="text-sm font-semibold text-white">
              {newItemDialog.mode === 'file'
                ? 'Create New File'
                : newItemDialog.mode === 'folder'
                ? 'Create New Folder'
                : 'Rename / Move File'}
            </h2>
            <input
              type="text"
              autoFocus
              value={newItemDialog.value}
              onChange={(e) => setNewItemDialog({ ...newItemDialog, value: e.target.value })}
              placeholder={
                newItemDialog.mode === 'folder' ? 'e.g. src/utils' : 'e.g. src/main.py'
              }
              className="w-full min-h-[42px] px-3 rounded-xl bg-zinc-950 border border-zinc-700 text-xs font-mono text-white focus:outline-none focus:border-zinc-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewItemDialog(null)}
                className="min-h-[38px] px-3.5 rounded-xl border border-zinc-700 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Backups Modal */}
      {backupsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#111113] p-5 space-y-3 max-h-[80dvh] flex flex-col">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Workspace Backups</h2>
              <button
                type="button"
                onClick={() => setBackupsOpen(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto touch-scroll space-y-2">
              {workspace.backups.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">
                  Automatic backups are created before AI edits, uploads, renames, or deletes.
                </p>
              ) : (
                workspace.backups.map((bak) => (
                  <div
                    key={bak.id}
                    className="p-3 rounded-xl border border-zinc-800 bg-zinc-950 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">{bak.label}</div>
                      <div className="text-[11px] text-zinc-500">
                        {new Date(bak.createdAt).toLocaleString()} · {bak.files.length} files
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'restore-backup', backup: bak })}
                      className="shrink-0 min-h-[32px] px-2.5 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-[11px] font-medium text-white cursor-pointer"
                    >
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Safety Confirmation Modal */}
      {confirmAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-[#111113] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Confirm Action</h2>
            <p className="text-xs text-zinc-300 leading-relaxed">
              {confirmAction.type === 'delete-file'
                ? `Delete "${confirmAction.file.path}"? A backup snapshot will be saved first.`
                : confirmAction.type === 'reset-workspace'
                ? 'Reset the workspace to the starter project? Your current files will be backed up first.'
                : confirmAction.type === 'restore-backup'
                ? `Restore backup "${confirmAction.backup.label}"? Your current workspace will be backed up first.`
                : `Overwrite ${confirmAction.count} existing file${confirmAction.count === 1 ? '' : 's'} with uploaded files? A backup will be saved first.`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[38px] px-3.5 rounded-xl border border-zinc-700 text-xs text-zinc-200 hover:bg-zinc-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmAction}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold cursor-pointer ${
                  confirmAction.type === 'delete-file'
                    ? 'bg-red-600 text-white hover:bg-red-500'
                    : 'bg-white text-zinc-950 hover:bg-zinc-200'
                }`}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
