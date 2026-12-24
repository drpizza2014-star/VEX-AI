import type { HtmlStudioMessage, HtmlStudioProject } from '../types/htmlStudio.ts';

export interface HtmlStudioPersistedState {
  prompt: string;
  messages: HtmlStudioMessage[];
  currentProject: HtmlStudioProject | null;
  activeFileIndex: number;
  viewMode: 'preview' | 'code';
  devicePreview: 'desktop' | 'mobile';
  mobilePane: 'chat' | 'preview' | 'code';
}

const STORAGE_KEY = 'vex-html-studio-state-v1';

const DEFAULT_INITIAL_STATE: HtmlStudioPersistedState = {
  prompt: '',
  messages: [],
  currentProject: null,
  activeFileIndex: 0,
  viewMode: 'preview',
  devicePreview: 'mobile',
  mobilePane: 'chat',
};

let memoryState: HtmlStudioPersistedState | null = null;

function isValidProject(value: unknown): value is HtmlStudioProject {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<HtmlStudioProject>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    Array.isArray(candidate.files) &&
    candidate.files.length > 0
  );
}

export function loadHtmlStudioState(): HtmlStudioPersistedState {
  if (memoryState) {
    return memoryState;
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      memoryState = { ...DEFAULT_INITIAL_STATE };
      return memoryState;
    }
    const parsed = JSON.parse(raw) as Partial<HtmlStudioPersistedState>;
    const currentProject = isValidProject(parsed.currentProject) ? parsed.currentProject : null;
    const messages = Array.isArray(parsed.messages)
      ? parsed.messages.slice(-40).filter((m) => m && typeof m.id === 'string' && typeof m.content === 'string')
      : [];
    const maxFileIdx = currentProject ? Math.max(0, currentProject.files.length - 1) : 0;
    const activeFileIndex =
      typeof parsed.activeFileIndex === 'number' && parsed.activeFileIndex >= 0
        ? Math.min(parsed.activeFileIndex, maxFileIdx)
        : 0;

    memoryState = {
      prompt: typeof parsed.prompt === 'string' ? parsed.prompt : '',
      messages,
      currentProject,
      activeFileIndex,
      viewMode: parsed.viewMode === 'code' ? 'code' : 'preview',
      devicePreview: parsed.devicePreview === 'desktop' ? 'desktop' : 'mobile',
      mobilePane:
        parsed.mobilePane === 'preview' || parsed.mobilePane === 'code'
          ? parsed.mobilePane
          : 'chat',
    };
    return memoryState;
  } catch {
    memoryState = { ...DEFAULT_INITIAL_STATE };
    return memoryState;
  }
}

export function saveHtmlStudioState(next: HtmlStudioPersistedState): void {
  memoryState = next;
  try {
    // Keep only recent messages & avoid storing duplicate massive project blobs inside old messages
    const compactMessages = next.messages.slice(-40).map((m, idx, arr) => {
      if (!m.project) return m;
      const isLatestWithProject = idx === arr.length - 1 || m.project.id === next.currentProject?.id;
      if (isLatestWithProject) return m;
      return {
        ...m,
        project: {
          ...m.project,
          files: m.project.files.slice(0, 1).map((f) => ({
            ...f,
            content: f.content.slice(0, 2000),
          })),
        },
      };
    });

    const payload: HtmlStudioPersistedState = {
      ...next,
      messages: compactMessages,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Quota exceeded on mobile WebView: keep latest project in memory and try saving without message project copies
    try {
      const leanMessages = next.messages.slice(-20).map(({ project: _p, ...rest }) => rest);
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          ...next,
          messages: leanMessages,
        })
      );
    } catch {
      // Memory state remains intact for tab switching
    }
  }
}
