import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  Activity,
  AlertTriangle,
  Bot,
  Bug,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Database,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  GitBranch,
  GitPullRequest,
  History,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CodeAnalysisFileInput,
  CodeAnalysisReport,
  CodeRepairResult,
} from '../types/bugDetector.ts';
import type { ProjectCompletionReport } from '../types/qaEngine.ts';
import type { DiagnosticReport } from '../types/diagnostics.ts';
import type { ProjectMemoryRecord } from '../types/projectMemory.ts';
import type {
  AgentPermissions,
  MultiAgentOrchestrationResult,
  SpecialistAgentRole,
} from '../types/multiAgent.ts';
import { analyzeProjectCode } from '../lib/codeBugAnalyzer.ts';
import { triggerBlobDownload } from '../lib/fileBuilder.ts';
import { sanitizeGeneratedHtml, validateSafeRelativePath } from '../lib/securityUtils.ts';
import {
  createProjectMemory,
  deleteProjectMemory,
  getActiveProjectId,
  listProjects,
  markProjectResumed,
  PROJECT_MEMORY_UPDATED_EVENT,
  upsertProjectMemory,
} from '../lib/projectMemoryStore.ts';
import {
  compareVersionSnapshots,
  deleteProjectSnapshot,
  listProjectVersions,
  PROJECT_VERSIONS_UPDATED_EVENT,
  saveProjectSnapshot,
  type ProjectVersionSnapshot,
} from '../lib/projectVersionStore.ts';
import {
  buildDiagnosticReportFromEvents,
  clearClientDiagnosticEvents,
  DIAGNOSTICS_UPDATED_EVENT,
  listDiagnosticEvents,
  READ_ONLY_DIAGNOSTICS_NOTICE,
  recordDiagnosticEvent,
} from '../lib/performanceMonitor.ts';
import { AGENT_ROLE_META, DEFAULT_AGENT_PERMISSIONS } from '../lib/multiAgentConfig.ts';
import { apiUrl, crustAuthHeaders } from '../lib/runtimeOrigin.ts';

type HubTab = 'ide' | 'quality' | 'memory' | 'agents' | 'ops';

interface VexWorkspaceHubViewProps {
  authToken?: string | null;
  onResumeProjectInChat?: (project: ProjectMemoryRecord) => void;
}

interface StoredIntegrationPublic {
  id: string;
  name: string;
  baseUrl: string;
  authType: 'none' | 'bearer' | 'header';
  headerName?: string;
  maskedSecret?: string;
  lastTestStatus?: number;
  lastTestOk?: boolean;
  lastTestLatencyMs?: number;
  lastTestError?: string;
  lastTestedAt?: string;
}

const DEFAULT_WORKSPACE_FILES: CodeAnalysisFileInput[] = [
  {
    path: 'index.html',
    content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>VEX Workspace App</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="card">
    <h1>VEX Workspace</h1>
    <p id="status">Ready to build, analyze, test, and export.</p>
    <button id="btn">Test Action</button>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
  },
  {
    path: 'style.css',
    content: `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: #09090b;
  color: #fafafa;
  font-family: system-ui, sans-serif;
}
.card {
  border: 1px solid #27272a;
  background: #111113;
  border-radius: 16px;
  padding: 24px 28px;
  max-width: 360px;
  text-align: center;
}
button {
  margin-top: 12px;
  padding: 10px 18px;
  border-radius: 10px;
  border: 0;
  background: #fafafa;
  color: #09090b;
  font-weight: 600;
  cursor: pointer;
}`,
  },
  {
    path: 'app.js',
    content: `const btn = document.getElementById('btn');
const status = document.getElementById('status');
let clicks = 0;

if (btn && status) {
  btn.addEventListener('click', () => {
    clicks += 1;
    status.textContent = 'Clicked ' + clicks + ' time(s).';
    console.log('Action triggered:', clicks);
  });
}`,
  },
];

const WORKSPACE_FILES_KEY = 'vex_dev_workspace_files_v1';

function loadWorkspaceFiles(): CodeAnalysisFileInput[] {
  if (typeof window === 'undefined') return DEFAULT_WORKSPACE_FILES;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_FILES_KEY);
    if (!raw) return DEFAULT_WORKSPACE_FILES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_WORKSPACE_FILES;
  } catch {
    return DEFAULT_WORKSPACE_FILES;
  }
}

