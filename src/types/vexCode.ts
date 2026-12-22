export type VexCodeLanguage =
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'html'
  | 'css'
  | 'json'
  | 'java'
  | 'xml'
  | 'yaml'
  | 'markdown'
  | 'sql'
  | 'shell'
  | 'kotlin'
  | 'gradle'
  | 'text';

export interface VexCodeFile {
  id: string;
  /** Normalized workspace-relative path using forward slashes (e.g. "src/app.py"). */
  path: string;
  content: string;
  /** Last saved content snapshot to detect unsaved edits. */
  savedContent: string;
  language: VexCodeLanguage;
  updatedAt: string;
}

export interface VexCodeBackup {
  id: string;
  label: string;
  createdAt: string;
  files: Array<{ path: string; content: string }>;
  folders: string[];
}

export interface VexCodeWorkspace {
  name: string;
  files: VexCodeFile[];
  folders: string[];
  activeFileId: string | null;
  backups: VexCodeBackup[];
  updatedAt: string;
}

export type VexCodeOperationAction = 'modify' | 'create' | 'delete' | 'rename';

export interface VexCodeOperation {
  id: string;
  action: VexCodeOperationAction;
  path: string;
  newPath?: string;
  content?: string;
  reason: string;
  originalContent?: string;
  selected: boolean;
}

export interface VexCodeChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  isError?: boolean;
  proposalId?: string;
  appliedCount?: number;
}

export interface VexCodeProposal {
  id: string;
  summary: string;
  operations: VexCodeOperation[];
  status: 'pending' | 'applied' | 'discarded';
  createdAt: string;
}

export interface VexCodeDiffLine {
  type: 'unchanged' | 'added' | 'removed';
  oldLineNumber: number | null;
  newLineNumber: number | null;
  content: string;
}

export interface VexCodeDiffStats {
  added: number;
  removed: number;
  unchanged: number;
}
