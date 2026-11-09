// 推理句式（计划 Task 9）：claim_stmt / suffices / conclude_stmt / obtain_exists / note_calc
import type { TemplateHandler, TemplateContext } from '../engine';
import type { ProofState, Fact } from '../state';
import type { Stmt, Term } from '../types';
import { alphaEqual, alphaEqualSym, substStmt, freeStmtVars, freeTermVars, conjuncts } from '../matcher';
import { fb, mkMsg } from '../feedback';
import { stmtToZh } from '../render';
import { vr } from '../statement';
import {
  tryParseStmt, checkFreshVars, replaceGoal, dupVarFeedback,
  dischargeWith, expandDefAtom, findFact, conjunctsAllMatch, goalDischargeableWith,
} from './util';

/** fact 是否等价于 stmt（含谓词定义展开） */
function factEquiv(chapter: TemplateContext['chapter'], fact: Fact, stmt: Stmt): boolean {
  if (alphaEqual(fact.stmt, stmt)) return true;
  if (fact.stmt.kind === 'atom') {
    const expanded = expandDefAtom(chapter, fact.stmt);
    if (expanded !== null && alphaEqual(expanded, stmt)) return true;
  }
  return false;
}

function completeGoal(
  state: ProofState, stmt: Stmt, from: string, feedback: ReturnType<typeof fb.ok>[],
  unverified = false,
): { state: ProofState; feedback: typeof feedback } {
  return { state: dischargeWith(state, stmt, from, unverified), feedback };
}

function alreadyComplete(): { feedback: ReturnType<typeof fb.error>[] } {
  return { feedback: [fb.error('E3_ALREADY_COMPLETE', mkMsg('E3_ALREADY_COMPLETE', {}))] };
}

