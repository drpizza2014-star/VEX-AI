import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  MonitorSmartphone,
  Pencil,
  RefreshCw,
  Shapes,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';
import type {
  AuthUser,
  ImageAspectRatio,
  ImageGeneratorCategory,
  TokenBalanceInfo,
} from '../types/crust.ts';

interface GeneratedGalleryItem {
  id: string;
  imageUrl: string;
  prompt: string;
  category: ImageGeneratorCategory;
  aspectRatio: ImageAspectRatio;
  createdAt: string;
}

interface ImageGeneratorViewProps {
  currentUser: AuthUser | null;
  authToken?: string | null;
  tokenBalance?: TokenBalanceInfo | null;
  initialHistoryImages?: Array<{
    id: string;
    imageUrl: string;
    prompt: string;
    timestamp: string;
  }>;
  onUserUpdated?: (user: AuthUser) => void;
  onBalanceUpdated?: (balance: TokenBalanceInfo) => void;
  onOpenAuth: (mode?: 'signup' | 'login') => void;
}

const CATEGORIES: Array<{
  id: ImageGeneratorCategory;
  label: string;
  icon: typeof ImageIcon;
  defaultRatio: ImageAspectRatio;
  samplePrompt: string;
}> = [
  {
    id: 'simple',
    label: 'Simple Image',
    icon: ImageIcon,
    defaultRatio: '1:1',
    samplePrompt: 'A minimalist matte-black workspace desk with warm rim lighting',
  },
  {
    id: 'logo',
    label: 'Logo',
    icon: Sparkles,
    defaultRatio: '1:1',
    samplePrompt: 'Sleek geometric monochrome emblem for a tech brand named VEX',
  },
  {
    id: 'wallpaper',
    label: 'Wallpaper',
    icon: MonitorSmartphone,
    defaultRatio: '9:16',
    samplePrompt: 'Futuristic dark obsidian abstract waves with subtle silver glow',
  },
  {
    id: 'icon',
    label: 'Icon',
    icon: Shapes,
    defaultRatio: '1:1',
    samplePrompt: 'Clean minimalist rocket badge app icon on pure dark slate background',
  },
  {
    id: 'illustration',
    label: 'Illustration',
    icon: Layers,
    defaultRatio: '4:3',
    samplePrompt: 'Editorial futuristic city skyline at dusk in crisp high-contrast ink style',
  },
];

const ASPECT_RATIOS: Array<{ id: ImageAspectRatio; label: string }> = [
  { id: '1:1', label: '1:1' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' },
];

function slugifyPrompt(prompt: string): string {
  return (
    prompt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 42) || 'vex-ai-image'
  );
}

