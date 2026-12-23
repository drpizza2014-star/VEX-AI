const SECRET_PATTERNS: RegExp[] = [
  /\bAIza[0-9A-Za-z\-_]{20,}\b/g,
  /\bsk-[0-9A-Za-z\-_]{16,}\b/g,
  /\bghp_[0-9A-Za-z]{20,}\b/g,
  /\bxox[baprs]-[0-9A-Za-z\-]{10,}\b/g,
  /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi,
  /((?:GEMINI_API_KEY|OPENAI_API_KEY|API_KEY|SECRET|PASSWORD|PRIVATE_KEY|ACCESS_TOKEN|SESSION_SECRET)\s*[:=]\s*["']?)[^\s"',}]+/gi,
];

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Redacts API keys, tokens, Bearer headers, and credential assignments from logs/responses.
 */
export function redactSecrets(input: unknown): string {
  const raw = typeof input === 'string' ? input : input instanceof Error ? input.message : String(input ?? '');
  let out = raw;
  out = out.replace(SECRET_PATTERNS[0], '[REDACTED_GOOGLE_KEY]');
  out = out.replace(SECRET_PATTERNS[1], '[REDACTED_API_KEY]');
  out = out.replace(SECRET_PATTERNS[2], '[REDACTED_GH_TOKEN]');
  out = out.replace(SECRET_PATTERNS[3], '[REDACTED_SLACK_TOKEN]');
  out = out.replace(SECRET_PATTERNS[4], '$1[REDACTED_TOKEN]');
  out = out.replace(SECRET_PATTERNS[5], '$1[REDACTED]');
  return out;
}

/**
 * Returns a safe, secret-redacted error message suitable for client JSON responses.
 */
export function toSafeErrorMessage(err: unknown, fallback = 'An unexpected error occurred.'): string {
  const msg = redactSecrets(err).trim();
  if (!msg) return fallback;
  // Never expose absolute server filesystem paths or stack traces to clients
  const cleaned = msg
    .split('\n')[0]
    .replace(/\/(?:app|home|var|etc|usr|tmp)\/[^\s'":)]+/g, '[path]')
    .slice(0, 320);
  return cleaned || fallback;
}

/**
 * Validates that a user-supplied filename or relative path has no traversal,
 * absolute root, drive letter, null byte, or forbidden directory prefix.
 */
export function validateSafeRelativePath(rawPath: string): { ok: boolean; path: string; error?: string } {
  if (typeof rawPath !== 'string') {
    return { ok: false, path: '', error: 'Path must be text.' };
  }
  if (rawPath.includes('\u0000')) {
    return { ok: false, path: '', error: 'Null bytes are not allowed in file paths.' };
  }
  const normalized = rawPath.replace(/\\/g, '/').trim();
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    return { ok: false, path: '', error: 'Absolute paths are not allowed.' };
  }
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) {
    return { ok: false, path: '', error: 'File path is empty.' };
  }
  for (const seg of segments) {
    if (seg === '..' || seg === '.') {
      return { ok: false, path: '', error: 'Path traversal (.. or .) is not allowed.' };
    }
    if (seg.toLowerCase() === 'node_modules' || seg.toLowerCase() === '.git') {
      return { ok: false, path: '', error: `Restricted folder "${seg}" is not allowed.` };
    }
    if (seg.startsWith('.env') && seg.toLowerCase() !== '.env.example') {
      return { ok: false, path: '', error: 'Private .env files cannot be accessed or exported.' };
    }
  }
  const joined = segments.join('/').replace(/[<>:"|?*\x00-\x1f]/g, '_');
  if (joined.length > 180) {
    return { ok: false, path: '', error: 'File path is too long (max 180 characters).' };
  }
  return { ok: true, path: joined };
}

/**
 * Strips prototype-pollution keys recursively from parsed JSON inputs.
 */
export function sanitizeJsonValue<T>(value: T, depth = 0): T {
  if (depth > 12 || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item, depth + 1)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
    out[k] = sanitizeJsonValue(v, depth + 1);
  }
  return out as T;
}

/**
 * Sanitizes untrusted SVG/HTML strings to remove dangerous javascript: URLs,
 * inline event-handler attributes targeting parent/top navigation, and forbidden embeds.
 * Note: live interactive previews should ALWAYS still run inside a sandboxed iframe
 * WITHOUT allow-same-origin.
 */
export function sanitizeGeneratedHtml(rawHtml: string, options?: { stripScripts?: boolean }): string {
  let out = String(rawHtml || '');
  // Remove javascript:/vbscript:/data:text/html URLs in href/src/action attributes
  out = out.replace(
    /\b(href|src|action|formaction|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"']*\2/gi,
    '$1=$2#$2'
  );
  // Neutralize dangerous frame-busting or top-window redirects
  out = out.replace(/\b(?:window\.top|top\.location|parent\.location|document\.cookie)\b/gi, '/*blocked*/void 0');
  // Strip <base>, <object>, <embed>, <applet> tags
  out = out.replace(/<\s*(base|object|embed|applet)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  out = out.replace(/<\s*(base|object|embed|applet)\b[^>]*\/?>/gi, '');
  if (options?.stripScripts) {
    out = out.replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '');
    out = out.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }
  return out;
}
