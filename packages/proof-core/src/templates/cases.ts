// 分情况句式（计划 Task 11）：cases_stmt / case_decl / qed_step
import type { TemplateHandler } from '../engine';
import type { ProofState, Goal, Fact } from '../state';
import type { Stmt } from '../types';
import { alphaEqual, alphaEqualSym, negationOf, alphaTermEqual } from '../matcher';

function allFactsLocal(state: import('../state').ProofState) {
  return [...state.assumptions, ...state.assertions];
}
import { fb, mkMsg } from '../feedback';
import { stmtToZh } from '../render';
import { tryParseStmt, checkFreshVars, replaceGoal } from './util';
import { freeStmtVars } from '../matcher';

function alreadyComplete() {
  return { feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))] };
}

function findFact(state: ProofState, stmt: Stmt): Fact | null {
  for (const f of [...state.assumptions, ...state.assertions]) {
    if (alphaEqual(f.stmt, stmt)) return f;
  }
  return null;
}

export const casesTemplates: TemplateHandler[] = [
  {
    id: 'cases_stmt',
    label: '分两种情况',
    zhPattern: '分两种情况 {P} 或 {Q}',
    slotSpecs: [
      { key: 'P', label: '情况一', kind: 'stmt', required: true },
      { key: 'Q', label: '情况二', kind: 'stmt', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const pp = tryParseStmt(slots.P, state, 'P');
      if (!pp.ok) return { feedback: pp.feedback };
      const pq = tryParseStmt(slots.Q, state, 'Q');
      if (!pq.ok) return { feedback: pq.feedback };
      const P = pp.value;
      const Q = pq.value;
      const missP = checkFreshVars(freeStmtVars(P), state, 'P');
      if (missP) return { feedback: [missP] };
      const missQ = checkFreshVars(freeStmtVars(Q), state, 'Q');
      if (missQ) return { feedback: [missQ] };
      // 穷尽性：(a) 已证 P∨Q；(b) Q 与 ¬P 经典等价（三分性等）；
      // (c) 上下文已确立 ¬(P∧Q) 型的第三情况排除——此处特判 ¬eq 下的 lt/gt 三分
      const provenDisj = findFact(state, { kind: 'or', parts: [P, Q] }) !== null;
      const negP = negationOf(P);
      const classical = negP !== null && alphaEqualSym(negP, Q);
      // (c) 反设中含 ¬eq(t1,t2) 且 {P,Q}={lt(t1,t2), gt(t1,t2)}
      let neTrichotomy = false;
      for (const f of allFactsLocal(state)) {
        const inner = f.stmt.kind === 'not' && f.stmt.inner.kind === 'atom' && f.stmt.inner.pred === 'eq' ? f.stmt.inner : null;
        if (inner === null || inner.args.length !== 2) continue;
        const [t1, t2] = inner.args;
        const asLt = P.kind === 'atom' && P.pred === 'lt' && Q.kind === 'atom' && Q.pred === 'gt';
        const asGt = P.kind === 'atom' && P.pred === 'gt' && Q.kind === 'atom' && Q.pred === 'lt';
        if (asLt && alphaTermEqual(P.args[0]!, t1!) && alphaTermEqual(P.args[1]!, t2!) && alphaTermEqual(Q.args[0]!, t1!) && alphaTermEqual(Q.args[1]!, t2!)) neTrichotomy = true;
        if (asGt && alphaTermEqual(P.args[0]!, t1!) && alphaTermEqual(P.args[1]!, t2!) && alphaTermEqual(Q.args[0]!, t1!) && alphaTermEqual(Q.args[1]!, t2!)) neTrichotomy = true;
      }
      if (!provenDisj && !classical && !neTrichotomy) {
        return {
          feedback: [fb.error('E3_NOT_EXHAUSTIVE', mkMsg('E3_NOT_EXHAUSTIVE', { reason: `${slots.P ?? ''} 与 ${slots.Q ?? ''} 未必穷尽所有可能` }))],
        };
      }
      const g = goal.stmt;
      const g1: Goal = { stmt: g, requiresCaseDecl: P };
      const g2: Goal = { stmt: g, requiresCaseDecl: Q };
      const next: ProofState = {
        ...state,
        goals: [...state.goals.slice(0, -1), g1, g2],
        marks: [...state.marks, state.assertions.length, state.assertions.length],
      };
      return { state: next, feedback: [fb.ok('OK_STEP', `已分两种情况：${slots.P ?? ''}；${slots.Q ?? ''}。`)] };
    },
  },
  {
    id: 'case_decl',
    label: '情况',
    zhPattern: '情况 ({P})',
    slotSpecs: [{ key: 'P', label: '当前情况', kind: 'stmt', required: true }],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const expected = goal.requiresCaseDecl;
      if (expected === undefined) {
        return {
          feedback: [fb.error('E3_CASE_DECL_MISSING', '当前没有待声明的情况。')],
        };
      }
      const ps = tryParseStmt(slots.P, state, 'P');
      if (!ps.ok) return { feedback: ps.feedback };
      if (!alphaEqual(ps.value, expected)) {
        return {
          feedback: [fb.error('E3_CASE_DECL_MISSING', mkMsg('E3_CASE_DECL_MISSING', { expected: stmtToZh(expected) }))],
        };
      }
      let next = replaceGoal(state, goal.stmt);
      next = { ...next, goals: [...next.goals.slice(0, -1), { stmt: goal.stmt }] };
      next = { ...next, assumptions: [...next.assumptions, { stmt: ps.value, from: 'case_decl' }] };
      return { state: next, feedback: [fb.ok('OK_STEP', `正在考虑情况：${slots.P ?? ''}。`)] };
    },
  },
  {
    id: 'qed_step',
    label: '证毕',
    zhPattern: '证毕',
    slotSpecs: [],
    check: (ctx) => {
      const { state } = ctx;
      if (state.goals.length === 0) {
        // 引擎在 goals 为空时会先拦截（E3_ALREADY_COMPLETE），此分支为防御
        return { feedback: [fb.ok('OK_STEP', mkMsg('OK_STEP', {}))] };
      }
      const goal = state.goals[state.goals.length - 1]!;
      return {
        feedback: [fb.error('E3_PREMATURE_QED', mkMsg('E3_PREMATURE_QED', { goal: stmtToZh(goal.stmt) }))],
      };
    },
  },
];
