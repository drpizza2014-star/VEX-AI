import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { CRUST_PRESETS } from '../src/data/presets.ts';
import {
  ANSWER_QUALITY_REGRESSION_CASES,
  MAX_SLOWDOWN_PERCENT,
} from '../src/config/answerQualityConfig.ts';

const ROOT_DIR = process.cwd();
const RESULTS_FILE = path.resolve(ROOT_DIR, 'tests/answer-quality-results.json');
const BACKUP_DIR = path.resolve(ROOT_DIR, '.crust-eval-backup-' + Date.now());

function snapshotCrustState(): string[] {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const existing = fs
    .readdirSync(ROOT_DIR)
    .filter((name) => name.startsWith('.crust-') && name !== path.basename(BACKUP_DIR));
  for (const name of existing) {
    fs.cpSync(path.join(ROOT_DIR, name), path.join(BACKUP_DIR, name), { recursive: true });
  }
  return existing;
}

function restoreCrustState(originalEntries: string[]) {
  const current = fs
    .readdirSync(ROOT_DIR)
    .filter((name) => name.startsWith('.crust-') && name !== path.basename(BACKUP_DIR));
  for (const name of current) {
    fs.rmSync(path.join(ROOT_DIR, name), { recursive: true, force: true });
  }
  for (const name of originalEntries) {
    const src = path.join(BACKUP_DIR, name);
    if (fs.existsSync(src)) {
      fs.cpSync(src, path.join(ROOT_DIR, name), { recursive: true });
    }
  }
  fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(port: number, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for eval server on port ${port}`);
}

async function readSse(res: Response): Promise<string> {
  const raw = await res.text();
  let text = '';
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data:')) continue;
    try {
      const evt = JSON.parse(line.slice(5).trim()) as {
        type?: string;
        text?: string;
        error?: string;
      };
      if (evt.type === 'delta' && evt.text) text += evt.text;
      if (evt.type === 'done' && evt.text) text = evt.text;
      if (evt.type === 'error' && evt.error) throw new Error(evt.error);
    } catch (e) {
      if (e instanceof Error && e.message && !e.message.includes('JSON')) throw e;
    }
  }
  return text.trim();
}

async function runEval(phase: 'before' | 'after') {
  const originalEntries = snapshotCrustState();
  let child: ChildProcess | null = null;
  try {
    const cfgPath = path.join(ROOT_DIR, '.crust-bakery-config.json');
    fs.writeFileSync(
      cfgPath,
      JSON.stringify({
        OPENING_HOURS: '12:00 AM to 11:59 PM daily',
        OPEN_TIME: '00:00',
        CLOSE_TIME: '23:59',
      })
    );

    const port = await getFreePort();
    const tsxBin = path.resolve(ROOT_DIR, 'node_modules/.bin/tsx');
    child = spawn(tsxBin, ['server.ts'], {
      cwd: ROOT_DIR,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForHealth(port);

    const signupRes = await fetch(`http://127.0.0.1:${port}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Eval User',
        email: `eval-${Date.now()}@example.com`,
        password: 'EvalPassword123!',
      }),
    });
    const signupJson = (await signupRes.json()) as { token: string };
    const token = signupJson.token;

    // Warm up Gemini connection so TCP/TLS cold-start doesn't skew latency
    await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        sessionId: 'eval-warmup',
        modelId: 'crust-nova-free',
        charter: CRUST_PRESETS[0],
        messages: [{ role: 'user', content: 'Hi' }],
      }),
    }).then((r) => r.text());

    const caseResults: Array<{
      id: string;
      label: string;
      prompt: string;
      reply: string;
      latencyMs: number;
      passed: boolean;
    }> = [];

    for (const tc of ANSWER_QUALITY_REGRESSION_CASES) {
      const start = Date.now();
      const res = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          sessionId: `eval-${phase}-${tc.id}`,
          modelId: 'crust-nova-free',
          charter: CRUST_PRESETS[0],
          messages: [{ role: 'user', content: tc.prompt }],
        }),
      });
      const reply = res.ok ? await readSse(res) : `HTTP_${res.status}`;
      const latencyMs = Date.now() - start;
      const passed = res.ok && tc.mustMatchAll.every((rx) => rx.test(reply));
      caseResults.push({
        id: tc.id,
        label: tc.label,
        prompt: tc.prompt,
        reply,
        latencyMs,
        passed,
      });
    }

    // Measure average latency across 3 fast general prompts
    const fastSamplesMs: number[] = [];
    const speedPrompts = [
      "What's the capital of France?",
      'What temperature is water boiling point in Celsius?',
      'Name three primary colors.',
    ];
    for (let i = 0; i < speedPrompts.length; i++) {
      const sStart = Date.now();
      const res = await fetch(`http://127.0.0.1:${port}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          sessionId: `eval-speed-${phase}-${i}`,
          modelId: 'crust-nova-free',
          charter: CRUST_PRESETS[0],
          messages: [{ role: 'user', content: speedPrompts[i] }],
        }),
      });
      await readSse(res);
      fastSamplesMs.push(Date.now() - sStart);
    }
    const avgFastMs = Math.round(
      fastSamplesMs.reduce((a, b) => a + b, 0) / fastSamplesMs.length
    );

    let history: Record<string, unknown> = {};
    if (fs.existsSync(RESULTS_FILE)) {
      try {
        history = JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf-8')) as Record<string, unknown>;
      } catch {
        history = {};
      }
    }

    const runSummary = {
      timestamp: new Date().toISOString(),
      phase,
      passedCount: caseResults.filter((r) => r.passed).length,
      totalCount: caseResults.length,
      avgFastReplyMs: avgFastMs,
      fastSamplesMs,
      cases: caseResults,
    };

    const nextHistory = {
      ...history,
      [phase]: runSummary,
      runs: [...(Array.isArray(history.runs) ? history.runs : []), runSummary].slice(-20),
    };

    const beforeEntry = nextHistory.before as { avgFastReplyMs?: number } | undefined;
    const afterEntry = nextHistory.after as { avgFastReplyMs?: number } | undefined;
    let slowdownPercent: number | null = null;
    if (
      typeof beforeEntry?.avgFastReplyMs === 'number' &&
      beforeEntry.avgFastReplyMs > 0 &&
      typeof afterEntry?.avgFastReplyMs === 'number'
    ) {
      slowdownPercent = Number(
        (
          ((afterEntry.avgFastReplyMs - beforeEntry.avgFastReplyMs) /
            beforeEntry.avgFastReplyMs) *
          100
        ).toFixed(1)
      );
      (nextHistory as Record<string, unknown>).comparison = {
        beforeAvgFastMs: beforeEntry.avgFastReplyMs,
        afterAvgFastMs: afterEntry.avgFastReplyMs,
        slowdownPercent,
        maxSlowdownPercent: MAX_SLOWDOWN_PERCENT,
        withinSlowdownBudget: slowdownPercent <= MAX_SLOWDOWN_PERCENT,
      };
    }

    fs.writeFileSync(RESULTS_FILE, JSON.stringify(nextHistory, null, 2));
    console.log(JSON.stringify({ runSummary, slowdownPercent }, null, 2));
  } finally {
    if (child?.pid) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // ignore
      }
    }
    restoreCrustState(originalEntries);
  }
}

const argPhase = process.argv.includes('--phase=before') ? 'before' : 'after';
runEval(argPhase).catch((err) => {
  console.error('EVAL FAILED:', err);
  process.exit(1);
});
