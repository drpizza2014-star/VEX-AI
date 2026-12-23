import JSZip from 'jszip';
import type {
  BuiltFileResult,
  GeneratedFileSpec,
  GeneratedZipEntry,
} from '../types/generatedFiles.ts';
import { sanitizeRelativeZipPath } from './fileProtocol.ts';

export interface StructuredDocumentContent {
  title: string;
  subtitle?: string;
  sections: Array<{
    heading?: string;
    body?: string;
    bullets?: string[];
    table?: string[][];
  }>;
  footer?: string;
}

export interface StructuredWorkbookContent {
  sheets: Array<{
    name: string;
    rows: Array<Array<string | number | boolean | null>>;
  }>;
}

export interface StructuredDeckContent {
  title: string;
  subtitle?: string;
  slides: Array<{
    title: string;
    bullets?: string[];
    body?: string;
    notes?: string;
  }>;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseStructuredDocument(content: string, fallbackTitle: string): StructuredDocumentContent {
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<StructuredDocumentContent>;
      if (parsed && (Array.isArray(parsed.sections) || typeof parsed.title === 'string')) {
        return {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : fallbackTitle,
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle.trim() : undefined,
          sections: Array.isArray(parsed.sections)
            ? parsed.sections.map((s) => ({
                heading: typeof s?.heading === 'string' ? s.heading : undefined,
                body: typeof s?.body === 'string' ? s.body : undefined,
                bullets: Array.isArray(s?.bullets) ? s.bullets.map(String) : undefined,
                table: Array.isArray(s?.table)
                  ? s.table.map((r) => (Array.isArray(r) ? r.map(String) : [String(r)]))
                  : undefined,
              }))
            : [],
          footer: typeof parsed.footer === 'string' ? parsed.footer : undefined,
        };
      }
    } catch {
      // Fallback to Markdown / plain text parsing below
    }
  }

  const lines = trimmed.split(/\r?\n/);
  let title = fallbackTitle;
  const sections: StructuredDocumentContent['sections'] = [];
  let current: { heading?: string; bodyLines: string[]; bullets: string[] } = {
    bodyLines: [],
    bullets: [],
  };

  const flush = () => {
    const body = current.bodyLines.join('\n').trim();
    if (current.heading || body || current.bullets.length > 0) {
      sections.push({
        heading: current.heading,
        body: body || undefined,
        bullets: current.bullets.length > 0 ? current.bullets : undefined,
      });
    }
    current = { bodyLines: [], bullets: [] };
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (current.bodyLines.length > 0) current.bodyLines.push('');
      continue;
    }
    if (/^#\s+/.test(line) && title === fallbackTitle && sections.length === 0 && !current.heading) {
      title = line.replace(/^#\s+/, '').trim();
    } else if (/^#{1,3}\s+/.test(line)) {
      flush();
      current.heading = line.replace(/^#{1,3}\s+/, '').trim();
    } else if (/^[-*•]\s+/.test(line)) {
      current.bullets.push(line.replace(/^[-*•]\s+/, '').trim());
    } else {
      current.bodyLines.push(line);
    }
  }
  flush();

  return { title, sections };
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  const lines = csvText.trim().split(/\r?\n/);
  for (const line of lines) {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    rows.push(cells);
  }
  return rows;
}