export function VexWorkspaceHubView({
  authToken = null,
  onResumeProjectInChat,
}: VexWorkspaceHubViewProps) {
  const [hubTab, setHubTab] = useState<HubTab>('ide');

  // --- IDE Workspace State ---
  const [projectName, setProjectName] = useState('VEX Project');
  const [files, setFiles] = useState<CodeAnalysisFileInput[]>(() => loadWorkspaceFiles());
  const [selectedPath, setSelectedPath] = useState<string>(() => loadWorkspaceFiles()[0]?.path ?? 'index.html');
  const [newFilePath, setNewFilePath] = useState('');
  const [ideNotice, setIdeNotice] = useState<string | null>(null);
  const [consoleLogs, setConsoleLogs] = useState<Array<{ level: 'log' | 'error'; text: string }>>([]);
  const [terminalAuth, setTerminalAuth] = useState(false);
  const [terminalCmd, setTerminalCmd] = useState('ls');
  const [terminalHistory, setTerminalHistory] = useState<Array<{ cmd: string; out: string; err?: string }>>([]);
  const [terminalBusy, setTerminalBusy] = useState(false);

  // --- Bugs, Repair, Refactor, Error Explainer, QA, Tests, Docs ---
  const [analysisReport, setAnalysisReport] = useState<CodeAnalysisReport | null>(null);
  const [repairResult, setRepairResult] = useState<CodeRepairResult | null>(null);
  const [repairAuthorized, setRepairAuthorized] = useState(false);
  const [refactorFocus, setRefactorFocus] = useState('readability, modularity, and maintainability');
  const [refactorResult, setRefactorResult] = useState<{ changes: string[]; verified: boolean; backupId: string } | null>(null);
  const [qaReport, setQaReport] = useState<ProjectCompletionReport | null>(null);
  const [testReport, setTestReport] = useState<{
    passed: number;
    failed: number;
    skipped: number;
    tests: Array<{ suite: string; name: string; status: 'passed' | 'failed' | 'skipped'; details: string }>;
  } | null>(null);
  const [docsMarkdown, setDocsMarkdown] = useState('');
  const [errorInput, setErrorInput] = useState('');
  const [errorExplanation, setErrorExplanation] = useState<{
    verifiedCauses?: string[];
    hypotheses?: string[];
    plainExplanation?: string;
    solutions?: string[];
    correctedCode?: string | null;
  } | null>(null);
  const [qualityBusy, setQualityBusy] = useState<string | null>(null);
  const [qualityError, setQualityError] = useState<string | null>(null);

  // --- Memory & Version Control ---
  const [projects, setProjects] = useState<ProjectMemoryRecord[]>(() => listProjects());
  const [activeProjId, setActiveProjId] = useState<string | null>(() => getActiveProjectId());
  const [newProjName, setNewProjName] = useState('');
  const [newProjLangs, setNewProjLangs] = useState('TypeScript, React');
  const [newProjReq, setNewProjReq] = useState('');
  const [newTaskText, setNewTaskText] = useState('');
  const [newDecisionText, setNewDecisionText] = useState('');
  const [versions, setVersions] = useState<ProjectVersionSnapshot[]>(() => listProjectVersions());
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [pendingRollback, setPendingRollback] = useState<ProjectVersionSnapshot | null>(null);

  // --- Multi-Agent ---
  const [agentPrompt, setAgentPrompt] = useState('');
  const [agentPermissions, setAgentPermissions] = useState<AgentPermissions>(DEFAULT_AGENT_PERMISSIONS);
  const [agentResult, setAgentResult] = useState<MultiAgentOrchestrationResult | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);

  // --- Diagnostics, API Integrations & GitHub ---
  const [clientDiagReport, setClientDiagReport] = useState<DiagnosticReport>(() =>
    buildDiagnosticReportFromEvents(listDiagnosticEvents())
  );
  const [serverDiagReport, setServerDiagReport] = useState<DiagnosticReport | null>(null);
  const [integrations, setIntegrations] = useState<StoredIntegrationPublic[]>([]);
  const [intName, setIntName] = useState('');
  const [intUrl, setIntUrl] = useState('');
  const [intAuthType, setIntAuthType] = useState<'none' | 'bearer' | 'header'>('none');
  const [intHeaderName, setIntHeaderName] = useState('X-API-Key');
  const [intSecret, setIntSecret] = useState('');
  const [intMsg, setIntMsg] = useState<string | null>(null);
  const [ghStatus, setGhStatus] = useState<{ configured: boolean; note: string } | null>(null);
  const [ghOwner, setGhOwner] = useState('');
  const [ghRepo, setGhRepo] = useState('');
  const [ghBranch, setGhBranch] = useState('main');
  const [ghNewBranch, setGhNewBranch] = useState('');
  const [ghTree, setGhTree] = useState<Array<{ path?: string; type?: string }>>([]);
  const [ghConfirmWrite, setGhConfirmWrite] = useState(false);
  const [ghMsg, setGhMsg] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement>(null);

  const headers = useMemo(
    () =>
      crustAuthHeaders({
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      }),
    [authToken]
  );

  // Persist workspace files automatically
  useEffect(() => {
    try {
      window.localStorage.setItem(WORKSPACE_FILES_KEY, JSON.stringify(files));
    } catch {}
  }, [files]);

  // Listen to storage events for memory, versions, diagnostics
  useEffect(() => {
    const syncMem = () => {
      setProjects(listProjects());
      setActiveProjId(getActiveProjectId());
    };
    const syncVer = () => setVersions(listProjectVersions());
    const syncDiag = () => setClientDiagReport(buildDiagnosticReportFromEvents(listDiagnosticEvents()));
    window.addEventListener(PROJECT_MEMORY_UPDATED_EVENT, syncMem);
    window.addEventListener(PROJECT_VERSIONS_UPDATED_EVENT, syncVer);
    window.addEventListener(DIAGNOSTICS_UPDATED_EVENT, syncDiag);
    return () => {
      window.removeEventListener(PROJECT_MEMORY_UPDATED_EVENT, syncMem);
      window.removeEventListener(PROJECT_VERSIONS_UPDATED_EVENT, syncVer);
      window.removeEventListener(DIAGNOSTICS_UPDATED_EVENT, syncDiag);
    };
  }, []);

  // Capture live sandboxed preview console & errors via postMessage
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || d.source !== 'vex-ws-preview') return;
      if (d.type === 'log' || d.type === 'error') {
        setConsoleLogs((prev) => [...prev.slice(-39), { level: d.type, text: String(d.text || '') }]);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  const loadOpsData = useCallback(async () => {
    try {
      const [diagRes, intRes, ghRes] = await Promise.all([
        fetch(apiUrl('/api/diagnostics/report'), { headers }),
        fetch(apiUrl('/api/integrations'), { headers }),
        fetch(apiUrl('/api/github/status'), { headers }),
      ]);
      if (diagRes.ok) {
        const d = (await diagRes.json()) as { report?: DiagnosticReport };
        if (d.report) setServerDiagReport(d.report);
      }
      if (intRes.ok) {
        const d = (await intRes.json()) as { integrations?: StoredIntegrationPublic[] };
        if (Array.isArray(d.integrations)) setIntegrations(d.integrations);
      }
      if (ghRes.ok) {
        const d = (await ghRes.json()) as { configured: boolean; note: string };
        setGhStatus(d);
      }
    } catch {}
  }, [headers]);

  useEffect(() => {
    if (hubTab === 'ops') {
      void loadOpsData();
    }
  }, [hubTab, loadOpsData]);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];

  const previewHtml = useMemo(() => {
    const htmlEntry = files.find((f) => f.path.toLowerCase().endsWith('.html'));
    if (!htmlEntry) {
      return `<!DOCTYPE html><html><body style="background:#09090b;color:#a1a1aa;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0"><p>Add an index.html file to see a live sandboxed preview.</p></body></html>`;
    }
    let html = sanitizeGeneratedHtml(htmlEntry.content);
    const cssFiles = files.filter((f) => f.path.toLowerCase().endsWith('.css'));
    const jsFiles = files.filter((f) => /\.(?:js|mjs)$/i.test(f.path));
    const consoleBridge = `<script>
(function(){
  const post=(type,text)=>{try{window.parent.postMessage({source:'vex-ws-preview',type,text:String(text)},'*');}catch{}};
  const origLog=console.log.bind(console);
  console.log=(...a)=>{post('log',a.map(x=>typeof x==='object'?JSON.stringify(x):String(x)).join(' '));origLog(...a);};
  window.addEventListener('error',(e)=>post('error',e.message||'Runtime error'));
  window.addEventListener('unhandledrejection',(e)=>post('error',e.reason?.message||String(e.reason||'Unhandled promise rejection')));
})();
</script>`;
    const styleTag = cssFiles.map((c) => `<style>${c.content}</style>`).join('\n');
    const scriptTag = jsFiles.map((j) => `<script>${j.content}<\/script>`).join('\n');
    html = html.replace(/<link[^>]+rel=["']stylesheet["'][^>]*>/gi, '');
    html = html.replace(/<script[^>]+src=["'][^"']+["'][^>]*><\/script>/gi, '');
    if (html.includes('</head>')) html = html.replace('</head>', `${consoleBridge}${styleTag}</head>`);
    else html = `${consoleBridge}${styleTag}${html}`;
    if (html.includes('</body>')) html = html.replace('</body>', `${scriptTag}</body>`);
    else html = `${html}${scriptTag}`;
    return html;
  }, [files]);

  const handleAddFile = () => {
    const check = validateSafeRelativePath(newFilePath);
    if (!check.ok) {
      setIdeNotice(check.error || 'Invalid file path.');
      return;
    }
    if (files.some((f) => f.path.toLowerCase() === check.path.toLowerCase())) {
      setIdeNotice('A file with that path already exists.');
      return;
    }
    const next = [...files, { path: check.path, content: '' }];
    setFiles(next);
    setSelectedPath(check.path);
    setNewFilePath('');
    setIdeNotice(`Created ${check.path}`);
  };

  const handleDeleteFile = (pathToDelete: string) => {
    if (files.length <= 1) {
      setIdeNotice('Keep at least one file in the workspace.');
      return;
    }
    const next = files.filter((f) => f.path !== pathToDelete);
    setFiles(next);
    if (selectedPath === pathToDelete) setSelectedPath(next[0].path);
  };

  const handleExportZip = async () => {
    const zip = new JSZip();
    for (const f of files) {
      const check = validateSafeRelativePath(f.path);
      if (check.ok) zip.file(check.path, f.content);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const slug = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vex-project';
    triggerBlobDownload(blob, `${slug}.zip`);
    setIdeNotice(`Exported ${files.length} file(s) as ${slug}.zip`);
  };

  const handleRunTerminal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!terminalCmd.trim()) return;
    setTerminalBusy(true);
    try {
      const res = await fetch(apiUrl('/api/terminal/exec'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          command: terminalCmd,
          files,
          authorized: terminalAuth,
          projectName,
        }),
      });
      const data = (await res.json()) as { result?: { stdout: string; stderr: string }; error?: string };
      if (!res.ok || !data.result) {
        setTerminalHistory((prev) => [...prev, { cmd: terminalCmd, out: '', err: data.error || 'Terminal error.' }]);
      } else if (data.result.stdout === '__CLEAR__') {
        setTerminalHistory([]);
      } else {
        setTerminalHistory((prev) => [...prev.slice(-19), { cmd: terminalCmd, out: data.result!.stdout, err: data.result!.stderr }]);
      }
      setTerminalCmd('');
    } catch {
      setTerminalHistory((prev) => [...prev, { cmd: terminalCmd, out: '', err: 'Network error calling terminal API.' }]);
    } finally {
      setTerminalBusy(false);
    }
  };

  // --- Quality Actions ---
  const runAnalyze = async () => {
    setQualityBusy('analyze');
    setQualityError(null);
    try {
      const res = await fetch(apiUrl('/api/code/analyze'), { method: 'POST', headers, body: JSON.stringify({ files }) });
      const data = (await res.json()) as { report?: CodeAnalysisReport; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error || 'Analysis failed.');
      setAnalysisReport(data.report);
      recordDiagnosticEvent({ kind: 'bug_scan', route: '/api/code/analyze', message: data.report.summary });
    } catch (err) {
      // Fallback local static analyzer if offline
      setAnalysisReport(analyzeProjectCode(files));
      setQualityError(err instanceof Error ? `${err.message} (showing local static scan)` : 'Server scan unavailable.');
    } finally {
      setQualityBusy(null);
    }
  };

  const runRepair = async () => {
    if (!repairAuthorized) {
      setQualityError('Tick the authorization checkbox first to allow automatic code repair.');
      return;
    }
    setQualityBusy('repair');
    setQualityError(null);
    try {
      const backup = saveProjectSnapshot({ projectName, label: 'Pre-repair backup', files, isAutoBackup: true });
      const res = await fetch(apiUrl('/api/code/repair'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ files, authorized: true }),
      });
      const data = (await res.json()) as { result?: CodeRepairResult; error?: string };
      if (!res.ok || !data.result) throw new Error(data.error || 'Repair failed.');
      setRepairResult(data.result);
      setAnalysisReport(data.result.afterReport);
      if (data.result.repaired && data.result.fixedFiles.length > 0) {
        setFiles(data.result.fixedFiles);
        setIdeNotice(`Auto-repair applied (backup saved as "${backup.label}").`);
      }
      recordDiagnosticEvent({
        kind: data.result.verified ? 'bug_repair_verified' : 'bug_repair_unverified',
        route: '/api/code/repair',
        message: data.result.statusMessage,
      });
    } catch (err) {
      setQualityError(err instanceof Error ? err.message : 'Auto-repair failed.');
      recordDiagnosticEvent({ kind: 'tool_failure', route: '/api/code/repair', message: String(err) });
    } finally {
      setQualityBusy(null);
    }
  };

  const runRefactor = async () => {
    setQualityBusy('refactor');
    setQualityError(null);
    try {
      const backup = saveProjectSnapshot({ projectName, label: 'Pre-refactor backup', files, isAutoBackup: true });
      const res = await fetch(apiUrl('/api/code/refactor'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ files, focus: refactorFocus }),
      });
      const data = (await res.json()) as {
        refactoredFiles?: CodeAnalysisFileInput[];
        changes?: string[];
        verified?: boolean;
        verificationReport?: CodeAnalysisReport;
        error?: string;
      };
      if (!res.ok || !data.refactoredFiles) throw new Error(data.error || 'Refactor failed.');
      setFiles(data.refactoredFiles);
      setRefactorResult({ changes: data.changes ?? [], verified: Boolean(data.verified), backupId: backup.id });
      if (data.verificationReport) setAnalysisReport(data.verificationReport);
    } catch (err) {
      setQualityError(err instanceof Error ? err.message : 'Refactoring failed.');
    } finally {
      setQualityBusy(null);
    }
  };

  const runQa = async () => {
    setQualityBusy('qa');
    setQualityError(null);
    const activeProj = projects.find((p) => p.id === activeProjId);
    try {
      const res = await fetch(apiUrl('/api/qa/verify'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          projectName,
          files,
          requirements: activeProj?.requirements ?? [],
        }),
      });
      const data = (await res.json()) as { report?: ProjectCompletionReport; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error || 'QA failed.');
      setQaReport(data.report);
    } catch (err) {
      setQualityError(err instanceof Error ? err.message : 'QA check failed.');
    } finally {
      setQualityBusy(null);
    }
  };

  const runTests = async () => {
    setQualityBusy('tests');
    setQualityError(null);
    try {
      const res = await fetch(apiUrl('/api/tests/run'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ projectName, files }),
      });
      const data = (await res.json()) as typeof testReport & { error?: string };
      if (!res.ok || !data.tests) throw new Error(data.error || 'Test run failed.');
      setTestReport({ passed: data.passed, failed: data.failed, skipped: data.skipped, tests: data.tests });
    } catch (err) {
      setQualityError(err instanceof Error ? err.message : 'Test execution failed.');
    } finally {
      setQualityBusy(null);
    }
  };

  const runDocs = async (enrichWithAi: boolean) => {
    setQualityBusy('docs');
    setQualityError(null);
    try {
      const res = await fetch(apiUrl('/api/docs/generate'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ projectName, files, enrichWithAi }),
      });
      const data = (await res.json()) as { markdown?: string; error?: string };
      if (!res.ok || !data.markdown) throw new Error(data.error || 'Doc generation failed.');
      setDocsMarkdown(data.markdown);
    } catch (err) {
      setQualityError(err instanceof Error ? err.message : 'Documentation generation failed.');
    } finally {
      setQualityBusy(null);
    }
  };

  const runExplainError = async () => {
    if (!errorInput.trim() && !activeFile?.content) return;
    setQualityBusy('explain');
    setQualityError(null);
    try {
      const res = await fetch(apiUrl('/api/errors/explain'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ errorText: errorInput, code: activeFile?.content, filePath: activeFile?.path }),
      });
      const data = (await res.json()) as { explanation?: typeof errorExplanation; error?: string };
      if (!res.ok || !data.explanation) throw new Error(data.error || 'Explanation failed.');
      setErrorExplanation(data.explanation);
    } catch (err) {
      setQualityError(err instanceof Error ? err.message : 'Could not explain error.');
    } finally {
      setQualityBusy(null);
    }
  };

  const handleRunAgents = async () => {
    if (!agentPrompt.trim()) return;
    setAgentBusy(true);
    setAgentError(null);
    try {
      const res = await fetch(apiUrl('/api/agents/orchestrate'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt: agentPrompt, code: activeFile?.content, permissions: agentPermissions }),
      });
      const data = (await res.json()) as { result?: MultiAgentOrchestrationResult; error?: string };
      if (!res.ok || !data.result) throw new Error(data.error || 'Orchestration failed.');
      setAgentResult(data.result);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Multi-agent request failed.');
    } finally {
      setAgentBusy(false);
    }
  };

  const activeProject = projects.find((p) => p.id === activeProjId) ?? null;

  const confirmRollback = () => {
    if (!pendingRollback) return;
    saveProjectSnapshot({
      projectName,
      label: `Safety backup before rollback to "${pendingRollback.label}"`,
      files,
      isAutoBackup: true,
    });
    setFiles(pendingRollback.files);
    setSelectedPath(pendingRollback.files[0]?.path ?? 'index.html');
    setIdeNotice(`Restored snapshot "${pendingRollback.label}" (auto-backup created).`);
    setPendingRollback(null);
  };

  const tabBtn = (id: HubTab, label: string, Icon: typeof Code2) => (
    <button
      key={id}
      type="button"
      onClick={() => setHubTab(id)}
      className={`min-h-[38px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
        hubTab === id
          ? 'bg-white text-zinc-950 font-semibold'
          : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white'
      }`}
    >
      <Icon className="w-3.5 h-3.5" />
      {label}
    </button>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#09090B] text-zinc-100">
      {/* Header + Sub-nav */}
      <div className="border-b border-zinc-800 bg-zinc-950 px-3 sm:px-5 py-3 shrink-0 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Code2 className="w-5 h-5 text-white shrink-0" />
            <input
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              aria-label="Project name"
              className="bg-transparent text-sm sm:text-base font-bold text-white border-b border-transparent focus:border-zinc-600 focus:outline-none min-w-[120px] max-w-[220px]"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                saveProjectSnapshot({ projectName, label: snapshotLabel || `Manual v${versions.length + 1}`, files });
                setSnapshotLabel('');
                setIdeNotice('Snapshot saved to version history.');
              }}
              className="min-h-[34px] px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" /> Snapshot
            </button>
            <button
              type="button"
              onClick={() => void handleExportZip()}
              className="min-h-[34px] px-3 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export ZIP
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {tabBtn('ide', 'IDE & Preview', Code2)}
          {tabBtn('quality', 'Bugs, QA & Docs', Bug)}
          {tabBtn('memory', 'Memory & Versions', Database)}
          {tabBtn('agents', 'Multi-Agent', Bot)}
          {tabBtn('ops', 'Diagnostics & Ops', Activity)}
        </div>
        {ideNotice && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-300 bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-1.5">
            <span className="truncate">{ideNotice}</span>
            <button type="button" onClick={() => setIdeNotice(null)} className="text-zinc-500 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-auto p-3 sm:p-5 pb-24 md:pb-8">
        {/* ==================== TAB 1: IDE & PREVIEW ==================== */}
        {hubTab === 'ide' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 max-w-7xl mx-auto">
            {/* File Explorer */}
            <div className="lg:col-span-3 rounded-2xl border border-zinc-800 bg-[#111113] p-3 space-y-2.5">
              <p className="text-xs font-semibold text-white">Project Explorer</p>
              <div className="space-y-1 max-h-56 overflow-auto">
                {files.map((f) => (
                  <div
                    key={f.path}
                    className={`flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                      activeFile?.path === f.path ? 'bg-white text-zinc-950 font-semibold' : 'bg-zinc-950 text-zinc-300 hover:bg-zinc-900'
                    }`}
                    onClick={() => setSelectedPath(f.path)}
                  >
                    <span className="truncate inline-flex items-center gap-1.5">
                      <FileCode2 className="w-3.5 h-3.5 shrink-0" /> {f.path}
                    </span>
                    <button
                      type="button"
                      aria-label={`Delete ${f.path}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteFile(f.path);
                      }}
                      className="opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800">
                <input
                  type="text"
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  placeholder="src/utils.js"
                  className="flex-1 min-w-0 min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 text-xs text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddFile}
                  aria-label="Add file"
                  className="min-w-[36px] min-h-[36px] rounded-lg bg-white text-zinc-950 inline-flex items-center justify-center cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* File Editor */}
            <div className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-[#111113] p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white truncate">{activeFile?.path}</p>
                <span className="text-[10px] text-zinc-500 tabular-nums">
                  {activeFile?.content.length ?? 0} chars
                </span>
              </div>
              <textarea
                value={activeFile?.content ?? ''}
                onChange={(e) =>
                  setFiles((prev) =>
                    prev.map((f) => (f.path === activeFile?.path ? { ...f, content: e.target.value } : f))
                  )
                }
                spellCheck={false}
                className="w-full min-h-[300px] lg:min-h-[380px] rounded-xl bg-zinc-950 border border-zinc-800 p-3 font-mono text-xs text-zinc-100 leading-relaxed focus:outline-none focus:border-zinc-600"
              />
            </div>

            {/* Live Sandboxed Preview + Console */}
            <div className="lg:col-span-4 rounded-2xl border border-zinc-800 bg-[#111113] p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" /> Sandboxed Live Preview
                </p>
                <button
                  type="button"
                  onClick={() => setConsoleLogs([])}
                  className="text-[10px] text-zinc-400 hover:text-white cursor-pointer"
                >
                  Clear logs
                </button>
              </div>
              <iframe
                ref={iframeRef}
                srcDoc={previewHtml}
                title="VEX Workspace Live Preview"
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                className="w-full h-56 rounded-xl border border-zinc-800 bg-[#09090B]"
              />
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-2 max-h-32 overflow-auto font-mono text-[11px] space-y-1">
                <p className="text-[10px] text-zinc-500 uppercase tracking-wider">Debug Console</p>
                {consoleLogs.length === 0 ? (
                  <p className="text-zinc-600">No console messages yet.</p>
                ) : (
                  consoleLogs.map((l, i) => (
                    <p key={i} className={l.level === 'error' ? 'text-red-300' : 'text-zinc-300'}>
                      [{l.level}] {l.text}
                    </p>
                  ))
                )}
              </div>
            </div>

            {/* Isolated Virtual Terminal */}
            <div className="lg:col-span-12 rounded-2xl border border-zinc-800 bg-[#111113] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5" /> Isolated Development Terminal (no host access)
                </p>
                <label className="text-[11px] text-zinc-300 inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={terminalAuth}
                    onChange={(e) => setTerminalAuth(e.target.checked)}
                    className="accent-white"
                  />
                  Authorize allowlisted commands
                </label>
              </div>
              <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 max-h-40 overflow-auto font-mono text-[11px] space-y-2">
                {terminalHistory.length === 0 ? (
                  <p className="text-zinc-500">Try: help, ls, tree, cat app.js, grep click, check, qa, docs</p>
                ) : (
                  terminalHistory.map((h, i) => (
                    <div key={i} className="space-y-0.5">
                      <p className="text-white">$ {h.cmd}</p>
                      {h.out && <pre className="text-zinc-300 whitespace-pre-wrap">{h.out}</pre>}
                      {h.err && <pre className="text-red-300 whitespace-pre-wrap">{h.err}</pre>}
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={(e) => void handleRunTerminal(e)} className="flex gap-2">
                <input
                  type="text"
                  value={terminalCmd}
                  onChange={(e) => setTerminalCmd(e.target.value)}
                  placeholder="Enter command (e.g. help, ls, check, qa, docs)"
                  className="flex-1 min-h-[38px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 font-mono text-xs text-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={terminalBusy}
                  className="min-h-[38px] px-4 rounded-xl bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {terminalBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  Run
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: BUGS, QA, REFACTOR, DOCS ==================== */}
        {hubTab === 'quality' && (
          <div className="max-w-5xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void runAnalyze()} disabled={Boolean(qualityBusy)} className="min-h-[38px] px-3.5 rounded-xl bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                <Bug className="w-3.5 h-3.5" /> Scan Bugs (esbuild)
              </button>
              <button type="button" onClick={() => void runRepair()} disabled={Boolean(qualityBusy)} className="min-h-[38px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                <Wrench className="w-3.5 h-3.5" /> Auto-Repair & Verify
              </button>
              <button type="button" onClick={() => void runQa()} disabled={Boolean(qualityBusy)} className="min-h-[38px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                <ClipboardCheck className="w-3.5 h-3.5" /> Run QA Report
              </button>
              <button type="button" onClick={() => void runTests()} disabled={Boolean(qualityBusy)} className="min-h-[38px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                <CheckCircle2 className="w-3.5 h-3.5" /> Run Automated Tests
              </button>
              <button type="button" onClick={() => void runDocs(false)} disabled={Boolean(qualityBusy)} className="min-h-[38px] px-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                <FileText className="w-3.5 h-3.5" /> Generate Docs
              </button>
              <label className="text-[11px] text-zinc-400 inline-flex items-center gap-1.5 ml-auto cursor-pointer">
                <input type="checkbox" checked={repairAuthorized} onChange={(e) => setRepairAuthorized(e.target.checked)} className="accent-white" />
                Authorize auto-repair edits
              </label>
            </div>

            {qualityBusy && (
              <div className="rounded-xl bg-zinc-900 border border-zinc-800 px-3 py-2 text-xs text-zinc-300 inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Running {qualityBusy}...
              </div>
            )}
            {qualityError && (
              <div className="rounded-xl bg-red-950/60 border border-red-900 px-3 py-2 text-xs text-red-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" /> {qualityError}
              </div>
            )}

            {/* Bug Scan & Repair Report */}
            {analysisReport && (
              <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                <p className="text-xs font-bold text-white">{analysisReport.summary}</p>
                {repairResult && (
                  <p className={`text-xs ${repairResult.verified ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {repairResult.statusMessage}
                  </p>
                )}
                {analysisReport.findings.length > 0 && (
                  <div className="space-y-1.5 max-h-56 overflow-auto">
                    {analysisReport.findings.map((f) => (
                      <div key={f.id} className="rounded-lg bg-zinc-950 border border-zinc-800 p-2 text-xs">
                        <p className="font-semibold text-white">
                          [{f.severity.toUpperCase()}] {f.filePath}{f.line ? `:${f.line}` : ''} · {f.category}
                        </p>
                        <p className="text-zinc-300 mt-0.5">{f.message}</p>
                        <p className="text-zinc-500 mt-0.5">Fix: {f.suggestion}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Refactoring Card */}
            <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
              <p className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5" /> Code Refactoring (preserves original backup)
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={refactorFocus}
                  onChange={(e) => setRefactorFocus(e.target.value)}
                  className="flex-1 min-w-[200px] min-h-[38px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white"
                />
                <button type="button" onClick={() => void runRefactor()} disabled={Boolean(qualityBusy)} className="min-h-[38px] px-4 rounded-xl bg-white text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50">
                  Refactor
                </button>
              </div>
              {refactorResult && (
                <div className="text-xs text-zinc-300 space-y-1 pt-1">
                  <p className="font-semibold">{refactorResult.verified ? 'Verified clean after refactor' : 'Review warnings/errors after refactor'}</p>
                  <ul className="list-disc pl-5 text-zinc-400">
                    {refactorResult.changes.map((c, i) => <li key={i}>{c}</li>)}
                  </ul>
                </div>
              )}
            </div>

            {/* QA Completion Report */}
            {qaReport && (
              <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                <p className="text-xs font-bold text-white">QA Completion Report — {qaReport.overallStatus.toUpperCase()}</p>
                <p className="text-xs text-zinc-400">{qaReport.summary}</p>
                {[...qaReport.failedChecks, ...qaReport.passedChecks, ...qaReport.warningChecks, ...qaReport.notRunChecks].map((c) => (
                  <p key={c.id} className="text-xs text-zinc-300">
                    <span className="font-mono uppercase text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-zinc-800">{c.status}</span>
                    {c.label}: <span className="text-zinc-500">{c.details}</span>
                  </p>
                ))}
                {qaReport.limitations.map((lim, i) => (
                  <p key={i} className="text-[11px] text-amber-300">Limitation: {lim}</p>
                ))}
              </div>
            )}

            {/* Automated Test Report */}
            {testReport && (
              <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                <p className="text-xs font-bold text-white tabular-nums">
                  Test Report: {testReport.passed} passed · {testReport.failed} failed · {testReport.skipped} skipped
                </p>
                {testReport.tests.map((t, i) => (
                  <p key={i} className="text-xs text-zinc-300">
                    <span className="font-mono uppercase text-[10px] mr-1.5 px-1.5 py-0.5 rounded bg-zinc-800">{t.suite}/{t.status}</span>
                    {t.name} — <span className="text-zinc-500">{t.details}</span>
                  </p>
                ))}
              </div>
            )}

            {/* Error Explainer */}
            <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
              <p className="text-xs font-bold text-white">Intelligent Error Explainer (verified vs hypotheses)</p>
              <textarea
                value={errorInput}
                onChange={(e) => setErrorInput(e.target.value)}
                placeholder="Paste any runtime error or stack trace..."
                className="w-full min-h-[76px] rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 text-xs text-white"
              />
              <button type="button" onClick={() => void runExplainError()} disabled={Boolean(qualityBusy)} className="min-h-[36px] px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-semibold cursor-pointer disabled:opacity-50">
                Explain Error
              </button>
              {errorExplanation && (
                <div className="text-xs space-y-1.5 pt-2 text-zinc-300">
                  <p>{errorExplanation.plainExplanation}</p>
                  {errorExplanation.verifiedCauses && errorExplanation.verifiedCauses.length > 0 && (
                    <p className="text-emerald-300">Verified: {errorExplanation.verifiedCauses.join(' | ')}</p>
                  )}
                  {errorExplanation.hypotheses && errorExplanation.hypotheses.length > 0 && (
                    <p className="text-amber-300">Hypotheses: {errorExplanation.hypotheses.join(' | ')}</p>
                  )}
                </div>
              )}
            </div>

            {/* Docs Output */}
            {docsMarkdown && (
              <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-white">Generated Documentation (README.md)</p>
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(new Blob([docsMarkdown], { type: 'text/markdown' }), 'README.md')}
                    className="min-h-[32px] px-3 rounded-lg bg-white text-zinc-950 text-xs font-semibold cursor-pointer"
                  >
                    Download README.md
                  </button>
                </div>
                <pre className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-[11px] text-zinc-300 whitespace-pre-wrap max-h-64 overflow-auto">
                  {docsMarkdown}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: MEMORY & VERSIONS ==================== */}
        {hubTab === 'memory' && (
          <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Persistent Project Memory */}
            <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-3">
              <p className="text-sm font-bold text-white inline-flex items-center gap-1.5">
                <Database className="w-4 h-4" /> Persistent Project Memory
              </p>
              <div className="space-y-2">
                <input type="text" value={newProjName} onChange={(e) => setNewProjName(e.target.value)} placeholder="New project name" className="w-full min-h-[38px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <input type="text" value={newProjLangs} onChange={(e) => setNewProjLangs(e.target.value)} placeholder="Languages (comma-separated)" className="w-full min-h-[38px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <input type="text" value={newProjReq} onChange={(e) => setNewProjReq(e.target.value)} placeholder="Key requirement" className="w-full min-h-[38px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <button
                  type="button"
                  onClick={() => {
                    if (!newProjName.trim()) return;
                    const created = createProjectMemory({
                      name: newProjName,
                      languages: newProjLangs.split(','),
                      requirements: newProjReq ? [newProjReq] : [],
                      folderStructure: files.map((f) => f.path),
                    });
                    setNewProjName('');
                    setNewProjReq('');
                    void fetch(apiUrl('/api/projects/memory'), { method: 'POST', headers, body: JSON.stringify(created) }).catch(() => {});
                  }}
                  className="min-h-[36px] px-4 rounded-xl bg-white text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  Save Project Memory
                </button>
              </div>

              <div className="space-y-2 pt-2 border-t border-zinc-800">
                {projects.length === 0 ? (
                  <p className="text-xs text-zinc-500">No saved projects yet.</p>
                ) : (
                  projects.map((p) => (
                    <div key={p.id} className={`rounded-xl border p-3 space-y-2 ${p.id === activeProjId ? 'border-white bg-zinc-900' : 'border-zinc-800 bg-zinc-950'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-white truncate">{p.name}</p>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const resumed = markProjectResumed(p.id);
                              if (resumed && onResumeProjectInChat) onResumeProjectInChat(resumed);
                            }}
                            className="px-2 py-1 rounded bg-white text-zinc-950 text-[10px] font-semibold cursor-pointer"
                          >
                            Resume
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              deleteProjectMemory(p.id);
                              void fetch(apiUrl(`/api/projects/memory/${p.id}`), { method: 'DELETE', headers }).catch(() => {});
                            }}
                            className="p-1 text-zinc-500 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-zinc-400">Stack: {p.languages.join(', ') || 'Unspecified'}</p>
                      <label className="text-[11px] text-zinc-400 inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={p.autoInject}
                          onChange={(e) => upsertProjectMemory({ ...p, autoInject: e.target.checked })}
                          className="accent-white"
                        />
                        Auto-inject memory into chat
                      </label>
                    </div>
                  ))
                )}
              </div>

              {activeProject && (
                <div className="pt-2 border-t border-zinc-800 space-y-2">
                  <p className="text-xs font-semibold text-white">Active Project Controls ({activeProject.name})</p>
                  <div className="flex gap-1.5">
                    <input type="text" value={newTaskText} onChange={(e) => setNewTaskText(e.target.value)} placeholder="Add pending task..." className="flex-1 min-h-[34px] rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 text-xs text-white" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newTaskText.trim()) return;
                        upsertProjectMemory({
                          ...activeProject,
                          tasks: [...activeProject.tasks, { id: `t-${Date.now()}`, title: newTaskText.trim(), status: 'pending', updatedAt: new Date().toISOString() }],
                        });
                        setNewTaskText('');
                      }}
                      className="px-3 rounded-lg bg-zinc-800 text-xs text-white cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input type="text" value={newDecisionText} onChange={(e) => setNewDecisionText(e.target.value)} placeholder="Log decision..." className="flex-1 min-h-[34px] rounded-lg bg-zinc-950 border border-zinc-800 px-2.5 text-xs text-white" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newDecisionText.trim()) return;
                        upsertProjectMemory({
                          ...activeProject,
                          decisions: [...activeProject.decisions, { id: `d-${Date.now()}`, text: newDecisionText.trim(), createdAt: new Date().toISOString() }],
                        });
                        setNewDecisionText('');
                      }}
                      className="px-3 rounded-lg bg-zinc-800 text-xs text-white cursor-pointer"
                    >
                      Log
                    </button>
                  </div>
                  {activeProject.tasks.map((t) => (
                    <label key={t.id} className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={t.status === 'completed'}
                        onChange={(e) =>
                          upsertProjectMemory({
                            ...activeProject,
                            tasks: activeProject.tasks.map((x) =>
                              x.id === t.id ? { ...x, status: e.target.checked ? 'completed' : 'pending', updatedAt: new Date().toISOString() } : x
                            ),
                          })
                        }
                        className="accent-white"
                      />
                      <span className={t.status === 'completed' ? 'line-through text-zinc-500' : ''}>{t.title}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Project Version Control */}
            <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-3">
              <p className="text-sm font-bold text-white inline-flex items-center gap-1.5">
                <History className="w-4 h-4" /> Project Version Control
              </p>
              <div className="flex gap-2">
                <input type="text" value={snapshotLabel} onChange={(e) => setSnapshotLabel(e.target.value)} placeholder="Snapshot label (e.g. Before refactor)" className="flex-1 min-h-[38px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <button
                  type="button"
                  onClick={() => {
                    saveProjectSnapshot({ projectName, label: snapshotLabel || `Snapshot ${versions.length + 1}`, files });
                    setSnapshotLabel('');
                  }}
                  className="min-h-[38px] px-4 rounded-xl bg-white text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
              <div className="space-y-2 max-h-96 overflow-auto">
                {versions.length === 0 ? (
                  <p className="text-xs text-zinc-500">No snapshots saved yet.</p>
                ) : (
                  versions.map((v, idx) => {
                    const prev = versions[idx + 1];
                    const diffs = prev ? compareVersionSnapshots(prev, v) : [];
                    return (
                      <div key={v.id} className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-white truncate">{v.label}</p>
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={() => setPendingRollback(v)} className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-white inline-flex items-center gap-1 cursor-pointer">
                              <RotateCcw className="w-3 h-3" /> Restore
                            </button>
                            <button type="button" onClick={() => deleteProjectSnapshot(v.id)} className="p-1 text-zinc-500 hover:text-red-300 cursor-pointer">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="text-[10px] text-zinc-500">
                          {v.files.length} file(s) · {new Date(v.createdAt).toLocaleString()}
                          {v.isAutoBackup ? ' · Auto-backup' : ''}
                        </p>
                        {diffs.length > 0 && (
                          <p className="text-[10px] text-zinc-400">
                            Changes: {diffs.map((d) => `${d.status} ${d.path}`).join(', ')}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 4: MULTI-AGENT ORCHESTRATOR ==================== */}
        {hubTab === 'agents' && (
          <div className="max-w-4xl mx-auto rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-4">
            <div>
              <p className="text-sm font-bold text-white inline-flex items-center gap-1.5">
                <Bot className="w-4 h-4" /> Multi-Agent Orchestrator
              </p>
              <p className="text-xs text-zinc-400 mt-0.5">
                Delegate tasks to specialized Planner, Researcher, Coder, Debugger, and Technical Analyst agents with task limits and permissions.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(AGENT_ROLE_META) as SpecialistAgentRole[]).map((role) => (
                <label key={role} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agentPermissions.enabledRoles[role]}
                    onChange={(e) =>
                      setAgentPermissions((p) => ({
                        ...p,
                        enabledRoles: { ...p.enabledRoles, [role]: e.target.checked },
                      }))
                    }
                    className="accent-white"
                  />
                  {AGENT_ROLE_META[role].label}
                </label>
              ))}
              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400 ml-auto">
                Max tasks:
                <select
                  value={agentPermissions.maxDelegatedTasks}
                  onChange={(e) => setAgentPermissions((p) => ({ ...p, maxDelegatedTasks: Number(e.target.value) }))}
                  className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-white"
                >
                  {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
            <textarea
              value={agentPrompt}
              onChange={(e) => setAgentPrompt(e.target.value)}
              placeholder="Describe a complex task to split across your specialist agents..."
              className="w-full min-h-[88px] rounded-xl bg-zinc-950 border border-zinc-800 p-3 text-xs text-white"
            />
            <button type="button" onClick={() => void handleRunAgents()} disabled={agentBusy || !agentPrompt.trim()} className="min-h-[40px] px-4 rounded-xl bg-white text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
              {agentBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
              Delegate & Synthesize
            </button>
            {agentError && <p className="text-xs text-red-300">{agentError}</p>}
            {agentResult && (
              <div className="space-y-3 pt-2 border-t border-zinc-800">
                <p className="text-[11px] text-zinc-400">
                  Executed {agentResult.limitsApplied.tasksExecuted} / {agentResult.limitsApplied.maxDelegatedTasks} delegated tasks
                </p>
                <div className="rounded-xl bg-zinc-950 border border-zinc-700 p-3 text-xs text-zinc-100 whitespace-pre-wrap">
                  {agentResult.finalResponse}
                </div>
                {agentResult.conflictsResolved.length > 0 && (
                  <div className="rounded-xl bg-amber-950/40 border border-amber-900 p-3 text-xs text-amber-200 space-y-1">
                    <p className="font-semibold">Conflicts Resolved</p>
                    {agentResult.conflictsResolved.map((c, i) => (
                      <p key={i}>• {c.topic}: {c.resolution}</p>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {agentResult.tasks.map((t) => (
                    <div key={t.id} className="rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 text-[11px] space-y-1">
                      <p className="font-semibold text-white">{t.title} ({t.status} · {t.durationMs}ms)</p>
                      <p className="text-zinc-400 whitespace-pre-wrap">{t.output}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 5: DIAGNOSTICS, API INTEGRATIONS & GITHUB ==================== */}
        {hubTab === 'ops' && (
          <div className="max-w-5xl mx-auto space-y-4">
            {/* Read-Only Performance Diagnostics */}
            <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-white inline-flex items-center gap-1.5">
                    <Activity className="w-4 h-4" /> Performance Analysis (Read-Only)
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">{READ_ONLY_DIAGNOSTICS_NOTICE}</p>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => void loadOpsData()} className="min-h-[32px] px-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs inline-flex items-center gap-1 cursor-pointer">
                    <RefreshCw className="w-3.5 h-3.5" /> Refresh
                  </button>
                  <button type="button" onClick={() => clearClientDiagnosticEvents()} className="min-h-[32px] px-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-400 hover:text-white cursor-pointer">
                    Clear Local
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3">
                  <p className="text-zinc-500 text-[10px]">Client Success</p>
                  <p className="text-lg font-bold text-white">{clientDiagReport.rates.successRatePct}%</p>
                </div>
                <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3">
                  <p className="text-zinc-500 text-[10px]">Interrupted</p>
                  <p className="text-lg font-bold text-white">{clientDiagReport.totals.interruptedGenerations}</p>
                </div>
                <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3">
                  <p className="text-zinc-500 text-[10px]">API / Tool Errors</p>
                  <p className="text-lg font-bold text-white">{clientDiagReport.totals.apiErrors + clientDiagReport.totals.toolFailures}</p>
                </div>
                <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-3">
                  <p className="text-zinc-500 text-[10px]">Server Events</p>
                  <p className="text-lg font-bold text-white">{serverDiagReport?.totals.events ?? 0}</p>
                </div>
              </div>
              <div className="space-y-1.5">
                {clientDiagReport.recommendations.map((rec) => (
                  <div key={rec.id} className="rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 text-xs">
                    <p className="font-semibold text-white">
                      [{rec.severity.toUpperCase()}] {rec.title} <span className="text-[10px] text-zinc-500 font-normal">· Requires developer approval</span>
                    </p>
                    <p className="text-zinc-400 mt-0.5">{rec.rationale} {rec.suggestedAction}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Server-side API Integration Manager */}
            <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-3">
              <p className="text-sm font-bold text-white inline-flex items-center gap-1.5">
                <KeyRound className="w-4 h-4" /> API Integration Manager (server-side credentials only)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input type="text" value={intName} onChange={(e) => setIntName(e.target.value)} placeholder="Name (e.g. Public Weather API)" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <input type="text" value={intUrl} onChange={(e) => setIntUrl(e.target.value)} placeholder="https://api.example.com/health" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <select value={intAuthType} onChange={(e) => setIntAuthType(e.target.value as 'none' | 'bearer' | 'header')} className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white">
                  <option value="none">No Auth</option>
                  <option value="bearer">Bearer Token (server-stored)</option>
                  <option value="header">Custom Header (server-stored)</option>
                </select>
                {intAuthType !== 'none' && (
                  <input type="password" value={intSecret} onChange={(e) => setIntSecret(e.target.value)} placeholder="Secret credential (stored on server)" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                )}
              </div>
              {intAuthType === 'header' && (
                <input type="text" value={intHeaderName} onChange={(e) => setIntHeaderName(e.target.value)} placeholder="Header name (e.g. X-API-Key)" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
              )}
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch(apiUrl('/api/integrations'), {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ name: intName, baseUrl: intUrl, authType: intAuthType, headerName: intHeaderName, secret: intSecret }),
                  });
                  const d = (await res.json()) as { error?: string };
                  setIntMsg(res.ok ? 'Saved integration securely on server.' : d.error || 'Could not save.');
                  if (res.ok) {
                    setIntName(''); setIntUrl(''); setIntSecret('');
                    void loadOpsData();
                  }
                }}
                className="min-h-[36px] px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                Save Integration
              </button>
              {intMsg && <p className="text-xs text-zinc-400">{intMsg}</p>}
              <div className="space-y-1.5">
                {integrations.map((it) => (
                  <div key={it.id} className="rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{it.name} {it.maskedSecret ? `(${it.maskedSecret})` : ''}</p>
                      <p className="text-[11px] text-zinc-500 truncate">{it.baseUrl} {it.lastTestStatus ? `· HTTP ${it.lastTestStatus} (${it.lastTestLatencyMs}ms)` : ''}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await fetch(apiUrl(`/api/integrations/${it.id}/test`), { method: 'POST', headers });
                          const d = (await r.json()) as { status?: number; latencyMs?: number; error?: string };
                          setIntMsg(r.ok ? `OK HTTP ${d.status} (${d.latencyMs}ms)` : d.error || 'Test failed');
                          void loadOpsData();
                        }}
                        className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] cursor-pointer"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(apiUrl(`/api/integrations/${it.id}`), { method: 'DELETE', headers });
                          void loadOpsData();
                        }}
                        className="p-1 text-zinc-500 hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* GitHub Project Workflows */}
            <div className="rounded-2xl border border-zinc-800 bg-[#111113] p-4 space-y-3">
              <p className="text-sm font-bold text-white inline-flex items-center gap-1.5">
                <GitBranch className="w-4 h-4" /> GitHub Workflows
              </p>
              <p className="text-xs text-zinc-400">{ghStatus?.note || 'Checking server-side GITHUB_TOKEN status...'}</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input type="text" value={ghOwner} onChange={(e) => setGhOwner(e.target.value)} placeholder="Owner (e.g. vercel)" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <input type="text" value={ghRepo} onChange={(e) => setGhRepo(e.target.value)} placeholder="Repo name" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <input type="text" value={ghBranch} onChange={(e) => setGhBranch(e.target.value)} placeholder="Branch (main)" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const r = await fetch(apiUrl(`/api/github/repos/${ghOwner}/${ghRepo}/tree?branch=${encodeURIComponent(ghBranch)}`), { headers });
                    const d = (await r.json()) as { tree?: Array<{ path?: string; type?: string }>; error?: string };
                    if (r.ok && d.tree) {
                      setGhTree(d.tree);
                      setGhMsg(`Loaded ${d.tree.length} entries.`);
                    } else setGhMsg(d.error || 'Could not inspect repository.');
                  }}
                  className="min-h-[36px] px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-semibold cursor-pointer"
                >
                  Inspect Structure
                </button>
                <input type="text" value={ghNewBranch} onChange={(e) => setGhNewBranch(e.target.value)} placeholder="New branch name" className="min-h-[36px] rounded-lg bg-zinc-950 border border-zinc-800 px-3 text-xs text-white" />
                <label className="text-[11px] text-zinc-400 inline-flex items-center gap-1 cursor-pointer">
                  <input type="checkbox" checked={ghConfirmWrite} onChange={(e) => setGhConfirmWrite(e.target.checked)} className="accent-white" />
                  Confirm write
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const r = await fetch(apiUrl(`/api/github/repos/${ghOwner}/${ghRepo}/branch`), {
                      method: 'POST',
                      headers,
                      body: JSON.stringify({ branchName: ghNewBranch, fromBranch: ghBranch, confirmWrite: ghConfirmWrite }),
                    });
                    const d = (await r.json()) as { error?: string };
                    setGhMsg(r.ok ? `Created branch "${ghNewBranch}".` : d.error || 'Branch creation blocked/failed.');
                  }}
                  className="min-h-[36px] px-3 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <GitPullRequest className="w-3.5 h-3.5" /> Create Branch
                </button>
              </div>
              {ghMsg && <p className="text-xs text-zinc-400">{ghMsg}</p>}
              {ghTree.length > 0 && (
                <pre className="rounded-xl bg-zinc-950 border border-zinc-800 p-2.5 text-[11px] text-zinc-300 max-h-40 overflow-auto">
                  {ghTree.slice(0, 80).map((t) => `${t.type === 'tree' ? '[DIR]' : '     '} ${t.path}`).join('\n')}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modal before destructive Rollback */}
      {pendingRollback && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-zinc-700 bg-[#111113] p-5 space-y-3">
            <p className="text-sm font-bold text-white">Confirm Version Rollback</p>
            <p className="text-xs text-zinc-300">
              Restoring <strong>&ldquo;{pendingRollback.label}&rdquo;</strong> ({pendingRollback.files.length} files) will replace your current workspace editor files. An automatic safety backup of your current files will be saved first.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPendingRollback(null)} className="min-h-[36px] px-3.5 rounded-lg border border-zinc-700 text-xs text-zinc-300 cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={confirmRollback} className="min-h-[36px] px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold cursor-pointer">
                Backup & Restore
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
