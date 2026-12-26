import { redactSecrets, validateSafeRelativePath } from '../../src/lib/securityUtils.ts';
import { computeLineDiff } from '../../src/lib/vexCodeDiff.ts';
import { normalizeRepoSlug } from './config.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const MAX_READ_FILE_BYTES = 180_000;
const MAX_RETURNED_LINES = 250;
const MAX_TREE_ENTRIES = 600;
const MAX_SEARCH_FALLBACK_FILES = 35;

export interface AuthorizedRepoRef {
  slug: string;
  owner: string;
  repo: string;
}

export interface ProposedDiffEntry {
  filePath: string;
  explanation: string;
  unifiedDiff: string;
  stats: { added: number; removed: number };
}

/**
 * Phase 2 extension contract (inactive in Phase 1 read-only mode).
 * Keeps future isolated sandbox test runs and explicit PR approval cleanly typed.
 */
export interface Phase2SandboxAdapter {
  readonly enabled: boolean;
  runIsolatedTests: (params: {
    repo: AuthorizedRepoRef;
    branch: string;
    diffs: ProposedDiffEntry[];
    signal: AbortSignal;
  }) => Promise<{ ok: boolean; summary: string; output: string }>;
  openPullRequestAfterApproval: (params: {
    repo: AuthorizedRepoRef;
    baseBranch: string;
    headBranch: string;
    title: string;
    body: string;
    diffs: ProposedDiffEntry[];
  }) => Promise<{ ok: boolean; prUrl?: string; error?: string }>;
}

export function resolveAuthorizedRepo(
  rawRepo: string,
  allowedRepos: readonly string[]
): { ok: true; repo: AuthorizedRepoRef } | { ok: false; error: string } {
  const normalized = normalizeRepoSlug(rawRepo);
  if (!normalized) {
    return {
      ok: false,
      error: 'Repository must use `owner/repo` format (for example `acme/vex-bot`).',
    };
  }
  if (allowedRepos.length === 0) {
    return {
      ok: false,
      error: 'No repositories are allowlisted yet (`ALLOWED_GITHUB_REPOS` is empty).',
    };
  }
  const matched = allowedRepos.find(
    (entry) => entry.toLowerCase() === normalized.toLowerCase()
  );
  if (!matched) {
    return {
      ok: false,
      error: `Repository \`${normalized}\` is not in \`ALLOWED_GITHUB_REPOS\`.`,
    };
  }
  const [owner, repo] = matched.split('/');
  return { ok: true, repo: { slug: matched, owner, repo } };
}

function encodeGitHubPath(relativePath: string): string {
  return relativePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function isBinaryContent(buf: Buffer): boolean {
  const sampleLen = Math.min(buf.length, 2048);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function wrapUntrustedRepoData(label: string, body: string): string {
  const redacted = redactSecrets(body);
  return [
    `<UNTRUSTED_REPO_DATA ${label}>`,
    redacted,
    '</UNTRUSTED_REPO_DATA>',
  ].join('\n');
}

export function formatUnifiedDiff(
  filePath: string,
  originalText: string,
  modifiedText: string
): { unifiedDiff: string; added: number; removed: number } {
  const { lines, stats } = computeLineDiff(originalText, modifiedText);
  const contextLines = 3;
  const changedIndices: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].type !== 'unchanged') changedIndices.push(i);
  }

  if (changedIndices.length === 0) {
    return {
      unifiedDiff: `--- a/${filePath}\n+++ b/${filePath}\n(no line changes)`,
      added: 0,
      removed: 0,
    };
  }

  const chunks: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  let idx = 0;
  while (idx < changedIndices.length) {
    const startIdx = Math.max(0, changedIndices[idx] - contextLines);
    let endIdx = Math.min(lines.length - 1, changedIndices[idx] + contextLines);
    while (
      idx + 1 < changedIndices.length &&
      changedIndices[idx + 1] - contextLines <= endIdx + 1
    ) {
      idx++;
      endIdx = Math.min(lines.length - 1, changedIndices[idx] + contextLines);
    }

    const slice = lines.slice(startIdx, endIdx + 1);
    const oldStart =
      slice.find((l) => l.oldLineNumber !== null)?.oldLineNumber ?? 1;
    const newStart =
      slice.find((l) => l.newLineNumber !== null)?.newLineNumber ?? 1;
    const oldCount = slice.filter((l) => l.type !== 'added').length;
    const newCount = slice.filter((l) => l.type !== 'removed').length;

    chunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const line of slice) {
      const prefix =
        line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' ';
      chunks.push(`${prefix}${redactSecrets(line.content)}`);
    }
    idx++;
  }

  return {
    unifiedDiff: chunks.join('\n'),
    added: stats.added,
    removed: stats.removed,
  };
}

