import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code,
  Download,
  ExternalLink,
  Eye,
  FileCode,
  Globe,
  Laptop,
  Loader2,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import JSZip from 'jszip';
import type { HtmlStudioFile, HtmlStudioMessage, HtmlStudioProject } from '../types/htmlStudio.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';
import {
  buildBundledHtml,
  buildDownloadableSingleFile,
  formatFileBytes,
  getPrimaryHtmlFileIndex,
  slugifyFileName,
  triggerSafeDownload,
} from '../lib/htmlStudioBundler.ts';
import { loadHtmlStudioState, saveHtmlStudioState } from '../lib/htmlStudioStore.ts';

const HtmlStudioPreviewFrame = lazy(() =>
  import('./HtmlStudioPreviewFrame.tsx').then((mod) => ({ default: mod.HtmlStudioPreviewFrame }))
);

interface VexHtmlStudioViewProps {
  initialPrompt?: string;
}

function getPrimaryFileName(project: HtmlStudioProject): string {
  const idx = getPrimaryHtmlFileIndex(project);
  return project.files[idx]?.name || 'index.html';
}

export function VexHtmlStudioView({ initialPrompt = '' }: VexHtmlStudioViewProps) {
  const initialStateRef = useRef(loadHtmlStudioState());
  const [prompt, setPrompt] = useState(initialPrompt || initialStateRef.current.prompt);
  const [isGenerating, setIsGenerating] = useState(false);
  const [messages, setMessages] = useState<HtmlStudioMessage[]>(initialStateRef.current.messages);
  const [currentProject, setCurrentProject] = useState<HtmlStudioProject | null>(
    initialStateRef.current.currentProject
  );
  const [activeFileIndex, setActiveFileIndex] = useState(initialStateRef.current.activeFileIndex);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>(initialStateRef.current.viewMode);
  const [devicePreview, setDevicePreview] = useState<'desktop' | 'mobile'>(
    initialStateRef.current.devicePreview
  );
  const [mobilePane, setMobilePane] = useState<'chat' | 'preview' | 'code'>(
    initialStateRef.current.mobilePane
  );
  const [previewReloadKey, setPreviewReloadKey] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [selectedSectionForRegen, setSelectedSectionForRegen] = useState<string | null>(null);
  const [sectionPrompt, setSectionPrompt] = useState('');
  const [isRegeneratingSection, setIsRegeneratingSection] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const appliedInitialPromptRef = useRef('');
  const timersRef = useRef<number[]>([]);

  const registerTimer = useCallback((id: number) => {
    timersRef.current.push(id);
  }, []);

  useEffect(() => {
    return () => {
      for (const id of timersRef.current) {
        window.clearTimeout(id);
      }
      timersRef.current = [];
    };
  }, []);

  const showDownloadNotice = useCallback(
    (text: string) => {
      setDownloadFeedback(text);
      const id = window.setTimeout(() => {
        setDownloadFeedback((prev) => (prev === text ? null : prev));
      }, 2800);
      registerTimer(id);
    },
    [registerTimer]
  );

  // Persist Studio state across tab switches
  useEffect(() => {
    saveHtmlStudioState({
      prompt,
      messages,
      currentProject,
      activeFileIndex,
      viewMode,
      devicePreview,
      mobilePane,
    });
  }, [prompt, messages, currentProject, activeFileIndex, viewMode, devicePreview, mobilePane]);

  useEffect(() => {
    if (initialPrompt && initialPrompt !== appliedInitialPromptRef.current) {
      appliedInitialPromptRef.current = initialPrompt;
      setPrompt(initialPrompt);
      setMobilePane('chat');
    }
  }, [initialPrompt]);

  useEffect(() => {
    if (messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, isGenerating]);

  const safeActiveFileIndex = useMemo(() => {
    if (!currentProject || currentProject.files.length === 0) return 0;
    return Math.min(Math.max(0, activeFileIndex), currentProject.files.length - 1);
  }, [currentProject, activeFileIndex]);

  const activeFile = currentProject?.files[safeActiveFileIndex] ?? null;

  const htmlFiles = useMemo(() => {
    if (!currentProject) return [];
    return currentProject.files.filter((f) => f.name.toLowerCase().endsWith('.html'));
  }, [currentProject]);

  // Memoize bundled HTML strictly on project/file changes so typing never reloads the iframe
  const combinedPreviewHtml = useMemo(() => {
    if (!currentProject || currentProject.files.length === 0) return '';
    return buildBundledHtml(currentProject, safeActiveFileIndex, {
      includePreviewInterceptor: true,
    });
  }, [currentProject, safeActiveFileIndex]);

  const handleNavigateInternalFile = useCallback(
    (targetHref: string) => {
      if (!currentProject) return;
      const cleaned = targetHref.replace(/^\.\//, '').split('?')[0].split('#')[0].toLowerCase();
      const targetIdx = currentProject.files.findIndex((f) => {
        const lower = f.name.toLowerCase();
        return lower === cleaned || lower.endsWith('/' + cleaned);
      });
      if (targetIdx !== -1) {
        setActiveFileIndex(targetIdx);
      }
    },
    [currentProject]
  );

  const openProjectWorkspace = useCallback((project: HtmlStudioProject, targetView: 'preview' | 'code' = 'preview') => {
    setCurrentProject(project);
    setActiveFileIndex(getPrimaryHtmlFileIndex(project));
    setViewMode(targetView);
    setMobilePane(targetView);
    setPreviewReloadKey((k) => k + 1);
  }, []);

  const handleGenerateOrEdit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = prompt.trim();
    if (!text || isGenerating) return;

    setErrorBanner(null);
    const userMsg: HtmlStudioMessage = {
      id: 'usr_' + Date.now(),
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setPrompt('');
    setIsGenerating(true);

    try {
      const res = await fetch(apiUrl('/api/html-studio/generate'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...crustAuthHeaders(),
        },
        body: JSON.stringify({
          prompt: text,
          project: currentProject,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate website.');
      }

      const generatedProject: HtmlStudioProject | undefined = data.project;
      if (generatedProject && Array.isArray(generatedProject.files) && generatedProject.files.length > 0) {
        const primaryIdx = getPrimaryHtmlFileIndex(generatedProject);
        setCurrentProject(generatedProject);
        setActiveFileIndex(primaryIdx);
        setPreviewReloadKey((k) => k + 1);
      }

      const assistantMsg: HtmlStudioMessage = {
        id: 'ast_' + Date.now(),
        role: 'assistant',
        content:
          typeof data.message === 'string' && data.message.trim()
            ? data.message.trim()
            : 'Website generated and ready to preview or download.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        project: generatedProject,
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate website.';
      setErrorBanner(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: 'err_' + Date.now(),
          role: 'assistant',
          content: `Could not generate website: ${msg}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRegenerateSectionSubmit = async (sectionId: string, sectionName: string) => {
    if (!currentProject || isRegeneratingSection) return;
    const text =
      sectionPrompt.trim() ||
      `Upgrade the ${sectionName} section with modern styling and responsive interaction`;
    setIsRegeneratingSection(true);
    setErrorBanner(null);

    try {
      const res = await fetch(apiUrl('/api/html-studio/generate'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...crustAuthHeaders(),
        },
        body: JSON.stringify({
          prompt: text,
          project: currentProject,
          targetSection: sectionId,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to regenerate section.');

      if (data.project) {
        setCurrentProject(data.project);
        setPreviewReloadKey((k) => k + 1);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: 'ast_' + Date.now(),
          role: 'assistant',
          content: `Updated the "${sectionName}" section.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          project: data.project,
        },
      ]);
      setSelectedSectionForRegen(null);
      setSectionPrompt('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to regenerate section.');
    } finally {
      setIsRegeneratingSection(false);
    }
  };

  const downloadProjectZip = useCallback(async () => {
    if (!currentProject || isDownloadingZip) return;
    setIsDownloadingZip(true);
    setErrorBanner(null);
    try {
      const zip = new JSZip();
      for (const file of currentProject.files) {
        zip.file(file.name, file.content);
      }
      const readme = `# ${currentProject.title}

${currentProject.description}

## Files Included
${currentProject.files.map((f) => `- ${f.name}`).join('\n')}

Generated by VEX AI Studio. Open \`index.html\` in any browser to run.
`;
      zip.file('README.md', readme);

      const blob = await zip.generateAsync({ type: 'blob' });
      const zipName = `${slugifyFileName(currentProject.title)}.zip`;
      const ok = triggerSafeDownload(blob, zipName, registerTimer);
      if (ok) {
        showDownloadNotice(`Downloaded ${zipName}`);
      } else {
        setErrorBanner('Download failed in this browser. Try downloading index.html directly.');
      }
    } catch {
      setErrorBanner('Failed to create ZIP archive.');
    } finally {
      setIsDownloadingZip(false);
    }
  }, [currentProject, isDownloadingZip, registerTimer, showDownloadNotice]);

  const downloadFileFromProject = useCallback(
    (project: HtmlStudioProject, file: HtmlStudioFile, fileIndex: number) => {
      setErrorBanner(null);
      const { blob, fileName } = buildDownloadableSingleFile(project, file, fileIndex);
      const ok = triggerSafeDownload(blob, fileName, registerTimer);
      if (ok) {
        showDownloadNotice(`Downloaded ${fileName}`);
      } else {
        setErrorBanner(`Could not download ${fileName}.`);
      }
    },
    [registerTimer, showDownloadNotice]
  );

  const handleDownloadCurrentFile = useCallback(() => {
    if (!currentProject || !activeFile) return;
    downloadFileFromProject(currentProject, activeFile, safeActiveFileIndex);
  }, [currentProject, activeFile, safeActiveFileIndex, downloadFileFromProject]);

  const handleDownloadProjectHtml = useCallback(
    (project: HtmlStudioProject) => {
      const primaryIdx = getPrimaryHtmlFileIndex(project);
      const primaryFile = project.files[primaryIdx];
      if (!primaryFile) return;
      downloadFileFromProject(project, primaryFile, primaryIdx);
    },
    [downloadFileFromProject]
  );

  const handleToolbarViewMode = (mode: 'preview' | 'code') => {
    setViewMode(mode);
    setMobilePane(mode);
  };

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col bg-[#141413] text-zinc-100 overflow-hidden">
      {/* Compact Single Studio Control Bar (no duplicate title header) */}
      <div className="shrink-0 h-11 px-2.5 sm:px-4 border-b border-zinc-800 bg-[#0D0D10] flex items-center justify-between gap-2 min-w-0">
        {/* Mobile pane switcher */}
        <div
          role="tablist"
          aria-label="Studio view"
          className="lg:hidden flex items-center gap-0.5 p-0.5 rounded-lg bg-zinc-900 border border-zinc-800 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'chat'}
            onClick={() => setMobilePane('chat')}
            className={`min-h-[30px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
              mobilePane === 'chat'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Chat</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'preview'}
            onClick={() => {
              setMobilePane('preview');
              setViewMode('preview');
            }}
            className={`min-h-[30px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
              mobilePane === 'preview'
                ? 'bg-[#D97757]/20 text-[#D97757]'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'code'}
            onClick={() => {
              setMobilePane('code');
              setViewMode('code');
            }}
            className={`min-h-[30px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
              mobilePane === 'code'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Code className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Code</span>
          </button>
        </div>

        {/* Desktop project label */}
        <div className="hidden lg:flex items-center gap-2 min-w-0">
          <Globe className="w-4 h-4 text-[#D97757] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-white truncate">
            {currentProject ? currentProject.title : 'Website Studio'}
          </span>
          {currentProject && (
            <span className="text-[11px] text-zinc-400 font-mono shrink-0">
              {currentProject.files.length} {currentProject.files.length === 1 ? 'file' : 'files'}
            </span>
          )}
        </div>

        {/* Right compact actions */}
        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          {downloadFeedback && (
            <span
              role="status"
              aria-live="polite"
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#D97757]/15 text-[#D97757] text-[11px] font-medium whitespace-nowrap"
            >
              <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
              {downloadFeedback}
            </span>
          )}
          {currentProject && (
            <>
              <button
                type="button"
                onClick={() => handleDownloadProjectHtml(currentProject)}
                className="min-h-[32px] px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-100 text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                title="Download standalone HTML file"
              >
                <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">HTML</span>
              </button>
              <button
                type="button"
                disabled={isDownloadingZip}
                onClick={() => void downloadProjectZip()}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#D97757] hover:bg-[#C86A4B] text-[#141413] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {isDownloadingZip ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>.ZIP</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline Mobile Download Feedback */}
      {downloadFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="sm:hidden shrink-0 px-3 py-1.5 bg-[#0A1F12] border-b border-[#D97757]/30 text-[#D97757] text-[11px] font-medium flex items-center gap-1.5"
        >
          <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{downloadFeedback}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="shrink-0 bg-red-950/85 border-b border-red-800 text-red-200 px-3 py-2 text-xs flex items-center justify-between gap-2"
        >
          <span className="min-w-0 truncate">{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            aria-label="Dismiss error"
            className="min-w-[28px] min-h-[28px] flex items-center justify-center text-red-300 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Content: Single full-height pane on mobile, side-by-side split on lg+ */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
        {/* Chat Column */}
        <section
          aria-label="Studio chat"
          className={`${
            mobilePane === 'chat' ? 'flex' : 'hidden'
          } lg:flex lg:col-span-5 flex-col flex-1 min-h-0 min-w-0 lg:border-r border-zinc-800 bg-[#0B0B0D] overflow-hidden`}
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3 touch-scroll overscroll-y-contain">
            {messages.length === 0 && (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Describe the website you want to build or edit. VEX Studio generates complete responsive HTML, CSS, and JavaScript files you can preview and download.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPrompt(
                        'Create a modern dark SaaS landing page with pricing cards, features section, FAQ accordion, and contact form.'
                      )
                    }
                    className="px-3 py-2 rounded-xl border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 text-left text-xs text-zinc-300 hover:text-white cursor-pointer transition-colors"
                  >
                    SaaS landing page with pricing &amp; FAQ
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPrompt(
                        'Build a clean portfolio website with index.html and projects.html, dark theme, filterable project grid, and working contact form.'
                      )
                    }
                    className="px-3 py-2 rounded-xl border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 text-left text-xs text-zinc-300 hover:text-white cursor-pointer transition-colors"
                  >
                    Multi-page developer portfolio
                  </button>
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex gap-2 min-w-0 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {m.role === 'assistant' && (
                  <div className="w-6 h-6 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#D97757]" aria-hidden="true" />
                  </div>
                )}
                <div
                  className={`max-w-[90%] rounded-xl px-3 py-2.5 text-xs sm:text-[13px] leading-relaxed min-w-0 ${
                    m.role === 'user'
                      ? 'bg-[#D97757] text-[#141413] font-medium'
                      : 'bg-zinc-900 border border-zinc-800 text-zinc-200'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{m.content}</div>
                  <div
                    className={`text-[10px] mt-1 text-right ${
                      m.role === 'user' ? 'text-[#141413]/70' : 'text-zinc-500'
                    }`}
                  >
                    {m.timestamp}
                  </div>

                  {m.project && m.project.files.length > 0 && (
                    <div className="mt-2.5 pt-2.5 border-t border-zinc-800 space-y-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#D97757] shrink-0" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">
                            {m.project.title}
                          </div>
                          <div className="text-[10px] text-zinc-400 font-mono truncate">
                            {getPrimaryFileName(m.project)} · {m.project.files.length}{' '}
                            {m.project.files.length === 1 ? 'file' : 'files'}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => openProjectWorkspace(m.project!, 'preview')}
                          className="min-h-[34px] px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openProjectWorkspace(m.project!, 'code')}
                          className="min-h-[34px] px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Code className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Code</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadProjectHtml(m.project!)}
                          className="min-h-[34px] px-2 rounded-lg border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <Download className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Download</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openProjectWorkspace(m.project!, 'preview')}
                          className="min-h-[34px] px-2 rounded-lg bg-[#D97757] hover:bg-[#C86A4B] text-[#141413] text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">Open Workspace</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isGenerating && (
              <div className="flex items-center gap-2 text-zinc-300 text-xs py-1">
                <div className="w-6 h-6 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D97757]" aria-hidden="true" />
                </div>
                <span>Generating responsive website files...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Compact Accessible Composer */}
          <form
            onSubmit={handleGenerateOrEdit}
            className="shrink-0 p-2.5 sm:p-3 border-t border-zinc-800 bg-[#0D0D10]"
          >
            <div className="flex items-end gap-2">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleGenerateOrEdit();
                  }
                }}
                placeholder={
                  currentProject
                    ? 'Request edits (e.g. "Add dark navbar and contact form")...'
                    : 'Describe your website...'
                }
                rows={2}
                aria-label="Website prompt"
                className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm sm:text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-[#D97757]/60 resize-none max-h-28"
              />
              <button
                type="submit"
                disabled={isGenerating || !prompt.trim()}
                aria-label="Send prompt"
                className="min-w-[42px] min-h-[42px] rounded-xl bg-[#D97757] hover:bg-[#C86A4B] text-[#141413] disabled:opacity-40 flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                {isGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <div className="mt-1.5 px-0.5 text-[10px] text-zinc-500 flex items-center justify-between gap-2">
              <span>Enter to send · Shift+Enter new line</span>
              <span className="text-[#D97757]/80 inline-flex items-center gap-1 shrink-0">
                <ShieldCheck className="w-3 h-3" aria-hidden="true" /> Auto-verified
              </span>
            </div>
          </form>
        </section>

        {/* Preview & Code Workspace Column */}
        <section
          aria-label="Website preview and code workspace"
          className={`${
            mobilePane === 'chat' ? 'hidden' : 'flex'
          } lg:flex lg:col-span-7 flex-col flex-1 min-h-0 min-w-0 bg-zinc-950 overflow-hidden`}
        >
          {currentProject ? (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {/* Compact Editor & Preview Toolbar */}
              <div className="shrink-0 px-2.5 sm:px-3 py-2 border-b border-zinc-800 bg-[#0D0D10] space-y-2">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  {/* View mode toggle (desktop) */}
                  <div className="hidden lg:flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToolbarViewMode('preview')}
                      className={`min-h-[28px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        viewMode === 'preview' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToolbarViewMode('code')}
                      className={`min-h-[28px] px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                        viewMode === 'code' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Code className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Code</span>
                    </button>
                  </div>

                  {/* Active file info on mobile */}
                  <div className="lg:hidden min-w-0 flex-1 flex items-center gap-1.5 text-xs text-zinc-300">
                    <FileCode className="w-3.5 h-3.5 text-[#D97757] shrink-0" aria-hidden="true" />
                    <span className="font-mono truncate">{activeFile?.name}</span>
                    {activeFile && (
                      <span className="text-[10px] text-zinc-500 shrink-0">
                        {formatFileBytes(activeFile.content)}
                      </span>
                    )}
                  </div>

                  {/* Preview device mode + refresh + download current file */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(viewMode === 'preview' || mobilePane === 'preview') && (
                      <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() => setDevicePreview('mobile')}
                          aria-label="Mobile preview"
                          title="Mobile preview"
                          className={`min-w-[30px] min-h-[28px] rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                            devicePreview === 'mobile'
                              ? 'bg-[#D97757]/20 text-[#D97757]'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDevicePreview('desktop')}
                          aria-label="Desktop preview"
                          title="Desktop preview"
                          className={`min-w-[30px] min-h-[28px] rounded-md flex items-center justify-center cursor-pointer transition-colors ${
                            devicePreview === 'desktop'
                              ? 'bg-[#D97757]/20 text-[#D97757]'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          <Laptop className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewReloadKey((k) => k + 1)}
                          aria-label="Reload preview"
                          title="Reload preview"
                          className="min-w-[30px] min-h-[28px] rounded-md flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer transition-colors"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleDownloadCurrentFile}
                      className="min-h-[30px] px-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 hover:text-white hover:bg-zinc-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                      title={activeFile ? `Download ${activeFile.name}` : 'Download file'}
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">Save</span>
                    </button>
                  </div>
                </div>

                {/* File Tabs */}
                <div className="flex items-center gap-1 overflow-x-auto touch-scroll no-scrollbar">
                  {currentProject.files.map((file, idx) => {
                    const isActive = safeActiveFileIndex === idx;
                    return (
                      <button
                        key={file.name}
                        type="button"
                        onClick={() => setActiveFileIndex(idx)}
                        className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-mono inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                          isActive
                            ? 'bg-zinc-100 text-zinc-950 font-semibold'
                            : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
                        }`}
                      >
                        <FileCode className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{file.name}</span>
                      </button>
                    );
                  })}
                  {htmlFiles.length > 1 && (
                    <span className="hidden md:inline-block ml-auto text-[10px] text-zinc-500 whitespace-nowrap shrink-0">
                      Click nav links to switch pages
                    </span>
                  )}
                </div>
              </div>

              {/* Optional section regeneration chips */}
              {currentProject.sections && currentProject.sections.length > 0 && (
                <div className="shrink-0 px-2.5 sm:px-3 py-1.5 border-b border-zinc-800/80 bg-zinc-900/30 flex items-center gap-1.5 overflow-x-auto touch-scroll no-scrollbar">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 shrink-0">
                    Edit:
                  </span>
                  {currentProject.sections.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => {
                        setSelectedSectionForRegen(sec.id);
                        setSectionPrompt(`Enhance ${sec.name} with modern styling and responsive interaction`);
                      }}
                      className="min-h-[26px] px-2 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                      <span>{sec.name}</span>
                    </button>
                  ))}
                </div>
              )}

              {selectedSectionForRegen && (
                <div className="shrink-0 p-2.5 bg-zinc-900 border-b border-zinc-700 flex flex-wrap items-center gap-2 text-xs">
                  <input
                    type="text"
                    value={sectionPrompt}
                    onChange={(e) => setSectionPrompt(e.target.value)}
                    placeholder="Instructions for this section..."
                    className="flex-1 min-w-[160px] rounded-lg bg-zinc-950 border border-zinc-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#D97757]"
                  />
                  <button
                    type="button"
                    disabled={isRegeneratingSection}
                    onClick={() => {
                      const sec = currentProject.sections?.find((s) => s.id === selectedSectionForRegen);
                      if (sec) void handleRegenerateSectionSubmit(sec.id, sec.name);
                    }}
                    className="min-h-[30px] px-3 rounded-lg bg-[#D97757] text-[#141413] font-semibold text-xs cursor-pointer disabled:opacity-40"
                  >
                    {isRegeneratingSection ? 'Updating...' : 'Apply'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSectionForRegen(null)}
                    className="min-h-[30px] px-2 text-zinc-400 hover:text-white text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* Preview OR Code Area */}
              <div className="flex-1 min-h-0 overflow-hidden bg-zinc-950">
                {viewMode === 'preview' ? (
                  <Suspense
                    fallback={
                      <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400 gap-2">
                        <Loader2 className="w-4 h-4 animate-spin text-[#D97757]" aria-hidden="true" />
                        <span>Loading preview...</span>
                      </div>
                    }
                  >
                    <HtmlStudioPreviewFrame
                      srcDoc={combinedPreviewHtml}
                      devicePreview={devicePreview}
                      reloadKey={previewReloadKey}
                      title={currentProject.title}
                      onNavigateInternalFile={handleNavigateInternalFile}
                    />
                  </Suspense>
                ) : (
                  <div className="w-full h-full overflow-auto p-3 font-mono text-[11px] sm:text-xs text-zinc-200 leading-relaxed bg-[#0D0D10] touch-scroll overscroll-contain">
                    <pre className="whitespace-pre break-normal">{activeFile?.content || ''}</pre>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-6 text-center">
              <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-3">
                <Globe className="w-5 h-5 text-zinc-400" aria-hidden="true" />
              </div>
              <p className="text-sm font-semibold text-white mb-1">No website generated yet</p>
              <p className="text-xs text-zinc-400 max-w-xs leading-relaxed mb-4">
                Use the Chat tab to describe a website. Generated pages render here with live mobile/desktop preview and instant download.
              </p>
              <button
                type="button"
                onClick={() => setMobilePane('chat')}
                className="lg:hidden min-h-[38px] px-4 rounded-xl bg-[#D97757] text-[#141413] text-xs font-semibold cursor-pointer"
              >
                Open Chat
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
