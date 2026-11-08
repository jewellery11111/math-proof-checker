// 模板共享工具：槽位解析与状态更新助手
import type { Sort, Stmt, Term } from '../types';
import type { Fact, ProofState } from '../state';
import { popGoal } from '../state';
import { ParseError, parseStmt, parseTerm } from '../expr';
import { alphaEqual, alphaEqualSym, substStmt, freeStmtVars } from '../matcher';
import { vr } from '../statement';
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
    return { ok: true, value: expandDefinedStmt(parseStmt(text, envOf(state)), state) };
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
    return { ok: true, value: expandDefinedTerm(parseTerm(text, envOf(state)), state) };
  } catch (e) {
    const reason = e instanceof ParseError ? e.message : String(e);
    return { ok: false, feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot, reason }), { slot })] };
  }
}

// —— 已定义变量的展开（记 A := a 的取值集合 后，claim 中的 A 即取值集合项） ——

export function expandDefinedTerm(t: Term, state: ProofState, depth = 0): Term {
  if (depth > 8) return t;
  switch (t.kind) {
    case 'var': {
      const b = state.vars[t.name];
      if (b !== undefined && b.definedAs !== undefined) {
        return expandDefinedTerm(b.definedAs, state, depth + 1);
      }
      return t;
    }
    case 'abs':
      return { kind: 'abs', inner: expandDefinedTerm(t.inner, state, depth + 1) };
    case 'binop':
      return { kind: 'binop', op: t.op, left: expandDefinedTerm(t.left, state, depth + 1), right: expandDefinedTerm(t.right, state, depth + 1) };
    case 'rangeOf':
      return { kind: 'rangeOf', seq: expandDefinedTerm(t.seq, state, depth + 1) };
    case 'interval':
      return { kind: 'interval', lo: expandDefinedTerm(t.lo, state, depth + 1), hi: expandDefinedTerm(t.hi, state, depth + 1) };
    case 'apply':
      return { kind: 'apply', f: expandDefinedTerm(t.f, state, depth + 1), arg: expandDefinedTerm(t.arg, state, depth + 1) };
    case 'setComp':
      return { kind: 'setComp', v: t.v, body: expandDefinedStmt(t.body, state, depth + 1) };
    default:
      return t;
  }
}

export function expandDefinedStmt(s: Stmt, state: ProofState, depth = 0): Stmt {
  if (depth > 8) return s;
  switch (s.kind) {
    case 'atom':
      return { kind: 'atom', pred: s.pred, args: s.args.map((t) => expandDefinedTerm(t, state, depth + 1)) };
    case 'and':
    case 'or':
      return { kind: s.kind, parts: s.parts.map((p) => expandDefinedStmt(p, state, depth + 1)) };
    case 'implies':
      return { kind: 'implies', antecedent: expandDefinedStmt(s.antecedent, state, depth + 1), consequent: expandDefinedStmt(s.consequent, state, depth + 1) };
    case 'not':
      return { kind: 'not', inner: expandDefinedStmt(s.inner, state, depth + 1) };
    case 'forall':
    case 'exists': {
      // 绑定变量遮蔽同名定义
      const saved = state.vars[s.var];
      const shadowed = { ...state.vars };
      if (saved !== undefined) {
        shadowed[s.var] = { ...saved, definedAs: undefined };
      }
      const shadowState: ProofState = { ...state, vars: shadowed };
      return { kind: s.kind, var: s.var, sort: s.sort, body: expandDefinedStmt(s.body, shadowState, depth + 1) };
    }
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
  const top = state.goals[state.goals.length - 1];
  const rest = { ...top, stmt };
  return { ...state, goals: [...state.goals.slice(0, -1), rest] };
}

/** 目标完成：弹栈、截断子目标期间的中间断言，并把结论并入父层（claim 子目标取原文） */
export function dischargeWith(state: ProofState, stmt: Stmt, from: string, unverified = false): ProofState {
  const top = state.goals[state.goals.length - 1];
  const result = top?.claim ?? stmt;
  const mark = state.marks[state.marks.length - 1] ?? 0;
  const popped = popGoal(state);
  const kept = popped.assertions.slice(0, mark);
  return { ...popped, assertions: [...kept, { stmt: result, from, ...(unverified ? { unverified: true } : {}) }] };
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

/**
 * 目标可由 stmt 完成：直接相等；蕴含式目标前件已成事实时匹配后件；
 * ∃ 型目标时用 stmt 中出现的项作为候选 witness 代入量词体尝试。
 */
export function goalDischargeableWith(state: ProofState, goal: Stmt, stmt: Stmt): boolean {
  if (alphaEqual(stmt, goal)) return true;
  if (goal.kind === 'implies') {
    return alphaEqualSym(stmt, goal.consequent) && findFact(state, goal.antecedent) !== null;
  }
  if (goal.kind === 'exists') {
    const candidates = [...collectCandidateTerms(stmt), ...freeStmtVars(stmt).map((v) => vr(v, 'Real'))];
    for (const t of candidates) {
      const inst = substStmt(goal.body, { [goal.var]: t });
      if (alphaEqualSym(inst, stmt)) return true;
    }
  }
  return false;
}

/** 收集 stmt 中出现的全部项（谓词参数），作为 ∃-witness 候选 */
function collectCandidateTerms(s: Stmt, out: Term[] = [], depth = 0): Term[] {
  if (depth > 8 || out.length > 30) return out;
  switch (s.kind) {
    case 'atom':
      for (const t of s.args) out.push(t);
      break;
    case 'and':
    case 'or':
      s.parts.forEach((p) => collectCandidateTerms(p, out, depth + 1));
      break;
    case 'implies':
      collectCandidateTerms(s.antecedent, out, depth + 1);
      collectCandidateTerms(s.consequent, out, depth + 1);
      break;
    case 'not':
      collectCandidateTerms(s.inner, out, depth + 1);
      break;
    case 'forall':
    case 'exists':
      collectCandidateTerms(s.body, out, depth + 1);
      break;
  }
  return out;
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
