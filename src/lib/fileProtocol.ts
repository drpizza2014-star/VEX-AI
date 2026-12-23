import type {
  GeneratedFileKind,
  GeneratedFileSpec,
  GeneratedZipEntry,
} from '../types/generatedFiles.ts';

export const VEX_FILE_SYSTEM_PROMPT = `FILE CREATION CAPABILITY:
You can create files. When asked to make, build or drop something, deliver the complete file. Never say you can't send files. No placeholders or unfinished code. For several files, deliver a ZIP. When the user asks for changes, send the updated full file.

UNSUPPORTED MEDIA (STRICT):
Image generation is not supported here. If asked to generate an image, photo, picture, wallpaper, or artwork file, reply in ONE short line only stating that image generation is not supported.
3D Video IS supported in the VEX AI "3D Video" tab — if a user asks to make a 3D video or animated 3D scene in chat, briefly tell them to open the 3D Video tab to preview and render it as MP4/WebM.

STRUCTURED FILE OUTPUT FORMAT:
Whenever the user asks you to make, create, build, generate, export, fix, or drop a file (HTML, CSS, JS, TS, Python, Java, C++, JSON, CSV, MD, TXT, SVG, PDF, DOCX, XLSX, PPTX, or ZIP), respond with a brief 1–2 sentence friendly summary (do NOT paste the raw code outside the block unless the user explicitly asks to see the code), followed by a single <vex-files> JSON block using this exact schema:
<vex-files>
{
  "files": [
    {
      "name": "example.html",
      "type": "html",
      "summary": "Responsive landing page with dark theme and interactive menu",
      "content": "<!DOCTYPE html>..."
    }
  ]
}
</vex-files>

Rules for <vex-files> JSON:
- Output valid JSON strictly (escape quotes, backslashes, and newlines properly inside strings).
- Supported "type" values: "html", "svg", "code", "text", "pdf", "docx", "xlsx", "pptx", "zip".
- Every file must be COMPLETE and production-ready with zero TODOs, zero "..." stubs, and zero placeholder sections.
- For multi-file projects (for example index.html + style.css + script.js, or a bot project with multiple files), set "type": "zip", "name": "project-name.zip", and put every file inside "entries": [{ "path": "index.html", "content": "..." }, { "path": "style.css", "content": "..." }]. Never include node_modules.
- For "pdf" or "docx", set "content" to either clean Markdown text OR a JSON string: {"title":"...","subtitle":"...","sections":[{"heading":"...","body":"...","bullets":["..."],"table":[["Col1","Col2"],["Val1","Val2"]]}],"footer":"..."}.
- For "xlsx", set "content" to either valid CSV text OR a JSON string: {"sheets":[{"name":"Sheet1","rows":[["Header1","Header2"],["Value1","Value2"]]}]}.
- For "pptx", set "content" to a JSON string: {"title":"...","subtitle":"...","slides":[{"title":"...","bullets":["..."],"notes":"..."}]}.
- If the user asks for changes to a previously created file, always return the FULL updated file inside <vex-files>.
- Do NOT claim a file was created unless you actually include the complete valid <vex-files> block.

PROGRAMMING LANGUAGES & PROJECT ORGANIZATION:
- Support Python, JavaScript, TypeScript, HTML, CSS, Java, C, C++, C#, PHP, Go, Rust, Kotlin, Swift, Dart, SQL, Ruby, Shell, JSON, YAML, XML, Markdown, TXT, and SVG.
- Understand existing codebases, explain errors clearly with root cause, refactor safely while preserving intended behavior, and organize multi-file projects into clean folders inside a ZIP archive (e.g., src/, public/, docs/, tests/, README.md).
- Never claim code was tested or passed checks unless verified by an actual tool.`;

// Only IMAGE generation remains unsupported. 3D Video is now supported in the 3D Video tab.
const UNSUPPORTED_MEDIA_PATTERNS: RegExp[] = [
  /\b(generate|create|make|render|draw|paint)\b.{0,25}\b(an?\s+)?(image|photo|picture|wallpaper|portrait|selfie|illustration|artwork|png|jpeg|jpg|webp)\b/i,
];

