export type GeneratedFileKind =
  | 'code'
  | 'text'
  | 'html'
  | 'svg'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'zip';

export interface GeneratedZipEntry {
  path: string;
  content: string;
}

export interface GeneratedFileSpec {
  id: string;
  name: string;
  type: GeneratedFileKind;
  mimeType: string;
  /** Full text/code content, or JSON string for structured PDF/DOCX/XLSX/PPTX specs */
  content: string;
  /** Entries when type === 'zip' */
  entries?: GeneratedZipEntry[];
  /** Optional short summary shown on card */
  summary?: string;
}

export interface BuiltFileResult {
  spec: GeneratedFileSpec;
  blob: Blob;
  sizeBytes: number;
  sizeLabel: string;
}

export interface SavedFileRecord {
  id: string;
  name: string;
  type: GeneratedFileKind;
  mimeType: string;
  content: string;
  entries?: GeneratedZipEntry[];
  summary?: string;
  sizeBytes: number;
  source: 'chat' | 'template' | 'zip-fix' | 'error-fix' | 'manual';
  createdAt: string;
  updatedAt: string;
}

export interface ZipFixChange {
  file: string;
  issue: string;
  fix: string;
}

export interface ZipFixResponse {
  summary: string;
  bugsFound: string[];
  changes: ZipFixChange[];
  files: GeneratedZipEntry[];
  skippedFiles?: string[];
}

export type ErrorFixCategory =
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'html-css'
  | 'java'
  | 'c-cpp'
  | 'php'
  | 'json'
  | 'sql'
  | 'nodejs'
  | 'dependency'
  | 'config'
  | 'general';

export interface StructuredErrorIssue {
  id: string;
  title: string;
  category: ErrorFixCategory | string;
  exactMessage: string;
  likelyCause: string;
  file?: string;
  line?: number | null;
  steps: string[];
  suggestion: string;
  correctedCode?: string;
  severity?: 'error' | 'warning' | 'info';
}

export interface ErrorFixResponse {
  explanation: string;
  rootCause: string;
  needsTextError?: boolean;
  issues?: StructuredErrorIssue[];
  changesSummary?: string[];
  debuggingSteps?: string[];
  verificationNote?: string;
  file?: GeneratedFileSpec;
  validationError?: string;
}

