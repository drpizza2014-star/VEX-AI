import crypto from 'node:crypto';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { validateSceneCodeSafety } from '../src/lib/video3dBuilder.ts';
import type {
  Video3DErrorCode,
  Video3DQuotaInfo,
  Video3DSceneSpec,
  Video3DTokenUsage,
  Video3DUsageStats,
} from '../src/types/video3d.ts';

interface StoredVideo3DUsage {
  totalRequests: number;
  successfulGenerations: number;
  failedGenerations: number;
  cacheHits: number;
  quotaBlocked: number;
  estimatedTokensUsed: number;
  dailyRequests: number;
  dailyResetDate: string;
  userDailyQuota: number;
  lastErrorCode: Video3DErrorCode | null;
  lastGenerationMs: number | null;
  lastTokenSource: 'provider' | 'estimated' | null;
}

interface ServerCacheRecord {
  scene: Video3DSceneSpec;
  tokens: Video3DTokenUsage;
  storedAt: number;
}

export interface RegisterVideo3DRoutesDeps {
  ai: GoogleGenAI;
  modelId: string;
  hasApiKey: () => boolean;
  checkRateLimit: (req: Request) => { allowed: boolean };
  dataDir: string;
  writeJsonAtomic: (filePath: string, data: unknown) => void;
  readJsonSafe: <T>(filePath: string, fallback: T) => T;
}

const REQUEST_TIMEOUT_MS = 45_000;
const MAX_SERVER_CACHE = 30;
const SERVER_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getHardDailyCap(): number {
  const raw = Number(process.env.VIDEO3D_DAILY_QUOTA || 25);
  if (!Number.isFinite(raw) || raw <= 0) return 25;
  return Math.max(1, Math.min(500, Math.round(raw)));
}

function sha256Short(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 20);
}

function normalizePrompt(prompt: string): string {
  return prompt.trim().toLowerCase().replace(/\s+/g, ' ');
}

function classifyProviderError(err: unknown): {
  status: number;
  code: Video3DErrorCode;
  message: string;
  retryable: boolean;
} {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Failed to generate 3D scene.');
  const lower = rawMsg.toLowerCase();

  if (lower.includes('video3d_timeout') || lower.includes('timed out') || lower.includes('timeout')) {
    return {
      status: 504,
      code: 'TIMEOUT',
      message: 'Cloud 3D scene generation timed out (45s limit). No automatic retry was triggered to avoid extra API usage.',
      retryable: true,
    };
  }
  if (
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('insufficient')
  ) {
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      message: 'Provider API quota is exhausted. Cloud generation is paused; local fallback presets and editing remain available.',
      retryable: false,
    };
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message: 'Provider rate limit reached. Wait briefly before trying again; automatic retries are paused.',
      retryable: true,
    };
  }
  if (lower.includes('api key') || lower.includes('unauthorized') || lower.includes('401') || lower.includes('403')) {
    return {
      status: 503,
      code: 'API_UNAVAILABLE',
      message: 'Cloud 3D generation credentials are unavailable or rejected. Local editor and presets remain active.',
      retryable: false,
    };
  }
  return {
    status: 500,
    code: 'UNKNOWN',
    message: rawMsg.slice(0, 320),
    retryable: true,
  };
}

function buildPublicUsage(store: StoredVideo3DUsage): Video3DUsageStats {
  return {
    totalRequests: store.totalRequests,
    successfulGenerations: store.successfulGenerations,
    failedGenerations: store.failedGenerations,
    cacheHits: store.cacheHits,
    quotaBlocked: store.quotaBlocked,
    estimatedTokensUsed: store.estimatedTokensUsed,
    dailyRequests: store.dailyRequests,
    dailyResetDate: store.dailyResetDate,
    lastErrorCode: store.lastErrorCode,
    lastGenerationMs: store.lastGenerationMs,
    lastTokenSource: store.lastTokenSource,
  };
}

function buildPublicQuota(store: StoredVideo3DUsage, apiConfigured: boolean): Video3DQuotaInfo {
  const hardDailyCap = getHardDailyCap();
  const effectiveQuota = Math.max(1, Math.min(hardDailyCap, store.userDailyQuota || hardDailyCap));
  const remaining = Math.max(0, effectiveQuota - store.dailyRequests);
  return {
    dailyQuota: effectiveQuota,
    hardDailyCap,
    dailyUsed: store.dailyRequests,
    remaining,
    apiConfigured,
    resetDate: store.dailyResetDate,
  };
}

