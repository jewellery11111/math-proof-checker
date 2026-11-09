// 槽位微语法解析器（spec §4.2 / 计划 Task 3）
// 联结词优先级（由外向内）：或 < 且 < →（所有混合形态在槽位文本中加括号，见 ledger 裁决）
// 章节谓词 id 一律为中文名（见 ledger 裁决）；内建关系映射到 lt/le/gt/ge/eq/ne。
import type { Sort, Stmt, Term } from './types';

export class ParseError extends Error {
  readonly pos: number;
  constructor(message: string, pos: number) {
    super(`${message}（位置 ${pos}）`);
    this.name = 'ParseError';
    this.pos = pos;
  }
}

const REL_MAP: Record<string, string> = {
  '<': 'lt', '≤': 'le', '>': 'gt', '≥': 'ge', '=': 'eq', '≠': 'ne', '∈': '属于',
};
const SORTS: ReadonlySet<string> = new Set(['Real', 'Nat', 'Seq', 'RSet', 'IntSeq', 'Cover']);
const SUBSCRIPT_IDX: Record<string, string> = { 'ₙ': 'n', 'ₖ': 'k', 'ₘ': 'm', 'ᵢ': 'i', 'ⱼ': 'j' };
const SUBSCRIPT_DIGITS: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
};

type P = { s: string; i: number };

function isSubscript(ch: string): boolean {
  return ch in SUBSCRIPT_IDX || ch in SUBSCRIPT_DIGITS || ch === '₊' || ch === '₋';
}

function skipWs(p: P): void {
  while (p.i < p.s.length && /\s/.test(p.s[p.i]!)) p.i++;
}

function peek(p: P): string {
  return p.s[p.i] ?? '';
}

function isIdentStart(ch: string): boolean {
  return /[\p{L}\p{N}]/u.test(ch) && !isSubscript(ch) && ch !== '²';
}

// 标识符主体（字母/汉字/数字，不含下标与 ²）
function identCoreAt(p: P, start: number): string {
  let end = start;
  while (end < p.s.length) {
    const ch = p.s[end]!;
    if (isIdentStart(ch)) end++;
    else break;
  }
  return p.s.slice(start, end);
}

// 下标串 → 索引 Term
function subscriptToTerm(run: string, pos: number): Term {
  if (/^[₀-₉]+$/.test(run)) {
    const digits = [...run].map((c) => SUBSCRIPT_DIGITS[c]!).join('');
    return { kind: 'num', value: digits };
  }
  if (run.endsWith('₊₁') && run.length >= 2) {
    return {
      kind: 'binop', op: 'plus',
      left: subscriptToTerm(run.slice(0, -2), pos),
      right: { kind: 'num', value: '1' },
    };
  }
  const mapped = SUBSCRIPT_IDX[run] ;
  if (mapped !== undefined && run.length === 1) return { kind: 'var', name: mapped, sort: 'Nat' };
  throw new ParseError(`无法理解下标「${run}」`, pos);
}

function expectSortName(text: string, pos: number): Sort {
  if (!SORTS.has(text)) throw new ParseError(`未知类型「${text}」`, pos);
  return text as Sort;
}

// 在 depth-0（含花括号）查找字符，返回位置或 -1
function findTopLevel(s: string, chars: string[]): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') depth--;
    else if (depth === 0 && chars.includes(ch)) return i;
  }
  return -1;
}

export function splitTop(s: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') depth--;
    else if (depth === 0 && s.startsWith(sep, i)) {
      parts.push(s.slice(start, i));
      start = i + sep.length;
      i += sep.length - 1;
    }
  }
  parts.push(s.slice(start));
  return parts;
}

// —— 项解析 ——

export function parseTerm(text: string, env: Record<string, Sort>): Term {
  const trimmed = text.trim();
  if (trimmed === '') throw new ParseError('空的表达式', 0);
  const m = /^(.+?)\s*的取值集合$/u.exec(trimmed);
  if (m && m[1] !== undefined) return { kind: 'rangeOf', seq: parseTerm(m[1], env) };
  const im = /^(.+?)\s*的第\s*(.+?)\s*项$/u.exec(trimmed);
  if (im && im[1] !== undefined && im[2] !== undefined) {
    return { kind: 'apply', f: parseTerm(im[1], env), arg: parseTerm(im[2], env) };
  }
  const p: P = { s: trimmed, i: 0 };
  const t = parseArith(p, env);
  skipWs(p);
  if (p.i < p.s.length) throw new ParseError(`存在无法解析的残余「${p.s.slice(p.i)}」`, p.i);
  return t;
}

