import { describe, it, expect } from 'vitest';
import { createChecker } from '../src/engine';
import type { ChapterDefs, Step } from '../src/engine';
import type { ProofState } from '../src/state';
import type { Sort } from '../src/types';
import { citeTemplates, doCite } from '../src/templates/cite';
import { tryParseStmt } from '../src/templates/util';
import { ex, fa, atom, vr, ap, rng, andS } from '../src/statement';

const demo = {
  id: 'demo', zhName: '演示定理',
  argVars: [{ name: 'A', sort: 'RSet' as Sort }],
  premises: [atom('非空', vr('A', 'RSet'))],
  conclusion: ex('s', 'Real', atom('有聚点', vr('s', 'Real'), vr('A', 'RSet'))),
};
const demo2 = {
  id: 'demo2', zhName: '∀结论定理',
  argVars: [{ name: 'a', sort: 'Seq' as Sort }],
  premises: [atom('单调递增', vr('a', 'Seq'))],
  conclusion: fa('n', 'Nat', atom('Pn', ap(vr('a', 'Seq'), vr('n', 'Nat')))),
};
const chapter: ChapterDefs = { templates: citeTemplates, theorems: [demo, demo2], predicates: {} };
const checker = createChecker(chapter);
const templateIds = citeTemplates.map((t) => t.id);

function mkState(statement: ReturnType<typeof atom>, whitelist: string[], opts: { vars?: Record<string, Sort>; assumptions?: ProofState['assumptions']; assertions?: ProofState['assertions'] } = {}): ProofState {
  const vars = Object.fromEntries(
    Object.entries(opts.vars ?? {}).map(([name, sort]) => [name, { name, sort, kind: 'quantified' as const }]),
  );
  return {
    goals: [{ stmt: statement }], vars, assumptions: opts.assumptions ?? [], assertions: opts.assertions ?? [],
    marks: [0], allowedTheoremIds: whitelist, allowedTemplateIds: templateIds,
  };
}

describe('槽位解析的定义展开', () => {
  it('claim 中的已定义变量展开为底层项', () => {
    const state = mkState(atom('G'), ['demo'], {
      vars: { A: 'RSet', a: 'Seq' },
    });
    (state.vars['A'] as { definedAs?: unknown }).definedAs = rng(vr('a', 'Seq'));
    const r = tryParseStmt('非空(A)', state, 'stmt');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toEqual(atom('非空', rng(vr('a', 'Seq'))));
  });
});

describe('cite_theorem', () => {
  const goal = atom('T');
  it('前提满足 → 断言入列', () => {
    const s = mkState(goal, ['demo'], {
      vars: { A: 'RSet' },
      assumptions: [{ stmt: atom('非空', vr('A', 'RSet')), from: 'init' }],
    });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo', args: 'A', claim: '∃s:Real, 有聚点(s, A)' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assertions[0]!.stmt.kind).toBe('exists');
  });
  it('claim 恰为目标 → 目标完成', () => {
    const s = mkState(ex('s', 'Real', atom('有聚点', vr('s', 'Real'), vr('A', 'RSet'))), ['demo'], {
      vars: { A: 'RSet' },
      assumptions: [{ stmt: atom('非空', vr('A', 'RSet')), from: 'init' }],
    });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo', args: 'A', claim: '∃s:Real, 有聚点(s, A)' } });
    expect(r.ok).toBe(true);
    expect(r.state!.goals).toHaveLength(0);
  });
  it('白名单外 → E2_THEOREM_NOT_ALLOWED 且消息含白名单', () => {
    const s = mkState(goal, ['demo'], { vars: { A: 'RSet' } });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo2', args: 'A', claim: '' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_THEOREM_NOT_ALLOWED');
    expect(r.feedback[0]!.message).toContain('演示定理');
  });
  it('缺前提 → E2_PRECONDITION_MISSING 且含前提中文', () => {
    const s = mkState(goal, ['demo'], { vars: { A: 'RSet' } });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo', args: 'A', claim: '∃s:Real, 有聚点(s, A)' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('非空');
  });
  it('claim 与结论不符 → E2_CLAIM_MISMATCH', () => {
    const s = mkState(goal, ['demo'], {
      vars: { A: 'RSet' },
      assumptions: [{ stmt: atom('非空', vr('A', 'RSet')), from: 'init' }],
    });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo', args: 'A', claim: '有聚点(x, A)' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_CLAIM_MISMATCH');
  });
  it('∀ 结论可取实例', () => {
    const s = mkState(atom('T'), ['demo2'], {
      vars: { a: 'Seq', n: 'Nat' },
      assumptions: [{ stmt: atom('单调递增', vr('a', 'Seq')), from: 'init' }],
    });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo2', args: 'a', claim: 'Pn(aₙ)' } });
    expect(r.ok).toBe(true);
    expect(r.state!.assertions[0]!.stmt).toEqual(atom('Pn', ap(vr('a', 'Seq'), vr('n', 'Nat'))));
  });
  it('前提含 unverified 事实 → 附 E4 warning', () => {
    const s = mkState(goal, ['demo'], {
      vars: { A: 'RSet' },
      assumptions: [{ stmt: atom('非空', vr('A', 'RSet')), from: 'note_calc', unverified: true }],
    });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo', args: 'A', claim: '∃s:Real, 有聚点(s, A)' } });
    expect(r.ok).toBe(true);
    expect(r.feedback.some((f) => f.code === 'E4_UNVERIFIED_CONTENT')).toBe(true);
  });
  it('合取前提需全部满足', () => {
    const th3 = {
      id: 'demo3', zhName: '双前提定理',
      argVars: [{ name: 'A', sort: 'RSet' as Sort }],
      premises: [andS(atom('非空', vr('A', 'RSet')), atom('有界', vr('A', 'RSet')))],
      conclusion: atom('C3', vr('A', 'RSet')),
    };
    const ch2: ChapterDefs = { templates: citeTemplates, theorems: [th3], predicates: {} };
    const c2 = createChecker(ch2);
    const s = mkState(atom('T'), ['demo3'], {
      vars: { A: 'RSet' },
      assumptions: [{ stmt: atom('非空', vr('A', 'RSet')), from: 'init' }],
    });
    const r = c2.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo3', args: 'A', claim: 'C3(A)' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E2_PRECONDITION_MISSING');
    expect(r.feedback[0]!.message).toContain('有界');
  });
});

describe('doCite 共享函数（供概念句式复用）', () => {
  it('与句式路径行为一致', () => {
    const s = mkState(atom('T'), ['demo'], {
      vars: { A: 'RSet' },
      assumptions: [{ stmt: atom('非空', vr('A', 'RSet')), from: 'init' }],
    });
    const r = doCite({ state: s, chapter }, 'demo', ['A'], '∃s:Real, 有聚点(s, A)');
    expect(r.state).toBeDefined();
    expect(r.feedback.some((f) => f.severity === 'error')).toBe(false);
  });
});

describe('cite claim 解析错误不被吞掉（审查 Important #3）', () => {
  it('claim 缺右括号 → E0_PARSE_ERROR 且 ok=false', () => {
    const s = mkState(atom('T'), ['demo'], {
      vars: { A: 'RSet' },
      assumptions: [{ stmt: atom('非空', vr('A', 'RSet')), from: 'init' }],
    });
    const r = checker.check(s, { templateId: 'cite_theorem', slots: { thm: 'demo', args: 'A', claim: '有聚点(s, A' } });
    expect(r.ok).toBe(false);
    expect(r.feedback[0]!.code).toBe('E0_PARSE_ERROR');
  });
});
