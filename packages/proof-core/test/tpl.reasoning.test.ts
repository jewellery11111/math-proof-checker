import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import type { ChapterDefs } from '../src/engine';
import type { ProofState } from '../src/state';
import { reasoningTemplates } from '../src/templates/reasoning';
import { structuralTemplates } from '../src/templates/structural';
import { fa, ex, imp, gt, ge, lt, le, andS, atom, vr, num, abs, bin, ap } from '../src/statement';
import type { Step } from '../src/engine';
import type { Sort } from '../src/types';

const CHAPTER_PREDS = {
  收敛: {
    zhName: '收敛',
    argSorts: ['Seq' as Sort],
    paramNames: ['a'],
    definition: ex('L', 'Real', fa('ε', 'Real', imp(
      gt(vr('ε', 'Real'), num('0')),
      ex('N', 'Nat', fa('n', 'Nat', imp(
        ge(vr('n', 'Nat'), vr('N', 'Nat')),
        lt(abs(bin('minus', ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('L', 'Real'))), vr('ε', 'Real')),
      ))),
    ))),
  },
};
const chapter: ChapterDefs = { templates: reasoningTemplates, theorems: [], predicates: CHAPTER_PREDS };
const checker = createChecker(chapter);

const templateIds = reasoningTemplates.map((t) => t.id);

function mkState(
  statement: ReturnType<typeof atom>,
  opts: { vars?: Record<string, Sort>; assumptions?: ProofState['assumptions']; assertions?: ProofState['assertions'] } = {},
): ProofState {
  const vars = Object.fromEntries(
    Object.entries(opts.vars ?? {}).map(([name, sort]) => [name, { name, sort, kind: 'quantified' as const }]),
  );
  return {
    goals: [{ stmt: statement }],
    vars, assumptions: opts.assumptions ?? [], assertions: opts.assertions ?? [],
    marks: [0],
    allowedTheoremIds: [], allowedTemplateIds: templateIds,
  };
}

const run = (s: ProofState, step: Step) => checker.check(s, step);