export function parseStructuredWorkbook(content: string): StructuredWorkbookContent {
  const trimmed = content.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        if (parsed.length > 0 && typeof parsed[0] === 'object' && parsed[0] !== null && !Array.isArray(parsed[0])) {
          const keys = Array.from(
            new Set(parsed.flatMap((row) => Object.keys(row as Record<string, unknown>)))
          );
          const rows = [
            keys,
            ...parsed.map((row) =>
              keys.map((k) => {
                const v = (row as Record<string, unknown>)[k];
                return v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : (v as string | number | boolean);
              })
            ),
          ];
          return { sheets: [{ name: 'Sheet1', rows }] };
        }
        return {
          sheets: [
            {
              name: 'Sheet1',
              rows: parsed.map((r) => (Array.isArray(r) ? r.map((c) => (c ?? '') as string | number | boolean) : [String(r ?? '')])),
            },
          ],
        };
      }
      const obj = parsed as { sheets?: Array<{ name?: string; rows?: unknown[][] }> };
      if (Array.isArray(obj.sheets) && obj.sheets.length > 0) {
        return {
          sheets: obj.sheets.map((s, idx) => ({
            name: (typeof s.name === 'string' && s.name.trim() ? s.name.trim() : `Sheet${idx + 1}`).slice(0, 31),
            rows: Array.isArray(s.rows)
              ? s.rows.map((r) =>
                  Array.isArray(r)
                    ? r.map((v) =>
                        v === null || v === undefined
                          ? ''
                          : typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string'
                          ? v
                          : String(v)
                      )
                    : [String(r ?? '')]
                )
              : [['Empty']],
          })),
        };
      }
    } catch {
      // Fallback to CSV
    }
  }
  return {
    sheets: [{ name: 'Sheet1', rows: parseCsvRows(trimmed) }],
  };
}

export function parseStructuredDeck(content: string, fallbackTitle: string): StructuredDeckContent {
  const trimmed = content.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<StructuredDeckContent>;
      if (parsed && Array.isArray(parsed.slides) && parsed.slides.length > 0) {
        return {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : fallbackTitle,
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle.trim() : undefined,
          slides: parsed.slides.map((s, i) => ({
            title: typeof s?.title === 'string' && s.title.trim() ? s.title.trim() : `Slide ${i + 1}`,
            bullets: Array.isArray(s?.bullets) ? s.bullets.map(String) : undefined,
            body: typeof s?.body === 'string' ? s.body : undefined,
            notes: typeof s?.notes === 'string' ? s.notes : undefined,
          })),
        };
      }
    } catch {
      // Fallback to Markdown sections
    }
  }

  const doc = parseStructuredDocument(trimmed, fallbackTitle);
  const slides = doc.sections.length > 0
    ? doc.sections.map((s, i) => ({
        title: s.heading || `Slide ${i + 1}`,
        bullets: s.bullets,
        body: s.body,
      }))
    : [{ title: doc.title, body: trimmed }];

  return {
    title: doc.title,
    subtitle: doc.subtitle,
    slides,
  };
}

