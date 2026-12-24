import type {
  Video3DActiveJobSnapshot,
  Video3DCacheEntry,
  Video3DErrorCode,
  Video3DPromptAnalysis,
  Video3DQuotaInfo,
  Video3DSavedProject,
  Video3DSceneSpec,
  Video3DUsageStats,
} from '../types/video3d.ts';

export const VIDEO3D_STORAGE_KEYS = {
  cache: 'vex_video3d_cache_v1',
  projects: 'vex_video3d_projects_v1',
  usage: 'vex_video3d_usage_v1',
  localQuota: 'vex_video3d_local_quota_v1',
  activeJob: 'vex_video3d_active_job_v1',
} as const;

const MAX_CACHE_ENTRIES = 20;
const MAX_SAVED_PROJECTS = 20;

const UTC_PLUS_8_MS = 8 * 60 * 60 * 1000;

export function getUtcDateKey(date = new Date()): string {
  return new Date(date.getTime() + UTC_PLUS_8_MS).toISOString().slice(0, 10);
}

export function normalizeVideo3DPrompt(input: string): string {
  return (input || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function fastHashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildVideo3DCacheKey(params: {
  prompt: string;
  hasUploadedModel: boolean;
  editBaseCode?: string;
}): string {
  const norm = normalizeVideo3DPrompt(params.prompt);
  const baseHash = params.editBaseCode ? fastHashString(params.editBaseCode.trim()) : 'new';
  return `v3d_${fastHashString(norm)}_${params.hasUploadedModel ? 'glb' : 'noglb'}_${baseHash}`;
}

export function analyzeVideo3DPrompt(params: {
  prompt: string;
  currentScene?: Video3DSceneSpec | null;
  editExisting: boolean;
  hasUploadedModel: boolean;
}): Video3DPromptAnalysis {
  const normalizedPrompt = normalizeVideo3DPrompt(params.prompt);
  const words = normalizedPrompt ? normalizedPrompt.split(' ') : [];
  const wordCount = words.length;

  const complexHints = /\b(city|ocean|forest|character|particles|explosion|galaxy|architecture|reflections|shader|physics|crowd)\b/i;
  const complexity: 'simple' | 'moderate' | 'complex' =
    wordCount >= 18 || complexHints.test(normalizedPrompt)
      ? 'complex'
      : wordCount >= 7
      ? 'moderate'
      : 'simple';

  // Honest rough estimate of total prompt + generated JS tokens
  const basePromptTokens = 650 + (params.editExisting && params.currentScene ? Math.ceil(params.currentScene.code.length / 4) : 0);
  const estOutputTokens = complexity === 'complex' ? 2200 : complexity === 'moderate' ? 1500 : 1050;
  const estimatedTokens = basePromptTokens + Math.ceil(normalizedPrompt.length / 4) + estOutputTokens;

  const isUnchangedFromCurrent = Boolean(
    params.currentScene &&
      normalizedPrompt &&
      normalizeVideo3DPrompt(params.currentScene.prompt) === normalizedPrompt &&
      !params.editExisting
  );

  const warnings: string[] = [];
  if (isUnchangedFromCurrent) {
    warnings.push('Same prompt as the active scene. Reuse or edit locally to save API credits.');
  }
  if (complexity === 'complex') {
    warnings.push('Complex prompt detected. Try Draft (480p) preview first before 1080p export.');
  }
  if (params.editExisting && params.currentScene && params.currentScene.code.length > 12_000) {
    warnings.push('Large scene edit consumes more tokens. Consider using the local code editor for small tweaks.');
  }

  const cacheKey = buildVideo3DCacheKey({
    prompt: normalizedPrompt,
    hasUploadedModel: params.hasUploadedModel,
    editBaseCode: params.editExisting ? params.currentScene?.code : undefined,
  });

  return {
    normalizedPrompt,
    cacheKey,
    wordCount,
    complexity,
    estimatedTokens,
    isUnchangedFromCurrent,
    warnings,
  };
}

export function createEmptyUsageStats(today = getUtcDateKey()): Video3DUsageStats {
  return {
    totalRequests: 0,
    successfulGenerations: 0,
    failedGenerations: 0,
    cacheHits: 0,
    quotaBlocked: 0,
    estimatedTokensUsed: 0,
    dailyRequests: 0,
    dailyResetDate: today,
    lastErrorCode: null,
    lastGenerationMs: null,
    lastTokenSource: null,
  };
}

export function normalizeDailyUsage(stats: Video3DUsageStats, today = getUtcDateKey()): Video3DUsageStats {
  if (stats.dailyResetDate === today) return stats;
  return {
    ...stats,
    dailyRequests: 0,
    dailyResetDate: today,
  };
}

export function canStartLocalRequest(params: {
  stats: Video3DUsageStats;
  localDailyLimit: number;
  serverQuota?: Video3DQuotaInfo | null;
  today?: string;
}): { allowed: boolean; reason?: string; code?: Video3DErrorCode } {
  if (params.serverQuota) {
    if (params.serverQuota.isExhausted || params.serverQuota.tokensRemaining <= 0) {
      return {
        allowed: false,
        code: 'QUOTA_EXHAUSTED',
        reason: params.serverQuota.isProActive
          ? `Pro 3D video generation quota reached (${params.serverQuota.tokensUsedToday.toLocaleString()} / ${params.serverQuota.dailyLimitTokens.toLocaleString()}). Resets at ${params.serverQuota.nextResetDisplay}.`
          : `You've used all your free 3D video generation quota (0 / ${params.serverQuota.dailyLimitTokens.toLocaleString()}). Your quota resets at ${params.serverQuota.nextResetDisplay}.`,
      };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

export function classifyVideo3DApiError(
  status: number,
  payloadCode?: string | null,
  message?: string | null
): { code: Video3DErrorCode; message: string; retryable: boolean; useFallback: boolean } {
  const raw = (message || '').trim();
  const lower = raw.toLowerCase();
  const codeUpper = (payloadCode || '').toUpperCase();

  if (codeUpper === 'ABORTED' || lower.includes('abort') || lower.includes('cancelled by user')) {
    return {
      code: 'ABORTED',
      message: 'Generation cancelled. No further API requests were sent.',
      retryable: false,
      useFallback: false,
    };
  }
  if (codeUpper === 'DUPLICATE_IN_FLIGHT' || status === 409) {
    return {
      code: 'DUPLICATE_IN_FLIGHT',
      message: raw || 'An identical 3D scene request is already running.',
      retryable: false,
      useFallback: false,
    };
  }
  if (
    codeUpper === 'QUOTA_EXHAUSTED' ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('insufficient')
  ) {
    return {
      code: 'QUOTA_EXHAUSTED',
      message:
        raw ||
        'API quota exhausted for cloud generation. Switched to local fallback mode so you can keep editing and previewing.',
      retryable: false,
      useFallback: true,
    };
  }
  if (codeUpper === 'RATE_LIMIT' || status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      code: 'RATE_LIMIT',
      message: raw || 'Rate limit reached. Please wait before trying again — automatic retries are paused to protect credits.',
      retryable: true,
      useFallback: true,
    };
  }
  if (codeUpper === 'API_UNAVAILABLE' || status === 503 || lower.includes('not configured') || lower.includes('api_key')) {
    return {
      code: 'API_UNAVAILABLE',
      message:
        raw ||
        'Cloud 3D generation is temporarily unavailable. Local editor, presets, and preview remain active.',
      retryable: false,
      useFallback: true,
    };
  }
  if (codeUpper === 'TIMEOUT' || status === 504 || lower.includes('timeout') || lower.includes('timed out')) {
    return {
      code: 'TIMEOUT',
      message: raw || 'Cloud generation timed out. No automatic retry was triggered to avoid extra API usage.',
      retryable: true,
      useFallback: true,
    };
  }
  if (codeUpper === 'SAFETY_BLOCKED' || status === 422) {
    return {
      code: 'SAFETY_BLOCKED',
      message: raw || 'Generated scene was blocked by sandbox safety validation.',
      retryable: false,
      useFallback: false,
    };
  }
  if (codeUpper === 'INVALID_RESPONSE' || status === 502) {
    return {
      code: 'INVALID_RESPONSE',
      message: raw || 'The model returned an invalid 3D scene format.',
      retryable: true,
      useFallback: true,
    };
  }
  return {
    code: 'UNKNOWN',
    message: raw || 'Cloud 3D generation failed.',
    retryable: true,
    useFallback: status >= 500 || status === 0,
  };
}

// Built-in local procedural scenes (zero API usage, sandbox-safe, Three.js r170)
export const LOCAL_FALLBACK_SCENES: Video3DSceneSpec[] = [
  {
    id: 'local-vex-rings',
    title: 'Neon VEX Rings',
    summary: 'Three brushed metallic rings orbiting a glowing obsidian core with soft studio lighting.',
    prompt: 'neon VEX rings spinning in obsidian space',
    updatedAt: '2026-01-01T00:00:00.000Z',
    source: 'local-preset',
    code: `function buildScene({ THREE, scene, camera, uploadedModel }) {
  scene.background = new THREE.Color(0x09090b);
  scene.fog = new THREE.FogExp2(0x09090b, 0.055);

  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(5, 7, 6);
  scene.add(key);

  const hemi = new THREE.HemisphereLight(0xa1a1aa, 0x18181b, 0.9);
  scene.add(hemi);

  const rim = new THREE.PointLight(0xe4e4e7, 18, 22);
  rim.position.set(-5, 2, -4);
  scene.add(rim);

  const hero = new THREE.Group();
  scene.add(hero);

  if (uploadedModel) {
    hero.add(uploadedModel);
  } else {
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.05, 1),
      new THREE.MeshStandardMaterial({ color: 0x18181b, metalness: 0.92, roughness: 0.16 })
    );
    hero.add(core);
  }

  const ringSpecs = [
    { r: 1.7, tube: 0.045, color: 0xfafafa, rx: 0.45, ry: 0.1 },
    { r: 2.2, tube: 0.032, color: 0xa1a1aa, rx: -0.65, ry: 0.5 },
    { r: 2.7, tube: 0.024, color: 0x52525b, rx: 0.95, ry: -0.35 },
  ];
  const rings = ringSpecs.map((s) => {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(s.r, s.tube, 16, 96),
      new THREE.MeshStandardMaterial({
        color: s.color,
        emissive: s.color,
        emissiveIntensity: 0.25,
        metalness: 0.85,
        roughness: 0.2,
      })
    );
    mesh.rotation.set(s.rx, s.ry, 0);
    hero.add(mesh);
    return mesh;
  });

  const starCount = 450;
  const pos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 6 + (i % 13) * 0.7;
    const a = i * 2.39996;
    const y = ((i % 29) - 14) * 0.42;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = Math.sin(a) * r;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({ color: 0xd4d4d8, size: 0.055, transparent: true, opacity: 0.75 })
  );
  scene.add(stars);

  return {
    update(elapsedSec) {
      hero.rotation.y = elapsedSec * 0.35;
      rings[0].rotation.z = elapsedSec * 0.7;
      rings[1].rotation.x = -0.65 + Math.sin(elapsedSec * 0.5) * 0.25;
      rings[1].rotation.y = elapsedSec * 0.5;
      rings[2].rotation.z = -elapsedSec * 0.35;
      stars.rotation.y = elapsedSec * 0.04;
      const angle = elapsedSec * 0.22;
      camera.position.set(Math.sin(angle) * 7.2, 1.4 + Math.sin(elapsedSec * 0.45) * 0.4, Math.cos(angle) * 7.2);
      camera.lookAt(0, 0, 0);
    }
  };
}`,
  },
  {
    id: 'local-glass-prism',
    title: 'Obsidian Glass Monolith',
    summary: 'Layered glass prism and floating satin gold satellites on a dark reflective stage.',
    prompt: 'obsidian glass cube monolith with floating metallic rings',
    updatedAt: '2026-01-01T00:00:00.000Z',
    source: 'local-preset',
    code: `function buildScene({ THREE, scene, camera, uploadedModel }) {
  scene.background = new THREE.Color(0x09090b);
  scene.fog = new THREE.FogExp2(0x09090b, 0.05);

  const key = new THREE.DirectionalLight(0xfff7ed, 2.2);
  key.position.set(4, 8, 5);
  scene.add(key);

  const fill = new THREE.HemisphereLight(0x94a3b8, 0x18181b, 0.8);
  scene.add(fill);

  const stage = new THREE.Mesh(
    new THREE.CylinderGeometry(4.6, 5.0, 0.2, 64),
    new THREE.MeshStandardMaterial({ color: 0x111113, metalness: 0.75, roughness: 0.28 })
  );
  stage.position.y = -1.6;
  scene.add(stage);

  const centerGroup = new THREE.Group();
  scene.add(centerGroup);

  if (uploadedModel) {
    centerGroup.add(uploadedModel);
  } else {
    const outer = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 1.9, 1.9),
      new THREE.MeshPhysicalMaterial({
        color: 0xf4f4f5,
        metalness: 0.1,
        roughness: 0.08,
        transmission: 0.65,
        thickness: 1.2,
        transparent: true,
        opacity: 0.85,
      })
    );
    const inner = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.75, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xb45309,
        emissiveIntensity: 0.45,
        metalness: 0.9,
        roughness: 0.18,
      })
    );
    centerGroup.add(outer, inner);
  }

  const sats = [];
  for (let i = 0; i < 6; i++) {
    const mesh = new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.2, 0.055, 36, 8),
      new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.92, roughness: 0.18 })
    );
    scene.add(mesh);
    sats.push(mesh);
  }

  return {
    update(elapsedSec) {
      centerGroup.position.y = Math.sin(elapsedSec * 1.1) * 0.22;
      centerGroup.rotation.y = elapsedSec * 0.45;
      centerGroup.rotation.x = Math.sin(elapsedSec * 0.6) * 0.18;
      sats.forEach((m, i) => {
        const a = elapsedSec * 0.6 + (i * Math.PI * 2) / sats.length;
        m.position.set(Math.cos(a) * 2.9, Math.sin(a * 1.5) * 0.75, Math.sin(a) * 2.9);
        m.rotation.set(elapsedSec * 0.8 + i, elapsedSec * 0.5, 0);
      });
      camera.position.set(Math.sin(elapsedSec * 0.2) * 6.8, 1.9, Math.cos(elapsedSec * 0.2) * 6.8);
      camera.lookAt(0, 0, 0);
    }
  };
}`,
  },
  {
    id: 'local-cyber-grid',
    title: 'Cyber Grid Horizon',
    summary: 'Minimal monochrome wireframe highway gliding toward a glowing geometric sun.',
    prompt: 'minimal cyber grid horizon with geometric sun',
    updatedAt: '2026-01-01T00:00:00.000Z',
    source: 'local-preset',
    code: `function buildScene({ THREE, scene, camera, uploadedModel }) {
  scene.background = new THREE.Color(0x09090b);
  scene.fog = new THREE.FogExp2(0x09090b, 0.045);

  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(0, 5, -8);
  scene.add(key);
  scene.add(new THREE.HemisphereLight(0xe4e4e7, 0x09090b, 0.7));

  const gridA = new THREE.GridHelper(48, 36, 0xe4e4e7, 0x27272a);
  const gridB = new THREE.GridHelper(48, 36, 0xe4e4e7, 0x27272a);
  gridA.position.y = -1.2;
  gridB.position.set(0, -1.2, -48);
  scene.add(gridA, gridB);

  const sun = new THREE.Mesh(
    new THREE.CircleGeometry(3.2, 48),
    new THREE.MeshBasicMaterial({ color: 0xfafafa })
  );
  sun.position.set(0, 2.4, -18);
  scene.add(sun);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(4.1, 0.08, 16, 80),
    new THREE.MeshStandardMaterial({ color: 0xa1a1aa, emissive: 0xffffff, emissiveIntensity: 0.35 })
  );
  ring.position.set(0, 2.4, -18);
  scene.add(ring);

  const hero = uploadedModel || new THREE.Mesh(
    new THREE.ConeGeometry(0.95, 1.9, 4),
    new THREE.MeshStandardMaterial({ color: 0x18181b, metalness: 0.9, roughness: 0.15, emissive: 0x3f3f46, emissiveIntensity: 0.35 })
  );
  if (!uploadedModel) {
    hero.rotation.x = Math.PI * 0.5;
  }
  hero.position.set(0, 0.25, 0);
  scene.add(hero);

  return {
    update(elapsedSec) {
      const zShift = (elapsedSec * 6.5) % 48;
      gridA.position.z = zShift;
      gridB.position.z = zShift - 48;
      ring.rotation.z = elapsedSec * 0.35;
      hero.position.y = 0.25 + Math.sin(elapsedSec * 1.6) * 0.18;
      hero.position.x = Math.sin(elapsedSec * 0.7) * 0.9;
      hero.rotation.z = Math.cos(elapsedSec * 0.7) * 0.15;
      camera.position.set(Math.sin(elapsedSec * 0.25) * 1.4, 1.65, 6.2);
      camera.lookAt(0, 0.8, -10);
    }
  };
}`,
  },
];

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadVideo3DCache(): Video3DCacheEntry[] {
  const entries = safeReadJson<Video3DCacheEntry[]>(VIDEO3D_STORAGE_KEYS.cache, []);
  return Array.isArray(entries) ? entries.slice(0, MAX_CACHE_ENTRIES) : [];
}

export function getCachedVideo3DScene(cacheKey: string): Video3DSceneSpec | null {
  const entries = loadVideo3DCache();
  const idx = entries.findIndex((e) => e.cacheKey === cacheKey);
  if (idx === -1) return null;
  const hit = entries[idx];
  entries[idx] = { ...hit, hitCount: (hit.hitCount || 0) + 1 };
  safeWriteJson(VIDEO3D_STORAGE_KEYS.cache, entries);
  return { ...hit.scene, source: 'cache', cacheKey };
}

export function saveVideo3DCacheEntry(cacheKey: string, scene: Video3DSceneSpec): void {
  const entries = loadVideo3DCache().filter((e) => e.cacheKey !== cacheKey);
  entries.unshift({
    cacheKey,
    scene: { ...scene, cacheKey },
    savedAt: new Date().toISOString(),
    hitCount: 0,
  });
  safeWriteJson(VIDEO3D_STORAGE_KEYS.cache, entries.slice(0, MAX_CACHE_ENTRIES));
}

export function clearVideo3DCache(): void {
  safeWriteJson(VIDEO3D_STORAGE_KEYS.cache, []);
}

export function loadSavedVideo3DProjects(): Video3DSavedProject[] {
  const list = safeReadJson<Video3DSavedProject[]>(VIDEO3D_STORAGE_KEYS.projects, []);
  return Array.isArray(list) ? list.slice(0, MAX_SAVED_PROJECTS) : [];
}

export function saveVideo3DProject(project: Video3DSavedProject): Video3DSavedProject[] {
  const list = loadSavedVideo3DProjects().filter((p) => p.id !== project.id);
  const next = [project, ...list].slice(0, MAX_SAVED_PROJECTS);
  safeWriteJson(VIDEO3D_STORAGE_KEYS.projects, next);
  return next;
}

export function deleteVideo3DProject(id: string): Video3DSavedProject[] {
  const next = loadSavedVideo3DProjects().filter((p) => p.id !== id);
  safeWriteJson(VIDEO3D_STORAGE_KEYS.projects, next);
  return next;
}

export function loadVideo3DUsageStats(): Video3DUsageStats {
  const stored = safeReadJson<Partial<Video3DUsageStats>>(VIDEO3D_STORAGE_KEYS.usage, {});
  const merged = { ...createEmptyUsageStats(), ...stored };
  return normalizeDailyUsage(merged);
}

export function saveVideo3DUsageStats(stats: Video3DUsageStats): void {
  safeWriteJson(VIDEO3D_STORAGE_KEYS.usage, normalizeDailyUsage(stats));
}

export function loadLocalDailyQuota(defaultValue = 25): number {
  const val = safeReadJson<number>(VIDEO3D_STORAGE_KEYS.localQuota, defaultValue);
  if (typeof val !== 'number' || !Number.isFinite(val)) return defaultValue;
  return Math.max(1, Math.min(500, Math.round(val)));
}

export function saveLocalDailyQuota(limit: number): number {
  const safe = Math.max(1, Math.min(500, Math.round(limit)));
  safeWriteJson(VIDEO3D_STORAGE_KEYS.localQuota, safe);
  return safe;
}

export function saveActiveJobSnapshot(snapshot: Video3DActiveJobSnapshot): void {
  safeWriteJson(VIDEO3D_STORAGE_KEYS.activeJob, snapshot);
}

export function loadInterruptedJob(): Video3DActiveJobSnapshot | null {
  const snap = safeReadJson<Video3DActiveJobSnapshot | null>(VIDEO3D_STORAGE_KEYS.activeJob, null);
  if (!snap || typeof snap !== 'object' || !snap.prompt) return null;
  return snap;
}

export function clearActiveJobSnapshot(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(VIDEO3D_STORAGE_KEYS.activeJob);
  } catch {
    // ignore
  }
}