const VIDEO_3D_INTENT_PATTERNS: RegExp[] = [
  /\b(3d\s*(?:video|scene|animation|render|clip|logo|intro)|three\.?js|spinning\s+in\s+space|animate\s+in\s+3d|render\s+(?:a\s+)?video)\b/i,
];

const FILE_INTENT_PATTERNS: RegExp[] = [
  /\b(create|make|build|generate|export|write|drop|give me|send me|save as|downloadable|download|package|bundle)\b.{0,50}\b(file|files|html|webpage|web page|website|site|landing page|portfolio|resume|cv|css|javascript|js|typescript|ts|python|py|java|c\+\+|cpp|json|csv|markdown|md|txt|text file|svg|pdf|docx|word doc|word document|xlsx|excel|spreadsheet|pptx|powerpoint|presentation|slides?|deck|zip|archive|bot|discord bot|script|app|dashboard|calculator|game)\b/i,
  /\.(html|htm|css|js|jsx|mjs|cjs|ts|tsx|py|java|c|cpp|cc|h|hpp|cs|go|rs|rb|php|kt|swift|dart|sql|json|csv|md|markdown|txt|svg|xml|yaml|yml|pdf|docx|xlsx|pptx|zip)\b/i,
  /\b(vex-files|full updated file|update the file|fix the file|send the updated)\b/i,
];

const RAW_CODE_REQUEST_PATTERNS: RegExp[] = [
  /\b(show|paste|display|print|view|give)\b.{0,25}\b(raw code|source code|the code|code here|code in chat|code inline)\b/i,
  /\b(let me see|with)\s+(the\s+)?(raw\s+)?code\b/i,
];

export const UNSUPPORTED_MEDIA_ONE_LINER =
  'Image generation is not supported by VEX AI.';

export function detect3DVideoRequest(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  return VIDEO_3D_INTENT_PATTERNS.some((rx) => rx.test(trimmed));
}

export function detectUnsupportedMediaRequest(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  // Allow 3D video prompts and SVG code files
  if (detect3DVideoRequest(trimmed)) return false;
  if (/\bsvg\b/i.test(trimmed)) return false;
  return UNSUPPORTED_MEDIA_PATTERNS.some((rx) => rx.test(trimmed));
}

export function detectFileCreationRequest(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  if (detectUnsupportedMediaRequest(trimmed)) return false;
  return FILE_INTENT_PATTERNS.some((rx) => rx.test(trimmed));
}

export function userAskedForRawCode(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  return RAW_CODE_REQUEST_PATTERNS.some((rx) => rx.test(trimmed));
}

