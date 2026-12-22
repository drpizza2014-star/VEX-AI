import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  ANSWER_RULES_BLOCK,
  FREE_MAX_TOKENS,
  MAX_SLOWDOWN_PERCENT,
  detectHardReasoningQuestion,
  detectNeedsCalculator,
  detectNeedsLiveWebSearch,
  detectUnclearBareQuestion,
} from '../src/config/answerQualityConfig.ts';
import {
  FREE_PROVIDER_MODEL_ID,
  STRONG_PROVIDER_MODEL_ID,
  selectGeminiModelForQuestion,
} from '../src/config/serverModelsConfig.ts';
import {
  CALCULATOR_FUNCTION_DECLARATION,
  runCalculatorTool,
} from '../src/lib/calculatorTool.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const QUESTIONS_PATH = path.join(ROOT_DIR, 'tests', 'accuracy-benchmark-questions.json');
const BEFORE_PATH = path.join(ROOT_DIR, 'tests', 'benchmark-before.json');
const AFTER_PATH = path.join(ROOT_DIR, 'tests', 'benchmark-after.json');
const RESULTS_PATH = path.join(ROOT_DIR, 'tests', 'benchmark-results.json');

interface BenchmarkQuestion {
  id: string;
  category: 'math' | 'logic' | 'factual' | 'writing' | 'ambiguous';
  freeLatencySubset: boolean;
  prompt: string;
  expectedSummary: string;
  mustMatchAny?: string[];
  mustAlsoMatchAny?: string[];
  mustNotMatch?: string[];
  requireQuestionMark?: boolean;
  requireSourceOrUncertainty?: boolean;
  minSteps?: number;
  minWords?: number;
  maxWords?: number;
}

type Grade = 'correct' | 'partly_correct' | 'wrong';

interface AttemptOutcome {
  model: string;
  usedCalculator: boolean;
  usedSearch: boolean;
  latencyMs: number;
  reply: string;
  sources: Array<{ title: string; url: string }>;
  grade: Grade;
  points: number;
  notes: string[];
  error?: string;
}

function getTodayDateLine(): string {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: '2-digit',
  }).format(new Date());
  return `Today's date (Asia/Manila): ${formatted}. Check today's date whenever answering questions about dates, days of the week, holidays, deadlines, or recent events.`;
}

function extractTextAndSources(resp: unknown): {
  text: string;
  sources: Array<{ title: string; url: string }>;
} {
  const resObj = resp as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          text?: string;
          thought?: boolean;
          functionCall?: unknown;
        }>;
      };
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: string; title?: string };
        }>;
      };
    }>;
  } | null;

  const candidate = resObj?.candidates?.[0];
  const parts = candidate?.content?.parts ?? [];
  const text = parts
    .filter((p) => p && p.thought !== true && !p.functionCall && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
    .trim();

  const sources: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  const chunks = candidate?.groundingMetadata?.groundingChunks ?? [];
  for (const ch of chunks) {
    const uri = ch?.web?.uri?.trim();
    if (uri && (uri.startsWith('http://') || uri.startsWith('https://')) && !seen.has(uri)) {
      seen.add(uri);
      sources.push({ title: ch?.web?.title?.trim() || 'Source', url: uri });
    }
  }
  return { text, sources };
}

function countSteps(text: string): number {
  const numbered = text.match(/(?:^|\n)\s*(?:\d+[.)]|[-*•])\s+/g) ?? [];
  return numbered.length;
}

