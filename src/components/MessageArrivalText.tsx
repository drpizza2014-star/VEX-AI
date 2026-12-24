import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { motion } from 'motion/react';
import { useSettings } from '../context/SettingsContext.tsx';
import {
  INSTANT_TRANSITION,
  MESSAGE_GLOW_DURATION_S,
  REDUCED_MOTION_TRANSITION,
} from '../motion/motionTokens.ts';
import { parseChatLinkSegments } from '../lib/chatLinks.ts';
import { tokenizeCodeForHighlight } from '../lib/codeHighlight.ts';

interface MessageArrivalTextProps {
  text: string;
  animateArrival: boolean;
  isStreaming?: boolean;
  className?: string;
}

function copyTextSafe(value: string): boolean {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(value).catch(() => {
      // Fallback ignored if denied
    });
    return true;
  }
  try {
    const el = document.createElement('textarea');
    el.value = value;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const ok = copyTextSafe(code);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const displayLang = language.trim() || 'code';
  const highlightedTokens = React.useMemo(
    () => tokenizeCodeForHighlight(code, displayLang),
    [code, displayLang]
  );

  return (
    <div className="my-2.5 w-full max-w-full overflow-hidden rounded-xl border border-[#2A2A2A] bg-[#111111] text-zinc-100">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#2A2A2A] bg-[#171717]">
        <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#D97757] truncate">
          {displayLang}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`Copy ${displayLang} code`}
          className="min-h-[30px] px-2.5 rounded-lg border border-zinc-700/80 bg-zinc-900 hover:bg-zinc-800 text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#D97757] shrink-0" aria-hidden="true" />
              <span className="text-[#D97757]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-zinc-300 shrink-0" aria-hidden="true" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-[1.6] text-zinc-100 whitespace-pre">
        <code>
          {highlightedTokens.map((tok, idx) => (
            <span key={idx} className={tok.className}>
              {tok.text}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

function renderLinks(text: string, keyPrefix: string): React.ReactNode {
  const segments = parseChatLinkSegments(text);
  if (segments.length === 0) return text;
  return segments.map((seg, idx) =>
    seg.type === 'link' ? (
      <a
        key={`${keyPrefix}-lnk-${idx}`}
        href={seg.url}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 text-[#C86A4B] dark:text-[#D97757] decoration-[#D97757]/50 hover:decoration-[#D97757] break-all sm:break-words"
      >
        {seg.label}
      </a>
    ) : (
      <React.Fragment key={`${keyPrefix}-txt-${idx}`}>{seg.text}</React.Fragment>
    )
  );
}

/**
 * Safely renders inline Markdown: `code`, **bold**, __bold__, *italic*, _italic_, ~~strike~~, and [links](url).
 * Pure React elements only — zero dangerouslySetInnerHTML.
 */
function renderInlineMarkdown(input: string, keyPrefix: string): React.ReactNode {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <React.Fragment key={`${keyPrefix}-p-${idx++}`}>
          {renderLinks(input.slice(lastIndex, match.index), `${keyPrefix}-l-${idx}`)}
        </React.Fragment>
      );
    }

    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="px-1.5 py-0.5 rounded-md bg-zinc-200/80 dark:bg-zinc-800 font-mono text-[0.87em] text-zinc-950 dark:text-zinc-100 break-words"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${idx++}`}
          className="font-semibold text-zinc-950 dark:text-white"
        >
          {renderLinks(token.slice(2, -2), `${keyPrefix}-bl-${idx}`)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={`${keyPrefix}-s-${idx++}`} className="opacity-75">
          {renderLinks(token.slice(2, -2), `${keyPrefix}-sl-${idx}`)}
        </del>
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push(
        <em key={`${keyPrefix}-i-${idx++}`} className="italic">
          {renderLinks(token.slice(1, -1), `${keyPrefix}-il-${idx}`)}
        </em>
      );
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex === 0) {
    return renderLinks(input, `${keyPrefix}-raw`);
  }
  if (lastIndex < input.length) {
    nodes.push(
      <React.Fragment key={`${keyPrefix}-tail`}>
        {renderLinks(input.slice(lastIndex), `${keyPrefix}-tl`)}
      </React.Fragment>
    );
  }
  return nodes;
}

function isPipeTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && trimmed.replace(/\|/g, '').trim().length > 0;
}

function isPipeTableDivider(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?[\s:-]+\|[\s|:-]+\|?$/.test(trimmed);
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function renderMarkdownBlocks(blockText: string, keyPrefix: string): React.ReactNode[] {
  const lines = blockText.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(
        <hr
          key={`${keyPrefix}-hr-${i}`}
          className="my-3 border-t border-zinc-200 dark:border-zinc-800"
        />
      );
      i += 1;
      continue;
    }

    // Headings (# .. ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingContent = renderInlineMarkdown(headingMatch[2], `${keyPrefix}-h-${i}`);
      const sizeClass =
        level === 1
          ? 'text-lg font-semibold mt-3 mb-1.5 text-zinc-950 dark:text-white tracking-tight'
          : level === 2
          ? 'text-base font-semibold mt-3 mb-1 text-zinc-950 dark:text-white tracking-tight'
          : 'text-[0.95rem] font-semibold mt-2.5 mb-1 text-zinc-950 dark:text-white';
      elements.push(
        <div key={`${keyPrefix}-h-${i}`} className={sizeClass}>
          {headingContent}
        </div>
      );
      i += 1;
      continue;
    }

    // Pipe table
    if (
      i + 1 < lines.length &&
      isPipeTableRow(rawLine) &&
      isPipeTableDivider(lines[i + 1])
    ) {
      const headerCells = splitTableCells(rawLine);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && isPipeTableRow(lines[i])) {
        bodyRows.push(splitTableCells(lines[i]));
        i += 1;
      }
      elements.push(
        <div
          key={`${keyPrefix}-tbl-${i}`}
          className="my-2.5 w-full overflow-x-auto rounded-xl border border-zinc-200 dark:border-zinc-800"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-zinc-200/60 dark:bg-zinc-900">
              <tr>
                {headerCells.map((cell, cIdx) => (
                  <th
                    key={cIdx}
                    className="px-3 py-2 font-semibold text-zinc-950 dark:text-white border-b border-zinc-200 dark:border-zinc-800 whitespace-nowrap"
                  >
                    {renderInlineMarkdown(cell, `${keyPrefix}-th-${i}-${cIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-2 text-zinc-800 dark:text-zinc-200 align-top"
                    >
                      {renderInlineMarkdown(cell, `${keyPrefix}-td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      elements.push(
        <blockquote
          key={`${keyPrefix}-bq-${i}`}
          className="my-2 border-l-2 border-[#D97757]/60 pl-3.5 text-zinc-700 dark:text-zinc-300 space-y-1"
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx}>{renderInlineMarkdown(ql, `${keyPrefix}-bq-${i}-${qIdx}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list (- , * , • )
    if (/^([-*•])\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^([-*•])\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^([-*•])\s+/, ''));
        i += 1;
      }
      elements.push(
        <ul
          key={`${keyPrefix}-ul-${i}`}
          className="my-1.5 list-disc pl-5 space-y-1 marker:text-zinc-500 dark:marker:text-zinc-400"
        >
          {items.map((item, liIdx) => (
            <li key={liIdx}>{renderInlineMarkdown(item, `${keyPrefix}-li-${i}-${liIdx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (1. )
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      elements.push(
        <ol
          key={`${keyPrefix}-ol-${i}`}
          className="my-1.5 list-decimal pl-5 space-y-1 marker:text-zinc-500 dark:marker:text-zinc-400"
        >
          {items.map((item, liIdx) => (
            <li key={liIdx}>{renderInlineMarkdown(item, `${keyPrefix}-oli-${i}-${liIdx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (gather contiguous non-special lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^([-*•])\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !lines[i].trim().startsWith('>') &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !(
        i + 1 < lines.length &&
        isPipeTableRow(lines[i]) &&
        isPipeTableDivider(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    elements.push(
      <p key={`${keyPrefix}-p-${i}`} className="my-1.5 first:mt-0 last:mb-0 whitespace-pre-wrap">
        {paraLines.map((pl, pIdx) => (
          <React.Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInlineMarkdown(pl, `${keyPrefix}-p-${i}-${pIdx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return elements;
}

function renderFormattedContent(content: string): React.ReactNode {
  const nodes: React.ReactNode[] = [];
  const fenceRegex = /```([a-zA-Z0-9_+#.-]*)[ \t]*\n?([\s\S]*?)(?:```|$)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  fenceRegex.lastIndex = 0;
  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      const beforeText = content.slice(lastIndex, match.index);
      if (beforeText.trim().length > 0) {
        nodes.push(...renderMarkdownBlocks(beforeText, `blk-${lastIndex}`));
      }
    }

    const lang = match[1] ?? '';
    const codeBody = (match[2] ?? '').replace(/\n$/, '');
    nodes.push(<CodeBlock key={`code-${match.index}`} language={lang} code={codeBody} />);
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex === 0) {
    return renderMarkdownBlocks(content, 'root');
  }
  if (lastIndex < content.length) {
    const trailing = content.slice(lastIndex);
    if (trailing.trim().length > 0) {
      nodes.push(...renderMarkdownBlocks(trailing, `tail-${lastIndex}`));
    }
  }
  return nodes;
}

export const MessageArrivalText = React.memo(function MessageArrivalText({
  text,
  animateArrival,
  isStreaming = false,
  className = '',
}: MessageArrivalTextProps) {
  const { effectiveMotion } = useSettings();
  const shouldTypewrite =
    animateArrival && !isStreaming && effectiveMotion === 'full' && text.length > 0 && text.length <= 2800;

  const [revealedCount, setRevealedCount] = useState<number>(() =>
    shouldTypewrite ? Math.min(text.length, 6) : text.length
  );
  const completedRef = React.useRef(!shouldTypewrite);

  React.useEffect(() => {
    if (!shouldTypewrite || completedRef.current) {
      setRevealedCount(text.length);
      return;
    }

    let rafId = 0;
    let startTime = 0;
    // Adaptive natural duration: crisp for short replies, smooth & brisk for long replies (~260ms–1150ms)
    const durationMs = Math.min(1150, Math.max(260, text.length * 2.1));

    const tick = (now: number) => {
      if (!startTime) startTime = now;
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Smooth ease-out curve so text settles naturally without feeling robotic
      const eased = 1 - Math.pow(1 - progress, 1.9);
      const nextCount = Math.max(1, Math.round(eased * text.length));
      setRevealedCount(nextCount);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        completedRef.current = true;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [shouldTypewrite, text]);

  const visibleText =
    shouldTypewrite && !completedRef.current && revealedCount < text.length
      ? text.slice(0, revealedCount)
      : text;
  const showCursor = isStreaming || (shouldTypewrite && !completedRef.current && revealedCount < text.length);

  const renderedContent = React.useMemo(
    () => renderFormattedContent(visibleText),
    [visibleText]
  );

  const containerTransition =
    effectiveMotion === 'off'
      ? INSTANT_TRANSITION
      : effectiveMotion === 'reduce'
      ? REDUCED_MOTION_TRANSITION
      : { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const };

  return (
    <motion.div
      initial={animateArrival && effectiveMotion !== 'off' ? { opacity: 0, y: 4 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={containerTransition}
      className={`relative rounded-xl ${className}`}
    >
      {/* Subtle neutral arrival sheen that fades out cleanly */}
      {animateArrival && effectiveMotion === 'full' && !isStreaming && (
        <motion.div
          aria-hidden="true"
          initial={{ opacity: 0.32 }}
          animate={{ opacity: 0 }}
          transition={{ duration: MESSAGE_GLOW_DURATION_S, ease: 'easeOut' }}
          className="pointer-events-none absolute -inset-2 rounded-2xl bg-[radial-gradient(ellipse_at_top_left,rgba(217,119,87,0.09),transparent_70%)]"
        />
      )}

      <div className="relative min-w-0 leading-[1.6]">
        {renderedContent}
        {showCursor && (
          <span
            aria-hidden="true"
            className="inline-block w-[6px] h-[15px] ml-1 align-middle rounded-[2px] bg-[#D97757] animate-pulse"
          />
        )}
      </div>
    </motion.div>
  );
});
