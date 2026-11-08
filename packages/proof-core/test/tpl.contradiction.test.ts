import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import type { ChapterDefs, Step } from '../src/engine';
import type { ProofState } from '../src/state';
import type { Sort } from '../src/types';
import { contradictionTemplates } from '../src/templates/contradiction';
import { normalizeStmt, alphaEqualSym } from '../src/matcher';
import { ex, fa, gt, le, ge, lt, vr, ap, notS } from '../src/statement';

const chapter: ChapterDefs = { templates: contradictionTemplates, theorems: [], predicates: {} };
const checker = createChecker(chapter);
const templateIds = contradictionTemplates.map((t) => t.id);

function mkState(statement: ReturnType<typeof ex>, opts: { vars?: Record<string, Sort>; assumptions?: ProofState['assumptions']; assertions?: ProofState['assertions'] } = {}): ProofState {
  const vars = Object.fromEntries(
    Object.entries(opts.vars ?? {}).map(([name, sort]) => [name, { name, sort, kind: 'quantified' as const }]),
  );
  return {
    goals: [{ stmt: statement }], vars, assumptions: opts.assumptions ?? [], assertions: opts.assertions ?? [],
    marks: [0], allowedTheoremIds: [], allowedTemplateIds: templateIds,
  };
}

describe('normalizeStmt（经典否定规范化）', () => {
  it('¬∀n(x≥n) ≡ ∃n(x<n)', () => {
    const P = fa('n', 'Nat', ge(vr('x', 'Real'), vr('n', 'Nat')));
    const goal = ex('m', 'Nat', lt(vr('x', 'Real'), vr('m', 'Nat')));
    expect(alphaEqualSym(normalizeStmt(notS(P)), goal)).toBe(true);
  });
});

describe('assume_not', () => {
  it('目标的经典否定形式 → 假设入列', () => {
    const goal = ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat')));
    const s = mkState(goal, { vars: { x: 'Real' } });
    const r = checker.check(s, { templateId: 'assume_not', slots: { stmt: '∀n:Nat, x≤n' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assumptions[0]!.stmt).toEqual(fa('n', 'Nat', le(vr('x', 'Real'), vr('n', 'Nat'))));
    expect(r.state!.goals).toHaveLength(1);
  });
  it('非否定形式 → 报错', () => {
    const goal = ex('n', 'Nat', gt(vr('x', 'Real'), vr('n', 'Nat')));
    const s = mkState(goal, { vars: { x: 'Real' } });
    const r = checker.check(s, { templateId: 'assume_not', slots: { stmt: '∀n:Nat, x<n' } });
    expect(r.ok).toBe(false);
  });
});

describe('contradiction_end', () => {
  const goal = ex('n₀', 'Nat', gt(ap(vr('a', 'Seq'), vr('n₀', 'Nat')), vr('c', 'Real')));
  const withPair = mkState(goal, {
    vars: { a: 'Seq', c: 'Real' },
    assumptions: [{ stmt: fa('n', 'Nat', le(ap(vr('a', 'Seq'), vr('n', 'Nat')), vr('c', 'Real'))), from: 'assume_not' }],
    assertions: [{ stmt: gt(ap(vr('a', 'Seq'), vr('n₀', 'Nat')), vr('c', 'Real')), from: 'note_calc', unverified: true }],
  });
  it('forall 假设可对具体项实例化后成对 → 完成目标', () => {
    const r = checker.check(withPair, { templateId: 'contradiction_end', slots: {} });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(0);
    expect(r.state!.assertions.some((f) => f.from === 'contradiction_end')).toBe(true);
  });
  it('无矛盾对 → E3_NOTHING_TO_CONCLUDE', () => {
    const s = mkState(goal, { vars: { a: 'Seq', c: 'Real' } });
    const r = checker.check(s, { templateId: 'contradiction_end', slots: {} });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E3_NOTHING_TO_CONCLUDE');
  });
});