export function registerVideo3DRoutes(app: Express, deps: RegisterVideo3DRoutesDeps): void {
  const usageFile = path.join(deps.dataDir, 'video3d-usage.json');
  const serverCache = new Map<string, ServerCacheRecord>();
  const inFlightKeys = new Map<string, number>();

  const loadStore = (): StoredVideo3DUsage => {
    const today = getUtcDateKey();
    const hardCap = getHardDailyCap();
    const fallback: StoredVideo3DUsage = {
      totalRequests: 0,
      successfulGenerations: 0,
      failedGenerations: 0,
      cacheHits: 0,
      quotaBlocked: 0,
      estimatedTokensUsed: 0,
      dailyRequests: 0,
      dailyResetDate: today,
      userDailyQuota: hardCap,
      lastErrorCode: null,
      lastGenerationMs: null,
      lastTokenSource: null,
    };
    const loaded = deps.readJsonSafe<Partial<StoredVideo3DUsage>>(usageFile, fallback);
    const merged: StoredVideo3DUsage = {
      ...fallback,
      ...(loaded && typeof loaded === 'object' ? loaded : {}),
    };
    if (merged.dailyResetDate !== today) {
      merged.dailyRequests = 0;
      merged.dailyResetDate = today;
    }
    merged.userDailyQuota = Math.max(1, Math.min(hardCap, Number(merged.userDailyQuota) || hardCap));
    return merged;
  };

  const persistStore = (store: StoredVideo3DUsage): void => {
    try {
      deps.writeJsonAtomic(usageFile, store);
    } catch (err) {
      console.error('[3D Video Usage Persist Error]', err);
    }
  };

  const getCached = (key: string): ServerCacheRecord | null => {
    const hit = serverCache.get(key);
    if (!hit) return null;
    if (Date.now() - hit.storedAt > SERVER_CACHE_TTL_MS) {
      serverCache.delete(key);
      return null;
    }
    return hit;
  };

  const setCached = (key: string, record: ServerCacheRecord): void => {
    if (serverCache.size >= MAX_SERVER_CACHE) {
      const oldestKey = serverCache.keys().next().value;
      if (oldestKey) serverCache.delete(oldestKey);
    }
    serverCache.set(key, record);
  };

  // Current usage stats and quota info
  app.get('/api/video3d/usage', (_req: Request, res: Response) => {
    const store = loadStore();
    res.json({
      usage: buildPublicUsage(store),
      quota: buildPublicQuota(store, deps.hasApiKey()),
      cacheSize: serverCache.size,
      activeJobs: inFlightKeys.size,
    });
  });

  // Update configurable daily quota cap (cannot exceed server hard cap)
  app.post('/api/video3d/quota', (req: Request, res: Response) => {
    const rawLimit = Number((req.body as { dailyQuota?: unknown })?.dailyQuota);
    if (!Number.isFinite(rawLimit) || rawLimit < 1) {
      res.status(400).json({ error: 'dailyQuota must be a positive number.' });
      return;
    }
    const hardCap = getHardDailyCap();
    const clamped = Math.max(1, Math.min(hardCap, Math.round(rawLimit)));
    const store = loadStore();
    store.userDailyQuota = clamped;
    persistStore(store);
    res.json({
      usage: buildPublicUsage(store),
      quota: buildPublicQuota(store, deps.hasApiKey()),
      clampedToServerCap: rawLimit > hardCap,
    });
  });

  // Generate, edit, or auto-fix a Three.js r170 scene with quota, cache, dedup, and honest usage accounting
  app.post('/api/video3d/generate', async (req: Request, res: Response) => {
    const startedAt = Date.now();
    const store = loadStore();

    const body = (req.body || {}) as {
      prompt?: unknown;
      currentCode?: unknown;
      lastError?: unknown;
      hasUploadedModel?: unknown;
      history?: unknown;
      forceRegenerate?: unknown;
      quality?: unknown;
    };

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2000) : '';
    const currentCode = typeof body.currentCode === 'string' ? body.currentCode.slice(0, 40_000) : '';
    const lastError = typeof body.lastError === 'string' ? body.lastError.trim().slice(0, 1200) : '';
    const hasUploadedModel = Boolean(body.hasUploadedModel);
    const forceRegenerate = Boolean(body.forceRegenerate);

    if (!prompt && !lastError) {
      res.status(400).json({ error: 'Enter a 3D video prompt first.' });
      return;
    }

    // Build deterministic dedup/cache key
    const normPrompt = normalizePrompt(prompt);
    const baseHash = currentCode ? sha256Short(currentCode.trim()) : 'new';
    const cacheKey = `v3d_${sha256Short(`${normPrompt}|${hasUploadedModel ? '1' : '0'}|${baseHash}`)}`;

    // Serve server-side cache hit before counting against API quota (unless forceRegenerate or fixing error)
    if (!forceRegenerate && !lastError) {
      const cached = getCached(cacheKey);
      if (cached) {
        store.cacheHits += 1;
        store.lastErrorCode = null;
        persistStore(store);
        res.json({
          scene: {
            ...cached.scene,
            id: `v3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            source: 'cache',
            cacheKey,
            updatedAt: new Date().toISOString(),
          },
          cached: true,
          tokenUsage: { promptTokens: 0, outputTokens: 0, totalTokens: 0, source: 'provider' },
          usage: buildPublicUsage(store),
          quota: buildPublicQuota(store, deps.hasApiKey()),
        });
        return;
      }
    }

    // Prevent duplicate concurrent identical API requests
    if (inFlightKeys.has(cacheKey)) {
      const startedMs = inFlightKeys.get(cacheKey)!;
      if (Date.now() - startedMs < REQUEST_TIMEOUT_MS + 5000) {
        res.status(409).json({
          code: 'DUPLICATE_IN_FLIGHT',
          retryable: false,
          error: 'An identical 3D scene generation is already running. Please wait or cancel it first.',
          usage: buildPublicUsage(store),
          quota: buildPublicQuota(store, deps.hasApiKey()),
        });
        return;
      }
      inFlightKeys.delete(cacheKey);
    }

    if (!deps.hasApiKey()) {
      store.failedGenerations += 1;
      store.lastErrorCode = 'API_UNAVAILABLE';
      persistStore(store);
      res.status(503).json({
        code: 'API_UNAVAILABLE',
        retryable: false,
        error: 'Cloud 3D generation is unavailable because GEMINI_API_KEY is not configured. Local fallback presets and scene editor remain active.',
        usage: buildPublicUsage(store),
        quota: buildPublicQuota(store, deps.hasApiKey()),
      });
      return;
    }

    // Check configurable server quota BEFORE calling provider API
    const quota = buildPublicQuota(store, true);
    if (quota.remaining <= 0) {
      store.quotaBlocked += 1;
      store.lastErrorCode = 'QUOTA_EXHAUSTED';
      persistStore(store);
      res.status(429).json({
        code: 'QUOTA_EXHAUSTED',
        retryable: false,
        error: `Daily 3D generation quota reached (${quota.dailyUsed}/${quota.dailyQuota}). Fallback mode and local editing remain available with 0 API usage.`,
        usage: buildPublicUsage(store),
        quota,
      });
      return;
    }

    // IP rate limit guard
    const ipRateCheck = deps.checkRateLimit(req);
    if (!ipRateCheck.allowed) {
      store.failedGenerations += 1;
      store.lastErrorCode = 'RATE_LIMIT';
      persistStore(store);
      res.status(429).json({
        code: 'RATE_LIMIT',
        retryable: true,
        error: 'Rate limit reached. Please wait a moment before sending another request.',
        usage: buildPublicUsage(store),
        quota: buildPublicQuota(store, true),
      });
      return;
    }

    // Reserve in-flight lock and count request
    inFlightKeys.set(cacheKey, Date.now());
    store.totalRequests += 1;
    store.dailyRequests += 1;
    persistStore(store);

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const historyBlock = rawHistory
      .map((item) => {
        const role = (item as { role?: unknown })?.role === 'assistant' ? 'Assistant' : 'User';
        const content =
          typeof (item as { content?: unknown })?.content === 'string'
            ? (item as { content: string }).content.slice(0, 300)
            : '';
        return content ? `${role}: ${content}` : '';
      })
      .filter(Boolean)
      .join('\n');

    const systemInstruction = `You are VEX AI 3D Video Studio — an expert Three.js r170 technical artist.
Generate pure JavaScript implementing a single function:
function buildScene({ THREE, scene, camera, renderer, RoomEnvironment, uploadedModel, isSoftwareGl }) {
  // Build scene using ONLY built-in Three.js geometries, procedural CanvasTexture, and uploadedModel (if non-null).
  return {
    update(elapsedSec, deltaSec) {
      // Animate STRICTLY by elapsedSec so speed is identical on every device.
    },
    dispose() {
      // Optional cleanup
    }
  };
}

QUALITY & CINEMATICS:
- Fill in missing creative details from short prompts: cinematic 3-point lighting (warm DirectionalLight key + cool HemisphereLight fill + colored rim PointLight/DirectionalLight), matching scene.background + scene.fog (FogExp2), subtle procedural glow rings / starfield / stage grounding.
- Build composite 3–12 part procedural models inside THREE.Group (with varied roughness/metalness, ExtrudeGeometry bevels, LatheGeometry, TubeGeometry, TorusGeometry, CanvasTexture for text/logos like "VEX"). Never make just a single bare cube or sphere.
- Add smooth, cinematic camera orbit/dolly movement driven by elapsedSec (keeping the hero subject framed in the center).
- If uploadedModel is non-null, add it to the scene, keep it centered on stage, light it cinematically, and animate it/the camera around it.
- Note: scene.environment is ALREADY populated with RoomEnvironment by the host runner. Do NOT call fetch(), XMLHttpRequest, WebSocket, localStorage, document.cookie, or load any external URL/image/font/model!
- Do NOT create WebGLRenderer, do NOT call requestAnimationFrame, and do NOT call renderer.render(). The host handles the loop and MediaRecorder export.

MOBILE SAFETY LIMITS & PERFORMANCE:
- Keep total meshes <= 160 and particle count <= 2000 (use THREE.Points or THREE.InstancedMesh with low segment counts).
- Never create invisible/unused helper meshes; mark static objects with frustumCulled = true.
- Never use while(true) or for(;;) loops.
- When creating text/logo textures, draw cleanly on an offscreen document.createElement('canvas') and set tex.colorSpace = THREE.SRGBColorSpace.
- Always use standard Three.js r170 APIs (no deprecated Geometry class, no EffectComposer imports).
- Use ONLY standard ES JS (no TypeScript annotations, no import/export statements).

EDITING & FIXING:
- If existing scene code is provided, MODIFY that same scene according to the follow-up instruction (e.g. "make it red", "zoom closer", "slower spin") instead of throwing it away.
- If a runtime error is provided, fix the exact error and return the complete corrected buildScene code.

OUTPUT STRICTLY valid JSON inside a \`\`\`json ... \`\`\` block:
{
  "title": "Short title (3-6 words)",
  "summary": "1 sentence describing the scene, lighting, and camera motion",
  "code": "function buildScene({ THREE, scene, camera, renderer, RoomEnvironment, uploadedModel, isSoftwareGl }) { ... }"
}`;

    const userSections: string[] = [];
    if (historyBlock) userSections.push(`Recent edits:\n${historyBlock}`);
    if (hasUploadedModel) {
      userSections.push('A user .glb model is uploaded and available as ctx.uploadedModel (already normalized and centered).');
    }
    if (currentCode) {
      userSections.push(`EXISTING SCENE CODE (edit this scene, preserve what already works):\n${currentCode}`);
    }
    if (lastError) {
      userSections.push(`FIX THIS RUNTIME ERROR:\n${lastError}\nOriginal user goal: ${prompt}`);
    } else {
      userSections.push(`User request: ${prompt}`);
    }

    let timeoutTimer: NodeJS.Timeout | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutTimer = setTimeout(() => {
          reject(new Error('video3d_timeout'));
        }, REQUEST_TIMEOUT_MS);
      });

      const aiPromise = deps.ai.models.generateContent({
        model: deps.modelId,
        contents: [
          { role: 'user', parts: [{ text: systemInstruction }, { text: userSections.join('\n\n') }] },
        ],
        config: { temperature: lastError ? 0.2 : 0.65, maxOutputTokens: 6144 },
      });

      const aiRes = await Promise.race([aiPromise, timeoutPromise]);
      if (timeoutTimer) clearTimeout(timeoutTimer);

      const rawText = aiRes.text?.trim() ?? '';
      const meta = (aiRes as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } }).usageMetadata;
      const hasProviderTokens = typeof meta?.totalTokenCount === 'number' && meta.totalTokenCount > 0;
      const tokenUsage: Video3DTokenUsage = hasProviderTokens
        ? {
            promptTokens: Number(meta?.promptTokenCount) || 0,
            outputTokens: Number(meta?.candidatesTokenCount) || 0,
            totalTokens: Number(meta?.totalTokenCount) || 0,
            source: 'provider',
          }
        : {
            promptTokens: Math.ceil((systemInstruction.length + userSections.join('\n').length) / 4),
            outputTokens: Math.ceil(rawText.length / 4),
            totalTokens: Math.ceil((systemInstruction.length + userSections.join('\n').length + rawText.length) / 4),
            source: 'estimated',
          };

      const jsonMatch =
        rawText.match(/```json\s*([\s\S]*?)\s*```/i) || rawText.match(/```\s*([\s\S]*?)\s*```/i);

      let parsed: { title?: unknown; summary?: unknown; code?: unknown } | null = null;
      try {
        parsed = JSON.parse((jsonMatch ? jsonMatch[1] : rawText).trim());
      } catch {
        store.failedGenerations += 1;
        store.estimatedTokensUsed += tokenUsage.totalTokens;
        store.lastErrorCode = 'INVALID_RESPONSE';
        store.lastTokenSource = tokenUsage.source;
        persistStore(store);
        res.status(502).json({
          code: 'INVALID_RESPONSE',
          retryable: true,
          error: 'The AI returned an unreadable 3D scene format. Please retry or use a local preset.',
          tokenUsage,
          usage: buildPublicUsage(store),
          quota: buildPublicQuota(store, true),
        });
        return;
      }

      const code = typeof parsed?.code === 'string' ? parsed.code.trim() : '';
      const safety = validateSceneCodeSafety(code);
      if (!safety.ok) {
        store.failedGenerations += 1;
        store.estimatedTokensUsed += tokenUsage.totalTokens;
        store.lastErrorCode = 'SAFETY_BLOCKED';
        store.lastTokenSource = tokenUsage.source;
        persistStore(store);
        res.status(422).json({
          code: 'SAFETY_BLOCKED',
          retryable: false,
          error: safety.error || 'Generated 3D scene failed safety validation.',
          tokenUsage,
          usage: buildPublicUsage(store),
          quota: buildPublicQuota(store, true),
        });
        return;
      }

      const sceneSpec: Video3DSceneSpec = {
        id: `v3d-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title:
          typeof parsed?.title === 'string' && parsed.title.trim()
            ? parsed.title.trim().slice(0, 60)
            : prompt.slice(0, 40) || '3D Scene',
        summary:
          typeof parsed?.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim().slice(0, 220)
            : 'Procedural Three.js scene with cinematic lighting and elapsed-time animation.',
        code,
        prompt,
        updatedAt: new Date().toISOString(),
        source: 'cloud',
        cacheKey,
      };

      const elapsedMs = Date.now() - startedAt;
      store.successfulGenerations += 1;
      store.estimatedTokensUsed += tokenUsage.totalTokens;
      store.lastErrorCode = null;
      store.lastGenerationMs = elapsedMs;
      store.lastTokenSource = tokenUsage.source;
      persistStore(store);

      if (!lastError) {
        setCached(cacheKey, { scene: sceneSpec, tokens: tokenUsage, storedAt: Date.now() });
      }

      res.json({
        scene: sceneSpec,
        cached: false,
        tokenUsage,
        usage: buildPublicUsage(store),
        quota: buildPublicQuota(store, true),
      });
    } catch (err) {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      const classified = classifyProviderError(err);
      store.failedGenerations += 1;
      store.lastErrorCode = classified.code;
      persistStore(store);
      console.error('[3D Video Generate Error]', classified.code, err);
      res.status(classified.status).json({
        code: classified.code,
        retryable: classified.retryable,
        error: classified.message,
        usage: buildPublicUsage(store),
        quota: buildPublicQuota(store, deps.hasApiKey()),
      });
    } finally {
      inFlightKeys.delete(cacheKey);
    }
  });
}
