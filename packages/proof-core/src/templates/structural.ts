// 结构性句式（计划 Task 8）：take_any / assume_stmt / choose_witness / let_def
import type { TemplateHandler } from '../engine';
import { currentGoal, type ProofState, type Goal } from '../state';
import type { Stmt, Term } from '../types';
import { freeStmtVars, freeTermVars, substStmt, alphaEqual } from '../matcher';
import { fb, mkMsg } from '../feedback';
import { stmtToZh } from '../render';
import { vr } from '../statement';
import { tryParseStmt, tryParseTerm, checkFreshVars, replaceGoal, dupVarFeedback, inferSort } from './util';

function needGoal(state: ProofState): Goal | null {
  return currentGoal(state);
}

function needVar(slots: Record<string, string>, key: string, state: ProofState): { name?: string; feedback?: never[] } {
  const name = (slots[key] ?? '').trim();
  return { name: name === '' ? undefined : name };
}

export const structuralTemplates: TemplateHandler[] = [
  {
    id: 'take_any',
    label: '取任意',
    zhPattern: '取任意 {var} : {sort}，{cond?}',
    slotSpecs: [
      { key: 'var', label: '变量名', kind: 'ident', required: true },
      { key: 'sort', label: '类型', kind: 'sort', required: true },
      { key: 'cond', label: '附加条件（可选）', kind: 'expr' },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = needGoal(state);
      if (goal === null) return { feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))] };
      if (goal.stmt.kind !== 'forall') {
        return { feedback: [fb.error('E1_NOT_FORALL_GOAL', mkMsg('E1_NOT_FORALL_GOAL', { goal: stmtToZh(goal.stmt) }))] };
      }
      const { name: varName } = needVar(slots, 'var', state);
      if (varName === undefined) {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'var', reason: '变量名为空' }), { slot: 'var' })] };
      }
      if (state.vars[varName] !== undefined) return { feedback: [dupVarFeedback(varName)] };
      const wantSort = (slots.sort ?? '').trim();
      if (wantSort !== goal.stmt.sort) {
        return { feedback: [fb.error('E1_QUANTIFIER_ORDER', mkMsg('E1_QUANTIFIER_ORDER', { expected: goal.stmt.sort, given: wantSort === '' ? '（未填）' : wantSort }))] };
      }
      let cond: Stmt | null = null;
      const condText = slots.cond ?? '';
      const stateWithVar: ProofState = { ...state, vars: { ...state.vars, [varName]: { name: varName, sort: goal.stmt.sort, kind: 'quantified' } } };
      if (condText.trim() !== '') {
        // 附加条件通常引用刚引入的变量，在引入后的环境中解析
        const pc = tryParseStmt(condText, stateWithVar, 'cond');
        if (!pc.ok) return { feedback: pc.feedback };
        const miss = checkFreshVars(freeStmtVars(pc.value), stateWithVar, 'cond');
        if (miss) return { feedback: [miss] };
        cond = pc.value;
      }
      let next: ProofState = stateWithVar;
      if (cond !== null) next = { ...next, assumptions: [...next.assumptions, { stmt: cond, from: 'take_any' }] };
      const body = substStmt(goal.stmt.body, { [goal.stmt.var]: vr(varName, goal.stmt.sort) });
      next = replaceGoal(next, body);
      return { state: next, feedback: [fb.ok('OK_STEP', `已取任意 ${varName}:${goal.stmt.sort}。`)] };
    },
  },
  {
    id: 'assume_stmt',
    label: '假设',
    zhPattern: '假设 {stmt}',
    slotSpecs: [{ key: 'stmt', label: '前提内容', kind: 'stmt', required: true }],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = needGoal(state);
      if (goal === null) return { feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))] };
      const ps = tryParseStmt(slots.stmt, state, 'stmt');
      if (!ps.ok) return { feedback: ps.feedback };
      const miss = checkFreshVars(freeStmtVars(ps.value), state, 'stmt');
      if (miss) return { feedback: [miss] };
      if (goal.stmt.kind !== 'implies') {
        return { feedback: [fb.error('E1_NOT_IMPLIES_GOAL', mkMsg('E1_NOT_IMPLIES_GOAL', { goal: stmtToZh(goal.stmt) }))] };
      }
      const ante = goal.stmt.antecedent;
      const direct = alphaEqual(ps.value, ante);
      // 合取前件可逐条假设：匹配某合取支则从目标前件中剥离该支（∧-elim）
      const conjMatch = !direct && ante.kind === 'and'
        ? ante.parts.find((p) => alphaEqual(ps.value, p))
        : undefined;
      if (!direct && conjMatch === undefined) {
        return { feedback: [fb.error('E1_NOT_IMPLIES_GOAL', mkMsg('E1_NOT_IMPLIES_GOAL', { goal: stmtToZh(goal.stmt) }))] };
      }
      let newGoalStmt = goal.stmt.consequent;
      if (!direct && ante.kind === 'and') {
        const rest = ante.parts.filter((p) => p !== conjMatch);
        const restAnte = rest.length === 1 ? rest[0]! : { kind: 'and' as const, parts: rest };
        newGoalStmt = { kind: 'implies', antecedent: restAnte, consequent: goal.stmt.consequent };
      }
      const next: ProofState = replaceGoal(
        { ...state, assumptions: [...state.assumptions, { stmt: ps.value, from: 'assume_stmt' }] },
        newGoalStmt,
      );
      return { state: next, feedback: [fb.ok('OK_STEP', `已假设：${stmtToZh(ps.value)}。`)] };
    },
  },
  {
    id: 'choose_witness',
    label: '选择',
    zhPattern: '选择 {var} := {expr}',
    slotSpecs: [
      { key: 'var', label: '变量名', kind: 'ident', required: true },
      { key: 'expr', label: '取值', kind: 'term', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = needGoal(state);
      if (goal === null) return { feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))] };
      if (goal.stmt.kind !== 'exists') {
        return { feedback: [fb.error('E1_EXISTS_EXTRA', '当前目标不是存在命题，不能用『选择』给出例子。')] };
      }
      const { name: varName } = needVar(slots, 'var', state);
      if (varName === undefined) {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'var', reason: '变量名为空' }), { slot: 'var' })] };
      }
      if (state.vars[varName] !== undefined) return { feedback: [dupVarFeedback(varName)] };
      // 不透明 witness：Seq/Cover 型 ∃ 目标允许空 expr（如「取子列 b」）
      const exprText = (slots.expr ?? '').trim();
      if (exprText === '' && (goal.stmt.sort === 'Seq' || goal.stmt.sort === 'Cover')) {
        const nextOpaque: ProofState = replaceGoal(
          { ...state, vars: { ...state.vars, [varName]: { name: varName, sort: goal.stmt.sort, kind: 'assumed' } } },
          substStmt(goal.stmt.body, { [goal.stmt.var]: vr(varName, goal.stmt.sort) }),
        );
        return { state: nextOpaque, feedback: [fb.ok('OK_STEP', `已选择 ${varName}（作为 ${goal.stmt.sort} 型对象）。`)] };
      }
      const pe = tryParseTerm(slots.expr, state, 'expr');
      if (!pe.ok) return { feedback: pe.feedback };
      const expr: Term = pe.value;
      const miss = checkFreshVars(freeTermVars(expr), state, 'expr');
      if (miss) return { feedback: [miss] };
      // 类型粗检：仅当表达式自带明确类型（变量/集合类）时执行
      const inferred = inferSort(expr, state);
      const strictExpr = expr.kind === 'var' || expr.kind === 'const' || expr.kind === 'rangeOf' || expr.kind === 'setComp';
      if (strictExpr && inferred !== goal.stmt.sort) {
        return { feedback: [fb.error('E1_QUANTIFIER_ORDER', mkMsg('E1_QUANTIFIER_ORDER', { expected: goal.stmt.sort, given: inferred }))] };
      }
      const next: ProofState = replaceGoal(
        { ...state, vars: { ...state.vars, [varName]: { name: varName, sort: goal.stmt.sort, kind: 'defined', definedAs: expr } } },
        substStmt(goal.stmt.body, { [goal.stmt.var]: expr }),
      );
      return { state: next, feedback: [fb.ok('OK_STEP', `已选择 ${varName} := ${slots.expr}。`)] };
    },
  },
  {
    id: 'let_def',
    label: '记',
    zhPattern: '记 {var} := {expr}',
    slotSpecs: [
      { key: 'var', label: '变量名', kind: 'ident', required: true },
      { key: 'expr', label: '定义', kind: 'term', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = needGoal(state);
      if (goal === null) return { feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))] };
      const { name: varName } = needVar(slots, 'var', state);
      if (varName === undefined) {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'var', reason: '变量名为空' }), { slot: 'var' })] };
      }
      if (state.vars[varName] !== undefined) return { feedback: [dupVarFeedback(varName)] };
      const pe = tryParseTerm(slots.expr, state, 'expr');
      if (!pe.ok) return { feedback: pe.feedback };
      const miss = checkFreshVars(freeTermVars(pe.value), state, 'expr');
      if (miss) return { feedback: [miss] };
      const sort = inferSort(pe.value, state);
      const next: ProofState = { ...state, vars: { ...state.vars, [varName]: { name: varName, sort, kind: 'defined', definedAs: pe.value } } };
      return { state: next, feedback: [fb.ok('OK_STEP', `已记 ${varName} := ${slots.expr}。`)] };
    },
  },
];
