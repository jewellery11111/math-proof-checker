// 反证句式（计划 Task 10）：assume_not / contradiction_end
import type { TemplateHandler } from '../engine';
import type { ProofState, Fact } from '../state';
import type { Stmt, Term, Sort } from '../types';
import { alphaEqualSym, normalizeStmt, negationOf, freeStmtVars, substStmt } from '../matcher';
import { fb } from '../feedback';
import { stmtToZh } from '../render';
import { tryParseStmt, checkFreshVars, dischargeWith } from './util';

function alreadyComplete() {
  return { feedback: [fb.error('E3_ALREADY_COMPLETE', '证明已完成，没有待证目标。')] };
}

/**
 * 矛盾对扫描：
 * 1) 直接对：某事实恰为另一事实之内建否定（含 notS 剥层）；
 * 2) forall-elim 对：∀假设的体经「绑定变量→另一事实否定式的自由变量」代入后与之等价。
 */
function hasContradiction(state: ProofState): { a: Fact; b: Fact } | null {
  const facts = [...state.assumptions, ...state.assertions];
  for (const A of facts) {
    if (A.stmt.kind === 'forall') {
      for (const Q of facts) {
        if (Q === A) continue;
        // Q 的否定形态：内建关系翻转，或 ¬(...) 包装/剥层
        const negQ = negationOf(Q.stmt) ?? (Q.stmt.kind === 'not' ? { kind: 'not' as const, inner: Q.stmt.inner } : null);
        const notQ: Stmt = { kind: 'not', inner: Q.stmt };
        const forms = [...(negQ !== null ? [negQ] : []), notQ];
        for (const w of new Set(freeStmtVars(Q.stmt))) {
          const body = substStmt(A.stmt.body, { [A.stmt.var]: { kind: 'var', name: w, sort: 'Real' } });
          for (const f of forms) {
            if (alphaEqualSym(body, f)) return { a: A, b: Q };
          }
        }
      }
      continue;
    }
    const negA = negationOf(A.stmt);
    if (negA === null) continue;
    const notA: Stmt = { kind: 'not', inner: A.stmt };
    for (const B of facts) {
      if (B === A) continue;
      if (alphaEqualSym(B.stmt, negA) || alphaEqualSym(B.stmt, notA)) return { a: A, b: B };
      if (B.stmt.kind === 'forall') {
        for (const w of new Set(freeStmtVars(negA))) {
          const body = substStmt(B.stmt.body, { [B.stmt.var]: { kind: 'var', name: w, sort: 'Real' } });
          if (alphaEqualSym(body, negA)) return { a: A, b: B };
        }
      }
    }
  }
  return null;
}

export const contradictionTemplates: TemplateHandler[] = [
  {
    id: 'assume_not',
    label: '反设',
    zhPattern: '反设 {stmt}',
    slotSpecs: [{ key: 'stmt', label: '反设内容（目标的否定形式）', kind: 'stmt', required: true }],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const ps = tryParseStmt(slots.stmt, state, 'stmt');
      if (!ps.ok) return { feedback: ps.feedback };
      const miss = checkFreshVars(freeStmtVars(ps.value), state, 'stmt');
      if (miss) return { feedback: [miss] };
      const negated = normalizeStmt({ kind: 'not', inner: ps.value });
      if (!alphaEqualSym(negated, normalizeStmt(goal.stmt))) {
        return {
          feedback: [fb.error('E3_GOAL_MISMATCH', `反设应给出当前目标「${stmtToZh(goal.stmt)}」的经典否定形式。`)],
        };
      }
      const next: ProofState = { ...state, assumptions: [...state.assumptions, { stmt: ps.value, from: 'assume_not' }] };
      return { state: next, feedback: [fb.ok('OK_STEP', `已反设：${slots.stmt ?? ''}。`)] };
    },
  },
  {
    id: 'contradiction_end',
    label: '矛盾收尾',
    zhPattern: '矛盾，故原目标成立',
    slotSpecs: [],
    check: (ctx) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const contra = hasContradiction(state);
      if (contra === null) {
        return {
          feedback: [fb.error('E3_NOTHING_TO_CONCLUDE', '上下文中没有成对的矛盾断言（P 与 ¬P）。请先导出与反设冲突的事实。')],
        };
      }
      const next = dischargeWith(state, goal.stmt, 'contradiction_end');
      return {
        state: next,
        feedback: [fb.ok('OK_GOAL_DISCHARGED', `矛盾！目标「${stmtToZh(goal.stmt)}」得证。`)],
      };
    },
  },
];
