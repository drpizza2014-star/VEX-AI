import { Type, type FunctionDeclaration } from '@google/genai';
import { CURRENCY_REFERENCE_RATES_USD } from '../config/answerQualityConfig.ts';

export interface CalculatorArgs {
  expression?: string;
  currencyAmount?: number;
  fromCurrency?: string;
  toCurrency?: string;
  exchangeRate?: number;
}

export interface CalculatorResult {
  ok: boolean;
  mode: 'math' | 'currency';
  expression: string;
  result?: number;
  formattedResult?: string;
  unit?: string;
  note?: string;
  error?: string;
}

export const CALCULATOR_FUNCTION_DECLARATION: FunctionDeclaration = {
  name: 'calculate',
  description:
    'Safely evaluate exact arithmetic, percentages/discounts (e.g. "750 * (1 - 15%) * 3" or "15% off 750"), and currency conversions. Always use this tool for multi-step math, percentages, totals, or currency conversions instead of computing in your head.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      expression: {
        type: Type.STRING,
        description:
          'Math expression with numbers, +, -, *, /, ^, %, parentheses, or functions sqrt/round/floor/ceil/abs. Examples: "(1.10 - 1.00) / 2", "750 * (1 - 0.15) * 3", "15% off 750".',
      },
      currencyAmount: {
        type: Type.NUMBER,
        description: 'Numeric amount to convert when performing a currency conversion.',
      },
      fromCurrency: {
        type: Type.STRING,
        description: '3-letter source currency code, e.g. USD, PHP, EUR, JPY.',
      },
      toCurrency: {
        type: Type.STRING,
        description: '3-letter target currency code, e.g. PHP, USD, EUR, JPY.',
      },
      exchangeRate: {
        type: Type.NUMBER,
        description:
          'Optional explicit exchange rate (1 fromCurrency = exchangeRate toCurrency), such as a live rate retrieved from web search.',
      },
    },
  },
};

