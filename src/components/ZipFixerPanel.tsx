import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Bug,
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  FileCode2,
  FileText,
  Folder,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { GeneratedFileSpec, GeneratedZipEntry, ZipFixResponse } from '../types/generatedFiles.ts';
import { formatFileSize, triggerBlobDownload } from '../lib/fileBuilder.ts';
import {
  buildRepairedZipBlob,
  decodeEntryPreviewText,
  inspectAndRecoverZip,
  isZipImagePreviewable,
  ZIP_MAX_UPLOAD_BYTES,
  type InspectedZipEntry,
  type ZipInspectionReport,
} from '../lib/zipInspector.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';
import { GeneratedFileCard } from './GeneratedFileCard.tsx';

interface ZipFixerPanelProps {
  authToken?: string | null;
}

const STATUS_BADGE: Record<
  InspectedZipEntry['status'],
  { label: string; className: string }
> = {
  valid: { label: 'Valid', className: 'bg-[#262624] text-[#F5F4F0] border-[#343431]' },
  recovered: { label: 'Recovered', className: 'bg-[#D97757]/15 text-[#D97757] border-[#D97757]/40' },
  corrupted: { label: 'Corrupted', className: 'bg-red-950/60 text-red-300 border-red-900/70' },
  unsupported: { label: 'Unsupported', className: 'bg-amber-950/50 text-amber-200 border-amber-900/60' },
  encrypted: { label: 'Encrypted', className: 'bg-amber-950/50 text-amber-200 border-amber-900/60' },
  'blocked-unsafe': { label: 'Blocked (ZIP Slip)', className: 'bg-red-950/60 text-red-300 border-red-900/70' },
  'blocked-bomb': { label: 'Blocked (Size Guard)', className: 'bg-red-950/60 text-red-300 border-red-900/70' },
  'skipped-limit': { label: 'Limit Skipped', className: 'bg-[#262624] text-[#A5A49F] border-[#343431]' },
};

