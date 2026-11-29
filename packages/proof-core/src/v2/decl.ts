// 命题语句 / 构造语句（spec §6.1–§6.2）。声明不做真值审计。
import type { Feedback, ErrorCode } from '../feedback';
import { fb } from '../feedback';
import { v2Msg } from './messages';
import type { LedgerState, ParamDecl, PropEntry } from './types';
import { declareProp, declareVar } from './ledger';
// 简报笔误订正：Sort/Term 未被 v2/types 再导出，须从源模块 '../types' 引入（与 v2/types.ts 自己的写法一致）
import type { Sort, Term, Stmt } from '../types';

export type HandlerResult = { state: LedgerState | null; feedback: Feedback[]; ok: boolean };

function err(code: ErrorCode, vars: Record<string, string>): HandlerResult {
  return { state: null, feedback: [fb.error(code, v2Msg(code, vars))], ok: false };
}

const NUMERIC: Sort[] = ['Real', 'RealPos', 'Rat', 'RatPos'];

/** v2 排序推断：seq 变量名在数值位置按元素解释（aₙ 约定，spec §3.2） */
export function inferSortV2(st: LedgerState, local: Record<string, Sort>, t: Term): Sort | null {
  switch (t.kind) {
    case 'num': return 'Real';
    case 'const': return 'RSet';
    case 'var': {
      const s = local[t.name] ?? st.vars[t.name]?.sort;
      if (s === undefined) return null;
      return s === 'Seq' || s === 'IntSeq' || s === 'IntvSeq' || s === 'IntvSeqOpen' || s === 'IntvSeqClosed' ? 'Real' : s;
    }
    case 'abs': return NUMERIC.includes(inferSortV2(st, local, t.inner) ?? 'Real') ? 'Real' : null;
    case 'binop': case 'pow': {
      const l = inferSortV2(st, local, t.kind === 'binop' ? t.left : t.base);
      const r = inferSortV2(st, local, t.kind === 'binop' ? t.right : t.exp);
      if (l === null || r === null || !NUMERIC.includes(l) || !NUMERIC.includes(r)) return null;
      return 'Real';
    }
    case 'interval': return 'Intv';
    case 'rangeOf': return 'RSet';
    case 'apply': return 'Real';
    case 'setComp': return 'RSet';
  }
}

function termVars(st: LedgerState, t: Term, acc: string[] = []): string[] {
  if (t.kind === 'var') acc.push(t.name);
  else if (t.kind === 'abs') termVars(st, t.inner, acc);
  else if (t.kind === 'binop') { termVars(st, t.left, acc); termVars(st, t.right, acc); }
  else if (t.kind === 'pow') { termVars(st, t.base, acc); termVars(st, t.exp, acc); }
  else if (t.kind === 'interval') { termVars(st, t.lo, acc); termVars(st, t.hi, acc); }
  else if (t.kind === 'rangeOf') termVars(st, t.seq, acc);
  else if (t.kind === 'apply') { termVars(st, t.f, acc); termVars(st, t.arg, acc); }
  return acc;
}

/** bound/ref 参数的合法性：变量存在、激活、排序一致 */
function checkVarParams(st: LedgerState, params: ParamDecl[], formula: Stmt): HandlerResult | null {
  for (const p of params) {
    // 简报订正（走查例 1 步骤 5）：`ℝ *M=x0`（M 为新名字）按 spec §3.2 是「命题内新建现有变量」
    // 的合法形式，bound 名不要求先在账本——bound 的实际约束（初始化项引用的变量存在且激活、
    // 排序一致）由下面第二段循环承担；这里只保留 ref 的「已存在/激活/排序」检查
    if (p.kind !== 'ref') continue;
    const ve = st.vars[p.name];
    if (ve === undefined) return err('E1_UNINTRODUCED_VAR', { name: p.name });
    if (!ve.active) return err('E1_VAR_INACTIVE', { name: p.name, reason: '该变量尚未由非灰命题激活（或随反证分支作废）。' });
    if (ve.sort !== p.sort) return err('E1_VAR_SORT', { name: p.name, expected: ve.sort, given: p.sort });
    void formula;
  }
  // bound 初始化项里的变量也要激活
  for (const p of params) {
    if (p.kind !== 'bound' || p.initTerm === undefined) continue;
    for (const name of termVars(st, p.initTerm)) {
      const ve = st.vars[name];
      if (ve === undefined) return err('E1_UNINTRODUCED_VAR', { name });
      if (!ve.active) return err('E1_VAR_INACTIVE', { name, reason: '初始化表达式引用了未激活变量。' });
    }
    const got = inferSortV2(st, {}, p.initTerm);
    if (got !== null && got !== p.sort && !(NUMERIC.includes(got) && NUMERIC.includes(p.sort))) {
      return err('E1_VAR_SORT', { name: p.name, expected: p.sort, given: got });
    }
  }
  return null;
}