async function buildPdfBlob(spec: GeneratedFileSpec): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const docData = parseStructuredDocument(spec.content, spec.name.replace(/\.pdf$/i, ''));
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 48;
  const maxTextWidth = pageWidth - margin * 2;
  let y = 58;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      pdf.addPage();
      y = 54;
    }
  };

  // Header bar
  pdf.setFillColor(12, 12, 14);
  pdf.rect(0, 0, pageWidth, 10, 'F');

  // Title
  pdf.setTextColor(12, 12, 14);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(22);
  const titleLines = pdf.splitTextToSize(docData.title, maxTextWidth) as string[];
  pdf.text(titleLines, margin, y);
  y += titleLines.length * 26;

  if (docData.subtitle) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    pdf.setTextColor(90, 90, 100);
    const subLines = pdf.splitTextToSize(docData.subtitle, maxTextWidth) as string[];
    pdf.text(subLines, margin, y);
    y += subLines.length * 16 + 8;
  }

  pdf.setDrawColor(212, 212, 216);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 20;

  for (const section of docData.sections) {
    if (section.heading) {
      ensureSpace(34);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(13);
      pdf.setTextColor(12, 12, 14);
      const hLines = pdf.splitTextToSize(section.heading, maxTextWidth) as string[];
      pdf.text(hLines, margin, y);
      y += hLines.length * 18 + 4;
    }

    if (section.body) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10.5);
      pdf.setTextColor(40, 40, 46);
      const paragraphs = section.body.split(/\n+/);
      for (const para of paragraphs) {
        const lines = pdf.splitTextToSize(para, maxTextWidth) as string[];
        for (const line of lines) {
          ensureSpace(16);
          pdf.text(line, margin, y);
          y += 15;
        }
        y += 5;
      }
    }

    if (section.bullets && section.bullets.length > 0) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(10.5);
      pdf.setTextColor(40, 40, 46);
      for (const bullet of section.bullets) {
        const lines = pdf.splitTextToSize(bullet, maxTextWidth - 16) as string[];
        ensureSpace(lines.length * 15 + 4);
        pdf.text('•', margin + 2, y);
        pdf.text(lines, margin + 14, y);
        y += lines.length * 15 + 3;
      }
      y += 4;
    }

    if (section.table && section.table.length > 0) {
      const colCount = Math.max(...section.table.map((r) => r.length), 1);
      const colWidth = maxTextWidth / colCount;
      for (let rIdx = 0; rIdx < section.table.length; rIdx++) {
        const row = section.table[rIdx];
        const isHeader = rIdx === 0;
        ensureSpace(24);
        if (isHeader) {
          pdf.setFillColor(244, 244, 245);
          pdf.rect(margin, y - 12, maxTextWidth, 20, 'F');
          pdf.setFont('helvetica', 'bold');
        } else {
          pdf.setFont('helvetica', 'normal');
        }
        pdf.setFontSize(9.5);
        pdf.setTextColor(24, 24, 27);
        for (let cIdx = 0; cIdx < colCount; cIdx++) {
          const cellText = String(row[cIdx] ?? '');
          const clipped = pdf.splitTextToSize(cellText, colWidth - 8)[0] ?? '';
          pdf.text(clipped, margin + cIdx * colWidth + 4, y + 1);
        }
        pdf.setDrawColor(228, 228, 231);
        pdf.line(margin, y + 8, pageWidth - margin, y + 8);
        y += 20;
      }
      y += 8;
    }

    y += 10;
  }

  const pageCount = pdf.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(120, 120, 130);
    const footerText = docData.footer || 'Generated by VEX AI';
    pdf.text(footerText, margin, pageHeight - 24);
    pdf.text(`Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 24, { align: 'right' });
  }

  return pdf.output('blob');
}

async function buildDocxBlob(spec: GeneratedFileSpec): Promise<Blob> {
  const {
    AlignmentType,
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');
  const docData = parseStructuredDocument(spec.content, spec.name.replace(/\.docx$/i, ''));
  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [
    new Paragraph({
      text: docData.title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 140 },
    }),
  ];

  if (docData.subtitle) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: docData.subtitle, color: '52525B', size: 22 })],
        spacing: { after: 240 },
      })
    );
  }

  for (const section of docData.sections) {
    if (section.heading) {
      children.push(
        new Paragraph({
          text: section.heading,
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 220, after: 100 },
        })
      );
    }
    if (section.body) {
      for (const para of section.body.split(/\n+/)) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: para, size: 22 })],
            spacing: { after: 120 },
          })
        );
      }
    }
    if (section.bullets) {
      for (const bullet of section.bullets) {
        children.push(
          new Paragraph({
            text: bullet,
            bullet: { level: 0 },
            spacing: { after: 60 },
          })
        );
      }
    }
    if (section.table && section.table.length > 0) {
      const colCount = Math.max(...section.table.map((r) => r.length), 1);
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: section.table.map(
            (row, rIdx) =>
              new TableRow({
                children: Array.from({ length: colCount }, (_, cIdx) =>
                  new TableCell({
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.LEFT,
                        children: [
                          new TextRun({
                            text: String(row[cIdx] ?? ''),
                            bold: rIdx === 0,
                            size: 20,
                          }),
                        ],
                      }),
                    ],
                  })
                ),
              })
          ),
        })
      );
      children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
    }
  }

  const docxDoc = new Document({
    sections: [{ properties: {}, children }],
  });
  return Packer.toBlob(docxDoc);
}

async function buildXlsxBlob(spec: GeneratedFileSpec): Promise<Blob> {
  const XLSX = await import('xlsx');
  const workbookData = parseStructuredWorkbook(spec.content);
  const wb = XLSX.utils.book_new();

  for (const sheetData of workbookData.sheets) {
    const ws = XLSX.utils.aoa_to_sheet(sheetData.rows);
    // Calculate readable column widths
    const colWidths: number[] = [];
    for (const row of sheetData.rows) {
      row.forEach((cell, i) => {
        const len = String(cell ?? '').length;
        colWidths[i] = Math.min(44, Math.max(colWidths[i] ?? 10, len + 4));
      });
    }
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, sheetData.name || 'Sheet1');
  }

  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

async function buildPptxBlob(spec: GeneratedFileSpec): Promise<Blob> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const deckData = parseStructuredDeck(spec.content, spec.name.replace(/\.pptx$/i, ''));
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = deckData.title;

  // Title slide (clean obsidian black & white)
  const titleSlide = pptx.addSlide();
  titleSlide.background = { color: '09090B' };
  titleSlide.addText(deckData.title, {
    x: 0.7,
    y: 1.9,
    w: 8.6,
    h: 1.4,
    fontSize: 36,
    bold: true,
    color: 'FAFAFA',
    fontFace: 'Arial',
  });
  if (deckData.subtitle) {
    titleSlide.addText(deckData.subtitle, {
      x: 0.7,
      y: 3.3,
      w: 8.6,
      h: 0.8,
      fontSize: 16,
      color: 'A1A1AA',
      fontFace: 'Arial',
    });
  }
  titleSlide.addText('Created with VEX AI', {
    x: 0.7,
    y: 4.9,
    w: 4.0,
    h: 0.35,
    fontSize: 10,
    color: '71717A',
    fontFace: 'Arial',
  });

  for (const slideSpec of deckData.slides) {
    const slide = pptx.addSlide();
    slide.background = { color: '111113' };
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.0,
      y: 0.0,
      w: 10.0,
      h: 0.08,
      fill: { color: 'FAFAFA' },
    });
    slide.addText(slideSpec.title, {
      x: 0.65,
      y: 0.5,
      w: 8.7,
      h: 0.75,
      fontSize: 26,
      bold: true,
      color: 'FAFAFA',
      fontFace: 'Arial',
    });

    if (slideSpec.bullets && slideSpec.bullets.length > 0) {
      slide.addText(
        slideSpec.bullets.map((b) => ({
          text: b,
          options: { bullet: true, breakLine: true, fontSize: 17, color: 'E4E4E7' },
        })),
        {
          x: 0.75,
          y: 1.45,
          w: 8.5,
          h: 3.6,
          lineSpacingMultiple: 1.35,
          fontFace: 'Arial',
        }
      );
    } else if (slideSpec.body) {
      slide.addText(slideSpec.body, {
        x: 0.75,
        y: 1.45,
        w: 8.5,
        h: 3.6,
        fontSize: 16,
        color: 'E4E4E7',
        lineSpacingMultiple: 1.3,
        fontFace: 'Arial',
      });
    }

    if (slideSpec.notes) {
      slide.addNotes(slideSpec.notes);
    }
  }

  const out = await pptx.write({ outputType: 'blob' });
  if (out instanceof Blob) return out;
  return new Blob([out as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });
}

export async function buildZipBlobFromEntries(entries: GeneratedZipEntry[]): Promise<Blob> {
  const zip = new JSZip();
  let added = 0;
  for (const entry of entries) {
    const safePath = sanitizeRelativeZipPath(entry.path);
    if (!safePath) continue;
    zip.file(safePath, entry.content ?? '');
    added++;
  }
  if (added === 0) {
    throw new Error('No valid files to include in the ZIP archive.');
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function buildRealFileBlob(spec: GeneratedFileSpec): Promise<BuiltFileResult> {
  let blob: Blob;
  switch (spec.type) {
    case 'pdf':
      blob = await buildPdfBlob(spec);
      break;
    case 'docx':
      blob = await buildDocxBlob(spec);
      break;
    case 'xlsx':
      blob = await buildXlsxBlob(spec);
      break;
    case 'pptx':
      blob = await buildPptxBlob(spec);
      break;
    case 'zip':
      if (!spec.entries || spec.entries.length === 0) {
        throw new Error(`ZIP archive "${spec.name}" has no files inside.`);
      }
      blob = await buildZipBlobFromEntries(spec.entries);
      break;
    case 'html':
    case 'svg':
    case 'code':
    case 'text':
    default:
      blob = new Blob([spec.content], { type: spec.mimeType || 'text/plain;charset=utf-8' });
      break;
  }

  if (blob.size === 0) {
    throw new Error(`Generated file "${spec.name}" ended up empty.`);
  }

  return {
    spec,
    blob,
    sizeBytes: blob.size,
    sizeLabel: formatFileSize(blob.size),
  };
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Bundles HTML + sibling CSS/JS entries into a standalone HTML string for a
 * sandboxed iframe (sandbox="allow-scripts allow-modals" — NO allow-same-origin).
 */
export function buildSandboxedPreviewHtml(spec: GeneratedFileSpec): string | null {
  if (spec.type === 'svg') {
    const safeSvg = spec.content;
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#fafafa;padding:24px;box-sizing:border-box}svg{max-width:100%;max-height:85vh;height:auto}</style></head><body>${safeSvg}</body></html>`;
  }

  if (spec.type === 'html') {
    return spec.content;
  }

  if (spec.type === 'zip' && spec.entries && spec.entries.length > 0) {
    const htmlEntry =
      spec.entries.find((e) => /(^|\/)index\.html?$/i.test(e.path)) ??
      spec.entries.find((e) => /\.html?$/i.test(e.path));
    if (!htmlEntry) return null;

    let html = htmlEntry.content;
    const cssEntries = spec.entries.filter((e) => /\.css$/i.test(e.path));
    const jsEntries = spec.entries.filter((e) => /\.(m?js)$/i.test(e.path));

    // Inline local CSS <link href="..."> references safely
    for (const css of cssEntries) {
      const base = css.path.split('/').pop() ?? css.path;
      const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const linkRx = new RegExp(`<link[^>]*href=["'](?:\\.\\/)?(?:[^"']*\\/)?${escaped}["'][^>]*>`, 'i');
      if (linkRx.test(html)) {
        html = html.replace(linkRx, () => `<style>\n${css.content}\n</style>`);
      } else {
        html = html.includes('</head>')
          ? html.replace('</head>', `<style>\n${css.content}\n</style>\n</head>`)
          : `<style>\n${css.content}\n</style>\n${html}`;
      }
    }

    // Inline local JS <script src="..."></script> references safely
    for (const js of jsEntries) {
      const base = js.path.split('/').pop() ?? js.path;
      const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const scriptRx = new RegExp(`<script[^>]*src=["'](?:\\.\\/)?(?:[^"']*\\/)?${escaped}["'][^>]*>\\s*<\\/script>`, 'i');
      if (scriptRx.test(html)) {
        html = html.replace(scriptRx, () => `<script>\n${js.content}\n</script>`);
      } else if (!/discord|bot|server|express|node/i.test(js.path)) {
        html = html.includes('</body>')
          ? html.replace('</body>', `<script>\n${js.content}\n</script>\n</body>`)
          : `${html}\n<script>\n${js.content}\n</script>`;
      }
    }

    return html;
  }

  return null;
}
