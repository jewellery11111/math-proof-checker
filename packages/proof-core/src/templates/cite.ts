// 定理引用句式（计划 Task 12）：cite_theorem + 共享 doCite
import type { TemplateHandler, TemplateContext } from '../engine';
import { chapterTheorem } from '../engine';
import type { ProofState, Fact } from '../state';
import type { Stmt, Term, Sort } from '../types';
import { alphaEqualSym, instancePremisesConclusion, instantiateForall, freeStmtVars, substStmt, conjuncts } from '../matcher';
import { fb, mkMsg } from '../feedback';
import { stmtToZh } from '../render';
import { splitTop } from '../expr';
import { tryParseStmt, tryParseTerm, dischargeWith } from './util';

type Ctx = TemplateContext;

/** 前提 p 是否被事实 f 满足（alpha 对称等价 / 定义展开 / forall 假设实例化） */
function premiseMetBy(chapter: Ctx['chapter'], f: Fact, p: Stmt): boolean {
  const fs = f.stmt;
  if (alphaEqualSym(fs, p)) return true;
  // ∧-消去：合取事实的任一合取支可满足前提
  for (const c of conjuncts(fs)) {
    if (!alphaEqualSym(c, fs) && alphaEqualSym(c, p)) return true;
  }
  if (fs.kind === 'atom') {
    const def = chapter.predicates[fs.pred]?.definition;
    const params = chapter.predicates[fs.pred]?.paramNames;
    if (def !== undefined && params !== undefined) {
      const m: Record<string, Term> = {};
      params.forEach((name, i) => {
        const arg = fs.args[i];
        if (arg !== undefined) m[name] = arg;
      });
      if (alphaEqualSym(substStmt(def, m), p)) return true;
    }
  }
  if (f.stmt.kind === 'forall') {
    for (const w of new Set(freeStmtVars(p))) {
      const inst = substStmt(f.stmt.body, { [f.stmt.var]: { kind: 'var', name: w, sort: 'Real' } });
      if (alphaEqualSym(inst, p)) return true;
    }
  }
  return false;
}

/**
 * 引用定理的共享实现（cite_theorem 与概念糖都用它）。
 * 返回与 TemplateHandler.check 相同的形状。
 */
export function doCite(
  ctx: Ctx,
  thmId: string,
  argTexts: string[],
  claimText: string,
  slotForClaim = 'claim',
): { state?: ProofState; feedback: import('../feedback').Feedback[] } {
  const { state, chapter } = ctx;
  const thm = chapterTheorem(chapter, thmId);
  if (thm === undefined) {
    return { feedback: [fb.error('E0_UNKNOWN_TEMPLATE', `本章没有定理「${thmId}」。`)] };
  }
  if (!state.allowedTheoremIds.includes(thmId)) {
    const allowed = state.allowedTheoremIds
      .map((id) => chapterTheorem(chapter, id)?.zhName ?? id)
      .join('、');
    return { feedback: [fb.error('E2_THEOREM_NOT_ALLOWED', mkMsg('E2_THEOREM_NOT_ALLOWED', { allowed, thm: thm.zhName }))] };
  }
  // 参数解析与个数检查
  const args: Term[] = [];
  for (const text of argTexts) {
    const pt = tryParseTerm(text, state, 'args');
    if (!pt.ok) return { feedback: pt.feedback };
    args.push(pt.value);
  }
  if (args.length !== thm.argVars.length) {
    return {
      feedback: [fb.error('E2_CLAIM_MISMATCH', `「${thm.zhName}」需要对 ${thm.argVars.length} 个对象使用，实际给出 ${args.length} 个。`)],
    };
  }
  const inst = instancePremisesConclusion(thm, args);
  // 前提检查
  const facts = [...state.assumptions, ...state.assertions];
  const feedback: import('../feedback').Feedback[] = [];
  let unverifiedUsed = false;
  const missing: string[] = [];
  for (const p of inst.premises) {
    const hit = facts.find((f) => premiseMetBy(chapter, f, p));
    if (hit === undefined) {
      missing.push(stmtToZh(p, chapter.predicates));
    } else if (hit.unverified) {
      unverifiedUsed = true;
    }
  }
  if (missing.length > 0) {
    return {
      feedback: [fb.error('E2_PRECONDITION_MISSING', mkMsg('E2_PRECONDITION_MISSING', { thm: thm.zhName, missing: missing.join('；') }))],
    };
  }
  if (unverifiedUsed) {
    feedback.push(fb.warn('E4_UNVERIFIED_CONTENT', mkMsg('E4_UNVERIFIED_CONTENT', { given: `引用「${thm.zhName}」所依据的事实` })));
  }
  // 结论匹配
  const pc = tryParseStmt(claimText, state, slotForClaim);
  if (!pc.ok) return { feedback: pc.feedback };
  const claim = pc.value;
  if (!conclusionMatches(state, inst.conclusion, claim)) {
    return {
      feedback: [...feedback, fb.error('E2_CLAIM_MISMATCH', mkMsg('E2_CLAIM_MISMATCH', { given: claimText, thm: thm.zhName, expected: stmtToZh(inst.conclusion, chapter.predicates) }))],
    };
  }
  const goal = state.goals[state.goals.length - 1];
  if (goal !== undefined && alphaEqualSym(claim, goal.stmt)) {
    const next = dischargeWith(state, goal.stmt, 'cite_theorem');
    return {
      state: next,
      feedback: [...feedback, fb.ok('OK_GOAL_DISCHARGED', mkMsg('OK_GOAL_DISCHARGED', { goal: stmtToZh(goal.stmt) }))],
    };
  }
  const next: ProofState = { ...state, assertions: [...state.assertions, { stmt: claim, from: 'cite_theorem' }] };
  return { state: next, feedback: [...feedback, fb.ok('OK_STEP', `由「${thm.zhName}」可得：${claimText}。`)] };
}