export function sanitizeDownloadFilename(rawName: string, fallbackExt = 'txt'): string {
  const base = (rawName || '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    ?.replace(/\u0000/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim() ?? '';

  const cleaned = base.replace(/^\.+/, '').replace(/\s+/g, '-');
  if (!cleaned) {
    return `vex-file.${fallbackExt}`;
  }
  if (!cleaned.includes('.')) {
    return `${cleaned}.${fallbackExt}`;
  }
  return cleaned.slice(0, 120);
}

export function sanitizeRelativeZipPath(rawPath: string): string | null {
  if (typeof rawPath !== 'string') return null;
  const cleaned = rawPath
    .replace(/\\/g, '/')
    .replace(/\u0000/g, '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  if (!cleaned || /^[a-zA-Z]:/.test(cleaned)) return null;
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (part === '.' || part === '..') return null;
    if (part.toLowerCase() === 'node_modules' || part.toLowerCase() === '.git') return null;
    if (/[\x00-\x1f<>:"|?*]/.test(part)) return null;
  }
  return parts.join('/');
}

export function inferFileKindAndMime(
  filename: string,
  explicitType?: unknown
): { type: GeneratedFileKind; mimeType: string; ext: string } {
  const ext = filename.includes('.')
    ? (filename.split('.').pop() || '').toLowerCase()
    : '';
  const typeHint = typeof explicitType === 'string' ? explicitType.trim().toLowerCase() : '';

  if (ext === 'pdf' || typeHint === 'pdf') {
    return { type: 'pdf', mimeType: 'application/pdf', ext: 'pdf' };
  }
  if (ext === 'docx' || typeHint === 'docx') {
    return {
      type: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ext: 'docx',
    };
  }
  if (ext === 'xlsx' || typeHint === 'xlsx') {
    return {
      type: 'xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ext: 'xlsx',
    };
  }
  if (ext === 'pptx' || typeHint === 'pptx') {
    return {
      type: 'pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ext: 'pptx',
    };
  }
  if (ext === 'zip' || typeHint === 'zip') {
    return { type: 'zip', mimeType: 'application/zip', ext: 'zip' };
  }
  if (ext === 'html' || ext === 'htm' || typeHint === 'html') {
    return { type: 'html', mimeType: 'text/html;charset=utf-8', ext: ext || 'html' };
  }
  if (ext === 'svg' || typeHint === 'svg') {
    return { type: 'svg', mimeType: 'image/svg+xml;charset=utf-8', ext: 'svg' };
  }
  if (ext === 'csv') {
    return { type: 'text', mimeType: 'text/csv;charset=utf-8', ext: 'csv' };
  }
  if (ext === 'json') {
    return { type: 'code', mimeType: 'application/json;charset=utf-8', ext: 'json' };
  }
  if (ext === 'md' || ext === 'markdown') {
    return { type: 'text', mimeType: 'text/markdown;charset=utf-8', ext: ext || 'md' };
  }
  if (ext === 'css') {
    return { type: 'code', mimeType: 'text/css;charset=utf-8', ext: 'css' };
  }
  if (ext === 'js' || ext === 'mjs' || ext === 'cjs') {
    return { type: 'code', mimeType: 'text/javascript;charset=utf-8', ext: ext || 'js' };
  }
  if (ext === 'xml') {
    return { type: 'code', mimeType: 'application/xml;charset=utf-8', ext: 'xml' };
  }
  if (typeHint === 'text' || ext === 'txt') {
    return { type: 'text', mimeType: 'text/plain;charset=utf-8', ext: ext || 'txt' };
  }
  return { type: 'code', mimeType: 'text/plain;charset=utf-8', ext: ext || 'txt' };
}

export function validateGeneratedFileSpec(raw: unknown, index = 0): {
  spec?: GeneratedFileSpec;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { error: `File entry #${index + 1} is not a valid object.` };
  }
  const obj = raw as Record<string, unknown>;
  const rawName = typeof obj.name === 'string' && obj.name.trim()
    ? obj.name.trim()
    : `vex-file-${index + 1}.txt`;
  const prelim = inferFileKindAndMime(rawName, obj.type);
  const name = sanitizeDownloadFilename(rawName, prelim.ext);
  const { type, mimeType } = inferFileKindAndMime(name, obj.type);
  const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 220) : undefined;

  if (type === 'zip') {
    const rawEntries = Array.isArray(obj.entries) ? obj.entries : [];
    const safeEntries: GeneratedZipEntry[] = [];
    for (const item of rawEntries) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const rel = sanitizeRelativeZipPath(String(entry.path ?? entry.name ?? ''));
      if (!rel) continue;
      const content = typeof entry.content === 'string' ? entry.content : '';
      safeEntries.push({ path: rel, content });
    }
    if (safeEntries.length === 0) {
      return { error: `ZIP "${name}" did not include any valid file entries.` };
    }
    const zipName = name.toLowerCase().endsWith('.zip') ? name : `${name}.zip`;
    return {
      spec: {
        id: `file-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
        name: zipName,
        type: 'zip',
        mimeType: 'application/zip',
        content: safeEntries.map((e) => e.path).join('\n'),
        entries: safeEntries,
        summary,
      },
    };
  }

  let contentStr = '';
  if (typeof obj.content === 'string') {
    contentStr = obj.content;
  } else if (obj.content !== undefined && obj.content !== null) {
    try {
      contentStr = JSON.stringify(obj.content, null, 2);
    } catch {
      return { error: `File "${name}" has unreadable content.` };
    }
  }

  if (!contentStr.trim()) {
    return { error: `File "${name}" was returned empty.` };
  }

  return {
    spec: {
      id: `file-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      type,
      mimeType,
      content: contentStr,
      summary,
    },
  };
}

export interface ParsedFileReply {
  /** Clean text shown in chat (raw <vex-files> stripped unless showRawCode is true) */
  displayText: string;
  files: GeneratedFileSpec[];
  parseError?: string;
  hadFileBlock: boolean;
}

export function stripPendingFileBlockForStreaming(rawText: string): {
  visibleText: string;
  isBuildingFile: boolean;
} {
  const openIdx = rawText.indexOf('<vex-files');
  if (openIdx === -1) {
    return { visibleText: rawText, isBuildingFile: false };
  }
  const before = rawText.slice(0, openIdx).trim();
  const closeIdx = rawText.indexOf('</vex-files>', openIdx);
  if (closeIdx === -1) {
    return { visibleText: before, isBuildingFile: true };
  }
  const after = rawText.slice(closeIdx + '</vex-files>'.length).trim();
  return {
    visibleText: [before, after].filter(Boolean).join('\n\n'),
    isBuildingFile: false,
  };
}

function tryParseJsonRelaxed(rawJson: string): unknown {
  const trimmed = rawJson
    .replace(/^```(?:json|vex-files)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(trimmed);
}

export function parseStructuredFilesFromReply(
  rawText: string,
  options?: { keepRawCode?: boolean }
): ParsedFileReply {
  const text = rawText ?? '';
  const tagMatch = text.match(/<vex-files>\s*([\s\S]*?)\s*<\/vex-files>/i);
  const fencedMatch = !tagMatch
    ? text.match(/```vex-files\s*([\s\S]*?)\s*```/i)
    : null;
  const activeMatch = tagMatch ?? fencedMatch;

  if (!activeMatch) {
    // Detect unclosed <vex-files> block (cut off mid-stream)
    if (/<vex-files>/i.test(text)) {
      const before = text.split(/<vex-files>/i)[0].trim();
      return {
        displayText: before || 'File generation was interrupted before the file finished.',
        files: [],
        hadFileBlock: true,
        parseError: 'The generated file block was incomplete or cut off. Tap Retry to build it again.',
      };
    }
    return {
      displayText: text,
      files: [],
      hadFileBlock: false,
    };
  }

  let parsed: unknown;
  try {
    parsed = tryParseJsonRelaxed(activeMatch[1]);
  } catch {
    const cleaned = text.replace(activeMatch[0], '').trim();
    return {
      displayText: cleaned || 'VEX AI tried to build a file, but the file data was malformed.',
      files: [],
      hadFileBlock: true,
      parseError: 'Could not validate the generated file format (invalid JSON). Tap Retry to regenerate.',
    };
  }

  const parsedObj = parsed as { files?: unknown } | unknown[];
  const rawList = Array.isArray(parsedObj)
    ? parsedObj
    : Array.isArray((parsedObj as { files?: unknown })?.files)
    ? (parsedObj as { files: unknown[] }).files
    : [];

  if (rawList.length === 0) {
    const cleaned = text.replace(activeMatch[0], '').trim();
    return {
      displayText: cleaned || 'No valid files were returned.',
      files: [],
      hadFileBlock: true,
      parseError: 'The model returned an empty file list. Tap Retry to generate the file.',
    };
  }

  const validFiles: GeneratedFileSpec[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const res = validateGeneratedFileSpec(rawList[i], i);
    if (res.spec) {
      validFiles.push(res.spec);
    } else if (res.error) {
      errors.push(res.error);
    }
  }

  if (validFiles.length === 0) {
    const cleaned = text.replace(activeMatch[0], '').trim();
    return {
      displayText: cleaned || 'File validation failed.',
      files: [],
      hadFileBlock: true,
      parseError: errors[0] || 'File validation failed. Tap Retry to try again.',
    };
  }

  const cleanedText = text.replace(activeMatch[0], '').trim();
  const displayText = options?.keepRawCode
    ? [
        cleanedText,
        ...validFiles.flatMap((f) =>
          f.type === 'zip' && f.entries
            ? f.entries.map((e) => `### ${e.path}\n\`\`\`\n${e.content}\n\`\`\``)
            : [`### ${f.name}\n\`\`\`\n${f.content}\n\`\`\``]
        ),
      ]
        .filter(Boolean)
        .join('\n\n')
    : cleanedText || `Created ${validFiles.length === 1 ? validFiles[0].name : `${validFiles.length} files`}.`;

  return {
    displayText,
    files: validFiles,
    hadFileBlock: true,
    parseError: errors.length > 0 ? errors.join(' ') : undefined,
  };
}