function preprocessExpression(raw: string): string {
  let s = raw.trim();
  // Remove currency symbols and thousands commas inside numbers
  s = s.replace(/[₱$€£¥]/g, '');
  s = s.replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1');
  // Normalize unicode operators
  s = s.replace(/[×xX](?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-');
  // Natural percentage shorthands: "15% off 750" -> "(750 * (1 - 0.15))"
  s = s.replace(
    /(\d+(?:\.\d+)?)\s*%\s+off\s+(\d+(?:\.\d+)?)/gi,
    (_m, pct, base) => `(${base} * (1 - (${pct} / 100)))`
  );
  // "15% of 750" -> "(750 * 0.15)"
  s = s.replace(
    /(\d+(?:\.\d+)?)\s*%\s+of\s+(\d+(?:\.\d+)?)/gi,
    (_m, pct, base) => `(${base} * (${pct} / 100))`
  );
  // Remaining N% -> (N/100)
  s = s.replace(/(\d+(?:\.\d+)?)\s*%/g, '($1 / 100)');
  return s;
}

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'ident'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'paren'; value: '(' | ')' }
  | { kind: 'comma' };

function tokenizeMath(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length && (/\d/.test(expr[i]) || expr[i] === '.')) {
        if (expr[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error('Invalid number format.');
        numStr += expr[i++];
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error('Invalid numeric literal.');
      tokens.push({ kind: 'num', value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        ident += expr[i++];
      }
      tokens.push({ kind: 'ident', value: ident.toLowerCase() });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ kind: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i++;
      continue;
    }
    throw new Error(`Unsupported character "${ch}" in expression.`);
  }
  return tokens;
}

/**
 * Pure recursive-descent math evaluator (never uses eval or Function).
 */
export function evaluateSafeMathExpression(rawExpression: string): number {
  const cleaned = preprocessExpression(rawExpression);
  if (!cleaned || cleaned.length > 300) {
    throw new Error('Expression must be 1 to 300 characters.');
  }
  const tokens = tokenizeMath(cleaned);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token => tokens[pos++];

  function parseExpression(): number {
    let val = parseTerm();
    while (true) {
      const t = peek();
      if (t?.kind === 'op' && (t.value === '+' || t.value === '-')) {
        consume();
        const right = parseTerm();
        val = t.value === '+' ? val + right : val - right;
      } else {
        break;
      }
    }
    return val;
  }

  function parseTerm(): number {
    let val = parsePower();
    while (true) {
      const t = peek();
      if (t?.kind === 'op' && (t.value === '*' || t.value === '/')) {
        consume();
        const right = parsePower();
        if (t.value === '/') {
          if (right === 0) throw new Error('Division by zero.');
          val = val / right;
        } else {
          val = val * right;
        }
      } else {
        break;
      }
    }
    return val;
  }

  function parsePower(): number {
    const base = parseUnary();
    const t = peek();
    if (t?.kind === 'op' && t.value === '^') {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    const t = peek();
    if (t?.kind === 'op' && (t.value === '+' || t.value === '-')) {
      consume();
      const val = parseUnary();
      return t.value === '-' ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const t = peek();
    if (!t) throw new Error('Unexpected end of expression.');
    if (t.kind === 'num') {
      consume();
      return t.value;
    }
    if (t.kind === 'paren' && t.value === '(') {
      consume();
      const val = parseExpression();
      const closing = consume();
      if (!closing || closing.kind !== 'paren' || closing.value !== ')') {
        throw new Error('Missing closing parenthesis.');
      }
      return val;
    }
    if (t.kind === 'ident') {
      consume();
      if (t.value === 'pi') return Math.PI;
      if (t.value === 'e') return Math.E;
      const open = consume();
      if (!open || open.kind !== 'paren' || open.value !== '(') {
        throw new Error(`Expected "(" after function "${t.value}".`);
      }
      const args: number[] = [];
      if (!(peek()?.kind === 'paren' && (peek() as { value: string }).value === ')')) {
        args.push(parseExpression());
        while (peek()?.kind === 'comma') {
          consume();
          args.push(parseExpression());
        }
      }
      const close = consume();
      if (!close || close.kind !== 'paren' || close.value !== ')') {
        throw new Error(`Expected ")" after arguments to "${t.value}".`);
      }
      switch (t.value) {
        case 'sqrt':
          if (args.length !== 1 || args[0] < 0) throw new Error('Invalid sqrt argument.');
          return Math.sqrt(args[0]);
        case 'abs':
          if (args.length !== 1) throw new Error('abs expects 1 argument.');
          return Math.abs(args[0]);
        case 'round':
          if (args.length === 1) return Math.round(args[0]);
          if (args.length === 2) {
            const factor = Math.pow(10, Math.round(args[1]));
            return Math.round(args[0] * factor) / factor;
          }
          throw new Error('round expects 1 or 2 arguments.');
        case 'floor':
          if (args.length !== 1) throw new Error('floor expects 1 argument.');
          return Math.floor(args[0]);
        case 'ceil':
          if (args.length !== 1) throw new Error('ceil expects 1 argument.');
          return Math.ceil(args[0]);
        case 'min':
          if (args.length < 1) throw new Error('min expects at least 1 argument.');
          return Math.min(...args);
        case 'max':
          if (args.length < 1) throw new Error('max expects at least 1 argument.');
          return Math.max(...args);
        default:
          throw new Error(`Unknown function "${t.value}".`);
      }
    }
    throw new Error('Unexpected token in math expression.');
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens in expression.');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Calculation produced a non-finite result.');
  }
  // Avoid floating point noise like 0.30000000000000004
  return Math.round(result * 1e10) / 1e10;
}

export function formatCalculatedNumber(num: number): string {
  if (Number.isInteger(num)) {
    return num.toLocaleString('en-US');
  }
  const rounded2 = Math.round(num * 100) / 100;
  if (Math.abs(num - rounded2) < 1e-9) {
    return rounded2.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return num.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

export function runCalculatorTool(rawArgs: unknown): CalculatorResult {
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as CalculatorArgs;

  if (
    typeof args.currencyAmount === 'number' &&
    Number.isFinite(args.currencyAmount) &&
    typeof args.fromCurrency === 'string' &&
    typeof args.toCurrency === 'string'
  ) {
    const from = args.fromCurrency.trim().toUpperCase();
    const to = args.toCurrency.trim().toUpperCase();
    if (typeof args.exchangeRate === 'number' && Number.isFinite(args.exchangeRate) && args.exchangeRate > 0) {
      const converted = Math.round(args.currencyAmount * args.exchangeRate * 100) / 100;
      return {
        ok: true,
        mode: 'currency',
        expression: `${args.currencyAmount} ${from} * ${args.exchangeRate} = ${converted} ${to}`,
        result: converted,
        formattedResult: `${formatCalculatedNumber(converted)} ${to}`,
        unit: to,
        note: 'Calculated using provided exchange rate.',
      };
    }
    const fromPerUsd = CURRENCY_REFERENCE_RATES_USD[from];
    const toPerUsd = CURRENCY_REFERENCE_RATES_USD[to];
    if (!fromPerUsd || !toPerUsd) {
      return {
        ok: false,
        mode: 'currency',
        expression: `${args.currencyAmount} ${from} -> ${to}`,
        error: `Unsupported offline currency code (${from} or ${to}). Run web search for live rate and pass exchangeRate.`,
      };
    }
    const usdAmount = args.currencyAmount / fromPerUsd;
    const converted = Math.round(usdAmount * toPerUsd * 100) / 100;
    return {
      ok: true,
      mode: 'currency',
      expression: `${args.currencyAmount} ${from} -> ${to}`,
      result: converted,
      formattedResult: `${formatCalculatedNumber(converted)} ${to}`,
      unit: to,
      note: 'Approximate conversion using static reference rates (search for live rate if exact market rate is needed).',
    };
  }

  const expr = typeof args.expression === 'string' ? args.expression.trim() : '';
  if (!expr) {
    return {
      ok: false,
      mode: 'math',
      expression: '',
      error: 'Missing math expression.',
    };
  }

  try {
    const val = evaluateSafeMathExpression(expr);
    return {
      ok: true,
      mode: 'math',
      expression: expr,
      result: val,
      formattedResult: formatCalculatedNumber(val),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      mode: 'math',
      expression: expr,
      error: err instanceof Error ? err.message : 'Invalid calculation expression.',
    };
  }
}
