/**
 * Safe recursive-descent arithmetic expression evaluator for Calculated Form Fields.
 * Supports: +, -, *, /, unary +/-, parentheses (), numeric literals, and field keys ([a-zA-Z_][a-zA-Z0-9_]*).
 * Zero eval() or new Function() usage.
 */

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  const len = expr.length;

  while (i < len) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      let dots = 0;
      while (i < len && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dots++;
        i++;
      }
      if (dots > 1) return null;
      const num = Number(expr.slice(start, i));
      if (!Number.isFinite(num)) return null;
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let start = i;
      while (i < len && /[a-zA-Z0-9_]/.test(expr[i])) {
        i++;
      }
      tokens.push({ type: 'ident', name: expr.slice(start, i) });
      continue;
    }
    // Unsupported character
    return null;
  }

  return tokens;
}

export function evaluateFormula(
  formula: string | undefined,
  values: Record<string, unknown>
): number | null {
  if (!formula || !formula.trim()) return null;
  const tokens = tokenize(formula.trim());
  if (!tokens || tokens.length === 0) return null;

  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => tokens[pos++];

  const parseExpression = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const right = parseTerm();
        if (right === null) return null;
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseUnary();
    if (left === null) return null;
    while (true) {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        consume();
        const right = parseUnary();
        if (right === null) return null;
        if (tok.value === '/') {
          if (right === 0) return null;
          left = left / right;
        } else {
          left = left * right;
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): number | null => {
    const tok = peek();
    if (tok && tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      consume();
      const val = parseUnary();
      if (val === null) return null;
      return tok.value === '-' ? -val : val;
    }
    return parsePrimary();
  };

  const parsePrimary = (): number | null => {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      const raw = values[tok.name];
      if (raw === undefined || raw === null || raw === '') return 0;
      const num = Number(raw);
      return Number.isFinite(num) ? num : 0;
    }
    if (tok.type === 'lparen') {
      consume();
      const inner = parseExpression();
      const closing = consume();
      if (inner === null || !closing || closing.type !== 'rparen') return null;
      return inner;
    }
    return null;
  };

  const result = parseExpression();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
    return null;
  }
  return Math.round(result * 100) / 100;
}
