// 模板共享工具：槽位解析与状态更新助手
import type { Sort, Stmt, Term } from '../types';
import type { Fact, ProofState } from '../state';
import { popGoal } from '../state';
import { ParseError, parseStmt, parseTerm } from '../expr';
import { alphaEqual, substStmt, freeStmtVars } from '../matcher';
import { fb, mkMsg } from '../feedback';
import type { Feedback } from '../feedback';

export type Parsed<T> = { ok: true; value: T } | { ok: false; feedback: Feedback[] };

export function envOf(state: ProofState): Record<string, Sort> {
  const env: Record<string, Sort> = {};
  for (const v of Object.values(state.vars)) env[v.name] = v.sort;
  return env;
}

export function tryParseStmt(text: string | undefined, state: ProofState, slot: string): Parsed<Stmt> {
  if (text === undefined || text.trim() === '') {
    return { ok: false, feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot, reason: '内容为空' }), { slot })] };
  }
  try {
    return { ok: true, value: parseStmt(text, envOf(state)) };
  } catch (e) {
    const reason = e instanceof ParseError ? e.message : String(e);
    return { ok: false, feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot, reason }), { slot })] };
  }
}

export function tryParseTerm(text: string | undefined, state: ProofState, slot: string): Parsed<Term> {
  if (text === undefined || text.trim() === '') {
    return { ok: false, feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot, reason: '内容为空' }), { slot })] };
  }
  try {
    return { ok: true, value: parseTerm(text, envOf(state)) };
  } catch (e) {
    const reason = e instanceof ParseError ? e.message : String(e);
    return { ok: false, feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot, reason }), { slot })] };
  }
}

/** 槽位内容里的未引入变量 → E1_UNINTRODUCED_VAR 反馈 */
export function checkFreshVars(free: string[], state: ProofState, slot: string): Feedback | null {
  const known = new Set(Object.keys(state.vars));
  const missing = [...new Set(free)].filter((v) => !known.has(v));
  if (missing.length > 0) {
    return fb.error('E1_UNINTRODUCED_VAR', mkMsg('E1_UNINTRODUCED_VAR', { name: missing.join('、') }), { slot });
  }
  return null;
}

export function replaceGoal(state: ProofState, stmt: Stmt): ProofState {
  return { ...state, goals: [...state.goals.slice(0, -1), { stmt }] };
}

/** 目标完成：弹栈、截断子目标期间的中间断言，并把结论并入父层 */
export function dischargeWith(state: ProofState, stmt: Stmt, from: string, unverified = false): ProofState {
  const mark = state.marks[state.marks.length - 1] ?? 0;
  const popped = popGoal(state);
  const kept = popped.assertions.slice(0, mark);
  return { ...popped, assertions: [...kept, { stmt, from, ...(unverified ? { unverified: true } : {}) }] };
}

/** 原子谓词的定义展开（按 paramNames 位置对应参数） */
export function expandDefAtom(
  chapter: ChapterDefsRef,
  s: Stmt & { kind: 'atom' },
): Stmt | null {
  const def = chapter.predicates[s.pred]?.definition;
  const params = chapter.predicates[s.pred]?.paramNames;
  if (def === undefined || params === undefined) return null;
  const m: Record<string, Term> = {};
  params.forEach((name, i) => {
    const arg = s.args[i];
    if (arg !== undefined) m[name] = arg;
  });
  return substStmt(def, m);
}

type ChapterDefsRef = { predicates: Record<string, { definition?: Stmt; paramNames?: string[] }> };

/** 在全部事实（假设+断言）中找与 stmt alpha 等价者 */
export function findFact(state: ProofState, stmt: Stmt): Fact | null {
  for (const f of [...state.assumptions, ...state.assertions]) {
    if (alphaEqual(f.stmt, stmt)) return f;
  }
  return null;
}

/** and 形式：每个合取支都匹配某事实 → 返回 true */
export function conjunctsAllMatch(state: ProofState, stmt: Stmt): boolean {
  if (stmt.kind !== 'and') return false;
  return stmt.parts.every((p) => {
    if (findFact(state, p) !== null) return true;
    return false;
  });
}

export function dupVarFeedback(name: string): Feedback {
  return fb.error('E1_DUP_VAR', mkMsg('E1_DUP_VAR', { name }));
}

/** 项的粗粒度 sort 推断（用于 let_def 与 choose 的最小检查） */
export function inferSort(t: Term, state: ProofState): Sort {
  switch (t.kind) {
    case 'var':
      return state.vars[t.name]?.sort ?? 'Real';
    case 'const':
      return 'RSet';
    case 'rangeOf':
    case 'setComp':
      return 'RSet';
    default:
      return 'Real';
  }
}