export function applyDecl(st: LedgerState, name: string, params: ParamDecl[], formula: Stmt): HandlerResult {
  if (st.props[name] !== undefined) return err('E1_DUP_PROP', { name });
  // formal 捕获检查 + ref/bound 合法性
  for (const p of params) {
    if (p.kind === 'formal' && (st.vars[p.name] !== undefined || params.some((q) => q !== p && q.name === p.name))) {
      return err('E1_DUP_VAR', { name: p.name });
    }
  }
  const bad = checkVarParams(st, params, formula);
  if (bad !== null) return bad;
  let out = st;
  for (const p of params) {
    // spec §3.2：`*新名字`（含 *M=expr 的 bound 名）声明时入变量表（灰，待激活）；
    // 名字已存在（如先行构造/引用现有变量的 ref 名）则保持原状
    if ((p.kind === 'new' || p.kind === 'bound') && out.vars[p.name] === undefined) {
      out = declareVar(out, { name: p.name, sort: p.sort, active: false, initTerm: p.initTerm, props: [] });
    }
  }
  const entry: PropEntry = { id: name, params, formula, color: 'gray', badge: null, source: 'declared' };
  out = declareProp(out, entry);
  return { state: out, feedback: [fb.ok('OK_STEP', `命题「${name}」已声明（当前为灰，推导成立后染色）。`)], ok: true };
}

export function applyConstruct(st: LedgerState, decl: ParamDecl, init?: Term, cond?: Term): HandlerResult {
  if (st.vars[decl.name] !== undefined || st.props[decl.name] !== undefined) return err('E1_DUP_VAR', { name: decl.name });
  if (init !== undefined || cond !== undefined) {
    const src = init ?? cond!;
    for (const name of termVars(st, src)) {
      const ve = st.vars[name];
      // 简报订正：账本里没有的裸名不拒——statements.ts 裁决（构造尾项解析处）seq/ints 族的
      // n 是约定下标、不是账本变量（`ints Iₙ=[0,1/n]` 必须能过，parse 只把 n 注入尾项 env）；
      // 故这里只拒「存在但未激活」（spec §3.2 激活规则）。
      if (ve === undefined) continue;
      if (!ve.active) return err('E1_VAR_INACTIVE', { name, reason: '初始化/条件表达式引用了未激活变量。' });
    }
  }
  let out = declareVar(st, { name: decl.name, sort: decl.sort, active: true, initTerm: init, props: [] });
  const feedback: Feedback[] = [fb.ok('OK_STEP', `变量「${decl.name}」已入现有变量。`)];
  const v = { kind: 'var' as const, name: decl.name, sort: decl.sort };
  if (init !== undefined) {
    // 初始化不验证（裁决 Q8）：eq 性质命题标黄
    const id = `${decl.name}.init`;
    out = declareProp(out, { id, owner: decl.name, params: [], formula: { kind: 'atom', pred: 'eq', args: [v, init] }, color: 'yellow', badge: null, source: 'construct' });
    feedback.push(fb.warn('E4_UNVERIFIED_CONTENT', `初始化表达式未验证：${decl.name} = …（黄标）。`));
  }
  if (cond !== undefined) {
    const id = `${decl.name}.cond`;
    out = declareProp(out, { id, owner: decl.name, params: [], formula: { kind: 'atom', pred: 'in', args: [v, cond] }, color: 'yellow', badge: null, source: 'construct' });
    feedback.push(fb.warn('E4_UNVERIFIED_CONTENT', `声明条件未验证：${decl.name} ∈ …（黄标）。`));
  }
  return { state: out, feedback, ok: true };
}
