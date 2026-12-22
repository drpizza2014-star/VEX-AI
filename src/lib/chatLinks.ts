export type ChatLinkSegment =
  | { type: 'text'; text: string }
  | { type: 'link'; label: string; url: string };

const COMBINED_LINK_TOKEN_REGEX =
  /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>"'`]+)|(\b(?:javascript|data|vbscript|file):[^\s<>"'`]+)/gi;

const TRAILING_PUNCTUATION_REGEX = /[.,;:!?\]]+$/;

export function sanitizeSafeHttpUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function splitBareUrlAndTrailingPunctuation(rawCandidate: string): {
  urlPart: string;
  trailing: string;
} {
  let urlPart = rawCandidate;
  let trailing = '';

  const punctMatch = urlPart.match(TRAILING_PUNCTUATION_REGEX);
  if (punctMatch) {
    trailing = punctMatch[0] + trailing;
    urlPart = urlPart.slice(0, -punctMatch[0].length);
  }

  // Strip unmatched closing parentheses at the end (e.g., "(see https://example.com)")
  while (urlPart.endsWith(')')) {
    const openCount = (urlPart.match(/\(/g) || []).length;
    const closeCount = (urlPart.match(/\)/g) || []).length;
    if (closeCount > openCount) {
      trailing = ')' + trailing;
      urlPart = urlPart.slice(0, -1);
    } else {
      break;
    }
  }

  const punctAfterParen = urlPart.match(TRAILING_PUNCTUATION_REGEX);
  if (punctAfterParen) {
    trailing = punctAfterParen[0] + trailing;
    urlPart = urlPart.slice(0, -punctAfterParen[0].length);
  }

  return { urlPart, trailing };
}

export function parseChatLinkSegments(content: string): ChatLinkSegment[] {
  if (!content) return [];

  const segments: ChatLinkSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  COMBINED_LINK_TOKEN_REGEX.lastIndex = 0;
  while ((match = COMBINED_LINK_TOKEN_REGEX.exec(content)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: content.slice(lastIndex, match.index) });
    }

    const mdLabel = match[1];
    const mdTarget = match[2];
    const bareHttp = match[3];
    const unsafeBare = match[4];

    if (mdLabel !== undefined && mdTarget !== undefined) {
      const safeUrl = sanitizeSafeHttpUrl(mdTarget);
      if (safeUrl) {
        segments.push({ type: 'link', label: mdLabel, url: safeUrl });
      } else {
        segments.push({ type: 'text', text: mdLabel });
      }
    } else if (bareHttp !== undefined) {
      const { urlPart, trailing } = splitBareUrlAndTrailingPunctuation(bareHttp);
      const safeUrl = sanitizeSafeHttpUrl(urlPart);
      if (safeUrl) {
        segments.push({ type: 'link', label: urlPart, url: safeUrl });
        if (trailing) {
          segments.push({ type: 'text', text: trailing });
        }
      } else {
        segments.push({ type: 'text', text: bareHttp });
      }
    } else if (unsafeBare !== undefined) {
      // Blocked non-http(s) URL scheme: render inert plain text only
      segments.push({ type: 'text', text: '[blocked unsafe link]' });
    }

    lastIndex = COMBINED_LINK_TOKEN_REGEX.lastIndex;
  }

  if (lastIndex < content.length) {
    segments.push({ type: 'text', text: content.slice(lastIndex) });
  }

  return segments;
}