async function downloadConvertedImage(
  imageUrl: string,
  format: 'png' | 'jpg',
  prompt: string
): Promise<void> {
  const resolved = apiUrl(imageUrl);
  const res = await fetch(resolved, { credentials: 'include' });
  if (!res.ok) {
    throw new Error(`Could not fetch image (${res.status}).`);
  }
  const sourceBlob = await res.blob();
  const safeName = `${slugifyPrompt(prompt)}.${format}`;

  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image for export.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1024;
    canvas.height = img.naturalHeight || 1024;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas export unavailable.');
    }

    if (format === 'jpg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0);

    const targetMime = format === 'jpg' ? 'image/jpeg' : 'image/png';
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, 0.94)
    );
    if (!outBlob) {
      throw new Error('Could not encode image file.');
    }

    const downloadUrl = URL.createObjectURL(outBlob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function ImageGeneratorView({
  currentUser,
  authToken = null,
  tokenBalance,
  initialHistoryImages = [],
  onUserUpdated,
  onBalanceUpdated,
  onOpenAuth,
}: ImageGeneratorViewProps) {
  const [prompt, setPrompt] = useState('');
  const [category, setCategory] = useState<ImageGeneratorCategory>('simple');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [isGenerating, setIsGenerating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [studioImages, setStudioImages] = useState<GeneratedGalleryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fullscreenItem, setFullscreenItem] = useState<GeneratedGalleryItem | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<'png' | 'jpg' | null>(null);
  const [downloadSuccessFormat, setDownloadSuccessFormat] = useState<'png' | 'jpg' | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);

  const gallery = useMemo(() => {
    const merged: GeneratedGalleryItem[] = [...studioImages];
    const seenUrls = new Set(merged.map((item) => item.imageUrl));
    for (const hist of initialHistoryImages) {
      if (!hist.imageUrl || seenUrls.has(hist.imageUrl)) continue;
      seenUrls.add(hist.imageUrl);
      merged.push({
        id: hist.id,
        imageUrl: hist.imageUrl,
        prompt: hist.prompt || 'Generated image',
        category: 'simple',
        aspectRatio: '1:1',
        createdAt: hist.timestamp || 'Earlier',
      });
    }
    return merged;
  }, [studioImages, initialHistoryImages]);

  const activeItem = useMemo(() => {
    if (gallery.length === 0) return null;
    if (selectedId) {
      const match = gallery.find((item) => item.id === selectedId);
      if (match) return match;
    }
    return gallery[0];
  }, [gallery, selectedId]);

  useEffect(() => {
    if (!isGenerating) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isGenerating]);

  useEffect(() => {
    if (!fullscreenItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreenItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenItem]);

  useEffect(() => {
    if (!downloadSuccessFormat) return;
    const t = window.setTimeout(() => setDownloadSuccessFormat(null), 2200);
    return () => window.clearTimeout(t);
  }, [downloadSuccessFormat]);

  const runGeneration = async (
    targetPrompt: string,
    targetCategory: ImageGeneratorCategory,
    targetRatio: ImageAspectRatio,
    skipAmbiguityCheck = true
  ) => {
    const cleanPrompt = targetPrompt.trim();
    if (!cleanPrompt) {
      setErrorMsg('Enter a prompt describing the image you want to create.');
      promptInputRef.current?.focus();
      return;
    }
    if (!currentUser) {
      onOpenAuth('signup');
      return;
    }
    if (isGenerating) return;

    setIsGenerating(true);
    setErrorMsg(null);
    setDownloadError(null);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 65_000);

    try {
      const response = await fetch(apiUrl('/api/chat/image'), {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...crustAuthHeaders(authToken ? { Authorization: `Bearer ${authToken}` } : undefined),
        },
        body: JSON.stringify({
          prompt: cleanPrompt,
          category: targetCategory,
          aspectRatio: targetRatio,
          skipAmbiguityCheck,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
        imageUrl?: string;
        prompt?: string;
        clarification?: string;
        needsClarification?: boolean;
        balance?: TokenBalanceInfo;
        user?: AuthUser;
      };

      if (data.balance) {
        onBalanceUpdated?.(data.balance);
      }
      if (data.user) {
        onUserUpdated?.(data.user);
      }

      if (!response.ok) {
        const logPayload = {
          status: response.status,
          code: data.code || null,
          body: data.error || null,
        };
        if (response.status >= 400 && response.status < 500) {
          console.warn('[VEX AI Image Studio Notice]', logPayload);
        } else {
          console.error('[VEX AI Image Studio Error]', logPayload);
        }
        if (data.code === 'IMAGE_GENERATION_DISABLED') {
          setErrorMsg(
            'Image generation is currently disabled on the server. Enable IMAGE_GENERATION_ENABLED=true and configure a billing-enabled Gemini API key in Settings > Secrets to generate images.'
          );
          return;
        }
        if (response.status === 403) {
          setErrorMsg(
            data.error ||
              "VEX AI can't access Gemini right now. Check your API key, its restrictions, and your region."
          );
          return;
        }
        if (response.status === 401) {
          setErrorMsg(
            data.error ||
              'VEX AI could not authenticate with Gemini (HTTP 401). Check your API key in Settings > Secrets.'
          );
          return;
        }
        if (response.status === 404) {
          setErrorMsg(
            data.error ||
              'The configured Gemini image model was not found (HTTP 404). Verify the model ID.'
          );
          return;
        }
        if (response.status === 429) {
          setErrorMsg(
            data.error ||
              (data.code === 'GEMINI_PAID_TIER_REQUIRED'
                ? 'Image generation requires a paid Gemini API key (Free Tier limit is 0 requests/day). Select a billing-enabled Gemini API key in Settings > Secrets.'
                : 'VEX AI hit the Gemini API rate limit or quota (HTTP 429). Wait a moment and try again.')
          );
          return;
        }
        setErrorMsg(
          data.error || `Image generation failed (${response.status}). Please try adjusting your prompt.`
        );
        return;
      }

      if (data.needsClarification && data.clarification) {
        setErrorMsg(data.clarification);
        return;
      }

      if (!data.imageUrl) {
        setErrorMsg('No image was returned by the server. Please try rephrasing your prompt.');
        return;
      }

      const created: GeneratedGalleryItem = {
        id: `studio-${Date.now()}`,
        imageUrl: data.imageUrl,
        prompt: data.prompt || cleanPrompt,
        category: targetCategory,
        aspectRatio: targetRatio,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setStudioImages((prev) => [created, ...prev]);
      setSelectedId(created.id);
    } catch (err: unknown) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      setErrorMsg(
        isAbort
          ? 'Image generation timed out after 65 seconds. Please try a simpler prompt.'
          : 'Network error while generating the image. Check your connection and try again.'
      );
    } finally {
      window.clearTimeout(timeoutId);
      setIsGenerating(false);
    }
  };

  const handleSaveAs = async (item: GeneratedGalleryItem, format: 'png' | 'jpg') => {
    if (downloadingFormat) return;
    setDownloadingFormat(format);
    setDownloadError(null);
    setDownloadSuccessFormat(null);
    try {
      await downloadConvertedImage(item.imageUrl, format, item.prompt);
      setDownloadSuccessFormat(format);
    } catch (err: unknown) {
      setDownloadError(
        err instanceof Error ? err.message : `Could not save as ${format.toUpperCase()}.`
      );
    } finally {
      setDownloadingFormat(null);
    }
  };

  const handleEditPrompt = (item: GeneratedGalleryItem) => {
    setPrompt(item.prompt);
    setCategory(item.category);
    setAspectRatio(item.aspectRatio);
    setFullscreenItem(null);
    window.setTimeout(() => {
      promptInputRef.current?.focus();
      promptInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const activeCategoryMeta = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  return (
    <main className="app-container pt-4 pb-28 md:pb-14 space-y-5">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
          <ImageIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>IMAGE GENERATOR</span>
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-950 dark:text-white">
          Create images with VEX AI
        </h1>
        <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-[60ch]">
          Generate simple images, logos, wallpapers, icons, and illustrations from text prompts and save them directly to your device as PNG or JPG.
        </p>
      </div>

      {/* Auth Gate for Signed-out Users */}
      {!currentUser && (
        <div className="content-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#111113] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-zinc-950 dark:text-white">
              Sign in to use Image Generator
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Create a free account to generate and save images to your device.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuth('signup')}
            className="min-h-[48px] px-4 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Sign in / Sign up</span>
          </button>
        </div>
      )}

      {/* Generator Composer Card */}
      <section
        aria-label="Image prompt composer"
        className="content-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-4 sm:p-5 space-y-4"
      >
        {/* Image Style / Type Presets */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400">
            Image Type
          </span>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map(({ id, label, icon: Icon, defaultRatio }) => {
              const selected = category === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setCategory(id);
                    setAspectRatio(defaultRatio);
                  }}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    selected
                      ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Prompt Input */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="vex-image-prompt-input"
              className="text-xs font-semibold uppercase tracking-[0.06em] text-zinc-500 dark:text-zinc-400"
            >
              Prompt
            </label>
            <button
              type="button"
              onClick={() => setPrompt(activeCategoryMeta.samplePrompt)}
              className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              Try {activeCategoryMeta.label.toLowerCase()} example
            </button>
          </div>

          <textarea
            ref={promptInputRef}
            id="vex-image-prompt-input"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={`Describe your ${activeCategoryMeta.label.toLowerCase()} in detail...`}
            className="w-full min-h-[104px] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090B] px-4 py-3 text-base text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-400 dark:focus:ring-zinc-600 resize-y"
          />
        </div>

        {/* Aspect Ratio + Generate CTA */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Aspect ratio">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mr-1">
              Size:
            </span>
            {ASPECT_RATIOS.map((ratio) => {
              const selected = aspectRatio === ratio.id;
              return (
                <button
                  key={ratio.id}
                  type="button"
                  onClick={() => setAspectRatio(ratio.id)}
                  className={`min-h-[40px] min-w-[48px] px-2.5 rounded-lg border text-xs font-mono font-medium cursor-pointer transition-colors ${
                    selected
                      ? 'border-zinc-950 bg-zinc-950 text-white dark:border-white dark:bg-white dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  {ratio.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void runGeneration(prompt, category, aspectRatio, true)}
            className="w-full sm:w-auto min-h-[52px] px-6 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 hover:opacity-90 text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-opacity shrink-0"
          >
            {isGenerating ? (
              <Loader2 className="w-5 h-5 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{isGenerating ? `Generating (${elapsedSeconds}s)...` : 'Generate Image'}</span>
          </button>
        </div>

        {/* Helpful Quota / Token summary if signed in */}
        {currentUser && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
            <span>
              Daily images:{' '}
              <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                {currentUser.imageQuota
                  ? `${currentUser.imageQuota.remainingToday} / ${currentUser.imageQuota.limitPerDay} left`
                  : 'Ready'}
              </strong>
            </span>
            {tokenBalance && (
              <span>
                Balance:{' '}
                <strong className="font-mono text-zinc-800 dark:text-zinc-200">
                  {tokenBalance.totalRemaining.toLocaleString()} tokens
                </strong>
              </span>
            )}
          </div>
        )}
      </section>

      {/* Error Display */}
      {errorMsg && (
        <div
          role="alert"
          className="content-surface rounded-2xl border border-red-500/35 bg-red-500/10 p-4 flex items-start justify-between gap-3 text-sm text-red-700 dark:text-red-300"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed break-words">{errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center shrink-0 hover:bg-red-500/15 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Loading Skeleton Card while Generating */}
      {isGenerating && (
        <section
          aria-live="polite"
          aria-label="Generating image"
          className="content-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#111113] p-6 sm:p-8 flex flex-col items-center justify-center text-center gap-4 min-h-[260px]"
        >
          <div className="w-14 h-14 rounded-2xl bg-zinc-200 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 flex items-center justify-center">
            <Loader2 className="w-7 h-7 animate-spin text-zinc-900 dark:text-white" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className="text-base font-semibold text-zinc-950 dark:text-white">
              Generating your {activeCategoryMeta.label.toLowerCase()}...
            </p>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
              {aspectRatio} aspect ratio · {elapsedSeconds}s elapsed
            </p>
          </div>
        </section>
      )}

      {/* Active Result Preview + Export Controls */}
      {activeItem && !isGenerating && (
        <section
          aria-label="Generated image result"
          className="content-surface rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="uppercase font-semibold tracking-[0.05em]">
                  {activeItem.category}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{activeItem.aspectRatio}</span>
                <span aria-hidden="true">·</span>
                <span>{activeItem.createdAt}</span>
              </div>
              <p className="text-sm font-medium text-zinc-950 dark:text-white break-words">
                {activeItem.prompt}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setFullscreenItem(activeItem)}
              aria-label="Open fullscreen preview"
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#18181B] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-semibold text-zinc-900 dark:text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Fullscreen</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFullscreenItem(activeItem)}
            className="block w-full overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-[#09090B] cursor-zoom-in"
          >
            <img
              src={apiUrl(activeItem.imageUrl)}
              alt={activeItem.prompt}
              className="w-full max-h-[480px] object-contain mx-auto block"
            />
          </button>

          {/* Actions: Save PNG, Save JPG, Regenerate, Edit Prompt */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingFormat !== null}
              onClick={() => void handleSaveAs(activeItem, 'png')}
              className="min-h-[48px] px-4 rounded-xl bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 hover:opacity-90 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {downloadingFormat === 'png' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>Download PNG</span>
            </button>

            <button
              type="button"
              disabled={downloadingFormat !== null}
              onClick={() => void handleSaveAs(activeItem, 'jpg')}
              className="min-h-[48px] px-4 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-[#18181B] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-950 dark:text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {downloadingFormat === 'jpg' ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>Download JPG</span>
            </button>

            <button
              type="button"
              disabled={isGenerating}
              onClick={() =>
                void runGeneration(activeItem.prompt, activeItem.category, activeItem.aspectRatio, true)
              }
              className="min-h-[48px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0D0F] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Regenerate</span>
            </button>

            <button
              type="button"
              onClick={() => handleEditPrompt(activeItem)}
              className="min-h-[48px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0D0F] hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Edit Prompt</span>
            </button>
          </div>

          {downloadSuccessFormat && (
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Saved to your device as {downloadSuccessFormat.toUpperCase()}.</span>
            </p>
          )}

          {downloadError && (
            <p className="text-xs font-medium text-red-700 dark:text-red-400">{downloadError}</p>
          )}
        </section>
      )}

      {/* Recent Generated Images Strip */}
      {gallery.length > 1 && (
        <section aria-label="Recent generated images" className="space-y-3">
          <h2 className="px-1 text-xs font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
            Recent Images ({gallery.length})
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {gallery.map((item) => {
              const isSelected = activeItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`rounded-xl border overflow-hidden text-left cursor-pointer transition-all ${
                    isSelected
                      ? 'border-zinc-950 dark:border-white ring-1 ring-zinc-950 dark:ring-white'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                  }`}
                >
                  <img
                    src={apiUrl(item.imageUrl)}
                    alt={item.prompt}
                    className="w-full aspect-square object-cover bg-zinc-100 dark:bg-[#09090B]"
                  />
                  <div className="p-2 bg-white dark:bg-[#111113]">
                    <p className="text-xs text-zinc-900 dark:text-zinc-100 truncate">
                      {item.prompt}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Fullscreen Preview Lightbox */}
      {fullscreenItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen image preview"
          onClick={() => setFullscreenItem(null)}
          className="fixed inset-0 z-50 bg-black/95 flex flex-col justify-between p-4 safe-top safe-bottom"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-3 text-white"
          >
            <p className="text-sm font-medium truncate max-w-[75vw]">{fullscreenItem.prompt}</p>
            <button
              type="button"
              onClick={() => setFullscreenItem(null)}
              aria-label="Close fullscreen preview"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex-1 min-h-0 flex items-center justify-center py-3"
          >
            <img
              src={apiUrl(fullscreenItem.imageUrl)}
              alt={fullscreenItem.prompt}
              className="max-w-full max-h-full object-contain rounded-xl"
            />
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-wrap items-center justify-center gap-2.5"
          >
            <button
              type="button"
              onClick={() => void handleSaveAs(fullscreenItem, 'png')}
              className="min-h-[48px] px-5 rounded-xl bg-white text-zinc-950 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Save PNG</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAs(fullscreenItem, 'jpg')}
              className="min-h-[48px] px-5 rounded-xl border border-zinc-700 bg-zinc-900 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Save JPG</span>
            </button>
            <button
              type="button"
              onClick={() => handleEditPrompt(fullscreenItem)}
              className="min-h-[48px] px-5 rounded-xl border border-zinc-700 bg-zinc-900 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <Pencil className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Edit Prompt</span>
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