function parseArith(p: P, env: Record<string, Sort>): Term {
  let left = parseMulDiv(p, env);
  for (;;) {
    skipWs(p);
    const ch = peek(p);
    if (ch === '+' || ch === '-' || ch === '−') {
      p.i++;
      left = { kind: 'binop', op: ch === '+' ? 'plus' : 'minus', left, right: parseMulDiv(p, env) };
    } else break;
  }
  return left;
}

function parseMulDiv(p: P, env: Record<string, Sort>): Term {
  let left = parseTermPrimary(p, env);
  for (;;) {
    skipWs(p);
    const ch = peek(p);
    if (ch === '*' || ch === '/') {
      p.i++;
      left = { kind: 'binop', op: ch === '*' ? 'times' : 'div', left, right: parseTermPrimary(p, env) };
    } else break;
  }
  return left;
}

function parseTermPrimary(p: P, env: Record<string, Sort>): Term {
  skipWs(p);
  const start = p.i;
  const ch = peek(p);
  if (ch === '(') {
    p.i++;
    const inner = parseArith(p, env);
    skipWs(p);
    if (peek(p) !== ')') throw new ParseError('缺少右括号', p.i);
    p.i++;
    return inner;
  }
  // 闭区间项 [lo, hi]
  if (ch === '[') {
    p.i++;
    const lo = parseArith(p, env);
    skipWs(p);
    if (peek(p) !== ',') throw new ParseError('区间应为 [lo, hi] 形式', p.i);
    p.i++;
    const hi = parseArith(p, env);
    skipWs(p);
    if (peek(p) !== ']') throw new ParseError('缺少区间右括号 ]', p.i);
    p.i++;
    return { kind: 'interval', lo, hi };
  }
  if (ch === '|') {
    p.i++;
    const inner = parseArith(p, env);
    skipWs(p);
    if (peek(p) !== '|') throw new ParseError('缺少绝对值右边界 |', p.i);
    p.i++;
    return { kind: 'abs', inner };
  }
  // 集合描述 {x:Sort | 陈述}
  if (ch === '{') {
    const rest = p.s.slice(p.i);
    const sm = /^\{\s*(\p{L}[\p{L}\p{N}]*)\s*:\s*([A-Za-z]+)\s*\|\s*([\s\S]+)\}$/u.exec(rest);
    if (!sm) throw new ParseError('集合描述形如 {x:Real | 陈述}', start);
    const v = sm[1]!;
    const sort = expectSortName(sm[2]!, start);
    const body = parseStmt(sm[3]!, { ...env, [v]: sort });
    p.i += sm[0].length;
    return { kind: 'setComp', v: { name: v, sort }, body };
  }
  if (/[0-9]/.test(ch)) {
    let digits = '';
    while (p.i < p.s.length && /[0-9.]/.test(peek(p))) {
      digits += peek(p);
      p.i++;
    }
    return { kind: 'num', value: digits };
  }
  if (isIdentStart(ch)) {
    const core = identCoreAt(p, p.i);
    p.i += core.length;
    if (core === 'ℕ') return { kind: 'const', name: 'ℕ', sort: 'RSet' };
    if (peek(p) === '²') {
      p.i++;
      const base: Term = { kind: 'var', name: core, sort: env[core] ?? 'Real' };
      return { kind: 'binop', op: 'times', left: base, right: base };
    }
    if (peek(p) === '_' && p.s[p.i + 1] === '{') {
      p.i += 2;
      const idx = parseArith(p, env);
      skipWs(p);
      if (peek(p) !== '}') throw new ParseError('缺少下标右花括号', p.i);
      p.i++;
      return { kind: 'apply', f: { kind: 'var', name: core, sort: env[core] ?? 'Seq' }, arg: idx };
    }
    let run = '';
    while (p.i < p.s.length && isSubscript(peek(p))) {
      run += peek(p);
      p.i++;
    }
    if (run === '') return { kind: 'var', name: core, sort: env[core] ?? 'Real' };
    const full = core + run;
    if (env[full] !== undefined) return { kind: 'var', name: full, sort: env[full]! };
    if (env[core] === 'Seq' || env[core] === 'IntSeq') {
      return { kind: 'apply', f: { kind: 'var', name: core, sort: env[core] }, arg: subscriptToTerm(run, start) };
    }
    // 未知变量带下标：整体视为一个变量名（如 n₀）
    return { kind: 'var', name: full, sort: env[core] ?? 'Real' };
  }
  throw new ParseError(`无法解析的字符「${ch}」`, start);
}

