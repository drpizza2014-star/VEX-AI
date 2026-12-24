import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCode2,
  FileArchive,
  ImagePlus,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Undo2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type { ErrorFixResponse } from '../types/generatedFiles.ts';
import type { CodeAnalysisReport } from '../types/bugDetector.ts';
import { analyzeProjectCode } from '../lib/codeBugAnalyzer.ts';
import { computeLineDiff } from '../lib/vexCodeDiff.ts';
import { triggerBlobDownload } from '../lib/fileBuilder.ts';
import {
  decodeEntryPreviewText,
  inspectAndRecoverZip,
} from '../lib/zipInspector.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';

interface ErrorFixerPanelProps {
  authToken?: string | null;
  onSaveToDrive?: (file: { name: string; content: string; mimeType: string }) => Promise<void>;
}

const LANGUAGE_OPTIONS = [
  'auto-detect',
  'python',
  'javascript',
  'typescript',
  'html-css',
  'java',
  'c-cpp',
  'php',
  'json',
  'sql',
  'nodejs',
  'dependency',
] as const;

interface UploadedContextFile {
  path: string;
  content: string;
}

export function ErrorFixerPanel({ authToken = null, onSaveToDrive }: ErrorFixerPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [errText, setErrText] = useState('');
  const [language, setLanguage] = useState<string>('auto-detect');
  const [filename, setFilename] = useState('app.js');
  const [sourceCode, setSourceCode] = useState('');
  const [originalSnapshot, setOriginalSnapshot] = useState<string | null>(null);
  const [projectFiles, setProjectFiles] = useState<UploadedContextFile[]>([]);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [staticReport, setStaticReport] = useState<CodeAnalysisReport | null>(null);
  const [result, setResult] = useState<ErrorFixResponse | null>(null);
  const [fixDecision, setFixDecision] = useState<'pending' | 'accepted' | 'rejected'>('pending');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savingToDrive, setSavingToDrive] = useState(false);

  const diffData = useMemo(() => {
    const fixedContent = result?.file?.content;
    if (!fixedContent || !sourceCode.trim()) return null;
    if (sourceCode === fixedContent) return null;
    return computeLineDiff(sourceCode, fixedContent);
  }, [sourceCode, result]);

  const handleSourceFilePicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFailure(null);
    const list = Array.from(files).slice(0, 12);
    const loaded: UploadedContextFile[] = [];

    for (const f of list) {
      if (f.size > 400 * 1024) continue;
      const text = await f.text();
      loaded.push({ path: f.name, content: text });
    }
    if (loaded.length === 0) {
      setFailure('No readable source files under 400 KB were found.');
      return;
    }
    setFilename(loaded[0].path);
    setSourceCode(loaded[0].content);
    setOriginalSnapshot(loaded[0].content);
    setProjectFiles(loaded.slice(1));
    setStaticReport(analyzeProjectCode(loaded));
    setNotice(`Loaded ${loaded.length} source file${loaded.length === 1 ? '' : 's'} for debugging.`);
  };

  const handleZipPicked = async (file: File | undefined) => {
    if (!file) return;
    setFailure(null);
    setNotice('Scanning project ZIP safely…');
    try {
      const report = await inspectAndRecoverZip(file);
      const readable = report.entries
        .filter((e) => e.safePath && e.data && e.isTextPreviewable && (e.status === 'valid' || e.status === 'recovered'))
        .slice(0, 20)
        .map((e) => ({
          path: e.safePath!,
          content: decodeEntryPreviewText(e, 25_000),
        }));
      if (readable.length === 0) {
        setFailure('No readable source files were recovered from that ZIP.');
        setNotice(null);
        return;
      }
      setFilename(readable[0].path);
      setSourceCode(readable[0].content);
      setOriginalSnapshot(readable[0].content);
      setProjectFiles(readable.slice(1));
      setStaticReport(analyzeProjectCode(readable));
      setNotice(`Loaded ${readable.length} files from ${file.name} (original archive untouched).`);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Could not read project ZIP.');
      setNotice(null);
    }
  };

  const handleImagePicked = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setFailure('Screenshot exceeds 5 MB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageDataUrl(reader.result);
        setFailure(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRunStaticCheck = () => {
    const files: UploadedContextFile[] = [];
    if (sourceCode.trim()) {
      files.push({ path: filename.trim() || 'snippet.txt', content: sourceCode });
    }
    for (const pf of projectFiles) files.push(pf);
    if (files.length === 0) {
      setFailure('Paste source code or upload a file/ZIP to run offline static checks.');
      return;
    }
    setFailure(null);
    setStaticReport(analyzeProjectCode(files));
  };

  const handleRunAiFix = async () => {
    if ((!errText.trim() && !sourceCode.trim() && !imageDataUrl && projectFiles.length === 0) || busy) {
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Preserve original snapshot before applying any new analysis
    if (sourceCode.trim() && originalSnapshot === null) {
      setOriginalSnapshot(sourceCode);
    }

    // Run fast local static scan alongside AI request
    if (sourceCode.trim() || projectFiles.length > 0) {
      const scanFiles = [
        ...(sourceCode.trim() ? [{ path: filename.trim() || 'code.txt', content: sourceCode }] : []),
        ...projectFiles,
      ];
      setStaticReport(analyzeProjectCode(scanFiles));
    }

    setBusy(true);
    setFailure(null);
    setResult(null);
    setFixDecision('pending');
    setNotice(null);

    const timeout = window.setTimeout(() => controller.abort(), 75_000);
    try {
      const res = await fetch(apiUrl('/api/files/fix-error'), {
        method: 'POST',
        signal: controller.signal,
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({
          errorText: errText.trim(),
          code: sourceCode,
          filename: filename.trim() || 'fixed-code.txt',
          language,
          projectFiles: projectFiles.slice(0, 20),
          imageDataUrl: imageDataUrl || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as ErrorFixResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Error analysis failed.');
      }
      setResult(data);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setFailure('Analysis cancelled or timed out. Try again with a shorter log or fewer files.');
      } else {
        setFailure(err instanceof Error ? err.message : 'Error Fixer request failed.');
      }
    } finally {
      window.clearTimeout(timeout);
      setBusy(false);
    }
  };

  const handleAcceptFix = () => {
    if (!result?.file?.content) return;
    if (originalSnapshot === null) {
      setOriginalSnapshot(sourceCode);
    }
    setSourceCode(result.file.content);
    setFixDecision('accepted');
    setNotice('Applied corrected code to editor. Use "Rollback to Original" anytime to undo.');
  };

  const handleRejectFix = () => {
    setFixDecision('rejected');
    setNotice('Kept your original code unchanged.');
  };

  const handleRollback = () => {
    if (originalSnapshot === null) return;
    setSourceCode(originalSnapshot);
    setFixDecision('pending');
    setNotice('Restored original file content.');
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadFixed = () => {
    const content = result?.file?.content || sourceCode;
    const targetName = result?.file?.name || filename.trim() || 'fixed-code.txt';
    if (!content) return;
    triggerBlobDownload(new Blob([content], { type: 'text/plain;charset=utf-8' }), targetName);
  };

  const handleSaveFixedToDrive = async () => {
    if (!onSaveToDrive || !result?.file?.content || savingToDrive) return;
    setSavingToDrive(true);
    try {
      await onSaveToDrive({
        name: result.file.name || filename || 'fixed-code.txt',
        content: result.file.content,
        mimeType: 'text/plain;charset=utf-8',
      });
      setNotice(`Saved ${result.file.name} to VEX Drive.`);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Could not save to VEX Drive.');
    } finally {
      setSavingToDrive(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-lg sm:text-xl font-semibold text-[#F5F4F0]">
          Error Fixer
        </h1>
        <p className="text-xs text-[#A5A49F] mt-0.5">
          Diagnose Python, JS/TS, HTML/CSS, Java, C/C++, PHP, JSON, SQL, Node.js, and dependency errors. Compare diffs line by line, accept or reject fixes, and keep originals intact.
        </p>
      </div>

      {/* Input Card */}
      <div className="rounded-xl border border-[#343431] bg-[#20201E] p-4 space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs text-[#A5A49F] mb-1">
              Error message(s) or stack trace
            </label>
            <textarea
              value={errText}
              onChange={(e) => setErrText(e.target.value)}
              rows={4}
              placeholder="Paste one or multiple error logs, compiler messages, or tracebacks..."
              className="w-full rounded-lg bg-[#262624] border border-[#343431] p-3 text-xs font-mono text-[#F5F4F0] placeholder-[#777670] focus:outline-none focus:border-[#D97757]"
            />
          </div>

          <div className="flex flex-col gap-2">
            <label className="block text-xs text-[#A5A49F]">Attachments (optional)</label>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleSourceFilePicked(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={zipInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(e) => {
                void handleZipPicked(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={imgInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                handleImagePicked(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[34px] px-3 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#A5A49F]" />
              Upload Source File(s)
            </button>
            <button
              type="button"
              onClick={() => zipInputRef.current?.click()}
              className="min-h-[34px] px-3 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5 text-[#A5A49F]" />
              Upload Project ZIP
            </button>
            <button
              type="button"
              onClick={() => imgInputRef.current?.click()}
              className="min-h-[34px] px-3 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5 text-[#A5A49F]" />
              {imageDataUrl ? 'Replace Screenshot' : 'Upload Screenshot'}
            </button>
            {imageDataUrl && (
              <button
                type="button"
                onClick={() => setImageDataUrl(null)}
                className="text-[11px] text-[#A5A49F] hover:text-[#F5F4F0] text-left cursor-pointer"
              >
                Remove screenshot
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#A5A49F] mb-1">Filename</label>
            <input
              type="text"
              value={filename}
              onChange={(e) => setFilename(e.target.value)}
              placeholder="app.js"
              className="w-full min-h-[38px] rounded-lg bg-[#262624] border border-[#343431] px-3 text-xs font-mono text-[#F5F4F0] focus:outline-none focus:border-[#D97757]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A5A49F] mb-1">Language / Category</label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full min-h-[38px] rounded-lg bg-[#262624] border border-[#343431] px-3 text-xs text-[#F5F4F0] focus:outline-none focus:border-[#D97757]"
            >
              {LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang} value={lang}>
                  {lang === 'auto-detect' ? 'Auto-detect language' : lang.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
        </div>

        {projectFiles.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#A5A49F]">
              <span>Project context files ({projectFiles.length + 1} loaded)</span>
              <button
                type="button"
                onClick={() => setProjectFiles([])}
                className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer"
              >
                Clear extra files
              </button>
            </div>
            <div className="flex gap-1.5 touch-scroll-x pb-0.5">
              {projectFiles.map((pf) => (
                <button
                  key={pf.path}
                  type="button"
                  onClick={() => {
                    const prev = { path: filename, content: sourceCode };
                    setFilename(pf.path);
                    setSourceCode(pf.content);
                    setOriginalSnapshot(pf.content);
                    setProjectFiles((cur) => [
                      ...cur.filter((x) => x.path !== pf.path),
                      ...(prev.content.trim() ? [prev] : []),
                    ]);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#262624] hover:bg-[#2B2B28] border border-[#343431] text-[11px] font-mono text-[#A5A49F] whitespace-nowrap cursor-pointer"
                >
                  {pf.path}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs text-[#A5A49F]">Source code (optional)</label>
            {originalSnapshot !== null && originalSnapshot !== sourceCode && (
              <button
                type="button"
                onClick={handleRollback}
                className="text-[11px] text-[#D97757] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
                Rollback to original
              </button>
            )}
          </div>
          <textarea
            value={sourceCode}
            onChange={(e) => setSourceCode(e.target.value)}
            rows={7}
            placeholder="Paste or upload code so VEX AI can inspect static issues, show line-by-line diffs, and produce minimal fixes..."
            className="w-full rounded-lg bg-[#262624] border border-[#343431] p-3 text-xs font-mono text-[#F5F4F0] placeholder-[#777670] focus:outline-none focus:border-[#D97757]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || (!errText.trim() && !sourceCode.trim() && !imageDataUrl && projectFiles.length === 0)}
            onClick={() => void handleRunAiFix()}
            className="min-h-[40px] px-4 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
            {busy ? 'Diagnosing…' : 'Analyze & Fix Errors'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleRunStaticCheck}
            className="min-h-[40px] px-3.5 rounded-lg bg-[#262624] hover:bg-[#2B2B28] border border-[#343431] text-xs text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#A5A49F]" />
            Instant Static Check
          </button>

          {busy && (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="min-h-[40px] px-3 rounded-lg border border-[#343431] text-xs text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
            >
              Cancel
            </button>
          )}
        </div>

        {notice && (
          <div className="rounded-lg border border-[#343431] bg-[#1B1B19] px-3 py-2 text-xs text-[#F5F4F0] flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {failure && (
          <div role="alert" className="rounded-lg border border-red-900/70 bg-red-950/35 px-3 py-2.5 text-xs text-red-200 flex flex-wrap items-center justify-between gap-2">
            <span>{failure}</span>
            <button
              type="button"
              onClick={() => void handleRunAiFix()}
              className="px-2.5 py-1 rounded bg-[#262624] border border-[#343431] text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}
      </div>

      {/* Offline Static Findings */}
      {staticReport && (
        <div className="rounded-xl border border-[#343431] bg-[#20201E] p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#A5A49F]">
              Offline Static Pre-Check
            </h2>
            <span className={`text-xs font-medium ${staticReport.ok ? 'text-[#F5F4F0]' : 'text-[#D97757]'}`}>
              {staticReport.ok ? 'No static issues detected' : `${staticReport.errorCount} error(s), ${staticReport.warningCount} warning(s)`}
            </span>
          </div>
          {staticReport.findings.length > 0 ? (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {staticReport.findings.map((f) => (
                <div key={f.id} className="rounded-lg border border-[#343431] bg-[#1B1B19] p-2.5 text-xs space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[#F5F4F0]">{f.filePath}{f.line ? `:${f.line}` : ''}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#262624] border border-[#343431] text-[10px] uppercase text-[#A5A49F]">
                      {f.category}
                    </span>
                  </div>
                  <p className="text-[#F5F4F0]">{f.message}</p>
                  {f.suggestion && <p className="text-[#A5A49F]">{f.suggestion}</p>}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#A5A49F]">{staticReport.summary}</p>
          )}
        </div>
      )}

      {/* Structured AI Debugging Output */}
      {result && (
        <div className="space-y-4">
          {result.needsTextError ? (
            <div className="rounded-xl border border-[#343431] bg-[#20201E] p-4 flex items-start gap-2.5 text-xs text-[#F5F4F0]">
              <AlertTriangle className="w-4 h-4 text-[#D97757] shrink-0 mt-0.5" />
              <p>{result.explanation}</p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-[#343431] bg-[#20201E] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <h2 className="text-sm font-semibold text-[#F5F4F0]">Diagnosis Complete</h2>
                    {result.rootCause && (
                      <p className="text-xs text-[#F5F4F0]">
                        <span className="text-[#A5A49F]">Primary cause: </span>
                        {result.rootCause}
                      </p>
                    )}
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-[#262624] border border-[#343431] text-[10px] text-[#A5A49F]">
                    Static analysis — not executed
                  </span>
                </div>

                <p className="text-xs text-[#A5A49F] leading-relaxed whitespace-pre-wrap">
                  {result.explanation}
                </p>

                {result.verificationNote && (
                  <p className="text-[11px] text-[#777670] border-t border-[#343431] pt-2">
                    {result.verificationNote}
                  </p>
                )}
              </div>

              {/* Structured Issue Cards (all 8 requested fields) */}
              {result.issues && result.issues.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#A5A49F]">
                    Detected Errors ({result.issues.length})
                  </h3>
                  {result.issues.map((issue) => (
                    <div
                      key={issue.id}
                      className="rounded-xl border border-[#343431] bg-[#20201E] p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-[#F5F4F0]">{issue.title}</h4>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-[#262624] border border-[#343431] text-[10px] uppercase text-[#A5A49F]">
                            {issue.category}
                          </span>
                          {(issue.file || issue.line) && (
                            <span className="px-2 py-0.5 rounded bg-[#262624] border border-[#343431] font-mono text-[10px] text-[#F5F4F0]">
                              {issue.file || filename}{issue.line ? `:${issue.line}` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      {issue.exactMessage && (
                        <div className="rounded-lg bg-[#1B1B19] border border-[#343431] p-2.5 font-mono text-[11px] text-red-200 whitespace-pre-wrap break-words">
                          {issue.exactMessage}
                        </div>
                      )}

                      {issue.likelyCause && (
                        <p className="text-[#A5A49F]">
                          <span className="text-[#F5F4F0] font-medium">Likely cause: </span>
                          {issue.likelyCause}
                        </p>
                      )}

                      {issue.steps.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[#F5F4F0] font-medium">Step-by-step explanation</p>
                          <ol className="list-decimal pl-5 space-y-0.5 text-[#A5A49F]">
                            {issue.steps.map((step, sIdx) => (
                              <li key={sIdx}>{step}</li>
                            ))}
                          </ol>
                        </div>
                      )}

                      {issue.suggestion && (
                        <p className="text-[#A5A49F]">
                          <span className="text-[#F5F4F0] font-medium">Suggested fix: </span>
                          {issue.suggestion}
                        </p>
                      )}

                      {issue.correctedCode && (
                        <div className="rounded-lg bg-[#141413] border border-[#343431] overflow-hidden">
                          <div className="px-3 py-1.5 bg-[#1B1B19] border-b border-[#343431] flex items-center justify-between text-[11px] text-[#A5A49F]">
                            <span>Corrected code</span>
                            <button
                              type="button"
                              onClick={() => void handleCopy(issue.id, issue.correctedCode!)}
                              className="inline-flex items-center gap-1 hover:text-[#F5F4F0] cursor-pointer"
                            >
                              {copiedId === issue.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              {copiedId === issue.id ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          <pre className="p-3 font-mono text-[11px] text-[#F5F4F0] overflow-x-auto leading-relaxed">
                            {issue.correctedCode}
                          </pre>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Diff Viewer + Accept / Reject / Rollback */}
              {result.file && (
                <div className="rounded-xl border border-[#343431] bg-[#20201E] overflow-hidden">
                  <div className="p-3 border-b border-[#343431] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode2 className="w-4 h-4 text-[#D97757] shrink-0" />
                      <span className="text-xs font-semibold text-[#F5F4F0] truncate">
                        {result.file.name}
                      </span>
                      {diffData && (
                        <span className="text-[11px] tabular-nums text-[#A5A49F]">
                          +{diffData.stats.added} / -{diffData.stats.removed}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {fixDecision === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={handleAcceptFix}
                            className="min-h-[32px] px-3 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Accept Fix
                          </button>
                          <button
                            type="button"
                            onClick={handleRejectFix}
                            className="min-h-[32px] px-3 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] px-2 py-1 rounded bg-[#262624] border border-[#343431] text-[#A5A49F]">
                          {fixDecision === 'accepted' ? 'Applied' : 'Rejected'}
                        </span>
                      )}
                      {originalSnapshot !== null && (
                        <button
                          type="button"
                          onClick={handleRollback}
                          className="min-h-[32px] px-2.5 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#A5A49F] hover:text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Undo2 className="w-3 h-3" />
                          Undo
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopy('full-fix', result.file!.content)}
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === 'full-fix' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        Copy
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadFixed}
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        Download
                      </button>
                      {onSaveToDrive && (
                        <button
                          type="button"
                          disabled={savingToDrive}
                          onClick={() => void handleSaveFixedToDrive()}
                          className="min-h-[32px] px-2.5 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-xs text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          {savingToDrive ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Save to Drive'}
                        </button>
                      )}
                    </div>
                  </div>

                  {diffData ? (
                    <div className="max-h-96 overflow-auto bg-[#141413] font-mono text-[11px] leading-5">
                      {diffData.lines.map((line, idx) => (
                        <div
                          key={idx}
                          className={`flex px-3 whitespace-pre ${
                            line.type === 'added'
                              ? 'bg-[#D97757]/12 text-[#F5F4F0]'
                              : line.type === 'removed'
                              ? 'bg-red-950/35 text-red-200 line-through decoration-red-400/50'
                              : 'text-[#A5A49F]'
                          }`}
                        >
                          <span className="w-9 shrink-0 select-none text-[#777670] text-right pr-2">
                            {line.oldLineNumber ?? ''}
                          </span>
                          <span className="w-9 shrink-0 select-none text-[#777670] text-right pr-2">
                            {line.newLineNumber ?? ''}
                          </span>
                          <span className="w-4 shrink-0 select-none text-[#777670]">
                            {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                          </span>
                          <span>{line.content}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <pre className="max-h-80 overflow-auto bg-[#141413] p-3 font-mono text-[11px] text-[#F5F4F0] whitespace-pre-wrap break-words leading-relaxed">
                      {result.file.content}
                    </pre>
                  )}
                </div>
              )}

              {/* Changes & Verification Checklist */}
              {((result.changesSummary && result.changesSummary.length > 0) ||
                (result.debuggingSteps && result.debuggingSteps.length > 0)) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {result.changesSummary && result.changesSummary.length > 0 && (
                    <div className="rounded-xl border border-[#343431] bg-[#20201E] p-3.5 space-y-1.5 text-xs">
                      <h3 className="font-semibold text-[#F5F4F0]">Changes Summary</h3>
                      <ul className="list-disc pl-4 space-y-0.5 text-[#A5A49F]">
                        {result.changesSummary.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {result.debuggingSteps && result.debuggingSteps.length > 0 && (
                    <div className="rounded-xl border border-[#343431] bg-[#20201E] p-3.5 space-y-1.5 text-xs">
                      <h3 className="font-semibold text-[#F5F4F0]">Suggested Verification Steps</h3>
                      <ol className="list-decimal pl-4 space-y-0.5 text-[#A5A49F]">
                        {result.debuggingSteps.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ol>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
