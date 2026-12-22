import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ALERTS_LOG_PATH = path.join(ROOT_DIR, '.crust-uptime-alerts.json');

const PORT = Number(process.env.PORT || 3000);
const HEALTH_URL = process.env.UPTIME_HEALTH_URL?.trim() || `http://127.0.0.1:${PORT}/health`;

const CHECK_MINUTES = (() => {
  const raw = Number(process.env.HEALTH_CHECK_MINUTES);
  return Number.isFinite(raw) && raw >= 1 && raw <= 60 ? Math.round(raw) : 5;
})();

const CHECK_INTERVAL_MS = (() => {
  const rawMs = Number(process.env.HEALTH_CHECK_INTERVAL_MS);
  if (Number.isFinite(rawMs) && rawMs >= 200) return Math.round(rawMs);
  return CHECK_MINUTES * 60 * 1000;
})();

const INITIAL_PROBE_DELAY_MS = (() => {
  const rawMs = Number(process.env.HEALTH_INITIAL_DELAY_MS);
  return Number.isFinite(rawMs) && rawMs >= 200 ? Math.round(rawMs) : 5_000;
})();

const MAX_OLD_SPACE_MB = (() => {
  const raw = Number(process.env.NODE_MAX_OLD_SPACE_MB);
  return Number.isFinite(raw) && raw >= 256 && raw <= 8192 ? Math.round(raw) : 1536;
})();

const CHILD_PID_FILE = process.env.WATCHDOG_CHILD_PID_FILE?.trim() || '';
const ALERT_WEBHOOK_URL =
  process.env.UPTIME_ALERT_WEBHOOK_URL?.trim() || process.env.EMAIL_WEBHOOK_URL?.trim() || '';
const ALERT_EMAIL = process.env.UPTIME_ALERT_EMAIL?.trim() || '';
const RESEND_API_KEY = process.env.RESEND_API_KEY?.trim() || '';

const BACKOFF_STEPS_MS = [2_000, 4_000, 8_000, 15_000, 30_000];

let child = null;
let shuttingDown = false;
let consecutiveFailures = 0;
let rapidCrashCount = 0;
let lastStartTimeMs = 0;
let pendingRestartTimer = null;

function recordUptimeAlert(entry) {
  let list = [];
  try {
    if (fs.existsSync(ALERTS_LOG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(ALERTS_LOG_PATH, 'utf8'));
      if (Array.isArray(parsed)) list = parsed;
    }
  } catch {
    list = [];
  }
  list.push(entry);
  try {
    const tmpPath = `${ALERTS_LOG_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(list.slice(-200), null, 2), 'utf8');
    fs.renameSync(tmpPath, ALERTS_LOG_PATH);
  } catch {
    // Non-fatal
  }
}

async function sendAlert(subject, detail) {
  const timestamp = new Date().toISOString();
  recordUptimeAlert({ timestamp, subject, detail, healthUrl: HEALTH_URL });
  console.error(`[Crust Watchdog] ALERT: ${subject} — ${detail}`);

  if (RESEND_API_KEY && ALERT_EMAIL) {
    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM?.trim() || 'Crust AI Monitor <monitor@crust-ai.example>',
          to: [ALERT_EMAIL],
          subject,
          text: `${subject}\n\n${detail}\nChecked URL: ${HEALTH_URL}\nTime: ${timestamp}`,
        }),
      });
    } catch {
      // Non-fatal
    }
  }

  if (ALERT_WEBHOOK_URL && /^https?:\/\//i.test(ALERT_WEBHOOK_URL)) {
    try {
      await fetch(ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          text: `${subject}: ${detail}`,
          healthUrl: HEALTH_URL,
          timestamp,
        }),
      });
    } catch {
      // Non-fatal
    }
  }
}

function buildChildLaunchSpec() {
  const entryScript = path.join(ROOT_DIR, 'server.ts');
  const tsxBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'tsx');
  const runtimeOverride = process.env.WATCHDOG_RUNTIME?.trim().toLowerCase();
  const isProd = process.env.NODE_ENV === 'production';

  const existingNodeOptions = process.env.NODE_OPTIONS?.trim() || '';
  const hasMaxOldSpace = /--max-old-space-size=\d+/.test(existingNodeOptions);
  const nodeOptions = hasMaxOldSpace
    ? existingNodeOptions
    : `${existingNodeOptions} --max-old-space-size=${MAX_OLD_SPACE_MB}`.trim();

  if (runtimeOverride === 'node' || (runtimeOverride !== 'tsx' && isProd)) {
    return {
      cmd: process.execPath,
      args: [`--max-old-space-size=${MAX_OLD_SPACE_MB}`, entryScript],
      env: { ...process.env, NODE_OPTIONS: nodeOptions },
    };
  }

  if (fs.existsSync(tsxBin)) {
    return {
      cmd: tsxBin,
      args: [entryScript],
      env: { ...process.env, NODE_OPTIONS: nodeOptions },
    };
  }

  return {
    cmd: process.execPath,
    args: [`--max-old-space-size=${MAX_OLD_SPACE_MB}`, '--import', 'tsx', entryScript],
    env: { ...process.env, NODE_OPTIONS: nodeOptions },
  };
}

function startChildProcess() {
  if (shuttingDown) return;
  pendingRestartTimer = null;
  consecutiveFailures = 0;
  const spec = buildChildLaunchSpec();
  lastStartTimeMs = Date.now();

  console.log(
    `[Crust Watchdog] Starting Crust AI server (max-old-space-size=${MAX_OLD_SPACE_MB}MB, health check every ${CHECK_MINUTES}m)...`
  );
  child = spawn(spec.cmd, spec.args, {
    cwd: ROOT_DIR,
    env: spec.env,
    stdio: 'inherit',
  });

  if (CHILD_PID_FILE && child.pid) {
    try {
      fs.writeFileSync(CHILD_PID_FILE, String(child.pid), 'utf8');
    } catch {
      // Non-fatal
    }
  }

  child.on('exit', (code, signal) => {
    const aliveMs = Date.now() - lastStartTimeMs;
    child = null;
    if (shuttingDown) return;

    if (aliveMs > 60_000) {
      rapidCrashCount = 0;
    } else {
      rapidCrashCount += 1;
    }
    const backoffIdx = Math.min(Math.max(0, rapidCrashCount - 1), BACKOFF_STEPS_MS.length - 1);
    const delayMs = rapidCrashCount === 0 ? 2_000 : BACKOFF_STEPS_MS[backoffIdx];
    const delayLabel = `${Math.round(delayMs / 1000)}s`;

    const msg = `Server exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'}, uptime=${Math.round(aliveMs / 1000)}s). Restarting in ${delayLabel}...`;
    void sendAlert('Crust AI server crashed & restarting', msg);
    pendingRestartTimer = setTimeout(startChildProcess, delayMs);
  });
}

