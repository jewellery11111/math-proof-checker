import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import type { ChapterDefs, Step } from '../src/engine';
import type { ProofState } from '../src/state';
import type { Sort } from '../src/types';
import { casesTemplates } from '../src/templates/cases';
import { gt, lt, ge, atom, vr, num, orS } from '../src/statement';
import { alphaEqual } from '../src/matcher';

const chapter: ChapterDefs = { templates: casesTemplates, theorems: [], predicates: {} };
const checker = createChecker(chapter);
const templateIds = casesTemplates.map((t) => t.id);

function mkState(statement: ReturnType<typeof gt>, opts: { vars?: Record<string, Sort>; assumptions?: ProofState['assumptions']; assertions?: ProofState['assertions'] } = {}): ProofState {
  const vars = Object.fromEntries(
    Object.entries(opts.vars ?? {}).map(([name, sort]) => [name, { name, sort, kind: 'quantified' as const }]),
  );
  return {
    goals: [{ stmt: statement }], vars, assumptions: opts.assumptions ?? [], assertions: opts.assertions ?? [],
    marks: [0], allowedTheoremIds: [], allowedTemplateIds: templateIds,
  };
}

describe('cases_stmt', () => {
  it('三分性拆分：两目标各带 requiresCaseDecl，marks 同步', () => {
    const s = mkState(gt(vr('x', 'Real'), num('0')), { vars: { ε: 'Real' } });
    void s;
    const s2 = mkState(atom('目标', vr('ε', 'Real')), { vars: { ε: 'Real' } });
    const r = checker.check(s2, { templateId: 'cases_stmt', slots: { P: 'ε < 2', Q: 'ε ≥ 2' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(2);
    expect(r.state!.goals[0]!.requiresCaseDecl).toEqual(lt(vr('ε', 'Real'), num('2')));
    expect(r.state!.goals[1]!.requiresCaseDecl).toEqual(ge(vr('ε', 'Real'), num('2')));
    expect(r.state!.marks).toEqual([0, 0, 0]);
  });
  it('已证析取支撑非三分拆分', () => {
    const disj = orS(atom('P1', vr('x', 'Real')), atom('P2', vr('x', 'Real')));
    const s = mkState(atom('T', vr('x', 'Real')), {
      vars: { x: 'Real' },
      assertions: [{ stmt: disj, from: 'cite' }],
    });
    const r = checker.check(s, { templateId: 'cases_stmt', slots: { P: 'P1(x)', Q: 'P2(x)' } });
    expect(r.ok).toBe(true);
  });
  it('非穷尽 → E3_NOT_EXHAUSTIVE', () => {
    const s = mkState(atom('T', vr('x', 'Real')), { vars: { x: 'Real' } });
    const r = checker.check(s, { templateId: 'cases_stmt', slots: { P: 'x < 2', Q: 'x > 2' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E3_NOT_EXHAUSTIVE');
  });
});

describe('case_decl', () => {
  it('当前无需声明情况 → E3_CASE_DECL_MISSING', () => {
    const s = mkState(atom('T', vr('ε', 'Real')), { vars: { ε: 'Real' } });
    const r = checker.check(s, { templateId: 'case_decl', slots: { P: 'ε < 2' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E3_CASE_DECL_MISSING');
  });
  it('正确声明 → 清除 flag 并入假设（栈顶为第二种情况）', () => {
    const s = mkState(atom('T', vr('ε', 'Real')), { vars: { ε: 'Real' } });
    const r1 = checker.check(s, { templateId: 'cases_stmt', slots: { P: 'ε < 2', Q: 'ε ≥ 2' } }).state!;
    const r = checker.check(r1, { templateId: 'case_decl', slots: { P: 'ε ≥ 2' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals[r.state!.goals.length - 1]!.requiresCaseDecl).toBeUndefined();
    expect(r.state!.assumptions[0]!.stmt).toEqual(ge(vr('ε', 'Real'), num('2')));
    expect(alphaEqual(r.state!.goals[r.state!.goals.length - 1]!.stmt, atom('T', vr('ε', 'Real')))).toBe(true);
  });
});

describe('qed_step', () => {
  it('未完成时证毕 → E3_PREMATURE_QED', () => {
    const s = mkState(atom('T', vr('x', 'Real')), { vars: { x: 'Real' } });
    const r = checker.check(s, { templateId: 'qed_step', slots: {} });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E3_PREMATURE_QED');
  });
});
