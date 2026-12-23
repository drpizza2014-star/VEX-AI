export interface HighlightToken {
  text: string;
  className: string;
}

const KEYWORD_SET = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'def',
  'default',
  'delete',
  'do',
  'elif',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'interface',
  'is',
  'lambda',
  'let',
  'new',
  'none',
  'not',
  'null',
  'or',
  'and',
  'package',
  'pass',
  'private',
  'public',
  'raise',
  'readonly',
  'return',
  'select',
  'where',
  'insert',
  'update',
  'create',
  'table',
  'join',
  'static',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

const TYPE_OR_BUILTIN_SET = new Set([
  'Array',
  'Boolean',
  'Buffer',
  'Date',
  'Error',
  'Map',
  'Math',
  'Number',
  'Object',
  'Promise',
  'React',
  'Record',
  'Request',
  'Response',
  'Set',
  'String',
  'console',
  'document',
  'fetch',
  'json',
  'len',
  'print',
  'range',
  'window',
  'boolean',
  'number',
  'string',
  'unknown',
  'any',
  'never',
]);

const TOKEN_PATTERN =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|0x[0-9a-fA-F]+|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][A-Za-z0-9_$-]*\b)/g;

/**
 * Pure React syntax tokenizer (zero dangerouslySetInnerHTML).
 * Highlights comments, strings, numbers, keywords, built-ins/types, and function calls.
 */
export function tokenizeCodeForHighlight(code: string, _language = ''): HighlightToken[] {
  const source = String(code ?? '');
  if (!source) return [];

  const tokens: HighlightToken[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  TOKEN_PATTERN.lastIndex = 0;

  while ((match = TOKEN_PATTERN.exec(source)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        text: source.slice(lastIndex, match.index),
        className: 'text-zinc-300',
      });
    }

    const tok = match[0];
    let className = 'text-zinc-100';

    if (
      tok.startsWith('//') ||
      tok.startsWith('/*') ||
      tok.startsWith('#') ||
      tok.startsWith('--')
    ) {
      className = 'text-zinc-500 italic';
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      className = 'text-[#4ADE80]';
    } else if (/^(0x[0-9a-fA-F]+|\d)/.test(tok)) {
      className = 'text-amber-300';
    } else if (KEYWORD_SET.has(tok) || KEYWORD_SET.has(tok.toLowerCase())) {
      className = 'text-emerald-300 font-medium';
    } else if (TYPE_OR_BUILTIN_SET.has(tok) || /^[A-Z][A-Za-z0-9_]*$/.test(tok)) {
      className = 'text-sky-300';
    } else {
      const nextChar = source.slice(TOKEN_PATTERN.lastIndex).trimStart()[0];
      if (nextChar === '(') {
        className = 'text-teal-200';
      } else {
        className = 'text-zinc-100';
      }
    }

    tokens.push({ text: tok, className });
    lastIndex = TOKEN_PATTERN.lastIndex;
  }

  if (lastIndex < source.length) {
    tokens.push({
      text: source.slice(lastIndex),
      className: 'text-zinc-300',
    });
  }

  return tokens;
}
