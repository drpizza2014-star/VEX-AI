import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Box,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Code2,
  Crown,
  Download,
  FolderOpen,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AuthUser } from '../types/crust.ts';
import {
  getRenderTierConfig,
  getVideo3DDimensions,
  THREEJS_PINNED_VERSION,
  type Video3DActiveJobSnapshot,
  type Video3DAspect,
  type Video3DDuration,
  type Video3DHistoryEntry,
  type Video3DJobStatus,
  type Video3DQuality,
  type Video3DQuotaInfo,
  type Video3DRenderResult,
  type Video3DSavedProject,
  type Video3DSceneSpec,
  type Video3DTokenUsage,
  type Video3DUsageStats,
} from '../types/video3d.ts';
import { buildSandboxed3DVideoHtml, validateSceneCodeSafety } from '../lib/video3dBuilder.ts';
import {
  analyzeVideo3DPrompt,
  canStartLocalRequest,
  classifyVideo3DApiError,
  clearActiveJobSnapshot,
  clearVideo3DCache,
  getCachedVideo3DScene,
  loadInterruptedJob,
  loadLocalDailyQuota,
  loadSavedVideo3DProjects,
  loadVideo3DCache,
  loadVideo3DUsageStats,
  LOCAL_FALLBACK_SCENES,
  saveActiveJobSnapshot,
  saveVideo3DCacheEntry,
  saveVideo3DProject,
  saveVideo3DUsageStats,
  deleteVideo3DProject,
} from '../lib/video3dOptimizer.ts';
import { formatFileSize, triggerBlobDownload } from '../lib/fileBuilder.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';

interface Video3DViewProps {
  currentUser?: AuthUser | null;
  authToken?: string | null;
  initialPrompt?: string;
  onOpenProPage?: () => void;
  onOpenAuth?: (mode?: 'signup' | 'login') => void;
}

const MAX_AUTO_FIX_RETRIES = 1;
const MAX_GLB_BYTES = 8 * 1024 * 1024;

const STARTER_PROMPTS = [
  'neon VEX logo spinning in space',
  'glowing glass cube with floating golden rings',
  'futuristic cyber city highway at night',
];

type SidePanelMode = 'none' | 'dashboard' | 'projects' | 'editor';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function formatJobStatusLabel(status: Video3DJobStatus): string {
  switch (status) {
    case 'analyzing':
      return 'Analyzing prompt';
    case 'cached':
      return 'Reused cache';
    case 'generating':
      return 'Generating scene';
    case 'rendering':
      return 'Recording video';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'failed':
      return 'Failed';
    case 'fallback':
      return 'Local fallback';
    case 'idle':
    default:
      return 'Idle';
  }
}

function formatCountdown(targetIso?: string | null): string {
  if (!targetIso) return '';
  const diffMs = Date.parse(targetIso) - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Resetting now…';
  const totalSec = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  if (hours > 0) return `Resets in ${hours}h ${minutes}m`;
  const seconds = totalSec % 60;
  return `Resets in ${minutes}m ${seconds}s`;
}