// —— 陈述解析 ——

export function parseStmt(text: string, env: Record<string, Sort>): Stmt {
  const trimmed = text.trim();
  if (trimmed === '') throw new ParseError('空的陈述', 0);
  // 量词最先识别：体吃到底（审查 Important #6，量词作用域不被联结词截断）
  const qm = /^(∀|∃)\s*(\p{L}[\p{L}\p{N}]*)\s*:\s*([A-Za-z]+)\s*,/u.exec(trimmed);
  if (qm) {
    const q = qm[1]!;
    const v = qm[2]!;
    const sort = expectSortName(qm[3]!, qm.index + qm[0].length);
    const body = parseStmt(trimmed.slice(qm[0].length), { ...env, [v]: sort });
    return q === '∀' ? { kind: 'forall', var: v, sort, body } : { kind: 'exists', var: v, sort, body };
  }
  const orParts = splitTop(trimmed, '或');
  if (orParts.length > 1) return { kind: 'or', parts: orParts.map((t) => parseStmt(t, env)) };
  const andParts = splitTop(trimmed, '且');
  if (andParts.length > 1) return { kind: 'and', parts: andParts.map((t) => parseStmt(t, env)) };
  const arrowIdx = findTopLevel(trimmed, ['→']);
  if (arrowIdx >= 0) {
    return {
      kind: 'implies',
      antecedent: parseStmt(trimmed.slice(0, arrowIdx), env),
      consequent: parseStmt(trimmed.slice(arrowIdx + 1), env),
    };
  }
  return parsePrimaryStmt(trimmed, env);
}

function parsePrimaryStmt(trimmed: string, env: Record<string, Sort>): Stmt {
  // 量词 ∀x:Sort, 体
  const qm = /^(∀|∃)\s*(\p{L}[\p{L}\p{N}]*)\s*:\s*([A-Za-z]+)\s*,/u.exec(trimmed);
  if (qm) {
    const q = qm[1]!;
    const v = qm[2]!;
    const sort = expectSortName(qm[3]!, qm.index + qm[0].length);
    const body = parseStmt(trimmed.slice(qm[0].length), { ...env, [v]: sort });
    return q === '∀' ? { kind: 'forall', var: v, sort, body } : { kind: 'exists', var: v, sort, body };
  }
  // 非(…)
  const nm = /^(?:非|¬)\s*\(/.exec(trimmed);
  if (nm) {
    if (!trimmed.endsWith(')')) throw new ParseError('「非」缺少右括号', trimmed.length);
    return { kind: 'not', inner: parseStmt(trimmed.slice(nm[0].length, -1), env) };
  }
  // 括号整体
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(1, -1);
    if (findTopLevel(inner, ['(', ')']) < 0) return parseStmt(inner, env);
  }
  // 谓词调用 名(参数, …)
  const cm = /^(\p{L}[\p{L}\p{N}]*)\s*\(([\s\S]*)\)$/u.exec(trimmed);
  if (cm) {
    const args = splitTop(cm[2]!, ',').map((t) => parseTerm(t, env));
    return { kind: 'atom', pred: cm[1]!, args };
  }
  // 关系式（depth-0 第一个关系符；链式关系拒绝）
  const ops = Object.keys(REL_MAP);
  let found = -1;
  let foundOp = '';
  let depth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    if (ch === '(' || ch === '{' || ch === '[') depth++;
    else if (ch === ')' || ch === '}' || ch === ']') depth--;
    else if (depth === 0 && ops.includes(ch)) {
      found = i;
      foundOp = ch;
      break;
    }
  }
  if (found >= 0) {
    const rhs = trimmed.slice(found + 1);
    if (findTopLevel(rhs, ops) >= 0) {
      throw new ParseError('不支持链式关系（如 a<b<c），请拆开书写', found);
    }
    return {
      kind: 'atom', pred: REL_MAP[foundOp]!,
      args: [parseTerm(trimmed.slice(0, found), env), parseTerm(rhs, env)],
    };
  }
  throw new ParseError('陈述必须是关系式、谓词调用或其联结', 0);
}
