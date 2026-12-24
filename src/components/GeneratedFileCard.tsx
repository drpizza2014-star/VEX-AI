import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Download,
  Eye,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Presentation,
  RotateCcw,
} from 'lucide-react';
import type { BuiltFileResult, GeneratedFileSpec, SavedFileRecord } from '../types/generatedFiles.ts';
import { buildRealFileBlob, triggerBlobDownload } from '../lib/fileBuilder.ts';
import { saveFileToHistory } from '../lib/fileHistoryStore.ts';
import { analyzeProjectCode } from '../lib/codeBugAnalyzer.ts';
import type { CodeAnalysisReport } from '../types/bugDetector.ts';
import { FilePreviewModal } from './FilePreviewModal.tsx';

interface GeneratedFileCardProps {
  spec: GeneratedFileSpec;
  source?: SavedFileRecord['source'];
  onRetry?: () => void;
  autoSave?: boolean;
}

function FileIcon({ type }: { type: GeneratedFileSpec['type'] }) {
  switch (type) {
    case 'zip':
      return <FileArchive className="w-5 h-5 text-white shrink-0" />;
    case 'xlsx':
      return <FileSpreadsheet className="w-5 h-5 text-white shrink-0" />;
    case 'pptx':
      return <Presentation className="w-5 h-5 text-white shrink-0" />;
    case 'pdf':
    case 'docx':
    case 'text':
      return <FileText className="w-5 h-5 text-white shrink-0" />;
    default:
      return <FileCode2 className="w-5 h-5 text-white shrink-0" />;
  }
}

export function GeneratedFileCard({
  spec,
  source = 'chat',
  onRetry,
  autoSave = true,
}: GeneratedFileCardProps) {
  const [built, setBuilt] = useState<BuiltFileResult | null>(null);
  const [building, setBuilding] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [bugReport, setBugReport] = useState<CodeAnalysisReport | null>(null);

  const canScan = ['html', 'svg', 'code', 'zip'].includes(spec.type);
  const handleQuickScan = useCallback(() => {
    const files =
      spec.type === 'zip' && spec.entries && spec.entries.length > 0
        ? spec.entries.map((e) => ({ path: e.path, content: e.content }))
        : spec.content
        ? [{ path: spec.name, content: spec.content }]
        : [];
    if (files.length === 0) return;
    setBugReport(analyzeProjectCode(files));
  }, [spec]);

  const runBuild = useCallback(async () => {
    setBuilding(true);
    setError(null);
    try {
      const result = await buildRealFileBlob(spec);
      setBuilt(result);
      if (autoSave) {
        saveFileToHistory(spec, result.sizeBytes, source);
      }
    } catch (err) {
      setBuilt(null);
      setError(
        err instanceof Error
          ? err.message
          : `Failed to generate "${spec.name}".`
      );
    } finally {
      setBuilding(false);
    }
  }, [spec, source, autoSave]);

  useEffect(() => {
    void runBuild();
  }, [runBuild]);

  const handleDownload = useCallback(async () => {
    try {
      const ready = built ?? (await buildRealFileBlob(spec));
      if (!built) setBuilt(ready);
      triggerBlobDownload(ready.blob, spec.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    }
  }, [built, spec]);

  return (
    <>
      <div className="rounded-2xl border border-zinc-800 bg-[#1B1B19] p-3.5 sm:p-4 max-w-full sm:max-w-lg shadow-md">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-700 flex items-center justify-center shrink-0">
            {building ? (
              <Loader2 className="w-4 h-4 text-white animate-spin" />
            ) : error ? (
              <AlertTriangle className="w-4 h-4 text-red-400" />
            ) : (
              <FileIcon type={spec.type} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white truncate">{spec.name}</p>
            <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
              {building
                ? 'Building file...'
                : error
                ? 'Build failed'
                : `${spec.type.toUpperCase()} · ${built?.sizeLabel ?? 'Ready'}${
                    spec.type === 'zip' && spec.entries
                      ? ` · ${spec.entries.length} file${spec.entries.length === 1 ? '' : 's'}`
                      : ''
                  }`}
            </p>
            {spec.summary && !error && (
              <p className="text-xs text-zinc-500 mt-1 line-clamp-2">{spec.summary}</p>
            )}
          </div>
        </div>

        {error ? (
          <div className="mt-3 rounded-xl bg-red-950/50 border border-red-900/70 p-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-red-200 break-words flex-1 min-w-[160px]">{error}</p>
            <button
              type="button"
              onClick={() => (onRetry ? onRetry() : void runBuild())}
              className="min-h-[36px] px-3 rounded-lg bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-zinc-200"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={building}
              onClick={() => setPreviewOpen(true)}
              className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Eye className="w-3.5 h-3.5" />
              Preview
            </button>
            <button
              type="button"
              disabled={building}
              onClick={() => void handleDownload()}
              className="flex-1 sm:flex-none min-h-[40px] px-3.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>
            {canScan && (
              <button
                type="button"
                disabled={building}
                onClick={handleQuickScan}
                className="min-h-[40px] px-3 rounded-xl border border-zinc-800 bg-zinc-950 hover:bg-zinc-900 text-zinc-300 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Bug className="w-3.5 h-3.5" />
                Check
              </button>
            )}
          </div>
        )}
        {bugReport && (
          <div className="mt-2.5 rounded-xl bg-zinc-950 border border-zinc-800 px-3 py-2 text-[11px] text-zinc-300">
            <span className={bugReport.ok ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
              {bugReport.ok ? 'Static check clean' : `${bugReport.errorCount} error(s)`}
            </span>
            {' · '}
            {bugReport.summary}
          </div>
        )}
      </div>

      <FilePreviewModal
        open={previewOpen}
        spec={spec}
        sizeBytes={built?.sizeBytes}
        onClose={() => setPreviewOpen(false)}
        onDownload={() => void handleDownload()}
      />
    </>
  );
}
