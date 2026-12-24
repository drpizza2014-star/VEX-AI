import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  Laptop,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { GeneratedFileSpec } from '../types/generatedFiles.ts';
import {
  buildSandboxedPreviewHtml,
  formatFileSize,
  parseStructuredDeck,
  parseStructuredDocument,
  parseStructuredWorkbook,
} from '../lib/fileBuilder.ts';

interface FilePreviewModalProps {
  open: boolean;
  spec: GeneratedFileSpec | null;
  sizeBytes?: number;
  onClose: () => void;
  onDownload: (spec: GeneratedFileSpec) => void;
}

export function FilePreviewModal({
  open,
  spec,
  sizeBytes,
  onClose,
  onDownload,
}: FilePreviewModalProps) {
  const previewHtml = useMemo(
    () => (spec ? buildSandboxedPreviewHtml(spec) : null),
    [spec]
  );
  const [viewMode, setViewMode] = useState<'preview' | 'source'>(
    previewHtml ? 'preview' : 'preview'
  );
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [activeZipIndex, setActiveZipIndex] = useState(0);
  const [copied, setCopied] = useState(false);

  if (!open || !spec) return null;

  const isHtmlPreviewable = Boolean(previewHtml);
  const isDocType = spec.type === 'pdf' || spec.type === 'docx';
  const isSheetType = spec.type === 'xlsx';
  const isDeckType = spec.type === 'pptx';
  const isZip = spec.type === 'zip';

  const activeSourceText = isZip && spec.entries && spec.entries.length > 0
    ? spec.entries[Math.min(activeZipIndex, spec.entries.length - 1)]?.content ?? ''
    : spec.content;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeSourceText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${spec.name}`}
    >
      <div className="w-full max-w-5xl h-[92dvh] sm:h-[88dvh] bg-[#141413] border border-zinc-800 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-zinc-800 bg-zinc-950">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0">
              <FileCode2 className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">{spec.name}</h2>
              <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                <span className="uppercase">{spec.type}</span>
                {typeof sizeBytes === 'number' && sizeBytes > 0 && (
                  <span>· {formatFileSize(sizeBytes)}</span>
                )}
                {isHtmlPreviewable && (
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <ShieldCheck className="w-3 h-3" />
                    Sandboxed
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(isHtmlPreviewable || isDocType || isSheetType || isDeckType) && (
              <div className="inline-flex bg-zinc-900 border border-zinc-800 rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                    viewMode === 'preview' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('source')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                    viewMode === 'source' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  Source
                </button>
              </div>
            )}

            {isHtmlPreviewable && viewMode === 'preview' && (
              <div className="hidden sm:inline-flex bg-zinc-900 border border-zinc-800 rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => setDevice('desktop')}
                  aria-label="Desktop view"
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    device === 'desktop' ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                  }`}
                >
                  <Laptop className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDevice('mobile')}
                  aria-label="Mobile view"
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    device === 'mobile' ? 'bg-zinc-800 text-white' : 'text-zinc-400'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-[36px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={() => onDownload(spec)}
              className="min-h-[36px] px-3 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="min-w-[36px] min-h-[36px] rounded-xl bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row bg-zinc-950 overflow-hidden">
          {isZip && spec.entries && spec.entries.length > 0 && (viewMode === 'source' || !isHtmlPreviewable) && (
            <aside className="sm:w-56 border-b sm:border-b-0 sm:border-r border-zinc-800 bg-[#0D0D10] touch-scroll-x sm:overflow-y-auto sm:overflow-x-hidden sm:touch-pan-y p-2 flex sm:flex-col gap-1 shrink-0 select-none">
              {spec.entries.map((entry, idx) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() => setActiveZipIndex(idx)}
                  className={`px-2.5 py-2 rounded-lg text-left text-xs truncate cursor-pointer shrink-0 ${
                    activeZipIndex === idx
                      ? 'bg-white text-zinc-950 font-medium'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                >
                  {entry.path}
                </button>
              ))}
            </aside>
          )}

          <div className="flex-1 min-h-0 p-3 sm:p-4 touch-scroll-xy flex items-start justify-center">
            {isHtmlPreviewable && viewMode === 'preview' && previewHtml ? (
              <div
                className={`h-full min-h-[420px] bg-white rounded-xl overflow-hidden border border-zinc-800 shadow-xl transition-all ${
                  device === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
                }`}
              >
                {/* STRICT PHASE 2 SANDBOX: NO allow-same-origin */}
                <iframe
                  srcDoc={previewHtml}
                  title={`Sandboxed preview of ${spec.name}`}
                  sandbox="allow-scripts allow-modals"
                  referrerPolicy="no-referrer"
                  className="w-full h-full border-0 bg-white"
                />
              </div>
            ) : isDocType && viewMode === 'preview' ? (
              <DocumentStructuredPreview spec={spec} />
            ) : isSheetType && viewMode === 'preview' ? (
              <WorkbookStructuredPreview spec={spec} />
            ) : isDeckType && viewMode === 'preview' ? (
              <DeckStructuredPreview spec={spec} />
            ) : (
              <pre className="w-full min-h-full bg-[#0D0D10] border border-zinc-800 rounded-xl p-4 text-xs text-zinc-200 font-mono whitespace-pre-wrap break-words leading-relaxed">
                {activeSourceText}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DocumentStructuredPreview({ spec }: { spec: GeneratedFileSpec }) {
  const doc = useMemo(
    () => parseStructuredDocument(spec.content, spec.name.replace(/\.(pdf|docx)$/i, '')),
    [spec]
  );
  return (
    <div className="w-full max-w-2xl bg-white text-zinc-950 rounded-xl p-6 sm:p-10 shadow-2xl space-y-5">
      <div className="border-b border-zinc-200 pb-4">
        <h1 className="text-2xl font-bold tracking-tight">{doc.title}</h1>
        {doc.subtitle && <p className="text-sm text-zinc-600 mt-1">{doc.subtitle}</p>}
      </div>
      {doc.sections.map((section, idx) => (
        <section key={idx} className="space-y-2">
          {section.heading && <h2 className="text-base font-bold text-zinc-900">{section.heading}</h2>}
          {section.body && <p className="text-sm text-zinc-700 whitespace-pre-wrap leading-relaxed">{section.body}</p>}
          {section.bullets && (
            <ul className="list-disc pl-5 space-y-1 text-sm text-zinc-700">
              {section.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          )}
          {section.table && section.table.length > 0 && (
            <div className="touch-scroll-x border border-zinc-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <tbody>
                  {section.table.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={rIdx === 0 ? 'bg-zinc-100 font-semibold' : 'border-t border-zinc-200'}
                    >
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      <p className="text-[11px] text-zinc-400 pt-4 border-t border-zinc-200">
        {doc.footer || `Preview of ${spec.name} — tap Download for the real ${spec.type.toUpperCase()} file.`}
      </p>
    </div>
  );
}

function WorkbookStructuredPreview({ spec }: { spec: GeneratedFileSpec }) {
  const wb = useMemo(() => parseStructuredWorkbook(spec.content), [spec]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const sheet = wb.sheets[Math.min(sheetIdx, wb.sheets.length - 1)];

  return (
    <div className="w-full max-w-4xl bg-[#0D0D10] border border-zinc-800 rounded-xl overflow-hidden">
      {wb.sheets.length > 1 && (
        <div className="flex gap-1 p-2 border-b border-zinc-800 touch-scroll-x select-none">
          {wb.sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setSheetIdx(i)}
              className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                i === sheetIdx ? 'bg-white text-zinc-950 font-medium' : 'text-zinc-400 hover:bg-zinc-800'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div className="touch-scroll-x">
        <table className="w-full text-xs text-left border-collapse">
          <tbody>
            {sheet.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className={
                  rIdx === 0
                    ? 'bg-zinc-900 text-white font-semibold'
                    : 'border-t border-zinc-800 text-zinc-300'
                }
              >
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-3 py-2 border-r border-zinc-800/70 whitespace-nowrap">
                    {String(cell ?? '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DeckStructuredPreview({ spec }: { spec: GeneratedFileSpec }) {
  const deck = useMemo(
    () => parseStructuredDeck(spec.content, spec.name.replace(/\.pptx$/i, '')),
    [spec]
  );
  return (
    <div className="w-full max-w-3xl space-y-4">
      <div className="aspect-video bg-[#141413] border border-zinc-800 rounded-xl p-6 sm:p-10 flex flex-col justify-center">
        <p className="text-[11px] uppercase tracking-widest text-zinc-500 mb-2">Slide 1 · Title</p>
        <h1 className="text-2xl sm:text-4xl font-bold text-white">{deck.title}</h1>
        {deck.subtitle && <p className="text-sm sm:text-base text-zinc-400 mt-3">{deck.subtitle}</p>}
      </div>
      {deck.slides.map((slide, idx) => (
        <div
          key={idx}
          className="aspect-video bg-[#1B1B19] border border-zinc-800 rounded-xl p-6 sm:p-10 flex flex-col justify-between"
        >
          <div>
            <p className="text-[11px] uppercase tracking-widest text-zinc-500 mb-2">
              Slide {idx + 2}
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-white mb-4">{slide.title}</h2>
            {slide.bullets && slide.bullets.length > 0 && (
              <ul className="list-disc pl-5 space-y-2 text-sm text-zinc-300">
                {slide.bullets.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            )}
            {slide.body && <p className="text-sm text-zinc-300 whitespace-pre-wrap">{slide.body}</p>}
          </div>
          {slide.notes && (
            <p className="text-[11px] text-zinc-500 border-t border-zinc-800 pt-2">
              Notes: {slide.notes}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
