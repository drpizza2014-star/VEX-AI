import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Code,
  Download,
  Eye,
  Globe,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  FileCode,
  CheckCircle2,
  Layers,
  Laptop,
  Smartphone,
  RotateCcw,
  ShieldCheck,
  ExternalLink,
  ChevronRight,
} from 'lucide-react';
import JSZip from 'jszip';
import type { HtmlStudioProject, HtmlStudioFile, HtmlStudioMessage, HtmlStudioSection } from '../types/htmlStudio';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin';
import { validateAndRepairHtmlProject } from '../lib/creativeEngine';

interface VexHtmlStudioViewProps {
  initialPrompt?: string;
}

export function VexHtmlStudioView({ initialPrompt = '' }: VexHtmlStudioViewProps) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [isGenerating, setIsGenerating] = useState(false);
  const [messages, setMessages] = useState<HtmlStudioMessage[]>([
    {
      id: 'msg_init',
      role: 'assistant',
      content: 'Welcome to VEX AI HTML Studio! Describe any multi-page website, landing page, or web application, and I will autonomously architect, design, code, and package it into ready-to-use downloadable files with verified code.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [currentProject, setCurrentProject] = useState<HtmlStudioProject | null>(null);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [devicePreview, setDevicePreview] = useState<'desktop' | 'mobile'>('desktop');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [selectedSectionForRegen, setSelectedSectionForRegen] = useState<string | null>(null);
  const [sectionPrompt, setSectionPrompt] = useState('');
  const [isRegeneratingSection, setIsRegeneratingSection] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const appliedInitialPromptRef = useRef('');

  useEffect(() => {
    if (initialPrompt && initialPrompt !== appliedInitialPromptRef.current) {
      appliedInitialPromptRef.current = initialPrompt;
      setPrompt(initialPrompt);
    }
  }, [initialPrompt]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Intercept in-iframe internal links so clicking <a href="about.html"> switches page cleanly!
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'HTML_NAVIGATE_PAGE' && typeof event.data?.targetFile === 'string') {
        const rawTarget = event.data.targetFile.replace(/^\.\//, '').toLowerCase();
        if (!currentProject) return;
        const targetIdx = currentProject.files.findIndex(
          (f) => f.name.toLowerCase() === rawTarget || f.name.toLowerCase().endsWith('/' + rawTarget)
        );
        if (targetIdx !== -1) {
          setActiveFileIndex(targetIdx);
        }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [currentProject]);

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

      if (data.project) {
        setCurrentProject(data.project);
        setActiveFileIndex(0);
      }

      const assistantMsg: HtmlStudioMessage = {
        id: 'ast_' + Date.now(),
        role: 'assistant',
        content: data.message || "Your multi-page website is ready! Includes fully responsive layouts, active internal links, and verified interactive components.",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        project: data.project,
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to generate website.');
      const errMsg: HtmlStudioMessage = {
        id: 'err_' + Date.now(),
        role: 'assistant',
        content: `Error: ${err?.message || 'Failed to generate website design. Please try again.'}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errMsg]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRegenerateSectionSubmit = async (sectionId: string, sectionName: string) => {
    const text = sectionPrompt.trim() || `Upgrade the ${sectionName} section with modern styling, fluid micro-animations, and responsive interaction`;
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
      }

      setMessages((prev) => [
        ...prev,
        {
          id: 'ast_' + Date.now(),
          role: 'assistant',
          content: `Regenerated the "${sectionName}" section successfully!`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          project: data.project,
        },
      ]);
      setSelectedSectionForRegen(null);
      setSectionPrompt('');
    } catch (err: any) {
      setErrorBanner(err?.message || 'Failed to regenerate section.');
    } finally {
      setIsRegeneratingSection(false);
    }
  };

  const downloadZip = async () => {
    if (!currentProject) return;
    try {
      const zip = new JSZip();
      currentProject.files.forEach((file) => {
        zip.file(file.name, file.content);
      });
      const readme = `# ${currentProject.title}

${currentProject.description}

## Generated by VEX AI HTML Studio
- Aesthetic: ${currentProject.themeStyle || 'Modern Obsidian'}
- Files Included: ${currentProject.files.map((f) => f.name).join(', ')}

## How to Run & Preview
Double click \`index.html\` to open directly in any browser, or run any static HTTP server.
`;
      zip.file('README.md', readme);

      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${currentProject.title.toLowerCase().replace(/[^a-z0-9]/g, '-') || 'vex-website'}.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to download ZIP', err);
    }
  };

  const downloadSingleFile = (file: HtmlStudioFile) => {
    const blob = new Blob([file.content], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getCombinedHtml = () => {
    if (!currentProject || currentProject.files.length === 0) return '';
    const currentFile = currentProject.files[activeFileIndex];
    const htmlFile = currentFile?.name.endsWith('.html')
      ? currentFile
      : currentProject.files.find((f) => f.name.endsWith('.html')) || currentProject.files[0];
    const cssFiles = currentProject.files.filter((f) => f.name.endsWith('.css'));
    const jsFiles = currentProject.files.filter((f) => f.name.endsWith('.js'));

    let content = htmlFile.content;
    // Inject CSS if separate
    if (cssFiles.length > 0 && !content.includes('<style>')) {
      const cssInjections = cssFiles.map((c) => `<style>\n${c.content}\n</style>`).join('\n');
      content = content.replace('</head>', `${cssInjections}\n</head>`);
    }
    // Inject JS if separate
    if (jsFiles.length > 0 && !content.includes('<script>')) {
      const jsInjections = jsFiles.map((j) => `<script>\n${j.content}\n</script>`).join('\n');
      content = content.replace('</body>', `${jsInjections}\n</body>`);
    }

    // In-preview internal link interceptor
    const navInterceptor = `
<script>
(function() {
  document.addEventListener('click', function(e) {
    var a = e.target.closest('a');
    if (!a) return;
    var href = a.getAttribute('href');
    if (href && !href.startsWith('http') && !href.startsWith('//') && !href.startsWith('#') && !href.startsWith('mailto:') && !href.startsWith('tel:')) {
      e.preventDefault();
      window.parent.postMessage({ type: 'HTML_NAVIGATE_PAGE', targetFile: href }, '*');
    }
  });
})();
</script>
`;
    if (content.includes('</body>')) {
      content = content.replace('</body>', `${navInterceptor}\n</body>`);
    } else {
      content += navInterceptor;
    }

    return content;
  };

  const htmlFiles = currentProject?.files.filter((f) => f.name.endsWith('.html')) || [];

  return (
    <div className="flex flex-col h-full bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-zinc-800 bg-zinc-900/60 backdrop-blur-md shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-gradient-to-br from-zinc-800 to-zinc-900 border border-zinc-700 shadow-lg">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-base sm:text-lg text-white tracking-tight">VEX AI HTML Studio</h1>
              <span className="hidden sm:inline px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                Multi-Page Engine
              </span>
            </div>
            <p className="text-xs text-zinc-400">Autonomous Website Generator &amp; Section Studio</p>
          </div>
        </div>

        {currentProject && (
          <div className="flex items-center gap-2">
            <button
              onClick={downloadZip}
              className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-white text-zinc-950 font-semibold text-xs hover:bg-zinc-200 transition shadow-md cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download Project (.zip)</span>
              <span className="sm:hidden">.ZIP</span>
            </button>
          </div>
        )}
      </div>

      {errorBanner && (
        <div className="bg-red-950/80 border-b border-red-800 text-red-200 px-4 sm:px-6 py-2.5 text-xs flex items-center justify-between">
          <span>{errorBanner}</span>
          <button onClick={() => setErrorBanner(null)} className="text-red-400 hover:text-white font-bold cursor-pointer">×</button>
        </div>
      )}

      {/* Main Split Layout */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* Left Column: Chat & Prompt Interface */}
        <div className="lg:col-span-5 flex flex-col border-r border-zinc-800 bg-zinc-900/30 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-4 touch-scroll">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {m.role === 'assistant' && (
                  <div className="w-8 h-8 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-white" />
                  </div>
                )}
                <div
                  className={`max-w-[85%] rounded-2xl p-4 text-sm leading-relaxed shadow-md ${
                    m.role === 'user'
                      ? 'bg-white text-zinc-950 font-medium'
                      : 'bg-zinc-900/90 border border-zinc-800 text-zinc-200'
                  }`}
                >
                  <div className="whitespace-pre-wrap">{m.content}</div>
                  <div className={`text-[10px] mt-2 text-right ${m.role === 'user' ? 'text-zinc-600' : 'text-zinc-500'}`}>
                    {m.timestamp}
                  </div>

                  {m.project && (
                    <div className="mt-3 pt-3 border-t border-zinc-800/80 flex items-center justify-between text-xs gap-2">
                      <span className="text-zinc-400 font-medium truncate">{m.project.title}</span>
                      <button
                        onClick={() => setCurrentProject(m.project || null)}
                        className="text-white bg-zinc-800 hover:bg-zinc-700 px-3 py-1.5 rounded-lg transition font-medium cursor-pointer shrink-0"
                      >
                        Open Workspace
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {isGenerating && (
              <div className="flex gap-3 items-center text-zinc-400 text-sm py-2">
                <div className="w-8 h-8 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                </div>
                <span>VEX AI is autonomously architecting &amp; coding your website...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Prompt Input Form */}
          <form onSubmit={handleGenerateOrEdit} className="p-4 border-t border-zinc-800 bg-zinc-900/60">
            <div className="relative flex items-center">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleGenerateOrEdit();
                  }
                }}
                placeholder={currentProject ? "Ask for edits (e.g. 'Add a testimonial slider', 'Make it dark obsidian')..." : "Describe your website (e.g. 'SaaS landing page with pricing, feature cards, and contact page')..."}
                rows={2}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-2xl pl-4 pr-14 py-3 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-zinc-600 resize-none"
              />
              <button
                type="submit"
                disabled={isGenerating || !prompt.trim()}
                className="absolute right-3 p-2.5 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 disabled:hover:bg-white transition shadow-md cursor-pointer"
              >
                {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
            <div className="mt-2 px-1 text-[11px] text-zinc-500 flex items-center justify-between">
              <span>Press Enter to send</span>
              <span className="text-emerald-400/80 inline-flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" /> Auto-lint verified
              </span>
            </div>
          </form>
        </div>

        {/* Right Column: Live Preview & File Workspace */}
        <div className="lg:col-span-7 flex flex-col bg-zinc-950 overflow-hidden">
          {currentProject ? (
            <div className="flex flex-col h-full">
              {/* Workspace Toolbar: File Tabs & View Mode */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-zinc-800 bg-zinc-900/40 shrink-0">
                <div className="flex items-center gap-1.5 overflow-x-auto touch-scroll py-0.5">
                  {currentProject.files.map((file, idx) => (
                    <button
                      key={file.name}
                      onClick={() => setActiveFileIndex(idx)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer shrink-0 ${
                        activeFileIndex === idx
                          ? 'bg-white text-zinc-950 shadow-md font-bold'
                          : 'bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800'
                      }`}
                    >
                      <FileCode className="w-3.5 h-3.5" />
                      {file.name}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex bg-zinc-900 border border-zinc-800 rounded-xl p-0.5">
                    <button
                      onClick={() => setViewMode('preview')}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                        viewMode === 'preview' ? 'bg-zinc-800 text-white font-bold' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview
                    </button>
                    <button
                      onClick={() => setViewMode('code')}
                      className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                        viewMode === 'code' ? 'bg-zinc-800 text-white font-bold' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Code className="w-3.5 h-3.5" />
                      Code
                    </button>
                  </div>

                  {viewMode === 'preview' && (
                    <div className="hidden sm:flex bg-zinc-900 border border-zinc-800 rounded-xl p-0.5">
                      <button
                        onClick={() => setDevicePreview('desktop')}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${devicePreview === 'desktop' ? 'bg-zinc-800 text-white' : 'text-zinc-400'}`}
                        title="Desktop Preview"
                      >
                        <Laptop className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setDevicePreview('mobile')}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${devicePreview === 'mobile' ? 'bg-zinc-800 text-white' : 'text-zinc-400'}`}
                        title="Mobile Preview"
                      >
                        <Smartphone className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <button
                    onClick={() => downloadSingleFile(currentProject.files[activeFileIndex])}
                    className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
                    title="Download Current File"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Sub-bar: Multi-Page Navigation Quick Switcher (when previewing HTML) */}
              {viewMode === 'preview' && htmlFiles.length > 1 && (
                <div className="px-4 py-1.5 bg-[#09090B] border-b border-zinc-800/80 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 overflow-x-auto touch-scroll">
                    <span className="text-[11px] text-zinc-500 uppercase tracking-wider font-semibold shrink-0">
                      Pages:
                    </span>
                    {htmlFiles.map((hf) => {
                      const fileIdx = currentProject.files.findIndex((f) => f.name === hf.name);
                      const isCurrent = activeFileIndex === fileIdx;
                      return (
                        <button
                          key={hf.name}
                          type="button"
                          onClick={() => setActiveFileIndex(fileIdx)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition flex items-center gap-1 ${
                            isCurrent
                              ? 'bg-[#22c55e]/20 border border-[#22c55e]/50 text-[#4ade80]'
                              : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
                          }`}
                        >
                          <span>{hf.name}</span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-zinc-500 hidden md:inline">
                    Internal links navigate automatically
                  </span>
                </div>
              )}

              {/* Section-Level Regeneration Bar */}
              {currentProject.sections && currentProject.sections.length > 0 && (
                <div className="px-4 py-2 border-b border-zinc-800/80 bg-zinc-900/30 flex items-center justify-between gap-2 text-xs overflow-x-auto touch-scroll">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-zinc-500 text-[11px] font-semibold uppercase tracking-wider">
                      Regenerate Section:
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {currentProject.sections.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        onClick={() => {
                          setSelectedSectionForRegen(sec.id);
                          setSectionPrompt(`Enhance ${sec.name} with modern styling and responsive interaction`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0 transition"
                      >
                        <RotateCcw className="w-3 h-3 text-zinc-400" />
                        {sec.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Section Regeneration Prompt Modal / Bar */}
              {selectedSectionForRegen && (
                <div className="p-3 bg-zinc-900 border-b border-zinc-700 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-white">
                    Regenerate {currentProject.sections?.find((s) => s.id === selectedSectionForRegen)?.name || 'Section'}:
                  </span>
                  <input
                    type="text"
                    value={sectionPrompt}
                    onChange={(e) => setSectionPrompt(e.target.value)}
                    placeholder="Enter instructions for this section..."
                    className="flex-1 min-w-[200px] rounded-lg bg-zinc-950 border border-zinc-700 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-zinc-500"
                  />
                  <button
                    type="button"
                    disabled={isRegeneratingSection}
                    onClick={() => {
                      const sec = currentProject.sections?.find((s) => s.id === selectedSectionForRegen);
                      if (sec) handleRegenerateSectionSubmit(sec.id, sec.name);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#22c55e] hover:bg-emerald-400 text-black font-bold text-xs cursor-pointer transition disabled:opacity-40"
                  >
                    {isRegeneratingSection ? 'Updating...' : 'Regenerate Section'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSectionForRegen(null)}
                    className="px-2 py-1.5 text-zinc-400 hover:text-white text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* View Area: Sandboxed Live Preview OR Raw Code */}
              <div className="flex-1 bg-zinc-950 flex items-center justify-center p-3 sm:p-4 overflow-hidden min-h-0">
                {viewMode === 'preview' ? (
                  <div
                    className={`h-full bg-white rounded-2xl overflow-hidden shadow-2xl transition-all duration-300 ${
                      devicePreview === 'mobile' ? 'w-[390px] border-4 border-zinc-800' : 'w-full'
                    }`}
                  >
                    <iframe
                      srcDoc={getCombinedHtml()}
                      title="Website Preview"
                      className="w-full h-full border-0"
                      sandbox="allow-scripts allow-modals"
                    />
                  </div>
                ) : (
                  <div className="w-full h-full bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 overflow-auto font-mono text-xs text-zinc-300 touch-scroll">
                    <pre className="whitespace-pre-wrap">
                      {currentProject.files[activeFileIndex]?.content}
                    </pre>
                  </div>
                )}
              </div>

              {/* Features & Health Footer */}
              {currentProject.features && currentProject.features.length > 0 && (
                <div className="px-4 sm:px-6 py-2.5 border-t border-zinc-800 bg-zinc-900/40 flex items-center justify-between gap-3 overflow-x-auto text-xs shrink-0">
                  <div className="flex items-center gap-2 overflow-x-auto touch-scroll">
                    <span className="text-zinc-500 font-medium shrink-0">Features:</span>
                    {currentProject.features.map((feat, idx) => (
                      <span key={idx} className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-zinc-300 shrink-0 text-[11px]">
                        <CheckCircle2 className="w-3 h-3 text-[#22c55e]" />
                        {feat}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-zinc-500 font-mono hidden md:inline">
                    {currentProject.files.length} files · {currentProject.themeStyle || 'Obsidian'}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4 shadow-xl">
                <Globe className="w-8 h-8 text-zinc-400" />
              </div>
              <h3 className="text-lg font-bold text-white mb-2">No Website Generated Yet</h3>
              <p className="text-xs text-zinc-400 max-w-sm leading-relaxed mb-6">
                Type your website idea in the chat prompt on the left. VEX AI HTML Studio will autonomously architect multi-page layouts and render them here instantly.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-left max-w-md w-full">
                <button
                  onClick={() => setPrompt('Create a modern black and white gaming platform with an animated hero, game catalog, and working contact form.')}
                  className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800 transition text-left cursor-pointer"
                >
                  🎮 Gaming Platform &amp; Catalog
                </button>
                <button
                  onClick={() => setPrompt('Create a sleek professional SaaS startup website with dark mode, interactive pricing calculator, and features page.')}
                  className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800 transition text-left cursor-pointer"
                >
                  🚀 SaaS Startup with Multi-Page Nav
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
