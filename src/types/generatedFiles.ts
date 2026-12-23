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

export interface ErrorFixResponse {
  explanation: string;
  rootCause: string;
  needsTextError?: boolean;
  file?: GeneratedFileSpec;
  validationError?: string;
}

export type VexTemplateId = 'portfolio' | 'landing-page' | 'resume' | 'discord-bot';