export function ZipFixerPanel({ authToken = null }: ZipFixerPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [report, setReport] = useState<ZipInspectionReport | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchFilter, setSearchFilter] = useState('');
  const [buildingZip, setBuildingZip] = useState(false);

  // Entry preview
  const [previewEntry, setPreviewEntry] = useState<InspectedZipEntry | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  // Optional AI code bug scan (strictly separated from binary archive recovery)
  const [aiNotes, setAiNotes] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<ZipFixResponse | null>(null);
  const [aiSpec, setAiSpec] = useState<GeneratedFileSpec | null>(null);

  const usableEntries = useMemo(
    () =>
      (report?.entries ?? []).filter(
        (e) => Boolean(e.safePath && e.data && (e.status === 'valid' || e.status === 'recovered'))
      ),
    [report]
  );

  const filteredEntries = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    const list = report?.entries ?? [];
    if (!q) return list;
    return list.filter(
      (e) =>
        e.rawName.toLowerCase().includes(q) ||
        (e.safePath || '').toLowerCase().includes(q) ||
        e.status.toLowerCase().includes(q)
    );
  }, [report, searchFilter]);

  const groupedFolders = useMemo(() => {
    const map = new Map<string, InspectedZipEntry[]>();
    for (const entry of filteredEntries) {
      const key = entry.folder || '/';
      const existing = map.get(key) ?? [];
      existing.push(entry);
      map.set(key, existing);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredEntries]);

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setInspecting(true);
    setProgressPct(5);
    setProgressText('Starting archive inspection…');
    setError(null);
    setFeedback(null);
    setReport(null);
    setAiResult(null);
    setAiSpec(null);
    setAiError(null);

    try {
      const nextReport = await inspectAndRecoverZip(file, {
        signal: controller.signal,
        onProgress: (pct, msg) => {
          setProgressPct(pct);
          setProgressText(msg);
        },
      });
      setReport(nextReport);
      setSelectedIds(
        new Set(
          nextReport.entries
            .filter((e) => e.safePath && e.data && (e.status === 'valid' || e.status === 'recovered'))
            .map((e) => e.id)
        )
      );
    } catch (err) {
      if ((err as Error)?.message === 'Cancelled') {
        setFeedback('Inspection cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Unable to inspect that ZIP file.');
      }
    } finally {
      setInspecting(false);
    }
  };

  const handleCancelInspect = () => {
    abortRef.current?.abort();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllUsable = () => {
    setSelectedIds(new Set(usableEntries.map((e) => e.id)));
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleDownloadArchive = async (subset?: Set<string>) => {
    if (!report || buildingZip) return;
    setBuildingZip(true);
    setError(null);
    setFeedback(null);
    try {
      const { blob, count, sizeBytes } = await buildRepairedZipBlob(report.entries, subset);
      const base = report.fileName.replace(/\.zip$/i, '') || 'archive';
      const suffix = subset && subset.size < usableEntries.length ? '-selected' : '-repaired';
      const outName = `${base}${suffix}.zip`;
      triggerBlobDownload(blob, outName);
      setFeedback(`Downloaded ${outName} (${count} file${count === 1 ? '' : 's'}, ${formatFileSize(sizeBytes)}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build repaired ZIP.');
    } finally {
      setBuildingZip(false);
    }
  };

  const handleExtractSingle = (entry: InspectedZipEntry) => {
    if (!entry.data || !entry.safePath) return;
    const copy = new Uint8Array(entry.data.byteLength);
    copy.set(entry.data);
    const filename = entry.safePath.split('/').pop() || 'file.bin';
    triggerBlobDownload(new Blob([copy]), filename);
    setFeedback(`Extracted ${filename}.`);
  };

  const openEntryPreview = (entry: InspectedZipEntry) => {
    if (previewImageUrl) {
      URL.revokeObjectURL(previewImageUrl);
      setPreviewImageUrl(null);
    }
    if (entry.data && entry.safePath && isZipImagePreviewable(entry.safePath)) {
      const copy = new Uint8Array(entry.data.byteLength);
      copy.set(entry.data);
      const ext = entry.safePath.toLowerCase().split('.').pop();
      const mime =
        ext === 'svg'
          ? 'image/svg+xml'
          : ext === 'png'
          ? 'image/png'
          : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
          ? 'image/gif'
          : 'image/jpeg';
      setPreviewImageUrl(URL.createObjectURL(new Blob([copy], { type: mime })));
    }
    setPreviewEntry(entry);
  };

  const closePreview = () => {
    if (previewImageUrl) {
      URL.revokeObjectURL(previewImageUrl);
      setPreviewImageUrl(null);
    }
    setPreviewEntry(null);
  };

  const handleRunAiCodeScan = async () => {
    if (!report || aiBusy) return;
    const textEntries: GeneratedZipEntry[] = usableEntries
      .filter((e) => e.isTextPreviewable && e.data && e.safePath && e.data.byteLength <= 400_000)
      .slice(0, 50)
      .map((e) => ({
        path: e.safePath!,
        content: decodeEntryPreviewText(e, 35_000),
      }));

    if (textEntries.length === 0) {
      setAiError('No readable text/code files were recovered to send for AI code auditing.');
      return;
    }

    setAiBusy(true);
    setAiError(null);
    setAiResult(null);
    setAiSpec(null);

    try {
      const res = await fetch(apiUrl('/api/files/fix-zip'), {
        method: 'POST',
        headers: crustAuthHeaders({
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        }),
        body: JSON.stringify({
          files: textEntries,
          instructions: aiNotes,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as ZipFixResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'AI code scan failed.');
      }
      setAiResult(data);
      const base = report.fileName.replace(/\.zip$/i, '') || 'project';
      setAiSpec({
        id: `zip-ai-fix-${Date.now()}`,
        name: `${base}-code-fixed.zip`,
        type: 'zip',
        mimeType: 'application/zip',
        content: data.files.map((f) => f.path).join('\n'),
        entries: data.files,
        summary: data.summary,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI code scan failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const archiveBanner = report
    ? {
        healthy: {
          title: 'Archive Verified — Healthy',
          desc: 'All headers, directory records, and CRC-32 checks passed.',
          icon: <ShieldCheck className="w-4 h-4 text-[#F5F4F0] shrink-0 mt-0.5" />,
          border: 'border-[#343431] bg-[#20201E]',
        },
        repaired: {
          title: 'Archive Directory Rebuilt — Recovered',
          desc: 'The original directory was damaged, but every readable file was recovered from local headers into a new ZIP.',
          icon: <CheckCircle2 className="w-4 h-4 text-[#D97757] shrink-0 mt-0.5" />,
          border: 'border-[#D97757]/40 bg-[#20201E]',
        },
        partial: {
          title: 'Partial Recovery',
          desc: 'Some entries were recovered cleanly; corrupted, unsupported, or unsafe entries were excluded from the new archive.',
          icon: <AlertTriangle className="w-4 h-4 text-[#D97757] shrink-0 mt-0.5" />,
          border: 'border-[#D97757]/40 bg-[#20201E]',
        },
        corrupted: {
          title: 'Recovery Failed — Corrupted Archive',
          desc: 'No intact files could be recovered safely. The original file was never modified.',
          icon: <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />,
          border: 'border-red-900/70 bg-red-950/30',
        },
        invalid: {
          title: 'Invalid ZIP File',
          desc: 'This file does not appear to be a valid ZIP archive or exceeds the upload safety limit.',
          icon: <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />,
          border: 'border-red-900/70 bg-red-950/30',
        },
      }[report.archiveStatus]
    : null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-lg sm:text-xl font-semibold text-[#F5F4F0]">
          ZIP Fixer
        </h1>
        <p className="text-xs text-[#A5A49F] mt-0.5">
          Inspect archive structure, verify CRC-32 checksums, recover readable entries from damaged ZIPs, block ZIP Slip / ZIP bombs, and rebuild a clean archive without touching the original.
        </p>
      </div>

      {/* Upload Drop Zone */}
      <div className="rounded-xl border border-[#343431] bg-[#20201E] p-4 space-y-3">
        <input
          ref={inputRef}
          type="file"
          accept=".zip,application/zip,application/octet-stream"
          className="hidden"
          onChange={(e) => {
            void handleFilePicked(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={inspecting}
          className="w-full min-h-[100px] rounded-xl border border-dashed border-[#343431] hover:border-[#D97757]/60 bg-[#1B1B19] flex flex-col items-center justify-center gap-1.5 p-4 cursor-pointer transition-colors disabled:opacity-60"
        >
          <Upload className="w-5 h-5 text-[#D97757]" />
          <span className="text-sm font-medium text-[#F5F4F0]">
            {report
              ? `Inspect another ZIP (current: ${report.fileName})`
              : 'Tap to upload a .zip archive'}
          </span>
          <span className="text-[11px] text-[#777670]">
            Max {Math.round(ZIP_MAX_UPLOAD_BYTES / (1024 * 1024))} MB · Local processing · Original file never overwritten
          </span>
        </button>

        {inspecting && (
          <div className="space-y-2 rounded-lg border border-[#343431] bg-[#1B1B19] p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 text-[#F5F4F0]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D97757]" />
                {progressText}
              </span>
              <button
                type="button"
                onClick={handleCancelInspect}
                className="text-[11px] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
              >
                Cancel
              </button>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#262624] overflow-hidden">
              <div
                className="h-full bg-[#D97757] transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-red-900/70 bg-red-950/35 px-3 py-2.5 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-red-200 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {feedback && (
          <div className="rounded-lg border border-[#343431] bg-[#1B1B19] px-3 py-2 text-xs text-[#F5F4F0] flex items-center justify-between gap-2">
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback(null)} className="text-[#777670] hover:text-[#F5F4F0] cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Inspection Report & Recovery Controls */}
      {report && archiveBanner && (
        <div className="space-y-4">
          <div className={`rounded-xl border p-4 space-y-3 ${archiveBanner.border}`}>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {archiveBanner.icon}
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[#F5F4F0]">{archiveBanner.title}</h2>
                  <p className="text-xs text-[#A5A49F] mt-0.5">{archiveBanner.desc}</p>
                </div>
              </div>
              {usableEntries.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={buildingZip}
                    onClick={() => void handleDownloadArchive()}
                    className="min-h-[38px] px-3.5 rounded-lg bg-[#D97757] hover:bg-[#c86a4b] text-[#141413] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {buildingZip ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    Download Repaired ZIP
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-xs">
              <div className="rounded-lg bg-[#1B1B19] border border-[#343431] px-3 py-2">
                <p className="text-[11px] text-[#777670]">Archive Size</p>
                <p className="font-semibold text-[#F5F4F0] tabular-nums">{formatFileSize(report.fileSizeBytes)}</p>
              </div>
              <div className="rounded-lg bg-[#1B1B19] border border-[#343431] px-3 py-2">
                <p className="text-[11px] text-[#777670]">Recovered</p>
                <p className="font-semibold text-[#F5F4F0] tabular-nums">
                  {report.recoveredCount} ({formatFileSize(report.totalRecoveredBytes)})
                </p>
              </div>
              <div className="rounded-lg bg-[#1B1B19] border border-[#343431] px-3 py-2">
                <p className="text-[11px] text-[#777670]">Failed / Corrupt</p>
                <p className={`font-semibold tabular-nums ${report.failedCount > 0 ? 'text-red-300' : 'text-[#F5F4F0]'}`}>
                  {report.failedCount}
                </p>
              </div>
              <div className="rounded-lg bg-[#1B1B19] border border-[#343431] px-3 py-2">
                <p className="text-[11px] text-[#777670]">Security Blocked</p>
                <p className={`font-semibold tabular-nums ${report.blockedCount > 0 ? 'text-[#D97757]' : 'text-[#F5F4F0]'}`}>
                  {report.blockedCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-[11px] text-[#A5A49F]">
              <span className="px-2 py-0.5 rounded-md bg-[#262624] border border-[#343431]">
                EOCD: {report.eocdFound ? 'Found' : 'Missing'}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#262624] border border-[#343431]">
                Central Directory: {report.centralDirFound ? 'Intact' : 'Damaged/Missing'}
              </span>
              {report.usedRecoveryScan && (
                <span className="px-2 py-0.5 rounded-md bg-[#D97757]/15 border border-[#D97757]/40 text-[#D97757]">
                  Binary Local-Header Recovery Used
                </span>
              )}
            </div>

            {report.problems.length > 0 && (
              <div className="rounded-lg bg-[#1B1B19] border border-[#343431] p-3 space-y-1">
                <p className="text-[11px] font-semibold text-[#F5F4F0]">
                  Detected Problems ({report.problems.length})
                </p>
                <ul className="space-y-1 text-xs text-[#A5A49F] list-disc pl-4 max-h-32 overflow-y-auto">
                  {report.problems.slice(0, 20).map((prob, idx) => (
                    <li key={idx} className="break-words">{prob}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Entry Browser & Selective Extraction */}
          {report.entries.length > 0 && (
            <div className="rounded-xl border border-[#343431] bg-[#20201E] overflow-hidden">
              <div className="p-3 border-b border-[#343431] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Archive className="w-4 h-4 text-[#A5A49F] shrink-0" />
                  <span className="text-xs font-semibold text-[#F5F4F0]">
                    Contents ({report.entries.length} entries)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="search"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Filter entries..."
                    className="min-h-[34px] w-40 sm:w-52 px-2.5 rounded-lg bg-[#262624] border border-[#343431] text-xs text-[#F5F4F0] placeholder-[#777670] focus:outline-none focus:border-[#D97757]"
                  />
                  {usableEntries.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={selectedIds.size === usableEntries.length ? clearSelection : selectAllUsable}
                        className="min-h-[34px] px-2.5 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[11px] text-[#A5A49F] hover:text-[#F5F4F0] cursor-pointer"
                      >
                        {selectedIds.size === usableEntries.length ? 'Clear' : 'Select all'}
                      </button>
                      <button
                        type="button"
                        disabled={selectedIds.size === 0 || buildingZip}
                        onClick={() => void handleDownloadArchive(selectedIds)}
                        className="min-h-[34px] px-2.5 rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[11px] text-[#F5F4F0] font-medium cursor-pointer disabled:opacity-40"
                      >
                        Extract Selected ({selectedIds.size})
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="max-h-[380px] overflow-y-auto divide-y divide-[#343431]/70">
                {groupedFolders.map(([folderPath, items]) => (
                  <div key={folderPath}>
                    <div className="px-3 py-1.5 bg-[#1B1B19] text-[11px] text-[#A5A49F] font-mono flex items-center gap-1.5 sticky top-0">
                      <Folder className="w-3.5 h-3.5 text-[#777670]" />
                      <span className="truncate">{folderPath}</span>
                      <span className="text-[#777670]">({items.length})</span>
                    </div>
                    {items.map((entry) => {
                      const canUse = Boolean(
                        entry.safePath && entry.data && (entry.status === 'valid' || entry.status === 'recovered')
                      );
                      const badge = STATUS_BADGE[entry.status];
                      const displayName = (entry.safePath || entry.rawName).split('/').pop() || entry.rawName;

                      return (
                        <div
                          key={entry.id}
                          className="px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-[#2B2B28]/60 transition-colors"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            {canUse ? (
                              <input
                                type="checkbox"
                                checked={selectedIds.has(entry.id)}
                                onChange={() => toggleSelect(entry.id)}
                                aria-label={`Select ${displayName}`}
                                className="mt-1 accent-[#D97757] cursor-pointer"
                              />
                            ) : (
                              <span className="w-3.5 h-3.5 mt-1 shrink-0" />
                            )}
                            {entry.isTextPreviewable ? (
                              <FileCode2 className="w-4 h-4 text-[#A5A49F] shrink-0 mt-0.5" />
                            ) : (
                              <FileArchive className="w-4 h-4 text-[#777670] shrink-0 mt-0.5" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-medium text-[#F5F4F0] truncate max-w-full">
                                  {displayName}
                                </span>
                                <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${badge.className}`}>
                                  {badge.label}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#777670] tabular-nums">
                                {entry.compressionLabel} · {formatFileSize(entry.uncompressedSize)}
                                {entry.crcValid === false ? ' · CRC mismatch' : entry.crcValid === true ? ' · CRC OK' : ''}
                              </p>
                              {entry.issue && (
                                <p className="text-[11px] text-[#A5A49F] mt-0.5 break-words">{entry.issue}</p>
                              )}
                            </div>
                          </div>

                          {canUse && (
                            <div className="flex items-center gap-1 shrink-0">
                              {(entry.isTextPreviewable || (entry.safePath && isZipImagePreviewable(entry.safePath))) && (
                                <button
                                  type="button"
                                  onClick={() => openEntryPreview(entry)}
                                  aria-label={`Preview ${displayName}`}
                                  className="min-h-[32px] min-w-[32px] rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleExtractSingle(entry)}
                                aria-label={`Extract ${displayName}`}
                                className="min-h-[32px] min-w-[32px] rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional AI Code Audit */}
          {usableEntries.some((e) => e.isTextPreviewable) && (
            <div className="rounded-xl border border-[#343431] bg-[#20201E] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#F5F4F0]">
                    Optional: AI Code Audit &amp; Bug Fix
                  </h3>
                  <p className="text-xs text-[#A5A49F]">
                    Runs static code analysis on recovered text/code files (never executed on the server) and builds a separate fixed ZIP.
                  </p>
                </div>
              </div>
              <textarea
                value={aiNotes}
                onChange={(e) => setAiNotes(e.target.value)}
                rows={2}
                placeholder="Optional: describe what bugs or broken behavior to look for..."
                className="w-full rounded-lg bg-[#262624] border border-[#343431] p-2.5 text-xs text-[#F5F4F0] placeholder-[#777670] focus:outline-none focus:border-[#D97757]"
              />
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleRunAiCodeScan()}
                className="min-h-[38px] px-4 rounded-lg bg-[#262624] hover:bg-[#2B2B28] border border-[#343431] text-xs font-medium text-[#F5F4F0] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {aiBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D97757]" /> : <Bug className="w-3.5 h-3.5 text-[#D97757]" />}
                {aiBusy ? 'Auditing source files…' : 'Run AI Code Bug Scan'}
              </button>

              {aiError && (
                <div className="rounded-lg border border-red-900/70 bg-red-950/35 p-2.5 flex items-center justify-between gap-2 text-xs text-red-200">
                  <span>{aiError}</span>
                  <button
                    type="button"
                    onClick={() => void handleRunAiCodeScan()}
                    className="px-2.5 py-1 rounded bg-[#262624] border border-[#343431] text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry
                  </button>
                </div>
              )}

              {aiResult && (
                <div className="space-y-3 pt-1">
                  <p className="text-xs text-[#F5F4F0]">{aiResult.summary}</p>
                  {aiResult.changes.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {aiResult.changes.map((chg, i) => (
                        <div key={i} className="rounded-lg bg-[#1B1B19] border border-[#343431] p-2.5 text-xs space-y-0.5">
                          <p className="font-mono text-[#F5F4F0] font-medium">{chg.file}</p>
                          {chg.issue && <p className="text-[#A5A49F]">Issue: {chg.issue}</p>}
                          {chg.fix && <p className="text-[#F5F4F0]">Fix: {chg.fix}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                  {aiSpec && (
                    <GeneratedFileCard
                      spec={aiSpec}
                      source="zip-fix"
                      onRetry={() => void handleRunAiCodeScan()}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Entry Preview Modal */}
      {previewEntry && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          onClick={closePreview}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[85dvh] rounded-xl border border-[#343431] bg-[#1B1B19] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#343431] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[#A5A49F] shrink-0" />
                <span className="text-sm font-medium text-[#F5F4F0] truncate">
                  {previewEntry.safePath || previewEntry.rawName}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleExtractSingle(previewEntry)}
                  className="min-h-[32px] px-2.5 rounded-lg bg-[#262624] hover:bg-[#2B2B28] border border-[#343431] text-xs text-[#F5F4F0] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Extract
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Close preview"
                  className="min-h-[32px] min-w-[32px] rounded-lg border border-[#343431] bg-[#262624] hover:bg-[#2B2B28] text-[#A5A49F] hover:text-[#F5F4F0] inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-0 overflow-auto p-4 bg-[#141413]">
              {previewImageUrl ? (
                <img
                  src={previewImageUrl}
                  alt={previewEntry.safePath || previewEntry.rawName}
                  className="max-w-full max-h-[65dvh] mx-auto rounded-lg border border-[#343431]"
                />
              ) : (
                <pre className="text-xs font-mono text-[#F5F4F0] whitespace-pre-wrap break-words leading-relaxed">
                  {decodeEntryPreviewText(previewEntry)}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