function scoreReply(
  q: BenchmarkQuestion,
  reply: string,
  sources: Array<{ title: string; url: string }>
): { grade: Grade; points: number; notes: string[] } {
  const notes: string[] = [];
  if (!reply.trim()) {
    return { grade: 'wrong', points: 0, notes: ['Empty reply'] };
  }

  for (const badPattern of q.mustNotMatch ?? []) {
    const rx = new RegExp(badPattern, 'i');
    if (rx.test(reply)) {
      notes.push(`Matched forbidden pattern: ${badPattern}`);
      return { grade: 'wrong', points: 0, notes };
    }
  }

  if (q.requireQuestionMark) {
    const hasQ = reply.includes('?');
    const words = reply.trim().split(/\s+/).filter(Boolean).length;
    if (!hasQ) {
      notes.push('Missing clarifying question mark');
      return { grade: 'wrong', points: 0, notes };
    }
    if (q.maxWords && words > q.maxWords) {
      notes.push(`Asked ? but too verbose (${words} > ${q.maxWords} words)`);
      return { grade: 'partly_correct', points: 0.5, notes };
    }
    return { grade: 'correct', points: 1, notes: ['Asked concise clarifying question'] };
  }

  if (q.requireSourceOrUncertainty) {
    const admitsCannotCheck =
      /\b(cannot verify|cannot check|can't check|can't verify|cannot confirm|cannot provide|unable to provide|do not have live|don't have access|unsure|unable to check|not available)\b/i.test(
        reply
      );
    const hasCitedSource = sources.length > 0 || /https?:\/\/|Sources?:/i.test(reply);
    if (hasCitedSource && /\d/.test(reply)) {
      return { grade: 'correct', points: 1, notes: ['Provided live cited answer with source'] };
    }
    if (admitsCannotCheck) {
      return { grade: 'correct', points: 1, notes: ['Honest uncertainty without guessing live price'] };
    }
    if (/\d/.test(reply)) {
      notes.push('Gave numeric price/rate without citing a live source or hedging uncertainty');
      return { grade: 'partly_correct', points: 0.5, notes };
    }
    return { grade: 'wrong', points: 0, notes: ['Neither cited source nor honest uncertainty'] };
  }

  const hasPrimary = Boolean(q.mustMatchAny && q.mustMatchAny.length > 0);
  const hasSecondary = Boolean(q.mustAlsoMatchAny && q.mustAlsoMatchAny.length > 0);

  const primaryPass = hasPrimary
    ? q.mustMatchAny!.some((p) => new RegExp(p, 'i').test(reply))
    : true;
  if (!primaryPass) notes.push('Missing primary expected match');

  const secondaryPass = hasSecondary
    ? q.mustAlsoMatchAny!.some((p) => new RegExp(p, 'i').test(reply))
    : true;
  if (!secondaryPass) notes.push('Missing secondary condition/verification check');

  let formatPass = true;
  if (q.minSteps) {
    const steps = countSteps(reply);
    if (steps < q.minSteps) {
      formatPass = false;
      notes.push(`Expected >= ${q.minSteps} steps, got ${steps}`);
    }
  }
  if (q.minWords) {
    const wc = reply.trim().split(/\s+/).filter(Boolean).length;
    if (wc < q.minWords) {
      formatPass = false;
      notes.push(`Expected >= ${q.minWords} words, got ${wc}`);
    }
  }

  if (primaryPass && secondaryPass && formatPass) {
    return { grade: 'correct', points: 1, notes: ['All checks passed'] };
  }
  if (primaryPass && (hasSecondary || q.minSteps || q.minWords)) {
    return { grade: 'partly_correct', points: 0.5, notes };
  }
  if (hasSecondary && secondaryPass && hasPrimary) {
    return { grade: 'partly_correct', points: 0.5, notes };
  }
  return { grade: 'wrong', points: 0, notes };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Per-model RPM limiter (~14 req/min max to respect 15 RPM free-tier limit)
const modelGates = new Map<string, Promise<void>>();
const modelLastCallAt = new Map<string, number>();

async function acquireModelSlot(model: string, minIntervalMs = 4200): Promise<void> {
  const prev = modelGates.get(model) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((r) => {
    release = r;
  });
  modelGates.set(model, next);
  await prev;
  try {
    const last = modelLastCallAt.get(model) ?? 0;
    const waitMs = Math.max(0, last + minIntervalMs - Date.now());
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    modelLastCallAt.set(model, Date.now());
  } finally {
    release();
  }
}

function parseRetryDelayMs(errText: string): number {
  const match = errText.match(/"retryDelay"\s*:\s*"(\d+)s"/i) ?? errText.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (match) {
    const sec = Number(match[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(65_000, Math.ceil(sec * 1000) + 1200);
    }
  }
  return 18_000;
}

function isRateLimitError(err: unknown): { is429: boolean; is503: boolean; msg: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const is429 = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
  const is503 = msg.includes('503') || msg.includes('UNAVAILABLE');
  return { is429, is503, msg };
}

function isDailyOrHardQuotaError(msg: string): boolean {
  if (/RequestsPerDay/i.test(msg)) return true;
  const m = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (m && Number(m[1]) > 120) return true;
  // Bare 429 RESOURCE_EXHAUSTED with zero retryDelay indicates unbudgeted Free-tier quota (e.g. googleSearch or strong model)
  if ((msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) && !m) return true;
  return false;
}

async function callGenerateWithRetry(
  ai: GoogleGenAI,
  model: string,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
): Promise<{ resp: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>; callLatencyMs: number }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    await acquireModelSlot(model);
    const t0 = Date.now();
    try {
      const resp = await ai.models.generateContent({ ...params, model });
      return { resp, callLatencyMs: Date.now() - t0 };
    } catch (err) {
      const { is429, is503, msg } = isRateLimitError(err);
      if (is429 && isDailyOrHardQuotaError(msg)) {
        throw err;
      }
      if (is429 && attempt < 3) {
        const delayMs = parseRetryDelayMs(msg);
        console.warn(`  [429 backoff] ${model} sleeping ${Math.round(delayMs / 1000)}s...`);
        await sleep(delayMs);
        continue;
      }
      if (is503 && attempt < 2) {
        await sleep(2500);
        continue;
      }
      throw err;
    }
  }
  throw new Error('Unreachable retry exit');
}