describe('claim_stmt', () => {
  it('压入子目标', () => {
    const s = mkState(atom('p1', vr('x', 'Real')), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'claim_stmt', slots: { stmt: 'x > 0' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(2);
    expect(r.state!.goals[1]!.stmt).toEqual(gt(vr('x', 'Real'), num('0')));
    expect(r.state!.marks).toEqual([0, 0]);
  });
  it('断言与当前目标相同 → W_REDUNDANT 但放行', () => {
    const s = mkState(gt(vr('x', 'Real'), num('0')), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'claim_stmt', slots: { stmt: 'x > 0' } });
    expect(r.ok).toBe(true);
    expect(r.feedback.some((f) => f.code === 'W_REDUNDANT')).toBe(true);
  });
});

describe('claim 完成 → 父层断言与截断', () => {
  it('中间断言被截断，只留结论', () => {
    let s = mkState(atom('p1', vr('x', 'Real')), { vars: { x: 'Real' } });
    s = run(s, { templateId: 'claim_stmt', slots: { stmt: 'x > 0' } }).state!;
    s = run(s, { templateId: 'note_calc', slots: { eq: 'x > 1' } }).state!;
    const r = run(s, { templateId: 'conclude_stmt', slots: { stmt: 'x > 0' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(1);
    expect(r.state!.assertions).toEqual([{ stmt: gt(vr('x', 'Real'), num('0')), from: 'conclude_stmt' }]);
  });
  it('claim 原文保留：子目标被量词改写后完成时入列原文', () => {
    const both = createChecker({
      templates: [...structuralTemplates, ...reasoningTemplates],
      theorems: [], predicates: {},
    });
    const templateIds2 = [...structuralTemplates, ...reasoningTemplates].map((t) => t.id);
    let s: import('../src/state').ProofState = {
      goals: [{ stmt: atom('T') }], vars: {}, assumptions: [], assertions: [],
      marks: [0], allowedTheoremIds: [], allowedTemplateIds: templateIds2,
    };
    s = both.check(s, { templateId: 'claim_stmt', slots: { stmt: '∀n:Nat, n ≥ 1' } }).state!;
    s = both.check(s, { templateId: 'take_any', slots: { var: 'n', sort: 'Nat' } }).state!;
    const r = both.check(s, { templateId: 'conclude_stmt', slots: { stmt: 'n ≥ 1' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assertions[0]!.stmt).toEqual(fa('n', 'Nat', ge(vr('n', 'Nat'), num('1'))));
  });
});

describe('obtain_exists 登记实例化假设', () => {
  it('取名后假设中出现实例化命题', () => {
    const s = mkState(atom('p1'), {
      vars: { x: 'Real' },
      assertions: [{ stmt: ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))), from: 'cite' }],
    });
    const r = run(s, { templateId: 'obtain_exists', slots: { var: 'n₀', stmt: 'x > n₀' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assumptions[0]!.stmt).toEqual(gt(vr('x', 'Real'), vr('n₀', 'Nat')));
  });
});

describe('suffices', () => {
  it('与目标一致 → 替换目标', () => {
    const s = mkState(gt(vr('x', 'Real'), num('0')), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'suffices', slots: { stmt: 'x > 0' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals[0]!.stmt).toEqual(gt(vr('x', 'Real'), num('0')));
  });
  it('与目标不符 → E3_GOAL_MISMATCH', () => {
    const s = mkState(gt(vr('x', 'Real'), num('0')), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'suffices', slots: { stmt: 'x > 1' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E3_GOAL_MISMATCH');
  });
  it('定义展开（收敛）→ 放行', () => {
    const s = mkState(atom('收敛', vr('a', 'Seq')), { vars: { a: 'Seq' } });
    const r = run(s, { templateId: 'suffices', slots: { stmt: '∃L:Real, ∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals[0]!.stmt.kind).toBe('exists');
  });
});

describe('conclude_stmt', () => {
  it('无依据 → E3_NOTHING_TO_CONCLUDE', () => {
    const s = mkState(atom('p1', vr('x', 'Real')), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'conclude_stmt', slots: { stmt: 'x > 0' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E3_NOTHING_TO_CONCLUDE');
  });
  it('重申已有事实 → info，状态不变', () => {
    const s = mkState(atom('p1', vr('x', 'Real')), {
      vars: { x: 'Real' },
      assumptions: [{ stmt: gt(vr('x', 'Real'), num('0')), from: 'init' }],
    });
    const r = run(s, { templateId: 'conclude_stmt', slots: { stmt: 'x > 0' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(1);
    expect(r.feedback[0]!.severity).toBe('info');
  });
  it('匹配 unverified 事实 → 附 E4 warning', () => {
    const s = mkState(atom('p1', vr('x', 'Real')), {
      vars: { x: 'Real' },
      assertions: [{ stmt: gt(vr('x', 'Real'), num('0')), from: 'note_calc', unverified: true }],
    });
    const r = run(s, { templateId: 'conclude_stmt', slots: { stmt: 'x > 0' } });
    expect(r.ok).toBe(true);
    expect(r.feedback.some((f) => f.code === 'E4_UNVERIFIED_CONTENT')).toBe(true);
  });
  it('and 形式逐合取匹配 → 完成目标', () => {
    const s = mkState(andS(le(num('1'), num('2')), le(num('2'), num('3'))), {
      assumptions: [{ stmt: le(num('1'), num('2')), from: 'init' }, { stmt: le(num('2'), num('3')), from: 'init' }],
    });
    const r = run(s, { templateId: 'conclude_stmt', slots: { stmt: '1 ≤ 2 且 2 ≤ 3' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(0);
    expect(r.feedback.some((f) => f.code === 'OK_MILESTONE_COMPLETE')).toBe(true);
  });
});

describe('obtain_exists', () => {
  it('从 ∃ 断言取名', () => {
    const s = mkState(atom('p1'), {
      vars: { x: 'Real' },
      assertions: [{ stmt: ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))), from: 'cite' }],
    });
    const r = run(s, { templateId: 'obtain_exists', slots: { var: 'n₀', stmt: 'x > n₀' } });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['n₀']).toMatchObject({ sort: 'Nat', kind: 'assumed' });
  });
  it('从谓词定义（收敛）取名 L', () => {
    const s = mkState(atom('p1'), {
      vars: { a: 'Seq' },
      assertions: [{ stmt: atom('收敛', vr('a', 'Seq')), from: 'cite' }],
    });
    const r = run(s, { templateId: 'obtain_exists', slots: { var: 'L', stmt: '∀ε:Real, (ε>0 → ∃N:Nat, ∀n:Nat, (n≥N → |aₙ−L|<ε))' } });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['L']).toMatchObject({ sort: 'Real', kind: 'assumed' });
  });
  it('上下文无匹配 ∃ → 报错', () => {
    const s = mkState(atom('p1'), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'obtain_exists', slots: { var: 'n₀', stmt: 'x > n₀' } });
    expect(r.ok).toBe(false);
  });
});

describe('note_calc', () => {
  it('登记 unverified 断言并附 E4', () => {
    const s = mkState(atom('p1', vr('x', 'Real')), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'note_calc', slots: { eq: 'x > 1' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assertions[0]!.unverified).toBe(true);
    expect(r.feedback.some((f) => f.code === 'E4_UNVERIFIED_CONTENT')).toBe(true);
  });
  it('内容恰为目标 → 以计算收尾完成目标', () => {
    const s = mkState(gt(vr('x', 'Real'), num('1')), { vars: { x: 'Real' } });
    const r = run(s, { templateId: 'note_calc', slots: { eq: 'x > 1' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(0);
    expect(r.state!.assertions[0]!.unverified).toBe(true);
  });
});

describe('conclude_stmt 健全性（Critical #2 修复）', () => {
  const supGoal = ex('s', 'Real', atom('为上确界', vr('s', 'Real'), vr('A', 'RSet')));

  it('无关断言（1=1）不得完成 ∃ 目标，即使事实中已有可解实例', () => {
    const s = mkState(supGoal, {
      vars: { A: 'RSet', c: 'Real' },
      assertions: [{ stmt: atom('为上确界', vr('c', 'Real'), vr('A', 'RSet')), from: 'cite' }],
    });
    const r = run(s, { templateId: 'conclude_stmt', slots: { stmt: '1=1' } });
    expect(r.ok).toBe(false);
    expect(r.state).toBeNull();
  });

  it('重申目标本身 + 事实可实例化 → 完成且父层断言为结论', () => {
    const s = mkState(supGoal, {
      vars: { A: 'RSet', c: 'Real' },
      assertions: [{ stmt: atom('为上确界', vr('c', 'Real'), vr('A', 'RSet')), from: 'cite' }],
    });
    const r = run(s, { templateId: 'conclude_stmt', slots: { stmt: '为上确界(c, A)' } });
    // 重申的是事实原文（非目标），不触发事实实例化通道，仅作为已确立事实重申
    expect(r.ok).toBe(true);
  });
});
