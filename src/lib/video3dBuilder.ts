import {
  getRenderTierConfig,
  THREEJS_PINNED_VERSION,
  type Video3DQuality,
} from '../types/video3d.ts';

const FORBIDDEN_SCENE_PATTERNS: Array<{ rx: RegExp; reason: string }> = [
  { rx: /\bfetch\s*\(/i, reason: 'Network fetch() is not allowed inside 3D scenes.' },
  { rx: /\bXMLHttpRequest\b/i, reason: 'XMLHttpRequest is not allowed inside 3D scenes.' },
  { rx: /\bWebSocket\b/i, reason: 'WebSocket is not allowed inside 3D scenes.' },
  { rx: /\blocalStorage\b/i, reason: 'localStorage access is blocked inside sandboxed 3D scenes.' },
  { rx: /\bsessionStorage\b/i, reason: 'sessionStorage access is blocked inside sandboxed 3D scenes.' },
  { rx: /\bdocument\.cookie\b/i, reason: 'Cookie access is blocked inside sandboxed 3D scenes.' },
  { rx: /\bwindow\.parent\b|\bwindow\.top\b/i, reason: 'Parent frame access is not allowed.' },
  { rx: /\bwhile\s*\(\s*true\s*\)/i, reason: 'Infinite while(true) loop detected.' },
  { rx: /\bfor\s*\(\s*;\s*;\s*\)/i, reason: 'Infinite for(;;) loop detected.' },
];

export function validateSceneCodeSafety(code: string): { ok: boolean; error?: string } {
  const trimmed = (code || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Scene code was empty.' };
  }
  if (trimmed.length > 45_000) {
    return { ok: false, error: 'Scene code is too large for mobile rendering.' };
  }
  for (const rule of FORBIDDEN_SCENE_PATTERNS) {
    if (rule.rx.test(trimmed)) {
      return { ok: false, error: rule.reason };
    }
  }
  return { ok: true };
}

/**
 * Generates a self-contained HTML document that loads pinned Three.js r170,
 * runs user scene code safely inside a sandboxed iframe (NO allow-same-origin),
 * applies draft/standard/high rendering optimizations (antialias, shadows, fps,
 * bitrate, frustum culling, skipping hidden objects), animates strictly by
 * elapsed time, guards software WebGL and runaway frames, supports optional
 * uploaded .glb models, and records video via captureStream() + MediaRecorder.
 */
export function buildSandboxed3DVideoHtml(params: {
  sceneCode: string;
  width: number;
  height: number;
  quality?: Video3DQuality;
  uploadedGlbBase64?: string | null;
}): string {
  const tier = getRenderTierConfig(params.quality ?? '720p');
  const safeCodeJson = JSON.stringify(params.sceneCode).replace(/</g, '\\u003c');
  const glbJson = params.uploadedGlbBase64
    ? JSON.stringify(params.uploadedGlbBase64)
    : 'null';
  const cdnBase = `https://unpkg.com/three@${THREEJS_PINNED_VERSION}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%;
    overflow: hidden;
    background: #09090b;
    display: flex; align-items: center; justify-content: center;
  }
  canvas {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
</style>
<script type="importmap">
{
  "imports": {
    "three": "${cdnBase}/build/three.module.js",
    "three/addons/": "${cdnBase}/examples/jsm/"
  }
}
</script>
</head>
<body>
<script type="module">
const TARGET_W = ${Math.round(params.width)};
const TARGET_H = ${Math.round(params.height)};
const RENDER_TIER = ${JSON.stringify(tier.quality)};
const TARGET_FPS = ${tier.fps};
const VIDEO_BITRATE = ${tier.videoBitsPerSecond};
const TIER_ANTIALIAS = ${tier.enableAntialias ? 'true' : 'false'};
const TIER_SHADOWS = ${tier.enableShadows ? 'true' : 'false'};
const SCENE_CODE = ${safeCodeJson};
const UPLOADED_GLB_B64 = ${glbJson};

function post(msg, transfer) {
  try {
    window.parent.postMessage({ source: 'vex-3d-frame', ...msg }, '*', transfer || []);
  } catch (e) {}
}

let reportedError = false;
function fail(err) {
  if (reportedError) return;
  reportedError = true;
  const text = err && err.message ? err.message : String(err || 'Unknown 3D scene error');
  post({ type: 'SCENE_ERROR', error: text.slice(0, 600) });
}

window.addEventListener('error', (e) => fail(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => fail(e.reason));

let THREE, RoomEnvironment, GLTFLoader;
try {
  THREE = await import('three');
  const envMod = await import('three/addons/environments/RoomEnvironment.js');
  RoomEnvironment = envMod.RoomEnvironment;
  if (UPLOADED_GLB_B64) {
    const gltfMod = await import('three/addons/loaders/GLTFLoader.js');
    GLTFLoader = gltfMod.GLTFLoader;
  }
} catch (err) {
  fail('Could not load Three.js ${THREEJS_PINNED_VERSION} from CDN. Check your internet connection.');
  throw err;
}

const isSoftwareGl = (() => {
  try {
    const probe = document.createElement('canvas').getContext('webgl2');
    if (!probe) return true;
    const ext = probe.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(probe.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER));
    probe.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
})();

const renderer = new THREE.WebGLRenderer({
  antialias: TIER_ANTIALIAS && !isSoftwareGl,
  alpha: false,
  preserveDrawingBuffer: true,
  powerPreference: RENDER_TIER === 'draft' ? 'low-power' : 'high-performance',
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = TIER_SHADOWS && !isSoftwareGl;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setPixelRatio(1);
renderer.setSize(TARGET_W, TARGET_H, false);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x09090b);

const camera = new THREE.PerspectiveCamera(45, TARGET_W / TARGET_H, 0.1, 200);
camera.position.set(0, 1.8, 7.5);
camera.lookAt(0, 0, 0);

// Mandatory procedural studio environment map so metals & glass reflect cleanly
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
pmrem.dispose();

// Load optional user .glb model safely from base64
let uploadedModel = null;
if (UPLOADED_GLB_B64 && GLTFLoader) {
  try {
    const bin = atob(UPLOADED_GLB_B64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const loader = new GLTFLoader();
    const gltf = await new Promise((resolve, reject) => {
      loader.parse(bytes.buffer, '', resolve, reject);
    });
    uploadedModel = gltf.scene;
    const box = new THREE.Box3().setFromObject(uploadedModel);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 3.2 / maxDim;
    uploadedModel.scale.setScalar(scale);
    box.setFromObject(uploadedModel);
    const center = box.getCenter(new THREE.Vector3());
    uploadedModel.position.sub(center);
  } catch (err) {
    post({ type: 'GLB_WARNING', message: 'Could not parse uploaded .glb model; continuing with procedural scene.' });
    uploadedModel = null;
  }
}

let handle = null;
try {
  const fn = new Function(
    'ctx',
    'const { THREE, scene, camera, renderer, RoomEnvironment, uploadedModel, isSoftwareGl, renderTier } = ctx;\\n' +
      SCENE_CODE +
      '\\nif (typeof buildScene === "function") return buildScene(ctx);\\nreturn {};'
  );
  handle = fn({ THREE, scene, camera, renderer, RoomEnvironment, uploadedModel, isSoftwareGl, renderTier: RENDER_TIER }) || {};
} catch (err) {
  fail(err);
  throw err;
}

// Rendering optimization pass: skip invisible nodes, enforce frustum culling, strip shadows in draft mode
let meshCount = 0;
let particleCount = 0;
let hiddenSkipped = 0;
scene.traverse((obj) => {
  if (obj.visible === false) {
    hiddenSkipped++;
    return;
  }
  if (obj.isMesh) {
    meshCount++;
    if (!obj.isSkinnedMesh) {
      obj.frustumCulled = true;
    }
    if (!TIER_SHADOWS || isSoftwareGl) {
      obj.castShadow = false;
      obj.receiveShadow = false;
    }
  }
  if (obj.isPoints && obj.geometry?.attributes?.position) {
    particleCount += obj.geometry.attributes.position.count;
    obj.frustumCulled = true;
  }
});
if (meshCount > 450 || particleCount > 25000) {
  fail('Scene exceeds mobile safety limit (' + meshCount + ' meshes, ' + particleCount + ' particles).');
  throw new Error('Scene too heavy');
}

let origStart = performance.now();
let lastTime = origStart;
let stopped = false;
let frameId = 0;
let activeRecorder = null;
let recordStopTimer = 0;
let recordCancelled = false;
let slowFrames = 0;

function afterDraw(cb) {
  const gl = renderer.getContext();
  if (!gl || typeof gl.fenceSync !== 'function') {
    frameId = window.setTimeout(cb, 80);
    return;
  }
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const poll = () => {
    if (stopped) return;
    const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
    if (state === gl.UNSIGNALED) {
      frameId = window.setTimeout(poll, 5);
    } else {
      gl.deleteSync(sync);
      frameId = window.setTimeout(cb, 80);
    }
  };
  frameId = window.setTimeout(poll, 5);
}

function tick() {
  if (stopped) return;
  const t0 = performance.now();
  const elapsedSec = (t0 - origStart) / 1000;
  const deltaSec = Math.min(0.1, Math.max(0.001, (t0 - lastTime) / 1000));
  lastTime = t0;

  try {
    if (typeof handle.update === 'function') {
      handle.update(elapsedSec, deltaSec);
    } else if (typeof window.__vexUpdate === 'function') {
      window.__vexUpdate(elapsedSec, deltaSec);
    }
    renderer.render(scene, camera);
  } catch (err) {
    stopped = true;
    if (activeRecorder && activeRecorder.state === 'recording') {
      recordCancelled = true;
      try { activeRecorder.stop(); } catch {}
    }
    fail(err);
    return;
  }

  const drawMs = performance.now() - t0;
  if (!isSoftwareGl && drawMs > 900) {
    slowFrames++;
    if (slowFrames >= 6) {
      stopped = true;
      fail('Stopped runaway scene (frame rendering took too long on this device).');
      return;
    }
  } else {
    slowFrames = 0;
  }

  if (isSoftwareGl) afterDraw(tick);
  else frameId = requestAnimationFrame(tick);
}

tick();
post({
  type: 'SCENE_READY',
  meshCount,
  particleCount,
  hiddenSkipped,
  renderTier: RENDER_TIER,
  width: TARGET_W,
  height: TARGET_H,
});

function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {}
  }
  return '';
}

window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  const safeStopRecorder = (rec) => {
    try {
      if (rec && rec.state === 'recording') {
        if (typeof rec.requestData === 'function') {
          try { rec.requestData(); } catch {}
        }
        rec.stop();
      }
    } catch {}
  };

  if (data.type === 'CANCEL_RECORD' && activeRecorder && activeRecorder.state === 'recording') {
    recordCancelled = true;
    window.clearTimeout(recordStopTimer);
    safeStopRecorder(activeRecorder);
    return;
  }

  if (data.type === 'STOP_RECORD' && activeRecorder && activeRecorder.state === 'recording') {
    recordCancelled = false;
    window.clearTimeout(recordStopTimer);
    safeStopRecorder(activeRecorder);
    return;
  }

  if (data.type === 'START_RECORD') {
    const durationSec = Math.min(15, Math.max(5, Number(data.durationSec) || 5));
    const canvas = renderer.domElement;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      post({ type: 'RECORD_ERROR', error: 'This browser does not support video recording from a 3D canvas (captureStream / MediaRecorder).' });
      return;
    }

    const preferredMime = pickRecorderMime();
    let stream;
    try {
      stream = canvas.captureStream(TARGET_FPS);
    } catch (err) {
      post({ type: 'RECORD_ERROR', error: 'Failed to capture canvas stream: ' + (err?.message || err) });
      return;
    }

    const chunks = [];
    let recorder;
    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, {
            mimeType: preferredMime,
            videoBitsPerSecond: VIDEO_BITRATE,
          })
        : new MediaRecorder(stream);
    } catch {
      try {
        recorder = new MediaRecorder(stream);
      } catch (err) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch {}
        post({ type: 'RECORD_ERROR', error: 'Could not start MediaRecorder: ' + (err?.message || err) });
        return;
      }
    }

    activeRecorder = recorder;
    recordCancelled = false;
    const actualMime = recorder.mimeType || preferredMime || 'video/webm';
    const recStart = performance.now();

    const progressTimer = window.setInterval(() => {
      if (!activeRecorder || activeRecorder.state !== 'recording') {
        window.clearInterval(progressTimer);
        return;
      }
      const pct = Math.min(99, Math.round(((performance.now() - recStart) / (durationSec * 1000)) * 100));
      post({ type: 'RECORD_PROGRESS', percent: pct });
    }, 200);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = (ev) => {
      window.clearInterval(progressTimer);
      window.clearTimeout(recordStopTimer);
      activeRecorder = null;
      try { stream.getTracks().forEach((t) => t.stop()); } catch {}
      post({ type: 'RECORD_ERROR', error: 'MediaRecorder failed: ' + (ev?.error?.message || 'recording error') });
    };

    recorder.onstop = async () => {
      window.clearInterval(progressTimer);
      window.clearTimeout(recordStopTimer);
      activeRecorder = null;
      try { stream.getTracks().forEach((t) => t.stop()); } catch {}

      if (recordCancelled) {
        recordCancelled = false;
        post({ type: 'RECORD_CANCELLED' });
        return;
      }

      const blob = new Blob(chunks, { type: actualMime });
      if (blob.size === 0) {
        post({ type: 'RECORD_ERROR', error: 'Recorded video file was empty. Try Draft (480p) or 5 seconds and render again.' });
        return;
      }
      const ext = actualMime.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
      const buffer = await blob.arrayBuffer();
      post(
        {
          type: 'RECORD_COMPLETE',
          buffer,
          mimeType: actualMime,
          extension: ext,
          sizeBytes: blob.size,
          durationSec,
        },
        [buffer]
      );
    };

    // Start fresh animation clock for crisp recording start
    origStart = performance.now();
    lastTime = origStart;
    recorder.start(250);
    post({ type: 'RECORD_PROGRESS', percent: 0, mimeType: actualMime });
    recordStopTimer = window.setTimeout(() => {
      safeStopRecorder(recorder);
    }, durationSec * 1000);
  }
});

window.addEventListener('beforeunload', () => {
  stopped = true;
  cancelAnimationFrame(frameId);
  clearTimeout(frameId);
  if (typeof handle?.dispose === 'function') handle.dispose();
  envTex.dispose();
  renderer.dispose();
});
</script>
</body>
</html>`;
}