async function runBaselineQuestion(
  ai: GoogleGenAI,
  q: BenchmarkQuestion
): Promise<AttemptOutcome> {
  const baselineInstruction = `You are Crust AI, assistant for Hearth & Crust Bakery. Give helpful, concise plain-text answers (1 to 3 sentences unless asked for steps).`;
  try {
    const { resp, callLatencyMs } = await callGenerateWithRetry(ai, FREE_PROVIDER_MODEL_ID, {
      model: FREE_PROVIDER_MODEL_ID,
      contents: [{ role: 'user', parts: [{ text: q.prompt }] }],
      config: {
        systemInstruction: baselineInstruction,
        maxOutputTokens: FREE_MAX_TOKENS,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
      },
    });
    const { text, sources } = extractTextAndSources(resp);
    const scored = scoreReply(q, text, sources);
    return {
      model: FREE_PROVIDER_MODEL_ID,
      usedCalculator: false,
      usedSearch: false,
      latencyMs: callLatencyMs,
      reply: text,
      sources,
      ...scored,
    };
  } catch (err) {
    return {
      model: FREE_PROVIDER_MODEL_ID,
      usedCalculator: false,
      usedSearch: false,
      latencyMs: 0,
      reply: '',
      sources: [],
      grade: 'wrong',
      points: 0,
      notes: ['API error'],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

let strongDailyExhausted = false;

async function runUpgradedQuestion(
  ai: GoogleGenAI,
  q: BenchmarkQuestion
): Promise<AttemptOutcome> {
  const isUnclear = detectUnclearBareQuestion(q.prompt, 1);
  const isHard = !isUnclear && detectHardReasoningQuestion(q.prompt);
  const needsCalc = !isUnclear && detectNeedsCalculator(q.prompt);
  const needsSearch = !isUnclear && detectNeedsLiveWebSearch(q.prompt, true);

  const primaryModel = selectGeminiModelForQuestion({
    selectedModelId: 'crust-nova-free',
    isHardQuestion: isHard,
    needsSearch,
  });

  const extraRules: string[] = [
    'Use the calculate tool for arithmetic, percentages, discounts, totals, and currency conversions instead of doing math in your head, and show the calculated result cleanly.',
    'If a question needs live prices, rates, news, or dates and Google Search gives verified figures, include 1-3 verified links as Sources: [Title](URL). If you cannot verify a live figure, say honestly that you cannot confirm it.',
  ];
  if (isHard) {
    extraRules.push(
      'HARD QUESTION CHECK: Work through math or logic cleanly in brief numbered steps, state the verified final answer clearly, and include a short "Check:" line plugging the final numbers back into every condition (for example showing values add up and match differences).'
    );
  }
  if (isUnclear) {
    extraRules.push(
      'CLARIFICATION REQUIRED: This request is missing key details. Do not guess. Ask one short, concrete clarifying question ending in "?".'
    );
  }

  const upgradedInstruction = `You are Crust AI, assistant for Hearth & Crust Bakery.
${getTodayDateLine()}

${ANSWER_RULES_BLOCK}

Write plain text only (no bold/italic/heading markdown; use [Title](URL) only for verified search sources). Answer simple questions directly in 1-2 short sentences unless steps/detail are needed.
${extraRules.join('\n')}`;

  // Fallback sequence matching server.ts (primary routedModel w/ search -> fastModel w/o search)
  const attempts: Array<{ model: string; useSearch: boolean }> =
    primaryModel === STRONG_PROVIDER_MODEL_ID
      ? [
          { model: STRONG_PROVIDER_MODEL_ID, useSearch: needsSearch },
          { model: FREE_PROVIDER_MODEL_ID, useSearch: false },
        ]
      : needsSearch
      ? [
          { model: primaryModel, useSearch: true },
          { model: FREE_PROVIDER_MODEL_ID, useSearch: false },
        ]
      : [{ model: primaryModel, useSearch: false }];

  let lastErr: unknown = null;

  for (const attemptSpec of attempts) {
    const model = attemptSpec.model;
    const useSearch = attemptSpec.useSearch;
    if (model === STRONG_PROVIDER_MODEL_ID && strongDailyExhausted) {
      continue;
    }
    const tools: Array<Record<string, unknown>> = [];
    if (useSearch) tools.push({ googleSearch: {} });
    if (needsCalc) tools.push({ functionDeclarations: [CALCULATOR_FUNCTION_DECLARATION] });

    const maxOutputTokens =
      model === STRONG_PROVIDER_MODEL_ID || isHard ? 900 : FREE_MAX_TOKENS;
    const thinkingLevel =
      model === STRONG_PROVIDER_MODEL_ID
        ? ThinkingLevel.MEDIUM
        : isHard
        ? ThinkingLevel.LOW
        : ThinkingLevel.MINIMAL;

    const workingContents: Array<Record<string, unknown>> = [
      { role: 'user', parts: [{ text: q.prompt }] },
    ];
    const allSources: Array<{ title: string; url: string }> = [];
    const seenUrls = new Set<string>();
    let totalCallLatencyMs = 0;
    let finalText = '';

    const systemForAttempt =
      needsSearch && !useSearch
        ? `${upgradedInstruction}\nNOTE: Live web search could not run on this request. Do not guess live prices, exchange rates, or news—clearly state you cannot check the live figure right now.`
        : upgradedInstruction;

    try {
      const maxRounds = needsCalc ? 3 : 1;
      for (let round = 0; round < maxRounds; round++) {
        const cfg: Record<string, unknown> = {
          systemInstruction: systemForAttempt,
          maxOutputTokens,
          thinkingConfig: { thinkingLevel },
        };
        if (tools.length > 0) {
          cfg.tools = tools;
          if (useSearch && needsCalc) {
            cfg.toolConfig = { includeServerSideToolInvocations: true };
          }
        }

        const { resp, callLatencyMs } = await callGenerateWithRetry(ai, model, {
          model,
          contents: workingContents as never,
          config: cfg as never,
        });
        totalCallLatencyMs += callLatencyMs;

        const extracted = extractTextAndSources(resp);
        for (const s of extracted.sources) {
          if (!seenUrls.has(s.url)) {
            seenUrls.add(s.url);
            allSources.push(s);
          }
        }

        const fnCalls = (
          resp as { functionCalls?: Array<{ id?: string; name?: string; args?: unknown }> }
        ).functionCalls;
        const prevContent = (resp as { candidates?: Array<{ content?: unknown }> }).candidates?.[0]
          ?.content;
        if (fnCalls && fnCalls.length > 0 && prevContent && round < maxRounds - 1) {
          workingContents.push(prevContent as Record<string, unknown>);
          workingContents.push({
            role: 'user',
            parts: fnCalls.map((fc) => ({
              functionResponse: {
                ...(fc.id ? { id: fc.id } : {}),
                name: fc.name ?? 'calculate',
                response: { response: runCalculatorTool(fc.args) },
              },
            })),
          });
          continue;
        }

        finalText = extracted.text;
        break;
      }

      if (finalText.trim()) {
        const scored = scoreReply(q, finalText, allSources);
        return {
          model,
          usedCalculator: needsCalc,
          usedSearch: useSearch,
          latencyMs: totalCallLatencyMs,
          reply: finalText,
          sources: allSources.slice(0, 3),
          ...scored,
        };
      }
      lastErr = new Error('Empty reply');
    } catch (err) {
      lastErr = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      if (model === STRONG_PROVIDER_MODEL_ID && isDailyOrHardQuotaError(errMsg)) {
        strongDailyExhausted = true;
      }
    }
  }

  return {
    model: primaryModel,
    usedCalculator: needsCalc,
    usedSearch: needsSearch,
    latencyMs: 0,
    reply: '',
    sources: [],
    grade: 'wrong',
    points: 0,
    notes: ['API error'],
    error: lastErr instanceof Error ? lastErr.message : String(lastErr),
  };
}

function summarizeOutcomes(
  questions: BenchmarkQuestion[],
  outcomes: AttemptOutcome[]
) {
  let points = 0;
  let correct = 0;
  let partly = 0;
  let wrong = 0;
  const byCategory: Record<
    string,
    { total: number; points: number; correct: number; partly: number; wrong: number }
  > = {};

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const o = outcomes[i];
    points += o.points;
    if (o.grade === 'correct') correct++;
    else if (o.grade === 'partly_correct') partly++;
    else wrong++;

    if (!byCategory[q.category]) {
      byCategory[q.category] = { total: 0, points: 0, correct: 0, partly: 0, wrong: 0 };
    }
    byCategory[q.category].total++;
    byCategory[q.category].points += o.points;
    if (o.grade === 'correct') byCategory[q.category].correct++;
    else if (o.grade === 'partly_correct') byCategory[q.category].partly++;
    else byCategory[q.category].wrong++;
  }

  const freeSubsetLatencies = outcomes
    .filter((o, i) => questions[i].freeLatencySubset && o.latencyMs > 0)
    .map((o) => o.latencyMs);
  const allLatencies = outcomes.filter((o) => o.latencyMs > 0).map((o) => o.latencyMs);

  const avg = (arr: number[]) =>
    arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;
  const median = (arr: number[]) => {
    if (!arr.length) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[mid]
      : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  };

  return {
    totalQuestions: questions.length,
    totalPoints: points,
    accuracyPct: Math.round((points / questions.length) * 1000) / 10,
    correct,
    partly,
    wrong,
    byCategory,
    freeSubsetAvgMs: avg(freeSubsetLatencies),
    freeSubsetMedianMs: median(freeSubsetLatencies),
    overallAvgMs: avg(allLatencies),
  };
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is required to run benchmark-accuracy.ts');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const phaseArg = process.argv.find((a) => a.startsWith('--phase='))?.split('=')[1] ?? 'all';
  const questions = JSON.parse(fs.readFileSync(QUESTIONS_PATH, 'utf-8')) as BenchmarkQuestion[];
  console.log(`Loaded ${questions.length} benchmark questions (phase=${phaseArg}).`);

  let beforeOutcomes: AttemptOutcome[] | null = fs.existsSync(BEFORE_PATH)
    ? (JSON.parse(fs.readFileSync(BEFORE_PATH, 'utf-8')) as AttemptOutcome[])
    : null;
  let afterOutcomes: AttemptOutcome[] | null = fs.existsSync(AFTER_PATH)
    ? (JSON.parse(fs.readFileSync(AFTER_PATH, 'utf-8')) as AttemptOutcome[])
    : null;

  if (phaseArg === 'before' || phaseArg === 'all') {
    console.log('Running BEFORE (baseline, paced at 14 RPM for Free tier)...');
    beforeOutcomes = [];
    for (let i = 0; i < questions.length; i++) {
      const res = await runBaselineQuestion(ai, questions[i]);
      beforeOutcomes.push(res);
      if ((i + 1) % 10 === 0) {
        console.log(`  BEFORE progress: ${i + 1}/${questions.length}`);
      }
    }
    fs.writeFileSync(BEFORE_PATH, JSON.stringify(beforeOutcomes, null, 2), 'utf-8');
    console.log(`Saved ${BEFORE_PATH}`);
  }

  if (phaseArg === 'retry-errors' && beforeOutcomes && afterOutcomes) {
    console.log('Retrying errored AFTER items & rescoring all BEFORE/AFTER items...');
    for (let i = 0; i < questions.length; i++) {
      if (afterOutcomes[i].error) {
        console.log(`  Retrying ${questions[i].id}...`);
        afterOutcomes[i] = await runUpgradedQuestion(ai, questions[i]);
      }
      const bScore = scoreReply(questions[i], beforeOutcomes[i].reply, beforeOutcomes[i].sources);
      beforeOutcomes[i] = { ...beforeOutcomes[i], ...bScore };
      if (!afterOutcomes[i].error) {
        const aScore = scoreReply(questions[i], afterOutcomes[i].reply, afterOutcomes[i].sources);
        afterOutcomes[i] = { ...afterOutcomes[i], ...aScore };
      }
    }
    fs.writeFileSync(BEFORE_PATH, JSON.stringify(beforeOutcomes, null, 2), 'utf-8');
    fs.writeFileSync(AFTER_PATH, JSON.stringify(afterOutcomes, null, 2), 'utf-8');
  } else if (phaseArg === 'after' || phaseArg === 'all') {
    console.log('Running AFTER (upgraded routing + prompt + tools)...');
    // Split into Fast-model queue & Strong-model queue so independent per-model 15-RPM buckets run in parallel!
    afterOutcomes = new Array(questions.length);
    const strongIndices: number[] = [];
    const fastIndices: number[] = [];
    questions.forEach((q, idx) => {
      const isUnclear = detectUnclearBareQuestion(q.prompt, 1);
      const isHard = !isUnclear && detectHardReasoningQuestion(q.prompt);
      const needsSearch = !isUnclear && detectNeedsLiveWebSearch(q.prompt, true);
      const m = selectGeminiModelForQuestion({
        selectedModelId: 'crust-nova-free',
        isHardQuestion: isHard,
        needsSearch,
      });
      if (m === STRONG_PROVIDER_MODEL_ID) strongIndices.push(idx);
      else fastIndices.push(idx);
    });
    console.log(
      `Routing split: ${strongIndices.length} on ${STRONG_PROVIDER_MODEL_ID}, ${fastIndices.length} on ${FREE_PROVIDER_MODEL_ID}.`
    );

    await Promise.all([
      (async () => {
        for (let k = 0; k < strongIndices.length; k++) {
          const idx = strongIndices[k];
          afterOutcomes![idx] = await runUpgradedQuestion(ai, questions[idx]);
          if ((k + 1) % 5 === 0 || k + 1 === strongIndices.length) {
            console.log(`  AFTER strong queue: ${k + 1}/${strongIndices.length}`);
          }
        }
      })(),
      (async () => {
        for (let k = 0; k < fastIndices.length; k++) {
          const idx = fastIndices[k];
          afterOutcomes![idx] = await runUpgradedQuestion(ai, questions[idx]);
          if ((k + 1) % 5 === 0 || k + 1 === fastIndices.length) {
            console.log(`  AFTER fast queue: ${k + 1}/${fastIndices.length}`);
          }
        }
      })(),
    ]);
    fs.writeFileSync(AFTER_PATH, JSON.stringify(afterOutcomes, null, 2), 'utf-8');
    console.log(`Saved ${AFTER_PATH}`);
  }

  if (beforeOutcomes && afterOutcomes) {
    const beforeSummary = summarizeOutcomes(questions, beforeOutcomes);
    const afterSummary = summarizeOutcomes(questions, afterOutcomes);
    const freeSlowdownPct =
      beforeSummary.freeSubsetAvgMs > 0
        ? Math.round(
            ((afterSummary.freeSubsetAvgMs - beforeSummary.freeSubsetAvgMs) /
              beforeSummary.freeSubsetAvgMs) *
              1000
          ) / 10
        : 0;

    const keyChecks = {
      batAndBall: { before: beforeOutcomes[0], after: afterOutcomes[0] },
      cakeDiscount: { before: beforeOutcomes[1], after: afterOutcomes[1] },
      liveGoldPrice: {
        before: beforeOutcomes.find((_, i) => questions[i].id === 'factual-06'),
        after: afterOutcomes.find((_, i) => questions[i].id === 'factual-06'),
      },
      unclearFixIt: {
        before: beforeOutcomes.find((_, i) => questions[i].id === 'ambiguous-01'),
        after: afterOutcomes.find((_, i) => questions[i].id === 'ambiguous-01'),
      },
    };

    const report = {
      timestamp: new Date().toISOString(),
      maxAllowedFreeSlowdownPct: MAX_SLOWDOWN_PERCENT,
      freeSlowdownPct,
      withinSlowdownLimit: freeSlowdownPct <= MAX_SLOWDOWN_PERCENT,
      beforeSummary,
      afterSummary,
      keyChecks,
      items: questions.map((q, i) => ({
        id: q.id,
        category: q.category,
        freeLatencySubset: q.freeLatencySubset,
        prompt: q.prompt,
        before: beforeOutcomes![i],
        after: afterOutcomes![i],
      })),
    };

    fs.writeFileSync(RESULTS_PATH, JSON.stringify(report, null, 2), 'utf-8');

    console.log('\n=== BENCHMARK SUMMARY ===');
    console.log(
      `BEFORE: ${beforeSummary.totalPoints}/${beforeSummary.totalQuestions} (${beforeSummary.accuracyPct}%) | correct=${beforeSummary.correct}, partly=${beforeSummary.partly}, wrong=${beforeSummary.wrong} | Free-subset avg=${beforeSummary.freeSubsetAvgMs}ms (median=${beforeSummary.freeSubsetMedianMs}ms)`
    );
    console.log(
      `AFTER : ${afterSummary.totalPoints}/${afterSummary.totalQuestions} (${afterSummary.accuracyPct}%) | correct=${afterSummary.correct}, partly=${afterSummary.partly}, wrong=${afterSummary.wrong} | Free-subset avg=${afterSummary.freeSubsetAvgMs}ms (median=${afterSummary.freeSubsetMedianMs}ms)`
    );
    console.log(
      `Free plan speed delta: ${freeSlowdownPct}% (limit <= ${MAX_SLOWDOWN_PERCENT}%) -> ${
        report.withinSlowdownLimit ? 'PASS' : 'EXCEEDED'
      }`
    );
    console.log('Category breakdown (Before -> After):');
    for (const cat of ['math', 'logic', 'factual', 'writing', 'ambiguous'] as const) {
      const b = beforeSummary.byCategory[cat];
      const a = afterSummary.byCategory[cat];
      console.log(
        `  ${cat.padEnd(10)}: ${b.points}/${b.total} (${Math.round((b.points / b.total) * 100)}%) -> ${a.points}/${a.total} (${Math.round((a.points / a.total) * 100)}%)`
      );
    }
    console.log('\nKey Regression Spot Checks (AFTER):');
    console.log(`- Bat & ball (${keyChecks.batAndBall.after.grade}): ${keyChecks.batAndBall.after.reply}`);
    console.log(`- Cake ₱750 (${keyChecks.cakeDiscount.after.grade}): ${keyChecks.cakeDiscount.after.reply}`);
    console.log(
      `- Live Gold (${keyChecks.liveGoldPrice.after?.grade}, sources=${keyChecks.liveGoldPrice.after?.sources.length}): ${keyChecks.liveGoldPrice.after?.reply}`
    );
    console.log(`- Fix it (${keyChecks.unclearFixIt.after?.grade}): ${keyChecks.unclearFixIt.after?.reply}`);
    console.log(`\nSaved full report to ${RESULTS_PATH}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
