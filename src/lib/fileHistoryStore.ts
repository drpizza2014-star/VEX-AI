import type { GeneratedFileSpec, SavedFileRecord } from '../types/generatedFiles.ts';

export const MY_FILES_STORAGE_KEY = 'vex_my_files_v1';
export const MY_FILES_UPDATED_EVENT = 'vex-my-files-updated';
const MAX_SAVED_FILES = 60;

function readStore(): SavedFileRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MY_FILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as SavedFileRecord[]) : [];
  } catch {
    return [];
  }
}

function writeStore(items: SavedFileRecord[]): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(
      MY_FILES_STORAGE_KEY,
      JSON.stringify(items.slice(0, MAX_SAVED_FILES))
    );
    window.dispatchEvent(new CustomEvent(MY_FILES_UPDATED_EVENT));
    return true;
  } catch {
    // Storage quota hit — drop oldest entries and retry once
    try {
      window.localStorage.setItem(
        MY_FILES_STORAGE_KEY,
        JSON.stringify(items.slice(0, 15))
      );
      window.dispatchEvent(new CustomEvent(MY_FILES_UPDATED_EVENT));
      return true;
    } catch {
      return false;
    }
  }
}

export function listSavedFiles(): SavedFileRecord[] {
  return readStore().sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function saveFileToHistory(
  spec: GeneratedFileSpec,
  sizeBytes: number,
  source: SavedFileRecord['source'] = 'chat'
): SavedFileRecord {
  const now = new Date().toISOString();
  const current = readStore();
  const existingIdx = current.findIndex((item) => item.id === spec.id);
  const record: SavedFileRecord = {
    id: spec.id,
    name: spec.name,
    type: spec.type,
    mimeType: spec.mimeType,
    content: spec.content,
    entries: spec.entries,
    summary: spec.summary,
    sizeBytes,
    source,
    createdAt: existingIdx >= 0 ? current[existingIdx].createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    current[existingIdx] = record;
  } else {
    current.unshift(record);
  }
  writeStore(current);
  return record;
}

export function updateSavedFileRecord(
  id: string,
  patch: Partial<Pick<SavedFileRecord, 'name' | 'content' | 'entries' | 'sizeBytes' | 'summary'>>
): SavedFileRecord | null {
  const current = readStore();
  const idx = current.findIndex((item) => item.id === id);
  if (idx < 0) return null;
  const updated: SavedFileRecord = {
    ...current[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  current[idx] = updated;
  writeStore(current);
  return updated;
}

export function deleteSavedFile(id: string): void {
  const next = readStore().filter((item) => item.id !== id);
  writeStore(next);
}

export function savedRecordToSpec(record: SavedFileRecord): GeneratedFileSpec {
  return {
    id: record.id,
    name: record.name,
    type: record.type,
    mimeType: record.mimeType,
    content: record.content,
    entries: record.entries,
    summary: record.summary,
  };
}