export function Video3DView({
  currentUser = null,
  authToken = null,
  initialPrompt = '',
  onOpenProPage,
  onOpenAuth,
}: Video3DViewProps) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [duration, setDuration] = useState<Video3DDuration>(5);
  const [aspect, setAspect] = useState<Video3DAspect>('16:9');
  const [quality, setQuality] = useState<Video3DQuality>('draft');
  const [controlsOpen, setControlsOpen] = useState(true);
  const [activePanel, setActivePanel] = useState<SidePanelMode>('none');

  const [scene, setScene] = useState<Video3DSceneSpec | null>(null);
  const [editorCode, setEditorCode] = useState('');
  const [editorNotice, setEditorNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<Video3DHistoryEntry[]>([]);

  const [jobStatus, setJobStatus] = useState<Video3DJobStatus>('idle');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genProgress, setGenProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorRetryable, setErrorRetryable] = useState(false);
  const [fallbackActive, setFallbackActive] = useState(false);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneStats, setSceneStats] = useState<{
    meshCount: number;
    particleCount: number;
    hiddenSkipped?: number;
    renderTier?: string;
  } | null>(null);

  const [usage, setUsage] = useState<Video3DUsageStats>(() => loadVideo3DUsageStats());
  const [serverQuota, setServerQuota] = useState<Video3DQuotaInfo | null>(null);
  const [localDailyLimit] = useState<number>(() => loadLocalDailyQuota(100_000));
  const [resetCountdown, setResetCountdown] = useState<string>('');
  const [cacheCount, setCacheCount] = useState<number>(() => loadVideo3DCache().length);
  const [savedProjects, setSavedProjects] = useState<Video3DSavedProject[]>(() => loadSavedVideo3DProjects());
  const [interruptedJob, setInterruptedJob] = useState<Video3DActiveJobSnapshot | null>(() => loadInterruptedJob());

  const [uploadedGlbName, setUploadedGlbName] = useState<string | null>(null);
  const [uploadedGlbBase64, setUploadedGlbBase64] = useState<string | null>(null);
  const glbInputRef = useRef<HTMLInputElement>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [recordPercent, setRecordPercent] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [renderedVideo, setRenderedVideo] = useState<Video3DRenderResult | null>(null);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const progressIntervalRef = useRef<number | null>(null);
  const activeJobLockRef = useRef(false);
  const lastPromptRef = useRef('');
  const sceneRef = useRef<Video3DSceneSpec | null>(null);
  const retryCountRef = useRef(0);
  const historyRef = useRef<Video3DHistoryEntry[]>([]);
  const appliedInitialPromptRef = useRef('');

  useEffect(() => {
    sceneRef.current = scene;
    if (scene) {
      setEditorCode(scene.code);
    }
  }, [scene]);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    if (initialPrompt && initialPrompt !== appliedInitialPromptRef.current) {
      appliedInitialPromptRef.current = initialPrompt;
      setPrompt(initialPrompt);
    }
  }, [initialPrompt]);

  // Clean up timers and in-flight requests on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (progressIntervalRef.current) window.clearInterval(progressIntervalRef.current);
    };
  }, []);

  const stopProgressTimer = useCallback(() => {
    if (progressIntervalRef.current) {
      window.clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
  }, []);

  // Fetch account-scoped server usage & quota (auto-resets daily at 00:00 UTC+8)
  const refreshServerUsage = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/video3d/usage'), {
        credentials: 'include',
        headers: crustAuthHeaders(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        usage?: Video3DUsageStats;
        quota?: Video3DQuotaInfo;
      };
      if (data.usage) {
        setUsage(data.usage);
        saveVideo3DUsageStats(data.usage);
      }
      if (data.quota) {
        setServerQuota(data.quota);
        if (!data.quota.apiConfigured) {
          setFallbackActive(true);
          setFallbackReason(
            'Cloud 3D generation API key is not configured. Local fallback presets, code editing, and preview remain active.'
          );
          setJobStatus('fallback');
        } else if (data.quota.isExhausted || data.quota.tokensRemaining <= 0) {
          setFallbackActive(false);
          setFallbackReason(null);
        } else {
          setFallbackActive(false);
          setFallbackReason(null);
        }
      }
    } catch {
      // Server unreachable: keep last known state without fabricating quota
    }
  }, [authToken]);

  useEffect(() => {
    void refreshServerUsage();
  }, [refreshServerUsage, currentUser?.id, currentUser?.plan, currentUser?.subscriptionStatus]);

  // Live countdown to next 00:00 UTC+8 reset and automatic refresh when it rolls over
  useEffect(() => {
    const nextIso = serverQuota?.nextResetAtIso;
    if (!nextIso) {
      setResetCountdown('');
      return;
    }
    const update = () => {
      setResetCountdown(formatCountdown(nextIso));
      const diffMs = Date.parse(nextIso) - Date.now();
      if (Number.isFinite(diffMs) && diffMs <= 0) {
        void refreshServerUsage();
      }
    };
    update();
    const id = window.setInterval(update, 30_000);
    return () => window.clearInterval(id);
  }, [serverQuota?.nextResetAtIso, refreshServerUsage]);

  const dimensions = useMemo(
    () => getVideo3DDimensions(aspect, quality),
    [aspect, quality]
  );

  const tierConfig = useMemo(() => getRenderTierConfig(quality), [quality]);

  // Pre-flight prompt analysis (cost estimate, complexity, cache check)
  const promptAnalysis = useMemo(() => {
    if (!prompt.trim()) return null;
    return analyzeVideo3DPrompt({
      prompt,
      currentScene: scene,
      editExisting: Boolean(scene),
      hasUploadedModel: Boolean(uploadedGlbBase64),
    });
  }, [prompt, scene, uploadedGlbBase64]);

  const cachedMatchExists = useMemo(() => {
    if (!promptAnalysis) return false;
    return loadVideo3DCache().some((e) => e.cacheKey === promptAnalysis.cacheKey);
  }, [promptAnalysis, cacheCount]);

  const iframeSrcDoc = useMemo(() => {
    if (!scene) return '';
    return buildSandboxed3DVideoHtml({
      sceneCode: scene.code,
      width: dimensions.width,
      height: dimensions.height,
      quality,
      uploadedGlbBase64,
    });
  }, [scene, dimensions.width, dimensions.height, quality, uploadedGlbBase64]);

  const loadLocalPreset = useCallback((preset: Video3DSceneSpec) => {
    setErrorMsg(null);
    setErrorRetryable(false);
    setRecordError(null);
    setRenderedVideo(null);
    setSceneReady(false);
    setSceneStats(null);
    setScene({
      ...preset,
      id: `${preset.id}-${Date.now()}`,
      updatedAt: new Date().toISOString(),
      source: 'local-preset',
    });
    setInfoNotice(`Loaded local preset "${preset.title}" — 0 API credits used.`);
    setJobStatus('fallback');
  }, []);

  const handleApplyEditorCode = useCallback(() => {
    setEditorNotice(null);
    const safety = validateSceneCodeSafety(editorCode);
    if (!safety.ok) {
      setEditorNotice(`Blocked: ${safety.error || 'Unsafe scene code.'}`);
      return;
    }
    const base = sceneRef.current ?? LOCAL_FALLBACK_SCENES[0];
    setSceneReady(false);
    setSceneStats(null);
    setRenderedVideo(null);
    setErrorMsg(null);
    setScene({
      ...base,
      id: `local-edit-${Date.now()}`,
      title: base.title.endsWith('(edited)') ? base.title : `${base.title} (edited)`,
      code: editorCode,
      source: 'local-edit',
      updatedAt: new Date().toISOString(),
    });
    setEditorNotice('Applied local edit — 0 API credits used.');
    setJobStatus('fallback');
  }, [editorCode]);

  const handleSaveCurrentProject = useCallback(() => {
    if (!sceneRef.current) return;
    const item: Video3DSavedProject = {
      id: `proj-${sceneRef.current.id.slice(0, 24)}-${Date.now().toString(36)}`,
      scene: sceneRef.current,
      aspect,
      duration,
      quality,
      savedAt: new Date().toISOString(),
    };
    const next = saveVideo3DProject(item);
    setSavedProjects(next);
    setInfoNotice(`Saved "${sceneRef.current.title}" locally.`);
  }, [aspect, duration, quality]);

  const handleCancelGeneration = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    stopProgressTimer();
    activeJobLockRef.current = false;
    clearActiveJobSnapshot();
    setIsGenerating(false);
    setGenProgress(0);
    setStatusLabel(null);
    setJobStatus('cancelled');
    setInfoNotice('Generation cancelled. No further API requests were sent.');
  }, [stopProgressTimer]);

  const requestScene = useCallback(
    async (opts: {
      promptText: string;
      editExisting: boolean;
      fixError?: string;
      attemptNum?: number;
      forceRegenerate?: boolean;
    }) => {
      const cleanPrompt = opts.promptText.trim();
      if (!cleanPrompt && !opts.fixError) return;

      // Prevent duplicate concurrent active jobs
      if (activeJobLockRef.current) {
        setInfoNotice('A generation job is already running. Wait or press Cancel first.');
        return;
      }

      setErrorMsg(null);
      setErrorRetryable(false);
      setInfoNotice(null);
      setRecordError(null);
      setRenderedVideo(null);
      setJobStatus('analyzing');

      const analysis = analyzeVideo3DPrompt({
        prompt: cleanPrompt || lastPromptRef.current,
        currentScene: sceneRef.current,
        editExisting: opts.editExisting,
        hasUploadedModel: Boolean(uploadedGlbBase64),
      });

      // Avoid regenerating unchanged scenes unless explicitly requested
      if (!opts.fixError && !opts.forceRegenerate && analysis.isUnchangedFromCurrent) {
        setJobStatus('cached');
        setInfoNotice('Scene prompt is unchanged. Adjust your prompt or edit the scene code locally to save API credits.');
        return;
      }

      // Check local browser cache BEFORE hitting API
      if (!opts.fixError && !opts.forceRegenerate) {
        const cached = getCachedVideo3DScene(analysis.cacheKey);
        if (cached) {
          setScene({
            ...cached,
            id: `v3d-cache-${Date.now()}`,
            updatedAt: new Date().toISOString(),
            source: 'cache',
          });
          setSceneReady(false);
          setSceneStats(null);
          setPrompt('');
          setJobStatus('cached');
          setInfoNotice('Reused cached 3D scene — 0 API credits used.');
          setUsage((prev) => {
            const next = { ...prev, cacheHits: prev.cacheHits + 1 };
            saveVideo3DUsageStats(next);
            return next;
          });
          setCacheCount(loadVideo3DCache().length);
          return;
        }
      }

      // Enforce server-synced daily quota before making a network call
      const quotaCheck = canStartLocalRequest({
        stats: usage,
        localDailyLimit,
        serverQuota,
      });
      if (!quotaCheck.allowed) {
        setUsage((prev) => {
          const next = { ...prev, quotaBlocked: prev.quotaBlocked + 1, lastErrorCode: 'QUOTA_EXHAUSTED' as const };
          saveVideo3DUsageStats(next);
          return next;
        });
        setErrorMsg(quotaCheck.reason || 'Daily quota exhausted.');
        setErrorRetryable(false);
        setJobStatus('failed');
        return;
      }

      activeJobLockRef.current = true;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsGenerating(true);
      setGenProgress(12);
      setSceneReady(false);
      setSceneStats(null);
      setJobStatus('generating');
      lastPromptRef.current = cleanPrompt || lastPromptRef.current;

      saveActiveJobSnapshot({
        id: `job-${Date.now()}`,
        prompt: cleanPrompt || lastPromptRef.current,
        startedAt: new Date().toISOString(),
        mode: opts.fixError ? 'fix' : opts.editExisting ? 'edit' : 'generate',
        quality,
        aspect,
        duration,
      });
      setInterruptedJob(null);

      if (opts.fixError) {
        setStatusLabel(`Fixing scene error (attempt ${opts.attemptNum ?? 1}/${MAX_AUTO_FIX_RETRIES})...`);
      } else if (opts.editExisting && sceneRef.current) {
        setStatusLabel(`Updating scene (~${analysis.estimatedTokens.toLocaleString()} est. tokens)...`);
      } else {
        setStatusLabel(`Designing 3D scene (~${analysis.estimatedTokens.toLocaleString()} est. tokens)...`);
        retryCountRef.current = 0;
        setRetryAttempt(0);
      }

      stopProgressTimer();
      progressIntervalRef.current = window.setInterval(() => {
        setGenProgress((p) => (p >= 90 ? 90 : p + 6));
      }, 900);

      try {
        const res = await fetch(apiUrl('/api/video3d/generate'), {
          method: 'POST',
          credentials: 'include',
          signal: controller.signal,
          headers: crustAuthHeaders({
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          }),
          body: JSON.stringify({
            prompt: cleanPrompt || lastPromptRef.current,
            currentCode: opts.editExisting || opts.fixError ? sceneRef.current?.code : undefined,
            lastError: opts.fixError,
            hasUploadedModel: Boolean(uploadedGlbBase64),
            history: historyRef.current.slice(-6),
            forceRegenerate: Boolean(opts.forceRegenerate),
            quality,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          scene?: Video3DSceneSpec;
          cached?: boolean;
          tokenUsage?: Video3DTokenUsage;
          usage?: Video3DUsageStats;
          quota?: Video3DQuotaInfo;
          code?: string;
          retryable?: boolean;
          error?: string;
        };

        if (data.usage) {
          setUsage(data.usage);
          saveVideo3DUsageStats(data.usage);
        }
        if (data.quota) {
          setServerQuota(data.quota);
        }

        if (!res.ok || !data.scene) {
          if (data.code === 'QUOTA_EXHAUSTED') {
            setErrorMsg(data.error || "You've used all your free 3D video generation quota.");
            setErrorRetryable(false);
            setJobStatus('failed');
            return;
          }
          const classified = classifyVideo3DApiError(res.status, data.code, data.error);
          setErrorMsg(classified.message);
          setErrorRetryable(classified.retryable);
          setJobStatus(classified.useFallback ? 'fallback' : 'failed');
          if (classified.useFallback) {
            setFallbackActive(true);
            setFallbackReason(classified.message);
          }
          return;
        }

        setGenProgress(100);
        setFallbackActive(false);
        setFallbackReason(null);
        setScene(data.scene);

        if (!opts.fixError) {
          saveVideo3DCacheEntry(analysis.cacheKey, data.scene);
          setCacheCount(loadVideo3DCache().length);
          setHistory((prev) => [
            ...prev.slice(-8),
            { role: 'user', content: cleanPrompt },
            { role: 'assistant', content: data.scene!.summary },
          ]);
          setPrompt('');
        }

        if (data.cached) {
          setJobStatus('cached');
          setInfoNotice('Served from server cache — 0 extra API credits used.');
        } else {
          setJobStatus('completed');
          const tok = data.tokenUsage;
          if (tok && tok.totalTokens > 0) {
            setInfoNotice(
              `Generated using ${tok.totalTokens.toLocaleString()} tokens (${tok.source === 'provider' ? 'reported by API' : 'estimated'}).`
            );
          }
        }
        setStatusLabel(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          setJobStatus('cancelled');
          return;
        }
        const classified = classifyVideo3DApiError(0, null, err instanceof Error ? err.message : String(err));
        setErrorMsg(classified.message);
        setErrorRetryable(classified.retryable);
        setJobStatus('fallback');
        setFallbackActive(true);
        setFallbackReason(
          'Could not reach cloud 3D generation. Local presets, code editor, and preview remain active.'
        );
      } finally {
        stopProgressTimer();
        abortControllerRef.current = null;
        activeJobLockRef.current = false;
        clearActiveJobSnapshot();
        setIsGenerating(false);
        setStatusLabel(null);
      }
    },
    [aspect, authToken, duration, localDailyLimit, quality, serverQuota, stopProgressTimer, uploadedGlbBase64, usage]
  );

  // Listen for sandboxed iframe messages (READY, ERROR, PROGRESS, COMPLETE, CANCELLED)
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data;
      if (!data || typeof data !== 'object' || data.source !== 'vex-3d-frame') return;

      if (data.type === 'SCENE_READY') {
        setSceneReady(true);
        setErrorMsg(null);
        setSceneStats({
          meshCount: Number(data.meshCount) || 0,
          particleCount: Number(data.particleCount) || 0,
          hiddenSkipped: Number(data.hiddenSkipped) || 0,
          renderTier: typeof data.renderTier === 'string' ? data.renderTier : undefined,
        });
        retryCountRef.current = 0;
        setRetryAttempt(0);
        return;
      }

      if (data.type === 'GLB_WARNING') {
        setErrorMsg(String(data.message || 'Uploaded .glb could not be loaded.'));
        return;
      }

      if (data.type === 'SCENE_ERROR') {
        const errText = String(data.error || '3D scene runtime error.');
        setSceneReady(false);
        setIsRecording(false);
        const canAutoFix =
          retryCountRef.current < MAX_AUTO_FIX_RETRIES &&
          sceneRef.current &&
          sceneRef.current.source === 'cloud' &&
          !fallbackActive;

        if (canAutoFix) {
          const nextAttempt = retryCountRef.current + 1;
          retryCountRef.current = nextAttempt;
          setRetryAttempt(nextAttempt);
          void requestScene({
            promptText: lastPromptRef.current,
            editExisting: true,
            fixError: errText,
            attemptNum: nextAttempt,
          });
        } else {
          setJobStatus('failed');
          setErrorMsg(`Scene error: ${errText}. Open the local Code Editor to adjust it without consuming API credits.`);
          setErrorRetryable(false);
        }
        return;
      }

      if (data.type === 'RECORD_PROGRESS') {
        setRecordPercent(Number(data.percent) || 0);
        return;
      }

      if (data.type === 'RECORD_CANCELLED') {
        setIsRecording(false);
        setRecordPercent(0);
        setJobStatus('cancelled');
        setInfoNotice('Video recording cancelled.');
        return;
      }

      if (data.type === 'RECORD_ERROR') {
        setIsRecording(false);
        setJobStatus('failed');
        setRecordError(String(data.error || 'Video rendering failed.'));
        return;
      }

      if (data.type === 'RECORD_COMPLETE') {
        setIsRecording(false);
        setRecordPercent(100);
        setJobStatus('completed');
        const buf = data.buffer as ArrayBuffer | undefined;
        const sizeBytes = Number(data.sizeBytes) || (buf ? buf.byteLength : 0);
        if (!buf || sizeBytes <= 0) {
          setRecordError('Video export produced an empty file. Try Draft (480p) or 5 seconds and retry.');
          return;
        }
        const mimeType = String(data.mimeType || 'video/webm');
        const extension: 'mp4' | 'webm' =
          data.extension === 'mp4' || mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob([buf], { type: mimeType });
        if (blob.size <= 0) {
          setRecordError('Could not finalize the video file.');
          return;
        }
        const slug =
          (sceneRef.current?.title || 'vex-3d-video')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40) || 'vex-3d-video';
        setRenderedVideo({
          blob,
          mimeType,
          extension,
          sizeBytes: blob.size,
          durationSec: Number(data.durationSec) || duration,
          filename: `${slug}-${quality}.${extension}`,
          quality,
          width: dimensions.width,
          height: dimensions.height,
        });
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [dimensions.height, dimensions.width, duration, fallbackActive, quality, requestScene]);

  const handleStartRecord = () => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !sceneReady || isRecording) return;
    setRecordError(null);
    setRenderedVideo(null);
    setRecordPercent(0);
    setIsRecording(true);
    setJobStatus('rendering');
    win.postMessage({ type: 'START_RECORD', durationSec: duration }, '*');
  };

  const handleCancelRecord = () => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'CANCEL_RECORD' }, '*');
  };

  const handleGlbUpload = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    if (!file.name.toLowerCase().endsWith('.glb')) {
      setErrorMsg('Please choose a .glb 3D model file.');
      return;
    }
    if (file.size > MAX_GLB_BYTES) {
      setErrorMsg('Uploaded .glb model is too large (max 8 MB for mobile rendering).');
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      setUploadedGlbBase64(arrayBufferToBase64(buffer));
      setUploadedGlbName(file.name);
      setRenderedVideo(null);
    } catch {
      setErrorMsg('Could not read the .glb file.');
    }
  };

  const isProActive = Boolean(serverQuota?.isProActive);
  const effectiveQuota = serverQuota?.dailyLimitTokens ?? 100_000;
  const effectiveUsed = serverQuota?.tokensUsedToday ?? 0;
  const effectiveRemaining = Math.max(0, serverQuota?.tokensRemaining ?? effectiveQuota);
  const isQuotaExhausted = Boolean(
    serverQuota && (serverQuota.isExhausted || serverQuota.tokensRemaining <= 0)
  );
  const quotaPct = Math.min(100, Math.round((effectiveUsed / Math.max(1, effectiveQuota)) * 100));
  const proPricePhp = serverQuota?.proMonthlyPricePhp ?? 200;
  const nextResetDisplay = serverQuota?.nextResetDisplay || 'Tomorrow at 12:00 AM UTC+8';

  const aspectBoxClass =
    aspect === '9:16'
      ? 'aspect-[9/16] max-h-[54dvh] w-auto'
      : aspect === '1:1'
      ? 'aspect-square max-h-[54dvh] w-auto max-w-full'
      : 'aspect-video w-full max-w-4xl';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#141413] text-zinc-100 overflow-hidden">
      {/* Compact Top Bar (solid surface, zero backdrop-blur over WebGL) */}
      <div className="border-b border-zinc-800 bg-zinc-950 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-zinc-900 border border-zinc-700 flex items-center justify-center shrink-0">
            <Clapperboard className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-white truncate">
              {scene ? scene.title : '3D Video Studio'}
            </h1>
            <p className="text-[11px] text-zinc-400 truncate tabular-nums">
              {tierConfig.label} · {dimensions.width}×{dimensions.height} · {duration}s · {formatJobStatusLabel(jobStatus)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'dashboard' ? 'none' : 'dashboard'))}
            className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              activePanel === 'dashboard'
                ? 'bg-[#F5F4F0] text-[#141413] border-[#F5F4F0]'
                : isQuotaExhausted
                ? 'bg-[#D97757]/15 text-[#D97757] border-[#D97757]/50 hover:bg-[#D97757]/25'
                : 'bg-[#20201E] text-[#F5F4F0] border-[#3A3936] hover:border-[#4A4945]'
            }`}
            title="3D Video Generation Quota"
          >
            {isProActive ? (
              <Crown className="w-3.5 h-3.5 text-[#D97757]" />
            ) : (
              <Activity className="w-3.5 h-3.5" />
            )}
            <span className="tabular-nums">
              {effectiveRemaining.toLocaleString()}
              <span className="hidden sm:inline opacity-70">
                {' '}
                / {effectiveQuota.toLocaleString()}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'projects' ? 'none' : 'projects'))}
            className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              activePanel === 'projects'
                ? 'bg-white text-zinc-950 border-white'
                : 'bg-zinc-900 text-zinc-200 border-zinc-800 hover:border-zinc-600'
            }`}
            title="Saved Projects"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Projects</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'editor' ? 'none' : 'editor'))}
            className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
              activePanel === 'editor'
                ? 'bg-white text-zinc-950 border-white'
                : 'bg-zinc-900 text-zinc-200 border-zinc-800 hover:border-zinc-600'
            }`}
            title="Local Scene Editor"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Editor</span>
          </button>

          {scene && (
            <button
              type="button"
              disabled={!sceneReady || isGenerating}
              onClick={isRecording ? handleCancelRecord : handleStartRecord}
              className="min-h-[36px] px-3 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              {isRecording ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Cancel ({recordPercent}%)
                </>
              ) : (
                <>
                  <Clapperboard className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Export</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Panels: Usage Dashboard / Saved Projects / Local Code Editor */}
      {activePanel === 'dashboard' && (
        <div className="border-b border-[#343431] bg-[#1B1B19] px-3 sm:px-5 py-3 shrink-0">
          <div className="max-w-4xl mx-auto space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xs font-semibold text-[#F5F4F0]">
                    3D Video Generation Quota
                  </h2>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      isProActive
                        ? 'bg-[#D97757]/15 text-[#D97757] border border-[#D97757]/40'
                        : 'bg-[#30302E] text-[#A5A49F] border border-[#3A3936]'
                    }`}
                  >
                    {isProActive ? 'VEX Pro' : 'Free Plan'}
                  </span>
                </div>
                <p className="text-[11px] text-[#A5A49F] mt-0.5">
                  Resets daily at {nextResetDisplay}
                  {resetCountdown ? ` · ${resetCountdown}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    clearVideo3DCache();
                    setCacheCount(0);
                    setInfoNotice('Local scene cache cleared.');
                  }}
                  className="text-[11px] text-[#A5A49F] hover:text-[#F5F4F0] px-2 py-1 rounded-lg border border-[#3A3936] cursor-pointer"
                >
                  Clear cache ({cacheCount})
                </button>
                <button
                  type="button"
                  onClick={() => void refreshServerUsage()}
                  className="text-[11px] text-[#F5F4F0] px-2 py-1 rounded-lg border border-[#3A3936] hover:bg-[#30302E] cursor-pointer"
                >
                  Refresh
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-lg bg-[#141413] border border-[#343431] p-2.5">
                <p className="text-[10px] text-[#777670]">Remaining Today</p>
                <p className="font-semibold text-[#F5F4F0] tabular-nums">
                  {effectiveRemaining.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg bg-[#141413] border border-[#343431] p-2.5">
                <p className="text-[10px] text-[#777670]">Used Today</p>
                <p className="font-semibold text-[#F5F4F0] tabular-nums">
                  {effectiveUsed.toLocaleString()} / {effectiveQuota.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg bg-[#141413] border border-[#343431] p-2.5">
                <p className="text-[10px] text-[#777670]">Succeeded</p>
                <p className="font-semibold text-[#F5F4F0] tabular-nums">
                  {usage.successfulGenerations}
                </p>
              </div>
              <div className="rounded-lg bg-[#141413] border border-[#343431] p-2.5">
                <p className="text-[10px] text-[#777670]">Failed (0 Charged)</p>
                <p className="font-semibold text-[#A5A49F] tabular-nums">
                  {usage.failedGenerations}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-[#141413] overflow-hidden border border-[#343431]">
                <div
                  className={`h-full transition-all ${
                    isQuotaExhausted ? 'bg-[#D97757]' : 'bg-[#F5F4F0]'
                  }`}
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A5A49F]">
                <span>
                  {serverQuota?.accountScope === 'account'
                    ? 'Synced to your account · Enforced server-side'
                    : 'Sign in to sync your daily quota across devices'}
                </span>
                {!isProActive && (onOpenProPage || onOpenAuth) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser && onOpenAuth) onOpenAuth('signup');
                      else onOpenProPage?.();
                    }}
                    className="text-[#D97757] hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Crown className="w-3 h-3" />
                    Upgrade to VEX Pro (₱{proPricePhp} / month)
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {activePanel === 'projects' && (
        <div className="border-b border-zinc-800 bg-[#1B1B19] px-3 sm:px-5 py-3 shrink-0 max-h-[34dvh] overflow-y-auto">
          <div className="max-w-4xl mx-auto space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-white">Saved Projects & Local Presets</h2>
              {scene && (
                <button
                  type="button"
                  onClick={handleSaveCurrentProject}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-white text-zinc-950 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3 h-3" />
                  Save current
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {LOCAL_FALLBACK_SCENES.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => loadLocalPreset(preset)}
                  className="rounded-lg bg-zinc-950 border border-zinc-800 hover:border-zinc-600 p-2.5 text-left cursor-pointer"
                >
                  <p className="text-xs font-medium text-white truncate">{preset.title}</p>
                  <p className="text-[10px] text-zinc-500 mt-0.5">Local preset · 0 API cost</p>
                </button>
              ))}
            </div>

            {savedProjects.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {savedProjects.map((proj) => (
                  <div
                    key={proj.id}
                    className="rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setScene(proj.scene);
                        setAspect(proj.aspect);
                        setDuration(proj.duration);
                        setQuality(proj.quality);
                        setSceneReady(false);
                        setInfoNotice(`Loaded "${proj.scene.title}".`);
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <p className="text-xs font-medium text-white truncate">{proj.scene.title}</p>
                      <p className="text-[10px] text-zinc-500 tabular-nums">
                        {proj.aspect} · {proj.duration}s · {getRenderTierConfig(proj.quality).shortLabel}
                      </p>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${proj.scene.title}`}
                      onClick={() => setSavedProjects(deleteVideo3DProject(proj.id))}
                      className="text-zinc-500 hover:text-red-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activePanel === 'editor' && (
        <div className="border-b border-zinc-800 bg-[#1B1B19] px-3 sm:px-5 py-3 shrink-0">
          <div className="max-w-4xl mx-auto space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold text-white">Local 3D Scene Editor (0 API usage)</h2>
                <p className="text-[11px] text-zinc-400">
                  Edit the Three.js r{THREEJS_PINNED_VERSION} buildScene code directly and preview locally.
                </p>
              </div>
              <button
                type="button"
                onClick={handleApplyEditorCode}
                className="min-h-[32px] px-3 rounded-lg bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                Apply locally
              </button>
            </div>
            <textarea
              value={editorCode || LOCAL_FALLBACK_SCENES[0].code}
              onChange={(e) => setEditorCode(e.target.value)}
              spellCheck={false}
              className="w-full h-36 rounded-lg bg-zinc-950 border border-zinc-800 p-2.5 text-[11px] font-mono text-zinc-200 focus:outline-none focus:border-zinc-600"
            />
            {editorNotice && (
              <p className="text-[11px] text-zinc-300">{editorNotice}</p>
            )}
          </div>
        </div>
      )}

      {/* Main Unobstructed 3D Viewport */}
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-3 sm:p-4 overflow-auto touch-scroll gap-2.5">
        {interruptedJob && !isGenerating && (
          <div className="w-full max-w-4xl rounded-xl bg-zinc-900 border border-zinc-700 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-zinc-200 truncate">
              Interrupted job found: &ldquo;{interruptedJob.prompt}&rdquo;
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPrompt(interruptedJob.prompt);
                  clearActiveJobSnapshot();
                  setInterruptedJob(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-white text-zinc-950 font-semibold cursor-pointer"
              >
                Restore prompt
              </button>
              <button
                type="button"
                onClick={() => {
                  clearActiveJobSnapshot();
                  setInterruptedJob(null);
                }}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {fallbackActive && (
          <div className="w-full max-w-4xl rounded-xl bg-zinc-900 border border-zinc-700 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 text-zinc-200">
              <ShieldCheck className="w-4 h-4 shrink-0 text-white" />
              <span>
                {fallbackReason || 'Cloud rendering is temporarily unavailable. Local editor and presets remain active.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('projects')}
              className="px-2.5 py-1 rounded-lg border border-zinc-600 text-white hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              Local presets
            </button>
          </div>
        )}

        {isQuotaExhausted ? (
          <div
            role="region"
            aria-label="Daily Quota Exhausted"
            className="max-w-md w-full rounded-2xl border border-[#3A3936] bg-[#1B1B19] p-6 sm:p-7 text-center space-y-5 shadow-2xl"
          >
            <div className="w-14 h-14 rounded-2xl bg-[#D97757]/12 border border-[#D97757]/35 flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6 text-[#D97757]" aria-hidden="true" />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold tracking-tight text-[#F5F4F0]">
                {isProActive ? 'Pro Quota Reached' : 'Daily Quota Exhausted'}
              </h2>
              <p className="text-sm text-[#A5A49F] leading-relaxed">
                {isProActive
                  ? "You've reached your daily Pro 3D video generation quota."
                  : "You've used all your free 3D video generation quota."}
              </p>
            </div>

            {/* Counter & progress bar */}
            <div className="rounded-xl bg-[#141413] border border-[#343431] p-4 space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#777670]">
                  3D Video Quota
                </span>
                <span className="text-base font-bold text-[#F5F4F0] tabular-nums">
                  {effectiveRemaining.toLocaleString()} / {effectiveQuota.toLocaleString()}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#20201E] overflow-hidden border border-[#343431]">
                <div className="h-full w-full bg-[#D97757]" />
              </div>
              <div className="flex flex-col items-center gap-0.5 pt-1 text-xs text-[#A5A49F]">
                <span className="inline-flex items-center gap-1.5 text-[#F5F4F0] font-medium">
                  <Clock className="w-3.5 h-3.5 text-[#D97757]" aria-hidden="true" />
                  Your quota resets tomorrow.
                </span>
                <span className="text-[11px] text-[#777670] tabular-nums">
                  {nextResetDisplay}
                  {resetCountdown ? ` · ${resetCountdown}` : ''}
                </span>
              </div>
            </div>

            {/* Upgrade Section */}
            {!isProActive && (
              <div className="rounded-xl border border-[#D97757]/40 bg-[#20201E] p-4 text-left space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-[#F5F4F0]">Need more quota?</p>
                    <p className="text-xs text-[#A5A49F] leading-relaxed">
                      Upgrade to VEX Pro and unlock access to VEX Turbo!
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-[#D97757] tabular-nums whitespace-nowrap">
                      ₱{proPricePhp} / month
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser && onOpenAuth) {
                      onOpenAuth('signup');
                    } else {
                      onOpenProPage?.();
                    }
                  }}
                  className="w-full min-h-[44px] rounded-xl bg-[#D97757] hover:bg-[#C86A4B] text-[#141413] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Crown className="w-4 h-4" aria-hidden="true" />
                  <span>{currentUser ? 'Upgrade to VEX Pro' : 'Sign in to Upgrade'}</span>
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            <p className="text-[11px] text-[#777670]">
              Chat, coding, website generation, and Drive remain fully available.
            </p>
          </div>
        ) : scene ? (
          <div
            className={`${aspectBoxClass} rounded-2xl overflow-hidden border border-zinc-800 bg-black relative flex items-center justify-center shadow-2xl`}
          >
            {/* STRICT SANDBOX: allow-scripts ONLY (NO allow-same-origin) */}
            <iframe
              key={`${scene.id}-${aspect}-${quality}-${uploadedGlbName ?? 'none'}`}
              ref={iframeRef}
              srcDoc={iframeSrcDoc}
              title={`3D preview: ${scene.title}`}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              className="w-full h-full border-0 bg-[#141413]"
            />

            {!sceneReady && !errorMsg && (
              <div className="absolute inset-0 bg-[#141413]/90 flex flex-col items-center justify-center gap-2 text-xs text-zinc-300 pointer-events-none">
                <Loader2 className="w-5 h-5 animate-spin text-white" />
                <span>{statusLabel || 'Loading 3D preview...'}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-lg w-full rounded-2xl border border-zinc-800 bg-[#1B1B19] p-6 sm:p-7 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto">
              <Box className="w-7 h-7 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Create a 3D Video</h2>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                Preview in fast Draft (480p) before exporting Standard or High quality. Use local presets anytime with 0 API credits.
              </p>
              <p className="text-[11px] text-[#A5A49F] mt-2 tabular-nums">
                {isProActive ? 'VEX Pro' : 'Free Plan'} · {effectiveRemaining.toLocaleString()} / {effectiveQuota.toLocaleString()} quota remaining
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {STARTER_PROMPTS.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  disabled={isQuotaExhausted}
                  onClick={() => void requestScene({ promptText: starter, editExisting: false })}
                  className="min-h-[40px] px-4 rounded-xl border border-zinc-800 bg-zinc-950 hover:bg-zinc-900 text-xs text-zinc-200 hover:text-white cursor-pointer text-left disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {starter}
                </button>
              ))}
            </div>
            <div className="pt-2 border-t border-zinc-800 space-y-2">
              <p className="text-[11px] text-zinc-500">Zero-API local presets</p>
              <div className="grid grid-cols-3 gap-2">
                {LOCAL_FALLBACK_SCENES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => loadLocalPreset(preset)}
                    className="px-2 py-2 rounded-lg bg-zinc-950 border border-zinc-800 hover:border-zinc-600 text-[11px] text-zinc-300 hover:text-white cursor-pointer truncate"
                  >
                    {preset.title}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Active Job Progress / Notices / Errors / Download Bar */}
        {(isGenerating || statusLabel || infoNotice || errorMsg || recordError || renderedVideo || (sceneReady && sceneStats)) && (
          <div className="w-full max-w-4xl space-y-2">
            {isGenerating && (
              <div className="rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span className="truncate">{statusLabel || 'Generating scene...'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelGeneration}
                    className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-700 hover:border-zinc-500 text-[11px] text-white cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                </div>
                <div className="h-1 w-full rounded-full bg-zinc-950 overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-300"
                    style={{ width: `${genProgress}%` }}
                  />
                </div>
              </div>
            )}

            {infoNotice && !errorMsg && !isGenerating && (
              <div className="rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2 text-[11px] text-zinc-300 flex items-center justify-between gap-2">
                <span>{infoNotice}</span>
                <button
                  type="button"
                  onClick={() => setInfoNotice(null)}
                  className="text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {(errorMsg || recordError) && (
              <div className="rounded-xl bg-red-950/60 border border-red-900 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2 text-xs text-red-200 flex-1 min-w-[180px]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg || recordError}</span>
                </div>
                {(recordError || errorRetryable) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (recordError) {
                        handleStartRecord();
                      } else {
                        void requestScene({
                          promptText: lastPromptRef.current || prompt,
                          editExisting: Boolean(scene),
                        });
                      }
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry once
                  </button>
                )}
              </div>
            )}

            {renderedVideo && (
              <div className="rounded-xl bg-[#1B1B19] border border-zinc-700 p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {renderedVideo.filename}
                  </p>
                  <p className="text-[11px] text-zinc-400 tabular-nums">
                    {renderedVideo.extension.toUpperCase()} · {formatFileSize(renderedVideo.sizeBytes)} · {renderedVideo.durationSec}s · {renderedVideo.width}×{renderedVideo.height}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => triggerBlobDownload(renderedVideo.blob, renderedVideo.filename)}
                  className="min-h-[38px] px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download {renderedVideo.extension.toUpperCase()}
                </button>
              </div>
            )}

            {sceneReady && sceneStats && !isGenerating && !renderedVideo && (
              <p className="text-[11px] text-zinc-500 text-center tabular-nums">
                {scene?.source === 'local-preset'
                  ? 'Local preset'
                  : scene?.source === 'local-edit'
                  ? 'Local edit'
                  : scene?.source === 'cache'
                  ? 'Cached scene'
                  : 'Cloud scene'}{' '}
                · {sceneStats.meshCount} meshes · {sceneStats.particleCount} particles
                {sceneStats.hiddenSkipped ? ` · ${sceneStats.hiddenSkipped} hidden skipped` : ''}
                {retryAttempt > 0 ? ' · auto-fixed' : ''}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Bottom Control Dock */}
      <div className="border-t border-[#343431] bg-[#141413] px-3 sm:px-5 pt-2 pb-[max(12px,env(safe-area-inset-bottom,0px))] md:pb-3 shrink-0">
        <div className="max-w-4xl mx-auto space-y-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setControlsOpen((v) => !v)}
              className="text-[11px] font-medium text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              {controlsOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              {controlsOpen ? 'Hide options' : 'Show options'}
            </button>

            <div className="flex items-center gap-2">
              <input
                ref={glbInputRef}
                type="file"
                accept=".glb"
                className="hidden"
                onChange={(e) => void handleGlbUpload(e.target.files?.[0])}
              />
              {uploadedGlbName ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] text-zinc-200 max-w-[160px]">
                  <span className="truncate">{uploadedGlbName}</span>
                  <button
                    type="button"
                    aria-label="Remove GLB model"
                    onClick={() => {
                      setUploadedGlbName(null);
                      setUploadedGlbBase64(null);
                    }}
                    className="text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => glbInputRef.current?.click()}
                  className="text-[11px] text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  Upload .glb
                </button>
              )}
              {scene && (
                <>
                  <button
                    type="button"
                    onClick={handleSaveCurrentProject}
                    className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScene(null);
                      setHistory([]);
                      setRenderedVideo(null);
                      setErrorMsg(null);
                      setInfoNotice(null);
                      setJobStatus('idle');
                    }}
                    className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
                  >
                    New scene
                  </button>
                </>
              )}
            </div>
          </div>

          {controlsOpen && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                {/* Duration */}
                <div className="inline-flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
                  {([5, 10, 15] as Video3DDuration[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDuration(d)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer ${
                        duration === d ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {d}s
                    </button>
                  ))}
                </div>

                {/* Aspect */}
                <div className="inline-flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
                  {(['16:9', '9:16', '1:1'] as Video3DAspect[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setAspect(a)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer ${
                        aspect === a ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>

                {/* Optimized Rendering Tier */}
                <div className="inline-flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-lg p-0.5">
                  {(['draft', '720p', '1080p'] as Video3DQuality[]).map((q) => {
                    const cfg = getRenderTierConfig(q);
                    return (
                      <button
                        key={q}
                        type="button"
                        onClick={() => setQuality(q)}
                        title={cfg.description}
                        className={`px-2.5 py-1 rounded-md cursor-pointer ${
                          quality === q ? 'bg-white text-zinc-950 font-semibold' : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {cfg.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <span className="text-[10px] text-zinc-500 hidden sm:inline">
                {tierConfig.description}
              </span>
            </div>
          )}

          {/* Pre-flight Prompt Preview & Cost Estimate */}
          {promptAnalysis && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400 px-1">
              <span className="tabular-nums">
                {cachedMatchExists
                  ? 'Cached match found — 0 API credits will be used'
                  : `Complexity: ${promptAnalysis.complexity} · Est. ~${promptAnalysis.estimatedTokens.toLocaleString()} tokens`}
              </span>
              {promptAnalysis.warnings[0] && (
                <span className="text-zinc-300 truncate max-w-md">{promptAnalysis.warnings[0]}</span>
              )}
            </div>
          )}

          {/* Prompt / Follow-up edit input (disabled completely when quota is exhausted) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (isQuotaExhausted) return;
              void requestScene({
                promptText: prompt,
                editExisting: Boolean(scene),
              });
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              disabled={isQuotaExhausted}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                isQuotaExhausted
                  ? 'Daily quota exhausted — resets tomorrow at 12:00 AM UTC+8'
                  : scene
                  ? 'Follow-up edit (e.g. "make it red", "zoom closer")...'
                  : 'Describe your 3D video (e.g. "neon VEX logo spinning in space")...'
              }
              className="flex-1 min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-600 disabled:opacity-45 disabled:cursor-not-allowed"
            />
            {isGenerating ? (
              <button
                type="button"
                onClick={handleCancelGeneration}
                aria-label="Cancel generation"
                className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span className="hidden sm:inline">Cancel</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={isQuotaExhausted || !prompt.trim()}
                aria-label={isQuotaExhausted ? 'Daily quota exhausted' : scene ? 'Update 3D scene' : 'Generate 3D scene'}
                className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                {isQuotaExhausted ? <Lock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                <span className="hidden sm:inline">
                  {isQuotaExhausted ? 'Locked' : cachedMatchExists ? 'Load cached' : scene ? 'Update' : 'Create'}
                </span>
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
