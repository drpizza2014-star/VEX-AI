import type { HtmlStudioFile, HtmlStudioProject } from '../types/htmlStudio.ts';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getNormalizedBasename(filePath: string): string {
  return filePath.replace(/^\.?\//, '').split('?')[0].split('#')[0].trim().toLowerCase();
}

function ensureViewportMeta(html: string): string {
  if (/<meta[^>]+name=["']viewport["']/i.test(html)) {
    return html;
  }
  const metaTag = '<meta name="viewport" content="width=device-width, initial-scale=1.0">';
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>\n  ${metaTag}`);
  }
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `  ${metaTag}\n</head>`);
  }
  return metaTag + '\n' + html;
}

function ensureHtmlDocumentShell(content: string): string {
  const trimmed = content.trim();
  if (/<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed)) {
    return trimmed;
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>VEX AI Website</title>
</head>
<body>
${trimmed}
</body>
</html>`;
}

function injectBeforeTag(html: string, tagPattern: RegExp, payload: string, fallbackPosition: 'start' | 'end'): string {
  if (!payload.trim()) return html;
  if (tagPattern.test(html)) {
    return html.replace(tagPattern, (match) => `${payload}\n${match}`);
  }
  return fallbackPosition === 'start' ? `${payload}\n${html}` : `${html}\n${payload}`;
}

export function getPrimaryHtmlFileIndex(project: HtmlStudioProject | null): number {
  if (!project || project.files.length === 0) return 0;
  const indexHtmlIdx = project.files.findIndex((f) => getNormalizedBasename(f.name) === 'index.html');
  if (indexHtmlIdx !== -1) return indexHtmlIdx;
  const firstHtmlIdx = project.files.findIndex((f) => f.name.toLowerCase().endsWith('.html'));
  return firstHtmlIdx !== -1 ? firstHtmlIdx : 0;
}

export function getMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html;charset=utf-8';
  if (lower.endsWith('.css')) return 'text/css;charset=utf-8';
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'application/javascript;charset=utf-8';
  if (lower.endsWith('.json')) return 'application/json;charset=utf-8';
  if (lower.endsWith('.svg')) return 'image/svg+xml;charset=utf-8';
  if (lower.endsWith('.md')) return 'text/markdown;charset=utf-8';
  if (lower.endsWith('.txt')) return 'text/plain;charset=utf-8';
  return 'application/octet-stream';
}

export function slugifyFileName(title: string, fallback = 'vex-website'): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function formatFileBytes(content: string): string {
  const bytes = new TextEncoder().encode(content).length;
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * Bundles an HTML page from the project together with all CSS/JS/SVG assets in the project.
 * Works properly even when the HTML already has inline <style> or <script> tags.
 */
export function buildBundledHtml(
  project: HtmlStudioProject,
  activeFileIndex: number,
  options?: { includePreviewInterceptor?: boolean }
): string {
  if (!project.files || project.files.length === 0) return '';

  const requested = project.files[activeFileIndex];
  const htmlFile =
    requested && requested.name.toLowerCase().endsWith('.html')
      ? requested
      : project.files[getPrimaryHtmlFileIndex(project)];

  let content = ensureViewportMeta(ensureHtmlDocumentShell(htmlFile.content || ''));

  const cssFiles = project.files.filter((f) => f.name.toLowerCase().endsWith('.css'));
  const jsFiles = project.files.filter((f) => f.name.toLowerCase().endsWith('.js'));
  const svgFiles = project.files.filter((f) => f.name.toLowerCase().endsWith('.svg'));

  const inlinedCssNames = new Set<string>();
  const inlinedJsNames = new Set<string>();

  // Replace matching <link rel="stylesheet" href="..."> tags inline
  for (const css of cssFiles) {
    const base = getNormalizedBasename(css.name);
    const shortName = base.split('/').pop() || base;
    const linkPattern = new RegExp(
      `<link\\b[^>]*href=["'](?:\\.\\/)?(?:[^"']*\\/)?${escapeRegExp(shortName)}(?:\\?[^"']*)?["'][^>]*>`,
      'gi'
    );
    if (linkPattern.test(content)) {
      content = content.replace(linkPattern, `<style data-vex-file="${css.name}">\n${css.content}\n</style>`);
      inlinedCssNames.add(css.name);
    }
  }

  // Append any remaining external CSS files not explicitly linked
  const remainingCss = cssFiles.filter((f) => !inlinedCssNames.has(f.name) && f.content.trim().length > 0);
  if (remainingCss.length > 0) {
    const cssBlock = remainingCss
      .map((css) => `<style data-vex-file="${css.name}">\n${css.content}\n</style>`)
      .join('\n');
    content = injectBeforeTag(content, /<\/head>/i, cssBlock, 'start');
  }

  // Inline local SVG files referenced in img src
  for (const svg of svgFiles) {
    const base = getNormalizedBasename(svg.name);
    const shortName = base.split('/').pop() || base;
    const encoded = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.content)}`;
    const srcPattern = new RegExp(
      `(src=["'])(?:\\.\\/)?(?:[^"']*\\/)?${escapeRegExp(shortName)}(?:\\?[^"']*)?(["'])`,
      'gi'
    );
    content = content.replace(srcPattern, `$1${encoded}$2`);
  }

  // Replace matching <script src="..."></script> tags inline
  for (const js of jsFiles) {
    const base = getNormalizedBasename(js.name);
    const shortName = base.split('/').pop() || base;
    const scriptPattern = new RegExp(
      `<script\\b[^>]*src=["'](?:\\.\\/)?(?:[^"']*\\/)?${escapeRegExp(shortName)}(?:\\?[^"']*)?["'][^>]*>\\s*<\\/script>`,
      'gi'
    );
    if (scriptPattern.test(content)) {
      content = content.replace(
        scriptPattern,
        `<script data-vex-file="${js.name}">\n${js.content}\n</script>`
      );
      inlinedJsNames.add(js.name);
    }
  }

  // Append any remaining external JS files not explicitly referenced
  const remainingJs = jsFiles.filter((f) => !inlinedJsNames.has(f.name) && f.content.trim().length > 0);
  if (remainingJs.length > 0) {
    const jsBlock = remainingJs
      .map((js) => `<script data-vex-file="${js.name}">\n${js.content}\n</script>`)
      .join('\n');
    content = injectBeforeTag(content, /<\/body>/i, jsBlock, 'end');
  }

  if (options?.includePreviewInterceptor) {
    const navInterceptor = `<script data-vex-preview-nav="1">
(function() {
  document.addEventListener('click', function(e) {
    var a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href) return;
    var trimmed = href.trim();
    if (trimmed.startsWith('#')) return;
    if (/^(https?:|\/\/|mailto:|tel:|data:|blob:)/i.test(trimmed)) return;
    e.preventDefault();
    window.parent.postMessage({ type: 'HTML_NAVIGATE_PAGE', targetFile: trimmed }, '*');
  }, true);
})();
</script>`;
    content = injectBeforeTag(content, /<\/body>/i, navInterceptor, 'end');
  }

  return content;
}

export function buildDownloadableSingleFile(
  project: HtmlStudioProject,
  file: HtmlStudioFile,
  fileIndex: number
): { blob: Blob; fileName: string } {
  const isHtml = file.name.toLowerCase().endsWith('.html') || file.name.toLowerCase().endsWith('.htm');
  const content = isHtml
    ? buildBundledHtml(project, fileIndex, { includePreviewInterceptor: false })
    : file.content;
  const blob = new Blob([content], { type: getMimeType(file.name) });
  return { blob, fileName: file.name.split('/').pop() || file.name || 'index.html' };
}

/**
 * Reliable browser/Android WebView file download helper.
 * Delays URL revocation so mobile download managers finish reading the Blob.
 */
export function triggerSafeDownload(
  blob: Blob,
  fileName: string,
  registerTimer?: (id: number) => void
): boolean {
  try {
    const safeName = fileName.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'download.html';
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    const timerId = window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }, 3000);
    if (registerTimer) {
      registerTimer(timerId);
    }
    return true;
  } catch {
    return false;
  }
}