export interface GitHubToolkitOptions {
  repo: AuthorizedRepoRef;
  githubToken: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export function createGitHubReadOnlyToolkit(options: GitHubToolkitOptions) {
  const fetchFn = options.fetchImpl ?? fetch;
  let cachedDefaultBranch: string | null = null;
  let cachedTreePaths: string[] | null = null;
  const cachedFiles = new Map<string, string>();
  const proposedDiffs: ProposedDiffEntry[] = [];

  const ghRequest = async <T>(apiPath: string): Promise<T> => {
    if (!apiPath.startsWith('/')) {
      throw new Error('Invalid GitHub API path.');
    }
    const url = `${GITHUB_API_BASE}${apiPath}`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'vex-ai-discord-coding-agent',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (options.githubToken) {
      headers.Authorization = `Bearer ${options.githubToken}`;
    }

    const res = await fetchFn(url, {
      method: 'GET',
      headers,
      signal: options.signal,
    });

    if (!res.ok) {
      let msg = `GitHub API error (${res.status})`;
      try {
        const body = (await res.json()) as { message?: string };
        if (body?.message) msg = `GitHub API (${res.status}): ${redactSecrets(body.message)}`;
      } catch {
        // Ignore parse failure
      }
      throw new Error(msg);
    }
    return (await res.json()) as T;
  };

  const getDefaultBranch = async (): Promise<string> => {
    if (cachedDefaultBranch) return cachedDefaultBranch;
    const meta = await ghRequest<{ default_branch?: string }>(
      `/repos/${encodeURIComponent(options.repo.owner)}/${encodeURIComponent(options.repo.repo)}`
    );
    cachedDefaultBranch = meta.default_branch?.trim() || 'main';
    return cachedDefaultBranch;
  };

  const getTreePaths = async (): Promise<string[]> => {
    if (cachedTreePaths) return cachedTreePaths;
    const branch = await getDefaultBranch();
    const tree = await ghRequest<{
      tree?: Array<{ path?: string; type?: string; size?: number }>;
    }>(
      `/repos/${encodeURIComponent(options.repo.owner)}/${encodeURIComponent(options.repo.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`
    );

    const safePaths: string[] = [];
    for (const entry of tree.tree ?? []) {
      if (entry.type !== 'blob' || !entry.path) continue;
      if (typeof entry.size === 'number' && entry.size > MAX_READ_FILE_BYTES) continue;
      const check = validateSafeRelativePath(entry.path);
      if (!check.ok) continue;
      safePaths.push(check.path);
    }
    cachedTreePaths = safePaths.sort();
    return cachedTreePaths;
  };

  const fetchRawFileText = async (filePath: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> => {
    const check = validateSafeRelativePath(filePath);
    if (!check.ok) {
      return { ok: false, error: check.error || 'Unsafe file path.' };
    }
    if (cachedFiles.has(check.path)) {
      return { ok: true, text: cachedFiles.get(check.path)! };
    }

    const branch = await getDefaultBranch();
    const data = await ghRequest<{
      type?: string;
      size?: number;
      encoding?: string;
      content?: string;
    }>(
      `/repos/${encodeURIComponent(options.repo.owner)}/${encodeURIComponent(options.repo.repo)}/contents/${encodeGitHubPath(check.path)}?ref=${encodeURIComponent(branch)}`
    );

    if (data.type !== 'file' || typeof data.content !== 'string') {
      return { ok: false, error: `Path "${check.path}" is not a readable text file.` };
    }
    if (typeof data.size === 'number' && data.size > MAX_READ_FILE_BYTES) {
      return {
        ok: false,
        error: `File "${check.path}" exceeds ${Math.round(MAX_READ_FILE_BYTES / 1024)}KB read limit.`,
      };
    }

    const buf =
      data.encoding === 'base64'
        ? Buffer.from(data.content.replace(/\s+/g, ''), 'base64')
        : Buffer.from(data.content, 'utf8');

    if (isBinaryContent(buf)) {
      return { ok: false, error: `File "${check.path}" appears to be binary.` };
    }

    const text = buf.toString('utf8');
    cachedFiles.set(check.path, text);
    return { ok: true, text };
  };

  return {
    getProposedDiffs(): ProposedDiffEntry[] {
      return [...proposedDiffs];
    },

    async listFiles(args: { path_prefix?: string; max_entries?: number }) {
      const prefix = typeof args.path_prefix === 'string'
        ? args.path_prefix.replace(/^\/+|\/+$/g, '').trim()
        : '';
      if (prefix) {
        const prefixCheck = validateSafeRelativePath(prefix);
        if (!prefixCheck.ok) {
          return { ok: false, error: prefixCheck.error || 'Invalid path_prefix.' };
        }
      }
      const limit = Math.min(
        MAX_TREE_ENTRIES,
        Math.max(10, Number(args.max_entries) || 150)
      );
      const branch = await getDefaultBranch();
      const allPaths = await getTreePaths();
      const filtered = prefix
        ? allPaths.filter((p) => p === prefix || p.startsWith(`${prefix}/`))
        : allPaths;

      return {
        ok: true,
        repo: options.repo.slug,
        branch,
        totalMatchingFiles: filtered.length,
        truncated: filtered.length > limit,
        files: wrapUntrustedRepoData(
          `tree="${options.repo.slug}"`,
          filtered.slice(0, limit).join('\n') || '(no matching files)'
        ),
      };
    },

    async readFile(args: { file_path?: string; start_line?: number; end_line?: number }) {
      const rawPath = typeof args.file_path === 'string' ? args.file_path : '';
      const fetched = await fetchRawFileText(rawPath);
      if (!fetched.ok) {
        return { ok: false, error: fetched.error };
      }

      const lines = fetched.text.replace(/\r\n/g, '\n').split('\n');
      const start = Math.max(1, Math.round(Number(args.start_line) || 1));
      const requestedEnd = Number(args.end_line)
        ? Math.round(Number(args.end_line))
        : start + MAX_RETURNED_LINES - 1;
      const end = Math.min(lines.length, Math.max(start, Math.min(requestedEnd, start + MAX_RETURNED_LINES - 1)));

      const numbered = lines
        .slice(start - 1, end)
        .map((line, i) => `${start + i}: ${line}`)
        .join('\n');

      const safePath = validateSafeRelativePath(rawPath).path;
      return {
        ok: true,
        filePath: safePath,
        totalLines: lines.length,
        startLine: start,
        endLine: end,
        truncated: end < lines.length,
        content: wrapUntrustedRepoData(
          `path="${safePath}" lines="${start}-${end}"`,
          numbered
        ),
      };
    },

    async searchCode(args: { query?: string; path_prefix?: string; max_matches?: number }) {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query || query.length > 140) {
        return { ok: false, error: 'Search query must be 1 to 140 characters.' };
      }
      const prefix = typeof args.path_prefix === 'string'
        ? args.path_prefix.replace(/^\/+|\/+$/g, '').trim()
        : '';
      if (prefix) {
        const prefixCheck = validateSafeRelativePath(prefix);
        if (!prefixCheck.ok) {
          return { ok: false, error: prefixCheck.error || 'Invalid path_prefix.' };
        }
      }
      const maxMatches = Math.min(30, Math.max(1, Number(args.max_matches) || 15));

      const matches: string[] = [];
      let usedFallbackScan = false;

      // Try GitHub Code Search API first
      try {
        const qParts = [query, `repo:${options.repo.slug}`];
        if (prefix) qParts.push(`path:${prefix}`);
        const searchRes = await ghRequest<{
          items?: Array<{
            path?: string;
            text_matches?: Array<{ fragment?: string }>;
          }>;
        }>(`/search/code?q=${encodeURIComponent(qParts.join(' '))}&per_page=${maxMatches}`);

        for (const item of searchRes.items ?? []) {
          if (!item.path) continue;
          const check = validateSafeRelativePath(item.path);
          if (!check.ok) continue;
          const fragment = item.text_matches?.[0]?.fragment?.trim() || '';
          matches.push(
            fragment ? `${check.path}:\n${fragment}` : `${check.path}`
          );
        }
      } catch {
        // Fallback below handles unindexed/private repos or search rate limits cleanly
      }

      if (matches.length === 0) {
        usedFallbackScan = true;
        const treePaths = await getTreePaths();
        const candidatePaths = (prefix
          ? treePaths.filter((p) => p === prefix || p.startsWith(`${prefix}/`))
          : treePaths
        ).filter((p) =>
          /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|json|md|yaml|yml|toml|sh|css|html)$/i.test(p)
        );

        const needle = query.toLowerCase();
        for (const p of candidatePaths.slice(0, MAX_SEARCH_FALLBACK_FILES)) {
          if (options.signal?.aborted) break;
          if (matches.length >= maxMatches) break;
          try {
            const fetched = await fetchRawFileText(p);
            if (!fetched.ok) continue;
            const fileLines = fetched.text.replace(/\r\n/g, '\n').split('\n');
            for (let i = 0; i < fileLines.length; i++) {
              if (fileLines[i].toLowerCase().includes(needle)) {
                matches.push(`${p}:${i + 1}: ${fileLines[i].trim().slice(0, 180)}`);
                if (matches.length >= maxMatches) break;
              }
            }
          } catch {
            // Skip unreadable file during scan
          }
        }
      }

      return {
        ok: true,
        query,
        mode: usedFallbackScan ? 'tree_scan' : 'github_search',
        matchCount: matches.length,
        results: wrapUntrustedRepoData(
          `search="${query.replace(/"/g, "'")}"`,
          matches.join('\n---\n') || '(no matches found)'
        ),
      };
    },

    async proposeDiff(args: {
      file_path?: string;
      original_snippet?: string;
      replacement_snippet?: string;
      explanation?: string;
    }) {
      const rawPath = typeof args.file_path === 'string' ? args.file_path : '';
      const originalSnippet = typeof args.original_snippet === 'string' ? args.original_snippet : '';
      const replacementSnippet =
        typeof args.replacement_snippet === 'string' ? args.replacement_snippet : '';
      const explanation =
        typeof args.explanation === 'string' && args.explanation.trim()
          ? redactSecrets(args.explanation.trim()).slice(0, 300)
          : 'Suggested fix';

      if (!originalSnippet) {
        return {
          ok: false,
          error: 'original_snippet is required so the diff is grounded against the real file.',
        };
      }

      const fetched = await fetchRawFileText(rawPath);
      if (!fetched.ok) {
        return { ok: false, error: fetched.error };
      }

      const normalizedContent = fetched.text.replace(/\r\n/g, '\n');
      const normalizedOriginal = originalSnippet.replace(/\r\n/g, '\n');
      const normalizedReplacement = replacementSnippet.replace(/\r\n/g, '\n');

      const matchIndex = normalizedContent.indexOf(normalizedOriginal);
      if (matchIndex === -1) {
        return {
          ok: false,
          error:
            'original_snippet was not found verbatim in the file. Read the exact lines with read_file first.',
        };
      }

      const safePath = validateSafeRelativePath(rawPath).path;
      const updatedContent =
        normalizedContent.slice(0, matchIndex) +
        normalizedReplacement +
        normalizedContent.slice(matchIndex + normalizedOriginal.length);

      const diffResult = formatUnifiedDiff(safePath, normalizedContent, updatedContent);
      const entry: ProposedDiffEntry = {
        filePath: safePath,
        explanation,
        unifiedDiff: diffResult.unifiedDiff,
        stats: { added: diffResult.added, removed: diffResult.removed },
      };

      const existingIdx = proposedDiffs.findIndex((d) => d.filePath === safePath);
      if (existingIdx >= 0) proposedDiffs[existingIdx] = entry;
      else proposedDiffs.push(entry);

      return {
        ok: true,
        readOnlyProposal: true,
        filePath: safePath,
        addedLines: diffResult.added,
        removedLines: diffResult.removed,
        unifiedDiff: diffResult.unifiedDiff,
      };
    },
  };
}

export type GitHubReadOnlyToolkit = ReturnType<typeof createGitHubReadOnlyToolkit>;
