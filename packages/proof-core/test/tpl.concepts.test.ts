import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import type { ChapterDefs, Step } from '../src/engine';
import type { ProofState } from '../src/state';
import type { Sort } from '../src/types';
import { conceptTemplates } from '../src/templates/concepts';
import { ex, andS, atom, vr, ap, rng, gt } from '../src/statement';

const archThm = {
  id: 'archimedean', zhName: '阿基米德性质',
  argVars: [{ name: 'x', sort: 'Real' as Sort }],
  premises: [],
  conclusion: ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))),
};
const chapter: ChapterDefs = {
  templates: conceptTemplates,
  theorems: [archThm],
  predicates: {},
  concepts: { archTheoremId: 'archimedean' },
};
const checker = createChecker(chapter);
const templateIds = conceptTemplates.map((t) => t.id);

function mkState(statement: ReturnType<typeof atom>, opts: { vars?: Record<string, Sort>; assumptions?: ProofState['assumptions']; assertions?: ProofState['assertions'] } = {}): ProofState {
  const vars = Object.fromEntries(
    Object.entries(opts.vars ?? {}).map(([name, sort]) => [name, { name, sort, kind: 'quantified' as const }]),
  );
  return {
    goals: [{ stmt: statement }], vars, assumptions: opts.assumptions ?? [], assertions: opts.assertions ?? [],
    marks: [0], allowedTheoremIds: ['archimedean'], allowedTemplateIds: templateIds,
  };
}

describe('let_range', () => {
  it('成功：A 登记为取值集合', () => {
    const s = mkState(atom('T'), { vars: { a: 'Seq' } });
    const r = checker.check(s, { templateId: 'let_range', slots: { A: 'A', seq: 'a' } });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['A']).toMatchObject({ sort: 'RSet', kind: 'defined' });
  });
  it('seq 不是已引入数列 → 报错', () => {
    const s = mkState(atom('T'), {});
    const r = checker.check(s, { templateId: 'let_range', slots: { A: 'A', seq: 'b' } });
    expect(r.ok).toBe(false);
  });
});

describe('obtain_sup', () => {
  it('存在 ∃为上确界 事实 → 取得 s', () => {
    const s = mkState(atom('T'), {
      vars: { A: 'RSet', a: 'Seq' },
      assertions: [{ stmt: ex('u', 'Real', atom('为上确界', vr('u', 'Real'), rng(vr('a', 'Seq')))), from: 'cite' }],
    });
    const r = checker.check(s, { templateId: 'obtain_sup', slots: { s: 's', A: 'a 的取值集合' } });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['s']).toMatchObject({ sort: 'Real' });
    expect(r.state!.assumptions[0]!.stmt).toEqual(atom('为上确界', vr('s', 'Real'), rng(vr('a', 'Seq'))));
  });
  it('无事实 → 报错', () => {
    const s = mkState(atom('T'), { vars: { a: 'Seq' } });
    const r = checker.check(s, { templateId: 'obtain_sup', slots: { s: 's', A: 'a 的取值集合' } });
    expect(r.ok).toBe(false);
  });
});

describe('let_recursive', () => {
  it('成功 + E4 warning + recNote', () => {
    const s = mkState(atom('T'), {});
    const r = checker.check(s, { templateId: 'let_recursive', slots: { var: 'I', sort: 'IntSeq', init: 'I₁=[0,1]', step: 'Iₙ₊₁=取含 0 的一半' } });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['I']).toMatchObject({ kind: 'recursive', sort: 'IntSeq' });
    expect(r.state!.vars['I']!.recNote).toContain('I₁');
    expect(r.feedback.some((f) => f.code === 'E4_UNVERIFIED_CONTENT')).toBe(true);
  });
  it('重复变量名 → 报错', () => {
    const s = mkState(atom('T'), { vars: { I: 'IntSeq' } });
    const r = checker.check(s, { templateId: 'let_recursive', slots: { var: 'I', sort: 'IntSeq', init: 'x', step: 'y' } });
    expect(r.ok).toBe(false);
  });
});

describe('take_subsequence', () => {
  const bwFact = ex('b', 'Seq', andS(atom('是子列', vr('b', 'Seq'), vr('a', 'Seq')), atom('收敛', vr('b', 'Seq'))));
  it('存在 BW 结论事实 → 取得子列并登记假设', () => {
    const s = mkState(atom('T'), {
      vars: { a: 'Seq' },
      assertions: [{ stmt: bwFact, from: 'cite' }],
    });
    const r = checker.check(s, { templateId: 'take_subsequence', slots: { seq: 'a', sub: 'b' } });
    expect(r.ok).toBe(true);
    expect(r.state!.vars['b']).toMatchObject({ sort: 'Seq', kind: 'assumed' });
    expect(r.state!.assumptions[0]!.stmt).toEqual(andS(atom('是子列', vr('b', 'Seq'), vr('a', 'Seq')), atom('收敛', vr('b', 'Seq'))));
  });
  it('无事实 → 报错', () => {
    const s = mkState(atom('T'), { vars: { a: 'Seq' } });
    const r = checker.check(s, { templateId: 'take_subsequence', slots: { seq: 'a', sub: 'b' } });
    expect(r.ok).toBe(false);
  });
});

describe('assume_cover', () => {
  it('目标涉及覆盖 → 假设入列', () => {
    const s = mkState(atom('有有限子覆盖', vr('U', 'Cover')), { vars: {} });
    const r = checker.check(s, { templateId: 'assume_cover', slots: { U: 'U', S: '[0,1]' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assumptions[0]!.stmt).toEqual(atom('是开覆盖', vr('U', 'Cover'), { kind: 'interval', lo: { kind: 'num', value: '0' }, hi: { kind: 'num', value: '1' } }));
  });
  it('覆盖名与已有变量重名 → 报错', () => {
    const s = mkState(atom('有有限子覆盖', vr('U', 'Cover')), { vars: { V: 'Cover' } });
    const r = checker.check(s, { templateId: 'assume_cover', slots: { U: 'V', S: '[0,1]' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E1_DUP_VAR');
  });
});

describe('cite_arch', () => {
  it('注册概念后可用：断言入列', () => {
    const s = mkState(atom('T'), { vars: { x: 'Real' } });
    const r = checker.check(s, { templateId: 'cite_arch', slots: { var: 'n', expr: 'x' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assertions[0]!.stmt).toEqual(ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))));
  });
  it('claim 恰为目标 → 目标完成', () => {
    const s = mkState(ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat'))), { vars: { x: 'Real' } });
    const r = checker.check(s, { templateId: 'cite_arch', slots: { var: 'n', expr: 'x' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(0);
  });
  it('未注册概念 → E0', () => {
    const c2 = createChecker({ templates: conceptTemplates, theorems: [archThm], predicates: {} });
    const s = mkState(atom('T'), { vars: { x: 'Real' } });
    const r = c2.check(s, { templateId: 'cite_arch', slots: { var: 'n', expr: 'x' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E0_UNKNOWN_TEMPLATE');
  });
});