/** claim 与定理结论匹配：直接相等，或 ∀ 结论取实例 */
function conclusionMatches(state: ProofState, conclusion: Stmt, claim: Stmt): boolean {
  if (alphaEqualSym(claim, conclusion)) return true;
  const binders: Sort[] = [];
  let cur = conclusion;
  while (cur.kind === 'forall' && binders.length < 3) {
    binders.push(cur.sort);
    cur = cur.body;
  }
  if (binders.length === 0) return false;
  // 候选变量：claim 的自由变量优先，其次所有已引入变量
  const claimFree = freeStmtVars(claim);
  const pool: string[] = [...new Set([...claimFree, ...Object.keys(state.vars)])];
  if (pool.length ** binders.length > 2000) return false;
  const combos = cartesian(pool, binders.length);
  for (const combo of combos) {
    const args: Term[] = combo.map((name, i) => ({ kind: 'var', name, sort: binders[i]! }));
    const inst = instantiateForall(conclusion, args);
    if (alphaEqualSym(claim, inst)) return true;
  }
  return false;
}

function cartesian(pool: string[], k: number): string[][] {
  let out: string[][] = [[]];
  for (let i = 0; i < k; i++) {
    const next: string[][] = [];
    for (const prefix of out) {
      for (const item of pool) next.push([...prefix, item]);
    }
    out = next;
  }
  return out;
}

export const citeTemplates: TemplateHandler[] = [
  {
    id: 'cite_theorem',
    label: '由定理可知',
    zhPattern: '由 {thm}（取 {args}）可知 {claim}',
    slotSpecs: [
      { key: 'thm', label: '定理', kind: 'thmId', required: true },
      { key: 'args', label: '应用于（逗号分隔）', kind: 'expr', required: true },
      { key: 'claim', label: '所得结论', kind: 'stmt', required: true },
    ],
    check: (ctx, slots) => {
      const goal = ctx.state.goals[ctx.state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const rawArgs = slots.args ?? '';
      const argTexts = rawArgs.trim() === '' ? [] : splitTop(rawArgs, ',');
      return doCite(ctx, (slots.thm ?? '').trim(), argTexts, slots.claim ?? '');
    },
  },
];

function alreadyComplete() {
  return { feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))] };
}
