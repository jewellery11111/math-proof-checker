import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import type { ChapterDefs, Step } from '../src/engine';
import { initState } from '../src/state';
import { fa, ex, imp, andS, gt, le, atom, vr, num } from '../src/statement';
import { structuralTemplates } from '../src/templates/structural';

const chapter: ChapterDefs = { templates: structuralTemplates, theorems: [], predicates: {} };
const checker = createChecker(chapter);

function mkCfg(statement: ReturnType<typeof atom>) {
  return { id: 't', title: 't', statement, whitelistTheoremIds: [], templateIds: structuralTemplates.map((t) => t.id) };
}

function run(statement: ReturnType<typeof atom>, preVars: Record<string, 'Real' | 'Nat' | 'Seq' | 'RSet' | 'IntSeq' | 'Cover'>, step: Step) {
  const s0 = initState(mkCfg(statement));
  const withVars = {
    ...s0,
    vars: Object.fromEntries(Object.entries(preVars).map(([name, sort]) => [name, { name, sort, kind: 'quantified' as const }])),
  };
  return checker.check(withVars, step);
}

describe('take_any', () => {
  it('成功：目标替换为量词体', () => {
    const goal = fa('ε', 'Real', gt(vr('ε', 'Real'), num('0')));
    const r = run(goal, {}, { templateId: 'take_any', slots: { var: 'ε', sort: 'Real' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals[0]!.stmt).toEqual(gt(vr('ε', 'Real'), num('0')));
    expect(r.state!.vars['ε']).toMatchObject({ sort: 'Real', kind: 'quantified' });
  });
  it('目标不是 ∀ → E1_NOT_FORALL_GOAL', () => {
    const r = run(atom('p', vr('x', 'Real')), { x: 'Real' }, { templateId: 'take_any', slots: { var: 'y', sort: 'Real' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_NOT_FORALL_GOAL');
  });
  it('类型不符 → E1_QUANTIFIER_ORDER', () => {
    const goal = fa('ε', 'Real', gt(vr('ε', 'Real'), num('0')));
    const r = run(goal, {}, { templateId: 'take_any', slots: { var: 'ε', sort: 'Nat' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_QUANTIFIER_ORDER');
  });
  it('重复变量名 → E1_DUP_VAR（Review Focus #4）', () => {
    const goal = fa('n', 'Nat', gt(vr('n', 'Nat'), num('0')));
    const r = run(goal, { n: 'Nat' }, { templateId: 'take_any', slots: { var: 'n', sort: 'Nat' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_DUP_VAR');
  });
});

describe('assume_stmt', () => {
  it('成功：假设入列，目标换为后件', () => {
    const goal = imp(atom('单调递增', vr('a', 'Seq')), atom('r', vr('a', 'Seq')));
    const r = run(goal, { a: 'Seq' }, { templateId: 'assume_stmt', slots: { stmt: '单调递增(a)' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals[0]!.stmt).toEqual(atom('r', vr('a', 'Seq')));
    expect(r.state!.assumptions[0]!.stmt).toEqual(atom('单调递增', vr('a', 'Seq')));
  });
  it('内容与前提不符 → E1_NOT_IMPLIES_GOAL', () => {
    const goal = imp(atom('p1', vr('x', 'Real')), atom('r', vr('x', 'Real')));
    const r = run(goal, { x: 'Real' }, { templateId: 'assume_stmt', slots: { stmt: 'x < 1' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_NOT_IMPLIES_GOAL');
  });
  it('槽位无法解析 → E0_PARSE_ERROR（Review Focus #2）', () => {
    const goal = imp(atom('p1', vr('x', 'Real')), atom('r', vr('x', 'Real')));
    const r = run(goal, { x: 'Real' }, { templateId: 'assume_stmt', slots: { stmt: 'ε >' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E0_PARSE_ERROR');
    expect(r.state).toBeNull();
  });
});

describe('choose_witness', () => {
  it('成功：目标体代入 witness', () => {
    const goal = ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat')));
    const r = run(goal, { x: 'Real' }, { templateId: 'choose_witness', slots: { var: 'n', expr: '5' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals[0]!.stmt).toEqual(gt(vr('x', 'Real'), num('5')));
    expect(r.state!.vars['n']).toMatchObject({ kind: 'defined' });
  });
});

describe('let_def', () => {
  it('表达式含未引入变量 → E1_UNINTRODUCED_VAR', () => {
    const goal = atom('p');
    const r = run(goal, {}, { templateId: 'let_def', slots: { var: 'A', expr: 'y + 1' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_UNINTRODUCED_VAR');
  });
  it('成功：变量登记且目标不变', () => {
    const goal = atom('p');
    const r = run(goal, {}, { templateId: 'let_def', slots: { var: 'M', expr: '2' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals[0]!.stmt).toEqual(atom('p'));
    expect(r.state!.vars['M']).toMatchObject({ kind: 'defined', sort: 'Real' });
  });
});

describe('choose_witness 不透明 witness', () => {
  it('Seq 型 ∃ 目标允许空 expr，登记 assumed 变量', () => {
    const goal = ex('b', 'Seq', andS(atom('是子列', vr('b', 'Seq'), vr('a', 'Seq')), atom('收敛', vr('b', 'Seq'))));
    const r = run(goal, { a: 'Seq' }, { templateId: 'choose_witness', slots: { var: 'b', expr: '' } });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['b']).toMatchObject({ sort: 'Seq', kind: 'assumed' });
    expect(r.state!.goals[0]!.stmt).toEqual(andS(atom('是子列', vr('b', 'Seq'), vr('a', 'Seq')), atom('收敛', vr('b', 'Seq'))));
  });
});
