import type { ProjectMemoryRecord } from '../types/projectMemory.ts';

const STORAGE_KEY = 'vex_project_memory_v1';
const ACTIVE_KEY = 'vex_active_project_id_v1';
export const PROJECT_MEMORY_UPDATED_EVENT = 'vex-project-memory-updated';

function emitUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PROJECT_MEMORY_UPDATED_EVENT));
  }
}

export function listProjects(): ProjectMemoryRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveProjectsList(items: ProjectMemoryRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 40)));
  } catch {
    // Ignore storage quota errors gracefully
  }
  emitUpdate();
}

export function getActiveProjectId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_KEY) || null;
  } catch {
    return null;
  }
}

export function setActiveProjectId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) window.localStorage.setItem(ACTIVE_KEY, id);
    else window.localStorage.removeItem(ACTIVE_KEY);
  } catch {}
  emitUpdate();
}

export function getActiveProject(): ProjectMemoryRecord | null {
  const id = getActiveProjectId();
  if (!id) return null;
  return listProjects().find((p) => p.id === id) ?? null;
}

export function createProjectMemory(input: {
  name: string;
  summary?: string;
  requirements?: string[];
  languages?: string[];
  folderStructure?: string[];
}): ProjectMemoryRecord {
  const now = new Date().toISOString();
  const record: ProjectMemoryRecord = {
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim().slice(0, 80) || 'Untitled Project',
    summary: (input.summary ?? '').trim().slice(0, 800),
    requirements: (input.requirements ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 30),
    languages: (input.languages ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 20),
    folderStructure: (input.folderStructure ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 60),
    decisions: [],
    tasks: [],
    autoInject: true,
    createdAt: now,
    updatedAt: now,
  };
  const next = [record, ...listProjects()];
  saveProjectsList(next);
  setActiveProjectId(record.id);
  return record;
}

export function upsertProjectMemory(record: ProjectMemoryRecord): ProjectMemoryRecord {
  const updated: ProjectMemoryRecord = {
    ...record,
    updatedAt: new Date().toISOString(),
  };
  const all = listProjects();
  const idx = all.findIndex((p) => p.id === updated.id);
  const next = idx >= 0 ? all.map((p, i) => (i === idx ? updated : p)) : [updated, ...all];
  saveProjectsList(next);
  return updated;
}

export function deleteProjectMemory(id: string): void {
  const next = listProjects().filter((p) => p.id !== id);
  saveProjectsList(next);
  if (getActiveProjectId() === id) {
    setActiveProjectId(next[0]?.id ?? null);
  }
}

export function markProjectResumed(id: string): ProjectMemoryRecord | null {
  const found = listProjects().find((p) => p.id === id);
  if (!found) return null;
  setActiveProjectId(id);
  return upsertProjectMemory({
    ...found,
    autoInject: true,
    lastResumedAt: new Date().toISOString(),
  });
}

export function buildProjectMemoryPromptBlock(project: ProjectMemoryRecord | null): string {
  if (!project || !project.autoInject) return '';
  const completed = project.tasks.filter((t) => t.status === 'completed').map((t) => t.title);
  const pending = project.tasks.filter((t) => t.status === 'pending').map((t) => t.title);
  const lines: string[] = [
    `ACTIVE PROJECT MEMORY ("${project.name}"):`,
  ];
  if (project.summary) lines.push(`Summary: ${project.summary.slice(0, 500)}`);
  if (project.languages.length > 0) lines.push(`Languages/Stack: ${project.languages.join(', ')}`);
  if (project.requirements.length > 0) {
    lines.push(`Requirements:\n${project.requirements.slice(0, 12).map((r) => `- ${r}`).join('\n')}`);
  }
  if (project.folderStructure.length > 0) {
    lines.push(`Folder Structure: ${project.folderStructure.slice(0, 20).join(', ')}`);
  }
  if (project.decisions.length > 0) {
    lines.push(`Previous Decisions: ${project.decisions.slice(-6).map((d) => d.text).join(' | ')}`);
  }
  if (completed.length > 0) lines.push(`Completed Tasks: ${completed.slice(-10).join('; ')}`);
  if (pending.length > 0) lines.push(`Pending Features: ${pending.slice(0, 12).join('; ')}`);
  lines.push('Respect these requirements and prior decisions unless the user explicitly asks to change them.');
  return lines.join('\n').slice(0, 2400);
}
