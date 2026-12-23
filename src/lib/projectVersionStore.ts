import type { CodeAnalysisFileInput } from '../types/bugDetector.ts';

export interface ProjectVersionSnapshot {
  id: string;
  projectName: string;
  label: string;
  note?: string;
  files: CodeAnalysisFileInput[];
  createdAt: string;
  isAutoBackup?: boolean;
}

export interface VersionFileChange {
  path: string;
  status: 'added' | 'modified' | 'removed';
  linesAdded: number;
  linesRemoved: number;
}

const VERSIONS_KEY = 'vex_project_versions_v1';
const MAX_VERSIONS = 30;
export const PROJECT_VERSIONS_UPDATED_EVENT = 'vex-project-versions-updated';

function emit() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROJECT_VERSIONS_UPDATED_EVENT));
  }
}

export function listProjectVersions(projectName?: string): ProjectVersionSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VERSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list: ProjectVersionSnapshot[] = Array.isArray(parsed) ? parsed : [];
    return projectName
      ? list.filter((v) => v.projectName.toLowerCase() === projectName.toLowerCase())
      : list;
  } catch {
    return [];
  }
}

export function saveProjectSnapshot(input: {
  projectName: string;
  label: string;
  note?: string;
  files: CodeAnalysisFileInput[];
  isAutoBackup?: boolean;
}): ProjectVersionSnapshot {
  const snapshot: ProjectVersionSnapshot = {
    id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectName: input.projectName.trim().slice(0, 80) || 'Project',
    label: input.label.trim().slice(0, 80) || 'Snapshot',
    note: input.note?.trim().slice(0, 300),
    files: input.files
      .filter((f) => f && typeof f.path === 'string' && typeof f.content === 'string')
      .map((f) => ({ path: f.path, content: f.content })),
    createdAt: new Date().toISOString(),
    isAutoBackup: input.isAutoBackup,
  };

  if (typeof window !== 'undefined') {
    try {
      const next = [snapshot, ...listProjectVersions()].slice(0, MAX_VERSIONS);
      window.localStorage.setItem(VERSIONS_KEY, JSON.stringify(next));
      emit();
    } catch {}
  }
  return snapshot;
}

export function deleteProjectSnapshot(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    const next = listProjectVersions().filter((v) => v.id !== id);
    window.localStorage.setItem(VERSIONS_KEY, JSON.stringify(next));
    emit();
  } catch {}
}

export function compareVersionSnapshots(
  older: ProjectVersionSnapshot,
  newer: ProjectVersionSnapshot
): VersionFileChange[] {
  const oldMap = new Map(older.files.map((f) => [f.path, f.content]));
  const newMap = new Map(newer.files.map((f) => [f.path, f.content]));
  const allPaths = Array.from(new Set([...oldMap.keys(), ...newMap.keys()])).sort();
  const changes: VersionFileChange[] = [];

  for (const path of allPaths) {
    const a = oldMap.get(path);
    const b = newMap.get(path);
    if (a === undefined && b !== undefined) {
      changes.push({ path, status: 'added', linesAdded: b.split('\n').length, linesRemoved: 0 });
    } else if (a !== undefined && b === undefined) {
      changes.push({ path, status: 'removed', linesAdded: 0, linesRemoved: a.split('\n').length });
    } else if (a !== undefined && b !== undefined && a !== b) {
      const aLines = a.split('\n');
      const bLines = b.split('\n');
      const aSet = new Set(aLines);
      const bSet = new Set(bLines);
      changes.push({
        path,
        status: 'modified',
        linesAdded: bLines.filter((l) => !aSet.has(l)).length,
        linesRemoved: aLines.filter((l) => !bSet.has(l)).length,
      });
    }
  }
  return changes;
}