async function pollHealth() {
  if (shuttingDown || !child || pendingRestartTimer) return;
  if (Date.now() - lastStartTimeMs < Math.min(INITIAL_PROBE_DELAY_MS, 2000)) return;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const res = await fetch(HEALTH_URL, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json();
    if (!json || json.ok !== true) {
      throw new Error(`Health check degraded: ${json?.failingPart || json?.error || 'ok !== true'}`);
    }
    if (consecutiveFailures > 0 || rapidCrashCount > 0) {
      if (consecutiveFailures > 0) {
        void sendAlert('Crust AI health recovered', `Endpoint ${HEALTH_URL} returned 200 OK.`);
      }
      consecutiveFailures = 0;
      rapidCrashCount = 0;
    }
  } catch (err) {
    consecutiveFailures += 1;
    const detail = err instanceof Error ? err.message : 'Health probe failed';
    void sendAlert(
      `Crust AI health check failed (#${consecutiveFailures})`,
      `${detail} at ${HEALTH_URL}`
    );
    if (consecutiveFailures >= 3 && !shuttingDown && child && !child.killed) {
      consecutiveFailures = 0;
      console.error('[Crust Watchdog] /health failed 3 times in a row — restarting server process.');
      try {
        child.kill('SIGTERM');
      } catch {
        // Exit handler will trigger restart
      }
    }
  }
}

function shutdownWatchdog(sig) {
  shuttingDown = true;
  if (pendingRestartTimer) {
    clearTimeout(pendingRestartTimer);
    pendingRestartTimer = null;
  }
  if (child && !child.killed) {
    child.kill(sig);
  }
  if (CHILD_PID_FILE) {
    try {
      if (fs.existsSync(CHILD_PID_FILE)) fs.unlinkSync(CHILD_PID_FILE);
    } catch {
      // Non-fatal
    }
  }
  process.exit(0);
}

process.on('SIGINT', () => shutdownWatchdog('SIGINT'));
process.on('SIGTERM', () => shutdownWatchdog('SIGTERM'));

startChildProcess();
setTimeout(() => {
  void pollHealth();
  setInterval(() => void pollHealth(), CHECK_INTERVAL_MS).unref();
}, INITIAL_PROBE_DELAY_MS).unref();