export const reasoningTemplates: TemplateHandler[] = [
  {
    id: 'claim_stmt',
    label: '我们断言',
    zhPattern: '我们断言 {stmt}',
    slotSpecs: [{ key: 'stmt', label: '断言内容', kind: 'stmt', required: true }],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const ps = tryParseStmt(slots.stmt, state, 'stmt');
      if (!ps.ok) return { feedback: ps.feedback };
      const miss = checkFreshVars(freeStmtVars(ps.value), state, 'stmt');
      if (miss) return { feedback: [miss] };
      const feedback = [];
      if (alphaEqual(ps.value, goal.stmt)) {
        feedback.push(fb.warn('W_REDUNDANT', mkMsg('W_REDUNDANT', { reason: '断言与当前目标相同，可直接用『于是有』或『只需证』。' })));
      }
      const markSnapshot = { ...state, marks: state.marks };
      const next = { ...pushGoalLocal(markSnapshot, ps.value) };
      return { state: next, feedback };
    },
  },
  {
    id: 'suffices',
    label: '只需证',
    zhPattern: '只需证 {stmt}',
    slotSpecs: [{ key: 'stmt', label: '新的当前目标', kind: 'stmt', required: true }],
    check: (ctx, slots) => {
      const { state, chapter } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const ps = tryParseStmt(slots.stmt, state, 'stmt');
      if (!ps.ok) return { feedback: ps.feedback };
      const miss = checkFreshVars(freeStmtVars(ps.value), state, 'stmt');
      if (miss) return { feedback: [miss] };
      const direct = alphaEqual(ps.value, goal.stmt);
      const viaDef = goal.stmt.kind === 'atom'
        ? (expandDefAtom(chapter, goal.stmt) !== null && alphaEqualSym(ps.value, expandDefAtom(chapter, goal.stmt)!))
        : false;
      if (!direct && !viaDef) {
        return { feedback: [fb.error('E3_GOAL_MISMATCH', mkMsg('E3_GOAL_MISMATCH', { goal: stmtToZh(goal.stmt) }))] };
      }
      const next = replaceGoal(state, ps.value);
      const feedback = [viaDef && !direct
        ? fb.ok('OK_STEP', `已按定义展开：只需证 ${slots.stmt}。`)
        : fb.ok('OK_STEP', `只需证 ${slots.stmt}。`)];
      return { state: next, feedback };
    },
  },
  {
    id: 'conclude_stmt',
    label: '于是有',
    zhPattern: '于是有 {stmt}',
    slotSpecs: [{ key: 'stmt', label: '结论', kind: 'stmt', required: true }],
    check: (ctx, slots) => {
      const { state, chapter } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const ps = tryParseStmt(slots.stmt, state, 'stmt');
      if (!ps.ok) return { feedback: ps.feedback };
      const feedback: ReturnType<typeof fb.ok>[] = [];
      // 规则1：与当前目标一致（含蕴含壳/∃-witness 实例化）→ 完成目标；
      // 事实实例化通道要求学生写下的正是目标原文（goal.claim，防无关断言判绿，审查 Critical #2）
      const claimOriginal = goal.claim ?? goal.stmt;
      const direct = alphaEqual(ps.value, goal.stmt)
        || goalDischargeableWith(state, goal.stmt, ps.value)
        || (alphaEqualSym(ps.value, claimOriginal)
          && [...state.assumptions, ...state.assertions].some((f) => goalDischargeableWith(state, goal.stmt, f.stmt)));
      const directViaDef = goal.stmt.kind === 'atom'
        ? (() => { const e = expandDefAtom(chapter, goal.stmt); return e !== null && alphaEqualSym(ps.value, e); })()
        : false;
      if (direct || directViaDef) {
        const src = findFact(state, ps.value);
        if (src?.unverified) feedback.push(fb.warn('E4_UNVERIFIED_CONTENT', mkMsg('E4_UNVERIFIED_CONTENT', { given: slots.stmt ?? '' })));
        const done = completeGoal(state, directViaDef ? goal.stmt : ps.value, 'conclude_stmt', [fb.ok('OK_GOAL_DISCHARGED', mkMsg('OK_GOAL_DISCHARGED', { goal: stmtToZh(goal.stmt) })), ...feedback]);
        return { state: done.state, feedback: done.feedback };
      }
      // 规则2：and 形式逐合取匹配 → 完成目标（若恰为目标）或固化为断言
      if (ps.value.kind === 'and' && conjunctsAllMatch(state, ps.value)) {
        if (ps.value.kind === 'and' && conjunctsAllMatch(state, goal.stmt) && alphaEqual(goal.stmt, ps.value)) {
          const done = completeGoal(state, ps.value, 'conclude_stmt', [fb.ok('OK_GOAL_DISCHARGED', mkMsg('OK_GOAL_DISCHARGED', { goal: stmtToZh(goal.stmt) }))]);
          return { state: done.state, feedback: done.feedback };
        }
        const next = { ...state, assertions: [...state.assertions, { stmt: ps.value, from: 'conclude_stmt' }] };
        return { state: next, feedback: [fb.ok('OK_STEP', `已确立：${slots.stmt ?? ''}。`)] };
      }
      // 规则3：重申既有事实 → info，状态不变
      const src = findFact(state, ps.value);
      if (src !== null) {
        const feedback2 = [fb.info('OK_STEP', `该结论已在上下文中：${slots.stmt ?? ''}。`)];
        if (src.unverified) feedback2.push(fb.warn('E4_UNVERIFIED_CONTENT', mkMsg('E4_UNVERIFIED_CONTENT', { given: slots.stmt ?? '' })));
        return { feedback: feedback2 };
      }
      return { feedback: [fb.error('E3_NOTHING_TO_CONCLUDE', mkMsg('E3_NOTHING_TO_CONCLUDE', { given: slots.stmt ?? '' }))] };
    },
  },
  {
    id: 'obtain_exists',
    label: '取存在对象',
    zhPattern: '取 {var} 使 {stmt}',
    slotSpecs: [
      { key: 'var', label: '变量名', kind: 'ident', required: true },
      { key: 'stmt', label: '它满足的性质', kind: 'stmt', required: true },
    ],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const varName = (slots.var ?? '').trim();
      if (varName === '') {
        return { feedback: [fb.error('E0_PARSE_ERROR', mkMsg('E0_PARSE_ERROR', { slot: 'var', reason: '变量名为空' }), { slot: 'var' })] };
      }
      if (state.vars[varName] !== undefined) return { feedback: [dupVarFeedback(varName)] };
      // 在事实中找 ∃ 绑定器（含定义展开后的 ∃）
      const candidates: { stmt: Stmt; var_: string; sort: import('../types').Sort }[] = [];
      const facts = [...state.assumptions, ...state.assertions];
      for (const f of facts) {
        collectExists(ctx.chapter, f.stmt, candidates);
      }
      for (const c of candidates) {
        // 按候选逐一以「引入后的环境」解析槽位，避免新变量名被误作下标糖
        const psC = tryParseStmt(slots.stmt, { ...state, vars: { ...state.vars, [varName]: { name: varName, sort: c.sort, kind: 'assumed' } } }, 'stmt');
        if (!psC.ok) return { feedback: psC.feedback };
        const body = substStmt(c.stmt, { [c.var_]: vr(varName, c.sort) });
        if (alphaEqual(body, psC.value)) {
          const next: ProofState = {
            ...state,
            vars: { ...state.vars, [varName]: { name: varName, sort: c.sort, kind: 'assumed' } },
            assumptions: [...state.assumptions, { stmt: psC.value, from: 'obtain_exists' }],
          };
          return { state: next, feedback: [fb.ok('OK_STEP', `取得 ${varName}，满足：${slots.stmt ?? ''}。`)] };
        }
      }
      return { feedback: [fb.error('E3_NOTHING_TO_CONCLUDE', mkMsg('E3_NOTHING_TO_CONCLUDE', { given: slots.stmt ?? '' }))] };
    },
  },
  {
    id: 'note_calc',
    label: '计算注记',
    zhPattern: '注意到 {eq}（计算，未验证）',
    slotSpecs: [{ key: 'eq', label: '等式/不等式', kind: 'stmt', required: true }],
    check: (ctx, slots) => {
      const { state } = ctx;
      const goal = state.goals[state.goals.length - 1];
      if (goal === undefined) return alreadyComplete();
      const ps = tryParseStmt(slots.eq, state, 'eq');
      if (!ps.ok) return { feedback: ps.feedback };
      const miss = checkFreshVars(freeStmtVars(ps.value), state, 'eq');
      if (miss) return { feedback: [miss] };
      const e4 = fb.warn('E4_UNVERIFIED_CONTENT', mkMsg('E4_UNVERIFIED_CONTENT', { given: slots.eq ?? '' }));
      if (alphaEqual(ps.value, goal.stmt)) {
        const done = completeGoal(state, ps.value, 'note_calc', [fb.ok('OK_GOAL_DISCHARGED', mkMsg('OK_GOAL_DISCHARGED', { goal: stmtToZh(goal.stmt) })), e4], true);
        return { state: done.state, feedback: done.feedback };
      }
      const next: ProofState = { ...state, assertions: [...state.assertions, { stmt: ps.value, from: 'note_calc', unverified: true }] };
      return { state: next, feedback: [fb.ok('OK_STEP', `已记下（未验证）：${slots.eq ?? ''}。`), e4] };
    },
  },
];

// —— 内部工具 ——

function pushGoalLocal(state: ProofState, stmt: Stmt): ProofState {
  return { ...state, goals: [...state.goals, { stmt, claim: stmt }], marks: [...state.marks, state.assertions.length] };
}

function collectExists(
  chapter: TemplateContext['chapter'],
  s: Stmt,
  out: { stmt: Stmt; var_: string; sort: import('../types').Sort }[],
): void {
  if (s.kind === 'exists') {
    out.push({ stmt: s.body, var_: s.var, sort: s.sort });
    collectExists(chapter, s.body, out);
    return;
  }
  if (s.kind === 'and') {
    s.parts.forEach((p) => collectExists(chapter, p, out));
    return;
  }
  if (s.kind === 'atom') {
    const expanded = expandDefAtom(chapter, s);
    if (expanded !== null && expanded.kind === 'exists') {
      out.push({ stmt: expanded.body, var_: expanded.var, sort: expanded.sort });
      collectExists(chapter, expanded, out);
    }
  }
}
